// The compact Spaces switcher: one row per group (with its count), its members
// tucked under the open ones, and the spaces in no group at the end.
// Presentation only: groups keep living in shared("space.groups").

/**
 * @typedef {object} SwitcherRow
 * @property {"group" | "space"} kind
 * @property {string} id
 * @property {string} name
 * @property {number} [count]
 * @property {boolean} [collapsed]
 * @property {string} [group]
 */

/**
 * Spaces in no group, in Herdr order.
 * @param {Array<{ id: string }>} all
 * @param {Array<{ spaces?: string[] }> | null | undefined} groups
 * @returns {Array<{ id: string }>}
 */
export function ungroupedSpaces(all, groups) {
  const member = new Set();
  for (const group of groups ?? []) {
    if (!Array.isArray(group?.spaces)) continue;
    for (const id of group.spaces) member.add(id);
  }
  return (all ?? []).filter((space) => space && !member.has(space.id));
}

/**
 * The rows the switcher draws, top to bottom.
 * @param {Array<{ id: string, name?: string, spaces?: string[], collapsed?: boolean }> | null | undefined} groups
 * @param {Array<{ id: string, name?: string, active?: boolean }> | null | undefined} all
 * @returns {SwitcherRow[]}
 */
export function switcherRows(groups, all) {
  const byId = new Map((all ?? []).map((space) => [space.id, space]));
  const rows = [];
  for (const group of groups ?? []) {
    if (!group || typeof group.id !== "string") continue;
    const members = (group.spaces ?? []).map((id) => byId.get(id)).filter(Boolean);
    rows.push({
      kind: "group",
      id: group.id,
      name: String(group.name ?? "Group"),
      count: (group.spaces ?? []).length,
      collapsed: Boolean(group.collapsed),
    });
    if (group.collapsed) continue;
    for (const space of members) {
      rows.push({ kind: "space", id: space.id, name: String(space.name ?? "Space"), group: group.id });
    }
  }
  for (const space of ungroupedSpaces(all ?? [], groups ?? [])) {
    rows.push({ kind: "space", id: space.id, name: String(space.name ?? "Space") });
  }
  return rows;
}
