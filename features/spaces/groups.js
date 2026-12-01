// Manual space groups live in shared("space.groups").
// A group changes presentation only; Herdr keeps the real space order.
import { setShared, shared } from "herdr";
import { normalizeHex } from "../../shared/colors.js";

export function getGroups() {
  const groups = shared("space.groups");
  return Array.isArray(groups) ? groups.filter((group) => group && typeof group.id === "string") : [];
}

export function setGroups(groups) {
  setShared("space.groups", groups);
}

export function groupOf(groups, spaceId) {
  return groups.find((group) => (group.spaces ?? []).includes(spaceId)) ?? null;
}

export const GROUP_MARK = {
  ansi6: "#22a99a",
  ansi3: "#e3814f",
  ansi4: "#5b8def",
  ansi5: "#8b7cf6",
  ansi2: "#3fae6a",
  ansi1: "#d9649a",
};

export function groupColor(group, theme) {
  const color = group?.color;
  if (typeof color !== "string" || !color || Object.hasOwn(GROUP_MARK, color)) return theme.muted;
  return normalizeHex(color) ?? theme[color] ?? theme.muted;
}

/**
 * The color a group's dot shows, or null when nobody gave it one (or it still
 * carries a legacy auto-assigned token): those rows draw no dot at all.
 * @param {{ color?: string | null } | null | undefined} group
 * @param {Record<string, string>} theme
 * @returns {string | null}
 */
export function groupDot(group, theme) {
  const color = group?.color;
  if (typeof color !== "string" || !color) return null;
  const hex = normalizeHex(color);
  if (hex) return hex;
  return theme?.[color] ?? null;
}

export function groupLabel(group) {
  return `${group.name} (${(group.spaces ?? []).length})`;
}
