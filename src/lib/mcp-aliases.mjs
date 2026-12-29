// SPDX-License-Identifier: MIT
// Package names from the ControlCenter directory. An alias says nothing about
// the package installed in a particular client or whether a session is live.
export const mcpPackages = Object.freeze({
  'bach-codecommander': 'ellmos-codecommander-mcp',
  'bach-filecommander': 'ellmos-filecommander-mcp',
  'bach-homebase': 'ellmos-homebase-mcp',
  'bach-servercommander': 'ellmos-servercommander-mcp',
});

const currentPackages = new Set(Object.values(mcpPackages));
const normalized = value => typeof value === 'string' ? value.trim().toLowerCase() : '';

// BACH uses Client:server:12hex. Match the whole server field, never an
// arbitrary substring of the ID. Other clients can supply an opaque ID.
export function mcpMigration(item) {
  const id = normalized(item?.id);
  const name = normalized(item?.name);
  const scoped = /^[^:]+:(.+):[a-f0-9]{12}$/.exec(id);
  const server = scoped ? scoped[1].trim() : id;
  const alias = [server, name].find(value => Object.hasOwn(mcpPackages, value));
  if (!alias) return null;

  // A raw label can be a display name. A scoped ID names the actual server.
  const packageName = mcpPackages[alias];
  const conflicts = (scoped && name && server !== name) ||
    [server, name].some(value =>
      (Object.hasOwn(mcpPackages, value) || currentPackages.has(value)) &&
      value !== alias && value !== packageName);
  return {alias, packageName: conflicts ? null : packageName};
}
