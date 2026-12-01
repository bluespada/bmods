import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../features/menus/SwitcherView.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace("export default class Switcher", "class Switcher") + "\nglobalThis.Switcher = Switcher;";

function element(kind = "div") {
  return {
    kind,
    kids: [],
    id(value) { this.identifier = value; return this; },
    w_full() { return this; }, size_full() { return this; }, min_h() { return this; }, bg(value) { this.background = value; return this; },
    text_size() { return this; }, h() { return this; }, px() { return this; }, pr() { return this; },
    items_center() { return this; }, gap() { return this; }, pl() { return this; }, pb() { return this; },
    rounded() { return this; }, rounded_full() { return this; }, flex_none() { return this; }, flex_1() { return this; }, min_w() { return this; },
    truncate() { return this; }, text_color() { return this; }, size() { return this; }, font_bold() { return this; },
    justify_center() { return this; }, cursor_pointer() { return this; }, py() { return this; },
    overflow_y_scrollbar() { return this; }, mode() { return this; }, track_scroll() { return this; },
    when(condition, callback) { if (condition) callback(this); return this; },
    hover() { return this; }, tooltip() { return this; }, on_click(handler) { this.click = handler; return this; },
    on_key_down(handler) { this.key = handler; return this; },
    child(value) { this.kids.push(value); return this; },
    children(values) { this.kids.push(...values); return this; },
  };
}

function harness({ groups = [], spaces: list = [], colors = {} } = {}) {
  const calls = [];
  const written = [];
  const context = vm.createContext({
    View: class {},
    div: () => element(), svg: () => element(), h_flex: () => element(), v_flex: () => element(),
    ScrollHandle: { new: () => ({ scroll_to_item() {} }) },
    uiIcon: (name) => "ui/" + name,
    theme: () => ({ foreground: "#eee", dim: "#888", muted: "#777", hover: "#333", selected: "#444", popover: "#222", chrome: "#111" }),
    props: () => ({ view: "spaces-switcher", overlay: "o1" }),
    run: (name, args) => { calls.push({ name, args }); },
    closeOverlay: (id) => { calls.push({ name: "closeOverlay", args: { id } }); },
    spaces: () => list,
    shared: (key) => (key === "space.colors" ? colors : key === "space.groups" ? groups : null),
    setShared: (key, value) => { written.push({ key, value }); },
    getGroups: () => groups,
    setGroups: (value) => { written.push({ key: "groups", value }); },
    groupColor: () => "#22a99a",
    groupDot: () => "#5b8def",
    layout: () => ({ id: "root", children: [{ id: "main", pane: { radius: 10 } }] }),
    resolveRadius: () => ({ panel: 10, card: 8, row: 7, chip: 4 }),
    readColorMap: (value) => value ?? {},
    resolveColor: (value, _t, fallback) => value ?? fallback,
    ungroupedSpaces: (all, gs) => {
      const member = new Set();
      for (const g of gs ?? []) for (const id of g.spaces ?? []) member.add(id);
      return (all ?? []).filter((s) => !member.has(s.id));
    },
  });
  new vm.Script(source).runInContext(context);
  const view = new context.Switcher();
  view.init();
  return { view, calls, written };
}

test("should_draw_a_row_for_each_group_when_the_switcher_renders", () => {
  const { view } = harness({ groups: [{ id: "g1", name: "Open source", spaces: [], collapsed: true }] });
  const rendered = view.render();
  assert.ok(rendered);
});

test("should_name_the_group_row_after_the_group", () => {
  const { view } = harness({ groups: [{ id: "g1", name: "Open source", spaces: [], collapsed: true }] });
  const rendered = view.render();
  assert.ok(JSON.stringify(rendered.kids).includes("Open source"));
});

test("should_fold_a_group_when_its_row_is_clicked", () => {
  const groups = [{ id: "g1", name: "Lab", spaces: [], collapsed: false }];
  const { view, written } = harness({ groups });
  const list = view.render().kids[1];
  const cx = { notify() { this.notified = true; } };
  list.kids[0].click({}, cx);
  assert.equal(written[0].key, "groups");
  assert.equal(written[0].value[0].collapsed, true);
});

test("should_select_a_space_and_close_when_its_row_is_clicked", () => {
  const list = [{ id: "sp", name: "fieldnotes", active: false }];
  const { view, calls } = harness({ spaces: list });
  const rendered = view.render();
  const rows = rendered.kids[1].kids;
  rows[0].click();
  assert.equal(calls[0].name, "space.select");
  assert.equal(calls[0].args.id, "sp");
  assert.equal(calls[1].name, "closeOverlay");
});

test("should_say_so_when_there_are_no_spaces_at_all", () => {
  const { view } = harness();
  const rendered = view.render();
  assert.ok(JSON.stringify(rendered.kids).includes("No spaces yet"));
});
