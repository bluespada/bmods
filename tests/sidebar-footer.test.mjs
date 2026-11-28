import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../features/main-menu/SidebarFooter.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace("export default class SidebarFooter", "class SidebarFooter") + "\nglobalThis.SidebarFooter = SidebarFooter;";

function harness({ width = 268, platform = "linux" } = {}) {
  const calls = [];
  const context = vm.createContext({
    View: class {},
    div: () => element(),
    svg: () => element(),
    h_flex: () => element(),
    v_flex: () => element(),
    uiIcon: (name) => `ui/${name}`,
    theme: () => ({ muted: "#888888", dim: "#666666", hover: "#333333", foreground: "#eeeeee", chrome: "#222222", border: "#444444", accent: "#22a99a" }),
    layout: () => ({ children: [{ id: "sidebar", size: { px: width } }] }),
    findLayoutNode: (node, id) => node?.children?.find((child) => child.id === id) ?? null,
    window: () => ({ platform }),
    run: (name, args) => { calls.push({ name, args }); },
  });
  new vm.Script(source).runInContext(context);
  return { footer: new context.SidebarFooter(), calls };
}

function element() {
  return {
    id(value) { this.identifier = value; return this; },
    h(value) { this.height = value; return this; },
    px(value) { this.paddingX = value; return this; },
    pt(value) { this.paddingTop = value; return this; },
    pb(value) { this.paddingBottom = value; return this; },
    gap(value) { this.gapValue = value; return this; },
    items_center() { return this; },
    rounded(value) { this.radius = value; return this; },
    text_color(value) { this.color = value; return this; },
    hover() { return this; },
    cursor_pointer() { return this; },
    relative() { return this; },
    w(value) { this.width = value; return this; },
    justify_center() { return this; },
    tooltip(value) { this.tip = value; return this; },
    text_size(value) { this.fontSize = value; return this; },
    size_full() { return this; },
    bg(value) { this.background = value; return this; },
    border_t(value) { this.borderTop = value; return this; },
    border_color(value) { this.borderColor = value; return this; },
    size(value) { this.iconSize = value; return this; },
    child(value) { this.children = [...(this.children ?? []), value]; return this; },
    when(condition, callback) { if (condition) callback(this); return this; },
    on_mouse_down() { return this; },
    on_click(handler) { this.click = handler; return this; },
  };
}

test("should_open_the_direct_bmods_settings_dialog_when_settings_is_clicked", () => {
  const { footer, calls } = harness();
  const settings = footer.render().children[0];
  settings.click();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "mod.open");
  assert.equal(calls[0].args.name, "bmods");
});

test("should_keep_the_add_machine_dialog_when_add_machine_is_clicked", () => {
  const { footer, calls } = harness();
  const machine = footer.render().children[1];
  machine.click();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "mod.open");
  assert.equal(calls[0].args.name, "machine-add");
});

test("should_show_only_icons_and_tooltips_when_the_sidebar_is_collapsed", () => {
  const { footer } = harness({ width: 44 });
  const settings = footer.render().children[0];
  assert.equal(settings.width, 32);
  assert.equal(settings.tip, "Settings");
  assert.equal(settings.children.length, 1);
});
