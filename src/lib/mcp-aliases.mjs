// SPDX-License-Identifier: MIT
// Package names from the ControlCenter directory. An alias says nothing about
// the package installed in a particular client or whether a session is live.
export const mcpPackages = Object.freeze({
  'bach-codecommander': 'ellmos-codecommander-mcp',
  'bach-filecommander': 'ellmos-filecommander-mcp',
  'bach-homebase': 'ellmos-homebase-mcp',
  'bach-servercommander': 'ellmos-servercommander-mcp',
});

// A client may supply a scoped ID, leaving the old alias only in the name.
export function legacyAliases(item) {
  const values = [item?.id, item?.name].filter(value => typeof value === 'string');
  return [...new Set(values.map(value => value.trim().toLowerCase()))]
    .filter(value => Object.hasOwn(mcpPackages, value));
}
