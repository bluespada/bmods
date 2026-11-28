// Presentation-only helpers for the Spaces feature.
export const GROUP_MARK = {
  ansi6: "#22a99a",
  ansi3: "#e3814f",
  ansi4: "#5b8def",
  ansi5: "#8b7cf6",
  ansi2: "#3fae6a",
  ansi1: "#d9649a",
};

export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(theme, status) {
  return theme[status] ?? theme.unknown;
}
