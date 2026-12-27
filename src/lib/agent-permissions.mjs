// SPDX-License-Identifier: MIT
const choices = ['none', 'private', 'shared', 'both'];
const positive = value => Number.isSafeInteger(value) && value > 0;
const validVersion = value => typeof value === 'string' && value.trim().length > 0;
const validId = id => positive(id) && id <= 2147483647;
const slot = id => 'system-blueprint-' + id;
const hex = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
function requireEvidence(ok) {
  if (!ok) throw new Error('unconfirmed agent evidence');
}

// Some host versions omit these flags. If supplied, both must confirm the
// reply before we use any agent data, including an otherwise plausible receipt.
export function confirmedAgentReply(payload) {
  return payload != null && typeof payload === 'object' && !Array.isArray(payload) &&
    ['ok', 'success'].every(key => !Object.hasOwn(payload, key) || payload[key] === true);
}

export function permissionPolicy(core) {
  if (!core || !['memory_modes', 'memory_unavailable_reason', 'task_context_supported'].some(k => Object.hasOwn(core, k))) return null;
  const modes = core.memory_modes;
  if (!confirmedAgentReply(core) || core.schema !== 'bach.core-system-agents.v1' || !validVersion(core.configuration_version)
      || (Object.hasOwn(core, 'task_context_supported') && typeof core.task_context_supported !== 'boolean')
      || !Array.isArray(modes) || !modes.includes('none') || new Set(modes).size !== modes.length
      || !modes.every(mode => choices.includes(mode))) return {invalid: true};
  return {modes: choices.filter(mode => modes.includes(mode)), tasks: core.task_context_supported === true, reason: core.memory_unavailable_reason};
}

export function permissionFields(policy, mode, tasks, profile) {
  const unchanged = validProfile(profile, policy) && profile.memory_mode === mode;
  requireEvidence((unchanged || policy?.modes?.includes(mode)) && typeof tasks === 'boolean' && (policy.tasks || !tasks));
  return {memory_mode: mode, ...(policy.tasks ? {allow_task_context: tasks} : {})};
}

export function validProfile(agent, policy) {
  return !!policy?.modes && validId(agent?.blueprint_id) && agent.id === slot(agent.blueprint_id)
    && positive(agent.profile_version) && positive(agent.blueprint_version) && choices.includes(agent.memory_mode)
    && (!policy.tasks || typeof agent.allow_task_context === 'boolean');
}

export function scopes(mode) {
  return mode === 'both' ? ['private', 'shared'] : ['private', 'shared'].filter(scope => scope === mode);
}

async function confirmedResponse(response) {
  if (!response.ok) {
    const code = [409, 503].includes(response.status) ? (await response.json().catch(() => null))?.detail : undefined;
    throw Object.assign(new Error('agent request failed'), {status: response.status, code});
  }
  const payload = await response.json();
  requireEvidence(confirmedAgentReply(payload));
  return payload;
}

async function readProfile(id, fetchImpl, signal) {
  signal?.throwIfAborted();
  const core = await confirmedResponse(await fetchImpl('/api/system/core-agents', {cache: 'no-store', redirect: 'error', signal}));
  const policy = permissionPolicy(core);
  const matches = core.agents.filter(agent => agent?.id === slot(id) || agent?.blueprint_id === id);
  requireEvidence(matches.length === 1 && validProfile(matches[0], policy));
  return {agent: matches[0], policy, version: core.configuration_version};
}

