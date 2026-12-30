// SPDX-License-Identifier: MIT
import {confirmedAgentReply} from './agent-permissions.mjs';
import {request, when} from './mile201-agents.mjs';
import {RUN_HISTORY_PATH} from './mile201-runs.mjs';
import {handoffReceipt, validChatId} from './mile201-chat.mjs';

export {handoffReceipt};
const path = '/api/chat-control/handoffs';
const dependencies = [
  ['GET', '/api/chat-control/history'], ['POST', path], ['GET', '/api/system/core-agents'],
  ['GET', '/api/agent-studio/blueprints/{id}/runs/{run}'], ['GET', RUN_HISTORY_PATH],
];

export function handoffsAvailable(capabilities) {
  const endpoints = capabilities?.endpoints;
  return Array.isArray(endpoints) && dependencies.every(([method, path]) => {
    const matches = endpoints.filter(row => row?.path === path && row.method === method);
    const [offer] = matches;
    return matches.length === 1 && confirmedAgentReply(offer) && offer.auth === 'device-bearer'
      && offer.available === true && offer.kind === (method === 'POST' ? 'action' : 'read')
      && (offer.reason_code === null || !Object.hasOwn(offer, 'reason_code'));
  });
}

const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const checked = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export async function postHandoff(fields, fetchImpl = fetch) {
  const {chat_id, sequence, blueprint_id, blueprint_version, configuration_version,
    title, description, confirm_shared_task} = fields;
  if (!validChatId(chat_id) || !positive(sequence) || !positive(blueprint_id) || !positive(blueprint_version)
    || !checked(configuration_version) || typeof title !== 'string' || !title.trim() || title.length > 500
    || typeof description !== 'string' || description.length > 12000 || confirm_shared_task !== true) {
    throw new Error('incomplete handoff');
  }
  // Whitelist the two explicitly shared fields. No history, model reply or local draft.
  const body = JSON.stringify({chat_id, sequence, blueprint_id, blueprint_version, configuration_version,
    title: title.trim(), description, confirm_shared_task: true});
  const reply = await request(signal => fetchImpl(path, {
    method: 'POST', cache: 'no-store', redirect: 'error', signal, headers: {'Content-Type': 'application/json'}, body,
  }), {change: true, timeout: 15000});
  const receipt = handoffReceipt(reply?.handoff);
  if (!confirmedAgentReply(reply) || reply.ok !== true || reply.chat_id !== chat_id || reply.sequence !== sequence
    || receipt?.agent_id !== 'system-blueprint-' + blueprint_id) {
    throw Object.assign(new Error('unconfirmed handoff'), {outcomeUnknown: true});
  }
  return receipt;
}

function consistent(before, after, pending) {
  if (!after) return false;
  if (before.state === 'running' || (before.state === after.state && before.reason_code === after.reason_code)) return true;
  // A planned retry can end without a new generation if the user stops it or the deadline expires.
  return Boolean(pending && (after.reason_code === 'agent_run_stopped'
    || (after.state === 'blocked' && after.reason_code === 'agent_run_retry_expired')));
}

export async function readHandoff(record, fetchImpl = fetch, origin = null, recheck = true) {
  const proof = handoffReceipt(record);
  if (!proof) throw new Error('invalid handoff');
  const agent = proof.agent_id.slice('system-blueprint-'.length);
  const reply = await request(signal => fetchImpl(`/api/agent-studio/blueprints/${agent}/runs/${proof.run}`,
    {cache: 'no-store', redirect: 'error', signal}));
  const run = reply?.execution;
  const receipt = handoffReceipt({
    agent_id: proof.agent_id, task_id: proof.task_id, run: proof.run, state: run?.state, reason_code: run?.error_code,
    ...(reply && Object.hasOwn(reply, 'follow_up') ? {follow_up: reply.follow_up} : {}),
    ...(reply && Object.hasOwn(reply, 'retry_pending') ? {retry_pending: reply.retry_pending} : {}),
  });
  if (!confirmedAgentReply(reply) || reply.success !== true || reply.runtime_verified !== true ||
      !confirmedAgentReply(run) || run.schema !== 'bach.worker-execution.v1' || run.worker_id !== proof.agent_id ||
      run.generation !== proof.run || run.task_id !== proof.task_id || run.worker_thread_started !== true ||
      typeof run.start_request_id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(run.start_request_id) ||
      typeof run.service_instance !== 'string' || !/^[a-f0-9]{32}$/.test(run.service_instance) ||
      !receipt || run.terminal !== (receipt.state !== 'running') ||
      !consistent(proof, receipt, proof.retry_pending && !proof.follow_up) ||
      (origin === null ? Object.hasOwn(reply, 'handoff_origin') :
        reply.handoff_origin !== origin || receipt.follow_up || receipt.retry_pending) ||
      (proof.follow_up && !receipt.follow_up) ||
      !when(reply.started_at) || (run.terminal
        ? !when(reply.finished_at) || Date.parse(reply.finished_at) < Date.parse(reply.started_at)
        : reply.finished_at !== null || reply.result !== null) ||
      (receipt.state === 'completed' && (typeof reply.result !== 'string' || !reply.result.trim()))) {
    throw new Error('inconsistent handoff result');
  }
  if (receipt.follow_up) {
    const next = receipt.follow_up;
    const previous = proof.follow_up;
    if (previous && (previous.run === next.run ? !consistent(previous, next, proof.retry_pending)
      : previous.state !== 'running' && !proof.retry_pending)) throw new Error('inconsistent retry');
    const latest = await readHandoff(next, fetchImpl, receipt.run);
    if (next.state === 'running' && ['blocked', 'interrupted'].includes(latest.receipt.state)) {
      if (!recheck) throw new Error('retry changed during confirmation');
      return readHandoff(receipt, fetchImpl, null, false);
    }
    return {receipt: {...receipt, follow_up: latest.receipt}, result: latest.result};
  }
  return {receipt, result: receipt.state === 'completed' ? reply.result : null};
}
