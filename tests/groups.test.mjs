import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../features/spaces/groups.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace(/^export /gm, "") + "\nglobalThis.groupColor = groupColor;";

const context = vm.createContext({ shared: () => null, setShared() {}, normalizeHex: (value) => /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null });
new vm.Script(source).runInContext(context);
const theme = { muted: "#777777", accent: "#22a99a", ansi4: "#123456" };

test("should_use_the_theme_text_gray_for_an_uncolored_group", () => {
  assert.equal(context.groupColor({ color: null }, theme), "#777777");
  assert.equal(context.groupColor({}, theme), "#777777");
});

test("should_keep_a_group_color_selected_by_the_picker", () => {
  assert.equal(context.groupColor({ color: "#abcdef" }, theme), "#abcdef");
});

test("should_treat_legacy_auto_assigned_tokens_as_the_default_gray", () => {
  assert.equal(context.groupColor({ color: "ansi4" }, theme), "#777777");
});

test("should_fall_back_to_gray_for_an_unknown_color_name", () => {
  assert.equal(context.groupColor({ color: "missing" }, theme), "#777777");
});

test("should_fall_back_to_gray_for_invalid_color_values", () => {
  assert.equal(context.groupColor({ color: 42 }, theme), "#777777");
  assert.equal(context.groupColor({ color: "#xyz" }, theme), "#777777");
});
