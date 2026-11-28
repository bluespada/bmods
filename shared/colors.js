// One color contract for spaces and group folders.
export const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

export function clampChannel(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(255, Math.round(number))) : 0;
}

export function normalizeHex(value) {
  if (typeof value !== "string") return null;
  const hex = value.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(hex)) return "#" + [...hex].map((c) => c + c).join("").toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(hex)) return "#" + hex.toLowerCase();
  return null;
}

export function hexToRgb(value) {
  const hex = normalizeHex(value);
  if (!hex) return null;
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }) {
  return "#" + [r, g, b].map((channel) => clampChannel(channel).toString(16).padStart(2, "0")).join("");
}

export function readColorMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, color]) => typeof color === "string"));
}

export function resolveColor(color, theme, fallback = null) {
  if (typeof color !== "string") return fallback;
  const hex = normalizeHex(color);
  if (hex) return hex;
  if (color.startsWith("#")) return fallback;
  return theme?.[color] ?? fallback;
}

export function setColor(colors, key, color) {
  return { ...colors, [key]: color };
}

export function removeColor(colors, key) {
  const next = { ...colors };
  delete next[key];
  return next;
}

