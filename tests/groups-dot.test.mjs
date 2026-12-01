import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../features/spaces/groups.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace(/^export /gm, "") + "\nglobalThis.groupDot = groupDot;";

const context = vm.createContext({
  shared: () => null,
  setShared() {},
  normalizeHex: (value) => (/^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null),
});
new vm.Script(source).runInContext(context);
const theme = { muted: "#777777", ansi4: "#123456" };

test("should_draw_no_dot_for_a_group_nobody_colored", () => {
  assert.equal(context.groupDot({ color: null }, theme), null);
  assert.equal(context.groupDot({}, theme), null);
});

test("should_draw_the_picked_color_for_a_colored_group", () => {
  assert.equal(context.groupDot({ color: "#abcdef" }, theme), "#abcdef");
});

test("should_resolve_a_theme_color_name", () => {
  assert.equal(context.groupDot({ color: "ansi4" }, theme), "#123456");
});

test("should_draw_no_dot_for_a_legacy_token_the_theme_does_not_name", () => {
  assert.equal(context.groupDot({ color: "ansi6" }, theme), null);
});

test("should_draw_a_theme_color_the_group_was_given", () => {
  assert.equal(context.groupDot({ color: "ansi4" }, theme), "#123456");
});

test("should_draw_no_dot_for_an_unknown_color_name", () => {
  assert.equal(context.groupDot({ color: "missing" }, theme), null);
});

test("should_draw_no_dot_for_a_null_group", () => {
  assert.equal(context.groupDot(null, theme), null);
});
