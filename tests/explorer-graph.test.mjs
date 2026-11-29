import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../features/explorer/ExplorerView.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace("export default class Explorer", "class Explorer") + "\nglobalThis.Explorer = Explorer; globalThis.ExplorerTabs = TABS;";

function harness(savedTab = null, graphEnabled = false, summary = null) {
  const state = { savedTab, writes: [], notifications: 0, graphBodies: 0, historyBodies: 0, changeBodies: 0, fileBodies: 0, summaryBodies: 0 };
  class View {}
  class Element {
    constructor() { this.childValues = []; this.identifier = null; }
    child(value) { this.childValues.push(value); return this; }
    children(values) { this.childValues.push(...values); return this; }
    on_click(callback) { this.click = callback; return this; }
    hover() { return this; }
    cursor_pointer() { return this; }
    px() { return this; }
    h() { return this; }
    gap() { return this; }
    flex_none() { return this; }
    items_center() { return this; }
    rounded() { return this; }
    text_size() { return this; }
    border_b() { return this; }
    border_color() { return this; }
    bg() { return this; }
    text_color() { return this; }
    size_full() { return this; }
    min_h() { return this; }
    min_w() { return this; }
    overflow_hidden() { return this; }
    border_1() { return this; }
    flex_1() { return this; }
    size() { return this; }
    id(value) { this.identifier = value; return this; }
    when(condition, callback) { if (condition) callback(this); return this; }
  }
  class FileTree {
    init() {}
    render() { state.fileBodies++; return new Element(); }
    summary() {
      state.summaryBodies++;
      return summary && !this.file ? new Element().id("git-summary") : null;
    }
  }
  class GitView {
    init() { this.tab = "changes"; }
    graphBody() { state.graphBodies++; return new Element(); }
    historyListBody() { state.historyBodies++; return new Element(); }
    historyDetailBody() { state.historyBodies++; return new Element(); }
    changesBody() { state.changeBodies++; return new Element(); }
  }
  const context = vm.createContext({
    View, FileTree, GitView,
    div: () => new Element(), svg: () => new Element(), image: () => new Element(),
    v_flex: () => new Element(), h_flex: () => new Element(),
    GRAPH_ENABLED: graphEnabled,
    zedIcon: (name) => name,
    uiIcon: (name) => name,
    theme: () => ({ border: "#444", selected: "#223344", foreground: "#fff", muted: "#aaa", hover: "#334455", background: "#111" }),
    shared: (key) => key === "explorer.tab" ? state.savedTab : null,
    setShared: (key, value) => { state.writes.push({ key, value }); state.savedTab = value; },
    Object,
  });
  new vm.Script(source).runInContext(context);
  const explorer = new context.Explorer();
  const cx = { notify: () => { state.notifications++; } };
  explorer.init(null, cx);
  return { explorer, state, cx, tabs: context.ExplorerTabs };
}

test("should_render_without_a_graph_tab_while_the_graph_feature_is_disabled", () => {
  const { explorer, cx } = harness();
  const header = explorer.render(cx).childValues[0];
  assert.deepEqual(header.childValues.map((tab) => tab.identifier), ["exp-tab-files", "exp-tab-changes", "exp-tab-history"]);
});

test("should_place_the_graph_tab_between_changes_and_history_when_enabled", () => {
  const { explorer, cx } = harness("files", true);
  const header = explorer.render(cx).childValues[0];
  assert.deepEqual(header.childValues.map((tab) => tab.identifier), ["exp-tab-files", "exp-tab-changes", "exp-tab-graph", "exp-tab-history"]);
});

test("should_fall_back_to_files_when_graph_was_saved", () => {
  const { explorer } = harness("graph");
  assert.equal(explorer.tab, "files");
});

test("should_fall_back_to_files_for_an_unknown_saved_tab", () => {
  const { explorer } = harness("unknown");
  assert.equal(explorer.tab, "files");
});

test("should_ignore_graph_selection_while_the_graph_feature_is_disabled", () => {
  const { explorer, state, cx } = harness("files");
  explorer.pick("graph", cx);
  assert.equal(explorer.tab, "files");
  assert.deepEqual(state.writes, []);
  assert.equal(state.notifications, 0);
});

test("should_render_files_instead_of_graph_when_graph_was_saved", () => {
  const { explorer, state, cx } = harness("graph");
  explorer.render(cx);
  assert.equal(explorer.gv.tab, "changes");
  assert.equal(state.graphBodies, 0);
  assert.equal(state.historyBodies, 0);
  assert.equal(state.changeBodies, 0);
});

test("should_show_the_git_summary_above_the_files_body", () => {
  const { explorer, state, cx } = harness("files", false, {});
  const frame = explorer.render(cx);
  assert.deepEqual(frame.childValues.map((child) => child.identifier), [null, "git-summary", null]);
  assert.equal(state.summaryBodies, 1);
  assert.equal(state.fileBodies, 1);
});

test("should_show_the_git_summary_above_the_changes_body", () => {
  const { explorer, state, cx } = harness("changes", false, {});
  const frame = explorer.render(cx);
  assert.deepEqual(frame.childValues.map((child) => child.identifier), [null, "git-summary", null]);
  assert.equal(state.summaryBodies, 1);
  assert.equal(state.changeBodies, 1);
  assert.equal(state.fileBodies, 0);
});

test("should_show_the_git_summary_above_the_history_body", () => {
  const { explorer, state, cx } = harness("history", false, {});
  const frame = explorer.render(cx);
  assert.deepEqual(frame.childValues.map((child) => child.identifier), [null, "git-summary", null]);
  assert.equal(state.summaryBodies, 1);
  assert.equal(state.historyBodies, 1);
  assert.equal(state.fileBodies, 0);
});

test("should_show_the_git_summary_above_the_graph_body_when_enabled", () => {
  const { explorer, state, cx } = harness("graph", true, {});
  const frame = explorer.render(cx);
  assert.deepEqual(frame.childValues.map((child) => child.identifier), [null, "git-summary", null]);
  assert.equal(state.summaryBodies, 1);
  assert.equal(state.graphBodies, 1);
  assert.equal(state.fileBodies, 0);
});

test("should_hide_the_git_summary_while_previewing_a_file", () => {
  const { explorer, state, cx } = harness("files", false, {});
  explorer.ft.file = "file.js";
  const frame = explorer.render(cx);
  assert.deepEqual(frame.childValues.map((child) => child.identifier), [null, null]);
  assert.equal(state.summaryBodies, 0);
  assert.equal(state.fileBodies, 1);
});

test("should_omit_the_entire_git_summary_container_when_nothing_is_detected", () => {
  const { explorer, state, cx } = harness("changes");
  const frame = explorer.render(cx);
  assert.deepEqual(frame.childValues.map((child) => child.identifier), [null, null]);
  assert.equal(state.summaryBodies, 1);
  assert.equal(state.changeBodies, 1);
});
