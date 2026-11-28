import assert from "node:assert/strict";
import test from "node:test";
import {
  clampChannel,
  hexToRgb,
  normalizeHex,
  readColorMap,
  removeColor,
  resolveColor,
  rgbToHex,
  setColor,
} from "../shared/colors.js";

test("should_expand_short_hex_colors", () => {
  assert.equal(normalizeHex("#abc"), "#aabbcc");
});

test("should_normalize_hex_colors_to_lowercase", () => {
  assert.equal(normalizeHex("#A1B2C3"), "#a1b2c3");
});

test("should_reject_invalid_hex_colors", () => {
  assert.equal(normalizeHex("red"), null);
  assert.equal(normalizeHex("#abcd"), null);
  assert.equal(normalizeHex(""), null);
});

test("should_convert_hex_colors_to_rgb", () => {
  assert.deepEqual(hexToRgb("#12aBf0"), { r: 18, g: 171, b: 240 });
});

test("should_return_null_for_invalid_rgb_input", () => {
  assert.equal(hexToRgb("#xyz"), null);
  assert.equal(hexToRgb(null), null);
});

test("should_clamp_rgb_channels_at_the_boundaries", () => {
  assert.equal(clampChannel(-1), 0);
  assert.equal(clampChannel(255), 255);
  assert.equal(clampChannel(300), 255);
  assert.equal(clampChannel(Number.NaN), 0);
});

test("should_convert_rgb_channels_to_hex", () => {
  assert.equal(rgbToHex({ r: 0, g: 128, b: 255 }), "#0080ff");
  assert.equal(rgbToHex({ r: 300, g: -4, b: 15.6 }), "#ff0010");
});

test("should_read_only_string_color_entries_from_a_plain_object", () => {
  assert.deepEqual(readColorMap({ space: "#112233", group: "ansi4", bad: 4 }), { space: "#112233", group: "ansi4" });
  assert.deepEqual(readColorMap(null), {});
  assert.deepEqual(readColorMap([]), {});
});

test("should_resolve_hex_theme_and_fallback_colors", () => {
  const theme = { muted: "#808080", ansi4: "#123456" };
  assert.equal(resolveColor("#abcdef", theme, "#000000"), "#abcdef");
  assert.equal(resolveColor("ansi4", theme, "#000000"), "#123456");
  assert.equal(resolveColor("missing", theme, "#000000"), "#000000");
  assert.equal(resolveColor(null, theme, "#000000"), "#000000");
});

test("should_add_and_remove_colors_without_mutating_the_input", () => {
  const original = { one: "#111111" };
  const added = setColor(original, "two", "#222222");
  assert.deepEqual(original, { one: "#111111" });
  assert.deepEqual(added, { one: "#111111", two: "#222222" });
  assert.deepEqual(removeColor(added, "one"), { two: "#222222" });
  assert.deepEqual(removeColor(added, "missing"), added);
});
