import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { PALETTE, clampChannel, hexToRgb, normalizeHex, readColorMap, removeColor, resolveColor, rgbToHex, setColor } from "../shared/colors.js";

const source = readFileSync(new URL("../features/colors/ColorPickerView.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace("export default class ColorPicker", "class ColorPicker") + "\nglobalThis.ColorPicker = ColorPicker;";

function harness({ kind = "group", id = "g1", groups = [{ id: "g1", name: "Work", color: null }], spaces = [{ id: "s1", name: "Repo" }], colors = {} } = {}) {
  const state = { groups, spaces, colors, closed: [], notifications: 0 };
  const theme = { muted: "#808080", accent: "#22a99a", ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a", popover: "#202020", background: "#181818", border: "#444444", foreground: "#eeeeee", dim: "#999999", solid: "#22a99a", solid_foreground: "#ffffff", raised: "#2a2a2a" };
  class InputState {
    constructor(value) { this.text = value; this.handlers = {}; }
    static new({ value }) { return new InputState(value); }
    value() { return this.text; }
    set_value(value) { this.text = value; }
    on(name, handler) { this.handlers[name] = handler; return true; }
    release() { this.released = true; return true; }
  }
  class SliderState {
    constructor(value) { this.current = value; this.handlers = {}; }
    static new({ value }) { return new SliderState(value); }
    value() { return this.current; }
    set_value(value) { this.current = value; }
    on(name, handler) { this.handlers[name] = handler; return true; }
    release() { this.released = true; return true; }
  }
  const context = vm.createContext({
    View: class {}, InputState, SliderState, Input: {}, Slider: {}, SliderIndicator: {}, SliderThumb: {}, SliderTrack: {},
    props: () => ({ kind, id, title: "Target", overlay: "overlay" }),
    theme: () => theme,
    spaces: () => state.spaces,
    shared: (key) => key === "space.colors" ? state.colors : null,
    setShared: (key, value) => { if (key === "space.colors") state.colors = value; },
    getGroups: () => state.groups,
    setGroups: (value) => { state.groups = value; },
    closeOverlay: (value) => state.closed.push(value),
    PALETTE, clampChannel, hexToRgb, normalizeHex, readColorMap, removeColor, resolveColor, rgbToHex, setColor,
    groupColor: (group, t) => group?.color ? resolveColor(group.color, t, t.muted) : t.muted,
  });
  new vm.Script(source).runInContext(context);
  const picker = new context.ColorPicker();
  const cx = { focus_handle: () => ({ focus() {} }), notify: () => { state.notifications++; }, stop_propagation() {} };
  picker.init(null, cx);
  return { picker, state, cx, theme };
}

test("should_start_an_uncolored_group_at_the_theme_muted_gray", () => {
  const { picker } = harness();
  assert.equal(picker.hex.value(), "#808080");
  assert.deepEqual({ ...picker.rgbValue() }, { r: 128, g: 128, b: 128 });
});

test("should_start_a_colored_group_at_its_saved_color", () => {
  const { picker } = harness({ groups: [{ id: "g1", name: "Work", color: "#123456" }] });
  assert.equal(picker.hex.value(), "#123456");
});

test("should_save_a_selected_color_to_the_existing_group", () => {
  const { picker, state, cx } = harness();
  picker.save("#a1b2c3", cx);
  assert.equal(state.groups[0].color, "#a1b2c3");
  assert.deepEqual(state.closed, ["overlay"]);
});

test("should_reset_a_group_to_the_default_gray", () => {
  const { picker, state, cx } = harness({ groups: [{ id: "g1", name: "Work", color: "#123456" }] });
  picker.reset(cx);
  assert.equal(state.groups[0].color, null);
  assert.deepEqual(state.closed, ["overlay"]);
});

test("should_save_and_reset_a_space_color_in_the_existing_map", () => {
  const { picker, state, cx } = harness({ kind: "space", id: "s1", colors: { other: "#111111" } });
  picker.save("#abcdef", cx);
  assert.deepEqual(state.colors, { other: "#111111", s1: "#abcdef" });
  picker.reset(cx);
  assert.deepEqual(state.colors, { other: "#111111" });
});

test("should_update_all_channels_when_a_swatch_is_selected", () => {
  const { picker, cx } = harness();
  picker.choose("#ff0080", cx);
  assert.deepEqual({ ...picker.rgbValue() }, { r: 255, g: 0, b: 128 });
  assert.equal(picker.hex.value(), "#ff0080");
});

test("should_restore_the_current_color_when_hex_input_is_invalid", () => {
  const { picker, cx } = harness();
  picker.choose("#123456", cx);
  picker.hex.set_value("not-a-color");
  picker.applyHex(cx);
  assert.equal(picker.hex.value(), "#123456");
});

test("should_not_write_when_the_target_no_longer_exists", () => {
  const { picker, state, cx } = harness({ groups: [] });
  picker.save("#abcdef", cx);
  picker.reset(cx);
  assert.deepEqual(state.groups, []);
  assert.deepEqual(state.closed, []);
});

test("should_release_retained_input_and_slider_state_on_close", () => {
  const { picker } = harness();
  picker.close();
  assert.equal(picker.hex.released, true);
  assert.ok(picker.sliders.every((state) => state.released));
});
