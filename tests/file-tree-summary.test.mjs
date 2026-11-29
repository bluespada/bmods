import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../features/explorer/FileTreeView.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace("export class FileTree", "class FileTree") + "\nglobalThis.FileTree = FileTree;";

class Element {
  constructor() { this.childValues = []; this.identifier = null; this.background = null; this.grow = undefined; }
  child(value) { this.childValues.push(value); return this; }
  children(values) { this.childValues.push(...values); return this; }
  id(value) { this.identifier = value; return this; }
  when(condition, callback) { if (condition) callback(this); return this; }
  size_full() { return this; }
  min_h() { return this; }
  min_w() { return this; }
  overflow_hidden() { return this; }
  overflow_y_scrollbar() { return this; }
  text_color() { return this; }
  text_size() { return this; }
  flex_1() { return this; }
  flex_none() { return this; }
  flex_shrink_0() { return this; }
  flex_grow(value) { this.grow = value; return this; }
  flex_basis() { return this; }
  px() { return this; }
  pt() { return this; }
  pb() { return this; }
  p() { return this; }
  py() { return this; }
  gap() { return this; }
  items_center() { return this; }
  border_b() { return this; }
  border_color() { return this; }
  h() { return this; }
  h_full() { return this; }
  w() { return this; }
  size() { return this; }
  rounded() { return this; }
  bg(value) { this.background = value; return this; }
  truncate() { return this; }
  cursor_pointer() { return this; }
  on_click() { return this; }
}

const colors = { ansi3: "#fa3", ansi4: "#68f", ansi1: "#f66", ansi2: "#6f6", blocked: "#f66", foreground: "#fff", muted: "#aaa", dim: "#888", border: "#444" };

function harness() {
  const context = vm.createContext({
    View: class {},
    div: () => new Element(), h_flex: () => new Element(), v_flex: () => new Element(), svg: () => new Element(), image: () => new Element(),
    Editor: {}, EditorState: {},
    exec: async () => ({ code: 1 }), readTextFile: async () => null, watchFolder: async () => {},
    theme: () => colors, settings: () => ({}), window: () => ({}),
    iconForFile: (name) => name, iconForFolder: (name) => name, fileIcon: (name) => name, uiIcon: (name) => name,
    workspaceLocation: () => ({ cwd: "/repo", on: null, space: "space" }),
  });
  new vm.Script(source).runInContext(context);
  return new context.FileTree();
}

test("should_keep_the_git_summary_for_file_tree_rendering", () => {
  const tree = harness();
  tree.changed = { "/repo/file.js": { status: "M", add: 12, del: 4 } };
  tree.branch = { name: "main", upstream: "origin/main", ahead: 2, behind: 1 };
  const summary = tree.summary(colors);
  assert.deepEqual(summary.childValues.map((child) => child.childValues.length), [3, 6, 3]);
});

test("should_add_a_red_segment_sized_by_deleted_lines", () => {
  const tree = harness();
  tree.changed = { "/repo/file.js": { status: "M", add: 12, del: 4 } };
  tree.branch = { name: "main", upstream: "origin/main", ahead: 0, behind: 0 };
  const summary = tree.summary(colors);
  const segments = summary.childValues[1].childValues.slice(0, 5);
  assert.deepEqual(segments.map((segment) => [segment.background, segment.grow]), [
    [colors.ansi3, 1], [null, undefined], [null, undefined], [null, undefined], [colors.ansi1, 4],
  ]);
});

test("should_keep_zero_deleted_lines_out_of_the_summary_bar", () => {
  const tree = harness();
  tree.changed = { "/repo/new.js": { status: "A", add: 12, del: 0 } };
  tree.branch = { name: "main", upstream: "origin/main", ahead: 0, behind: 0 };
  const summary = tree.summary(colors);
  const segments = summary.childValues[1].childValues.slice(0, 5);
  assert.deepEqual(segments.map((segment) => [segment.background, segment.grow]), [
    [null, undefined], [colors.ansi2, 1], [null, undefined], [null, undefined], [null, undefined],
  ]);
});

test("should_hide_the_summary_when_no_repository_or_changes_are_detected", () => {
  const tree = harness();
  tree.changed = {};
  tree.branch = null;
  assert.equal(tree.summary(colors), null);
});

test("should_hide_the_summary_for_a_clean_tracked_repository", () => {
  const tree = harness();
  tree.changed = {};
  tree.branch = { name: "main", upstream: "origin/main", ahead: 0, behind: 0 };
  assert.equal(tree.summary(colors), null);
});

test("should_forget_the_previous_repository_summary_when_the_workspace_changes", () => {
  const tree = harness();
  tree.context = { key: JSON.stringify({ cwd: "/old", on: null, space: "space" }), cwd: "/old", on: null };
  tree.saved = new Map();
  tree.changed = { "/old/file.js": { status: "M", add: 12, del: 4 } };
  tree.branch = { name: "main", upstream: "origin/main", ahead: 2, behind: 1 };
  tree.refresh({ spawn() {}, notify() {} });
  assert.equal(tree.branch, null);
  assert.equal(tree.summary(colors), null);
});

test("should_keep_the_file_tree_body_free_of_the_shared_summary", () => {
  const tree = harness();
  tree.changed = { "/repo/file.js": { status: "M", add: 12, del: 4 } };
  tree.branch = { name: "main", upstream: "origin/main", ahead: 2, behind: 1 };
  tree.context = { key: JSON.stringify({ cwd: "/repo", on: null, space: "space" }), cwd: "/repo", on: null };
  tree.entries = new Map([["", []]]);
  tree.folders = new Set();
  const body = tree.render({ notify() {} });
  assert.deepEqual(body.childValues.map((child) => child.identifier), ["files-tree"]);
});
