// Manual space groups live in shared("space.groups").
// A group changes presentation only; Herdr keeps the real space order.
import { setShared, shared } from "herdr";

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
  if (!color) return GROUP_MARK.ansi5 ?? theme.accent;
  return color.startsWith("#") ? color : (GROUP_MARK[color] ?? theme[color] ?? theme.accent);
}

export function groupLabel(group) {
  return `${group.name} (${(group.spaces ?? []).length})`;
}