export async function savePermissions({id, version, policy, permissions, blueprintVersion, execution, profile}, fetchImpl = fetch, signal) {
  signal?.throwIfAborted();
  requireEvidence(validId(id) && validVersion(version) && positive(blueprintVersion));
  if (execution && profile) requireEvidence(validProfile(profile, policy) && profile.blueprint_id === id);
  if (!execution) {
    requireEvidence(validProfile(profile, policy) && profile.blueprint_id === id && profile.blueprint_version === blueprintVersion);
  }
  const fields = permissionFields(policy, permissions.memory_mode, policy.tasks ? permissions.allow_task_context : false,
    execution ? undefined : profile);
  // A stored grant can outlive host support. Preserve it when editing only the schedule.
  const changes = Object.entries(fields).filter(([key, value]) => execution || profile[key] !== value);
  requireEvidence(changes.length > 0);
  const data = {...Object.fromEntries(changes), configuration_version: version};
  const headers = {'Content-Type': 'application/json'};
  const stopAuto = execution && profile?.auto_work === true && profile.blueprint_version !== blueprintVersion;
  const receipt = await confirmedResponse(execution
    ? await fetchImpl(`/api/agent-studio/blueprints/${id}/materialize`, {
        method: 'POST', signal, redirect: 'error', headers,
        body: JSON.stringify({...data, expected_version: blueprintVersion,
          execution: {backend: execution.backend, model: execution.model, mode: 'safe', ...(stopAuto ? {auto_work: false} : {})}}),
      })
    : await fetchImpl(`/api/agents/${slot(id)}/memory-mode`, {
        method: 'POST', signal, redirect: 'error', headers, body: JSON.stringify(data),
      }));
  const confirmed = value => (!stopAuto || value?.auto_work === false) && Object.entries(fields).every(([key, expected]) => value?.[key] === expected);
  requireEvidence(receipt?.slot_id === slot(id) && positive(receipt.profile_version) &&
    receipt.profile_version === (profile?.profile_version ?? 0) + 1 &&
    validVersion(receipt.configuration_version) && receipt.configuration_version !== version && confirmed(receipt) && (!execution || receipt.worker_started === false));
  const current = await readProfile(id, fetchImpl, signal);
  requireEvidence(current.version === receipt.configuration_version && current.agent.profile_version === receipt.profile_version
    && current.agent.blueprint_version === blueprintVersion && current.policy.tasks === policy.tasks
    && (!Object.hasOwn(data, 'memory_mode') || current.policy.modes.includes(fields.memory_mode))
    && confirmed(current.agent));
  return current.agent.profile_version;
}

export async function readRunResult(agent, version, fetchImpl = fetch, signal) {
  signal?.throwIfAborted();
  const run = agent?.last_run;
  requireEvidence(!agent?.unverified && run?.state === 'completed' && run.error_code === null &&
    validId(agent.blueprint_id) && agent.id === slot(agent.blueprint_id) && run.blueprint_id === agent.blueprint_id &&
    hex(run.generation) && positive(run.task_id) && validVersion(run.started_at) && validVersion(run.finished_at));
  const payload = await fetchResult(agent.blueprint_id, run, fetchImpl, signal);
  const current = await readProfile(agent.blueprint_id, fetchImpl, signal);
  requireEvidence(current.version === version && current.agent.profile_version === agent.profile_version &&
    current.agent.blueprint_version === agent.blueprint_version &&
    ['generation', 'blueprint_id', 'task_id', 'state', 'error_code', 'started_at', 'finished_at']
      .every(key => current.agent.last_run?.[key] === run[key]));
  return payload.result;
}

async function fetchResult(id, run, fetchImpl, signal) {
  signal?.throwIfAborted();
  const payload = await confirmedResponse(await fetchImpl(`/api/agent-studio/blueprints/${id}/runs/${run.generation}`,
    {cache: 'no-store', redirect: 'error', signal}));
  const proof = payload?.execution;
  requireEvidence(payload?.success === true && payload.runtime_verified === true && typeof payload.result === 'string' &&
    validVersion(payload.started_at) && validVersion(payload.finished_at) &&
    (!run.started_at || (payload.started_at === run.started_at && payload.finished_at === run.finished_at)) &&
    proof?.schema === 'bach.worker-execution.v1' && proof.worker_id === slot(id) &&
    proof.state === 'completed' && proof.terminal === true && proof.error_code === null && proof.worker_thread_started === true &&
    typeof proof.start_request_id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(proof.start_request_id) && hex(proof.service_instance) && proof.generation === run.generation && proof.task_id === run.task_id);
  return payload;
}

export function taskResultLink(task) {
  const note = task?.metadata?.agent_run;
  const match = typeof note?.worker_id === 'string' && /^system-blueprint-([1-9]\d{0,9})$/.exec(note.worker_id);
  if (!match || !validId(Number(match[1])) || !positive(task.id) || !hex(note.run)
      || note.state !== 'completed' || note.result_private !== true || note.result_available !== true) return null;
  return {id: Number(match[1]), task_id: task.id, generation: note.run};
}

export async function readTaskResult(task, readTask, fetchImpl = fetch, signal) {
  signal?.throwIfAborted();
  const link = taskResultLink(task);
  requireEvidence(link);
  async function recheck() {
    signal?.throwIfAborted();
    const current = taskResultLink(await readTask(link.task_id));
    requireEvidence(current?.id === link.id && current.task_id === link.task_id && current.generation === link.generation);
  }
  await recheck();
  const payload = await fetchResult(link.id, link, fetchImpl, signal);
  await recheck();
  return payload.result;
}
