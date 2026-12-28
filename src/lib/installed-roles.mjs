/* A catalog hit never creates an installed role. Validate the same template for every entry point. */
const token = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_.-]{0,79}$/.test(value);
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(value);
const names = values => Array.isArray(values) && values.length <= 32
  && values.every(id) && new Set(values).size === values.length;
const printable = (value, limit) => typeof value === 'string' && value.length <= limit * 2
  && Array.from(value).length <= limit && !/(?! )[\p{C}\p{Z}]/u.test(value);
const text = (value, limit) => printable(value, limit) && Boolean(value.trim());

function documentPath(value) {
  return typeof value === 'string' && value.length <= 512 && /[^/]\.(md|txt)$/i.test(value)
    && value.split('/').every(part => /^[A-Za-z0-9_.-]{1,120}$/.test(part) && part !== '.' && part !== '..');
}

// The shared editor uses the textarea limit in UTF-16 code units. A pinned
// module or skill also has a byte limit enforced by its host reader.
export function editorPrompt(value) {
  return typeof value === 'string' && value.length <= 65536 && Boolean(value.trim())
    && !/[\u0000\p{Cs}]/u.test(value);
}

function hasPrompt(value) {
  return editorPrompt(value) && new TextEncoder().encode(value).length <= 65536;
}

function complete(t) {
  const part = typeof t.component_id === 'string' ? t.component_id.split(':') : [];
  return t.source === 'skill_frontmatter_role' && t.origin === 'frontmatter' && t.draft_available === true
    && token(t.skill_id) && t.module_id === 'skill:' + t.skill_id && id(t.role_id)
    && t.id === t.module_id + ':' + t.role_id
    && part.length === 3 && part.every(token) && part[2] === t.skill_id
    && t.repository === 'https://github.com/open201miles/skills'
    && typeof t.source_revision === 'string' && /^[a-f0-9]{40}$/.test(t.source_revision)
    && typeof t.skill_sha256 === 'string' && /^[a-f0-9]{64}$/.test(t.skill_sha256)
    && text(t.label, 160) && text(t.request, 4096) && names(t.modes) && names(t.providers)
    && documentPath(t.prompt) && hasPrompt(t.prompt_text);
}

// Earlier module responses identify the role by coordinates alone. Count these
// alongside current entries so duplicates cannot become a choice in another view.
export function roleIdentity(templates) {
  const ids = new Map(), bindings = new Map();
  for (const role of templates) {
    if (typeof role?.id === 'string') ids.set(role.id, (ids.get(role.id) || 0) + 1);
    if (!['module_manifest_role', 'skill_frontmatter_role'].includes(role?.source)) continue;
    const key = identityKey(role);
    if (key) bindings.set(key, (bindings.get(key) || 0) + 1);
  }
  return role => {
    const key = identityKey(role);
    if (!key) return 'incomplete';
    return bindings.get(key) !== 1 || ids.get(role.id) > 1 ? 'ambiguous' : null;
  };
}

function identityKey(template) {
  if (typeof template?.module_id !== 'string' || !template.module_id.trim()
      || typeof template?.role_id !== 'string' || !template.role_id.trim()) return null;
  return JSON.stringify([template.module_id, template.role_id]);
}

export function installedSkills(templates) {
  if (!Array.isArray(templates)) return new Set();
  const issue = roleIdentity(templates), bindings = new Map(), conflicts = new Set(), roles = [];
  for (const t of templates) {
    if (t?.source !== 'skill_frontmatter_role') continue;
    if (!complete(t)) {
      if (token(t.skill_id)) conflicts.add(t.skill_id);
      continue;
    }
    const proof = JSON.stringify([t.component_id, t.source_revision, t.skill_sha256]);
    if (bindings.has(t.skill_id) && bindings.get(t.skill_id) !== proof) conflicts.add(t.skill_id);
    bindings.set(t.skill_id, proof);
    roles.push(t);
  }
  return new Set(roles.filter(t => !issue(t) && !conflicts.has(t.skill_id)));
}

export function consistentModule(t, allowShared = false) {
  if (t?.source !== 'module_manifest_role' || typeof t.module_id !== 'string'
      || t.module_id.startsWith('skill:') || t.skill_id != null || t.skill_sha256 != null
      || (t.origin !== undefined && t.origin !== 'manifest')
      || (t.component_id !== undefined && t.component_id !== 'module:' + t.module_id)
      || (t.repository !== undefined && t.repository !== 'https://github.com/open201miles/' + t.module_id)) return false;
  const legacy = !Object.hasOwn(t, 'id') && !Object.hasOwn(t, 'draft_available');
  // Shared module cards can predate revisioned templates and provide inline prompt text.
  if (!Object.hasOwn(t, 'source_revision')) {
    return allowShared && legacy && (t.prompt_text == null || t.prompt_text === '' || editorPrompt(t.prompt_text));
  }
  // The earlier single-role editor supplied coordinates and a revision without either library field.
  return /^[a-z0-9][a-z0-9-]{0,79}$/.test(t.module_id) && id(t.role_id)
    && (legacy || (t.id === t.module_id + ':' + t.role_id && t.draft_available === true))
    && typeof t.source_revision === 'string' && /^[a-f0-9]{40}$/.test(t.source_revision)
    && text(t.label, 160) && documentPath(t.prompt)
    && (t.modes === undefined || names(t.modes))
    && (t.providers === undefined || (names(t.providers) && t.providers.length <= 16))
    && (t.request === undefined || printable(t.request, 4096))
    && (t.prompt_text === undefined || t.prompt_text === '' || hasPrompt(t.prompt_text));
}
