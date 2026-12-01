import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../main.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace("export default class Bmods", "class Bmods") + "\nglobalThis.Bmods = Bmods;";

function feature(name) {
  return class {
    constructor() { this.kind = name; }
    init(props) { this.props = props; }
    render() { return this.kind; }
  };
}

function harness(initialProps) {
  let currentProps = initialProps;
  const context = vm.createContext({
    View: class {},
    Spaces: feature("spaces"),
    Tabs: feature("tabs"),
    Explorer: feature("explorer"),
    StatusPanels: feature("status"),
    SpaceGroup: feature("space-group"),
    Menu: feature("menu"),
    Switcher: feature("spaces-switcher"),
    Agents: feature("agents"),
    GitPanelView: feature("git"),
    ColorPicker: feature("color-picker"),
    MainMenu: feature("main-menu"),
    Settings: feature("settings"),
    SidebarFooter: feature("sidebar-footer"),
    props: () => currentProps,
  });
  new vm.Script(source).runInContext(context);
  const mod = new context.Bmods();
  mod.init(initialProps, {});
  return {
    mod,
    setProps(props) { currentProps = props; },
  };
}

test("should_open_settings_when_bmods_is_an_overlay_without_an_explicit_view", () => {
  const { mod } = harness({ overlay: "bmods-overlay" });
  assert.equal(mod.inner.kind, "settings");
  assert.equal(mod.view, "settings");
});

test("should_open_spaces_when_bmods_is_a_normal_copy_without_a_view", () => {
  const { mod } = harness({});
  assert.equal(mod.inner.kind, "spaces");
  assert.equal(mod.view, "spaces");
});

test("should_open_spaces_when_bmods_has_null_props", () => {
  const { mod } = harness(null);
  assert.equal(mod.inner.kind, "spaces");
  assert.equal(mod.view, "spaces");
});

test("should_keep_an_explicit_sidebar_view_when_bmods_is_an_overlay", () => {
  const { mod } = harness({ overlay: "color-picker-overlay", view: "color-picker" });
  assert.equal(mod.inner.kind, "color-picker");
  assert.equal(mod.view, "color-picker");
});

test("should_open_settings_when_the_settings_view_is_explicit", () => {
  const { mod } = harness({ view: "settings", section: "machines" });
  assert.equal(mod.inner.kind, "settings");
  assert.deepEqual({ ...mod.inner.props }, { view: "settings", section: "machines" });
});

test("should_fall_back_to_spaces_when_the_requested_view_is_unknown", () => {
  const { mod } = harness({ overlay: "bmods-overlay", view: "missing" });
  assert.equal(mod.inner.kind, "spaces");
  assert.equal(mod.view, "spaces");
});

test("should_switch_features_when_overlay_props_change", () => {
  const { mod, setProps } = harness({ overlay: "bmods-overlay" });
  setProps({ overlay: "color-picker-overlay", view: "color-picker" });
  assert.equal(mod.render(), "color-picker");
  assert.equal(mod.inner.kind, "color-picker");
  assert.equal(mod.view, "color-picker");
});
