import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { graphLineSpans, graphPageRows, layoutCommitGraph, parseCommitGraph } from "../features/git/graph.js";

const source = readFileSync(new URL("../features/git/GitView.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace("export class GitView", "class GitView") + "\nglobalThis.GitView = GitView;";
const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);

function logOutput(count, offset = 0) {
  return Array.from({ length: count }, (_, index) => {
    const sha = (index + offset + 1).toString(16).padStart(40, "0");
    return "* <R>" + sha + "\u001f\u001f\u001fAda\u001f2026-11-28T03:00:00Z\u001fcommit " + (index + offset + 1);
  }).join("\n");
}

function harness({ cwd = "/repo", on = null, root = "/repo", log = logOutput(2), pages = null, logCode = 0, graphEnabled = false } = {}) {
  const state = { cwd, on, calls: [], shared: {}, opened: [], notifications: 0, timers: 0, tasks: [] };
  class View {}
  class Element {
    constructor() { this.childValues = []; }
    child(value) { this.childValues.push(value); return this; }
    children(values) { this.childList = [...values]; return this; }
    on_click(callback) { this.click = callback; return this; }
    id(value) { this.identifier = value; return this; }
    w(value) { this.widthValue = value; return this; }
    size(value) { this.initialSize = value; return this; }
    w_full() { return this; }
    h_full() { return this; }
    h(value) { this.heightValue = value; return this; }
    left(value) { this.leftValue = value; return this; }
    top(value) { this.topValue = value; return this; }
    relative() { return this; }
    absolute() { return this; }
    inset_0() { return this; }
    bg(value) { this.background = value; return this; }
    border_1() { return this; }
    border_2() { return this; }
    border_color() { return this; }
    rounded() { return this; }
    rounded_full() { return this; }
    px() { return this; }
    py() { return this; }
    p() { return this; }
    pt() { return this; }
    pb() { return this; }
    gap() { return this; }
    flex_none() { this.flexFixed = true; return this; }
    flex() { return this; }
    flex_1() { this.flexGrow = 1; return this; }
    size_full() { return this; }
    size_range(minimum, maximum) { this.minimumSize = minimum; this.maximumSize = maximum ?? Infinity; return this; }
    min_h(value) { this.minimumHeight = value; return this; }
    min_w() { return this; }
    max_w() { return this; }
    items_center() { return this; }
    justify_center() { return this; }
    whitespace_nowrap() { return this; }
    truncate() { return this; }
    text_size() { return this; }
    text_color() { return this; }
    font_family() { return this; }
    font_semibold() { return this; }
    cursor_pointer() { return this; }
    hover() { return this; }
    when(condition, callback) { if (condition) callback(this); return this; }
    border_t() { return this; }
    border_b() { return this; }
    border_r() { return this; }
    mx() { return this; }
    my() { return this; }
    overflow_scroll() { return this; }
    overflow_y_scroll() { this.scrollableY = true; return this; }
    overflow_y_scrollbar() { this.scrollableY = true; return this; }
    overflow_x_scrollbar() { return this; }
    viewport_from_layout() { return this; }
    overflow_hidden() { return this; }
    justify_start() { this.justification = "start"; return this; }
  }
  const factories = ["div", "h_flex", "v_flex"];
  const context = vm.createContext({
    View, ...Object.fromEntries(factories.map((name) => [name, () => new Element()])),
    GRAPH_ENABLED: graphEnabled,
    svg: () => new Element(), image: () => new Element(),
    Scrollbar: { vertical: () => new Element(), horizontal: () => new Element() },
    v_virtual_list: () => new Element(), v_resizable: (id) => new Element().id(id), resizable_panel: () => new Element(),
    iconForFile: (name) => name, fileIcon: (name) => name, uiIcon: (name) => name,
    workspaceLocation: () => ({ cwd: state.cwd, on: state.on, space: "space" }),
    theme: () => ({ ansi4: "#3388ff", ansi3: "#ffaa33", ansi1: "#ff4466", ansi2: "#22aa66", foreground: "#ffffff", background: "#111111", selected: "#223344", hover: "#334455", dim: "#888888", muted: "#aaaaaa", border: "#444444", raised: "#222222" }),
    settings: () => ({ font_family: "Mono" }),
    exec: async (name, args, options) => {
      state.calls.push({ name, args, cwd: options.cwd, on: options.on });
      if (args.includes("rev-parse")) return { code: root ? 0 : 128, stdout: root ? root + "\n" : "", stderr: "not a repository" };
      if (args.includes("log")) {
        const skipArg = args.find((arg) => String(arg).startsWith("--skip="));
        const skip = skipArg ? Number(skipArg.slice(7)) : 0;
        return { code: logCode, stdout: logCode === 0 ? pages ? pages[skip / 100] ?? "" : log : "", stderr: logCode === 0 ? "" : "cannot read graph" };
      }
      if (args.includes("status")) return { code: 0, stdout: "", stderr: "" };
      if (args.includes("diff")) return { code: 0, stdout: "", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
    watchFolder: async () => {},
    readTextFile: async () => null,
    parseCommitGraph: (text) => Array.from(parseCommitGraph(text)), graphPageRows: (rows, limit) => Array.from(graphPageRows(rows, limit)), graphLineSpans,
    formatCommitDate: (value) => value,
    layoutCommitGraph: (rows, selected) => layoutCommitGraph(Array.from(rows), selected),
  });
  new vm.Script(source).runInContext(context);
  const view = new context.GitView();
  view.context = JSON.stringify({ cwd, on, space: "space" });
  view.root = root;
  view.on = on;
  view.graphRows = [];
  view.graphError = null;
  view.graphLoading = false;
  view.graphLoadingMore = false;
  view.graphPage = 0;
  view.graphHasMore = false;
  view.graphCommitCount = 0;
  const cx = {
    spawn: (task) => { state.tasks.push(task); },
    timer: { every: (_ms, callback) => { state.timers++; } },
    notify: () => { state.notifications++; },
  };
  view.context = JSON.stringify({ cwd, on, space: "space" });
  view.root = root;
  view.on = on;
  return { view, state, cx, Element };
}

async function drain(tasks) {
  while (tasks.length) await tasks.shift()({ notify() {} });
}

function commits(rows) {
  return rows.filter((row) => row.kind === "commit");
}

test("should_render_without_a_graph_tab_in_the_standalone_git_header_when_disabled", () => {
  const { view, cx, Element } = harness();
  view.files = [];
  view.commits = [];
  view.hasMoreHistory = false;
  view.changesBody = () => new Element();
  const header = view.render(cx).childValues[0];
  assert.deepEqual(header.childValues.map((child) => child.identifier).filter(Boolean), ["git-tab-changes", "git-tab-history"]);
});

test("should_render_the_graph_tab_in_the_standalone_git_header_when_enabled", () => {
  const { view, cx, Element } = harness({ graphEnabled: true });
  view.files = [];
  view.commits = [];
  view.hasMoreHistory = false;
  view.changesBody = () => new Element();
  const header = view.render(cx).childValues[0];
  assert.deepEqual(header.childValues.map((child) => child.identifier).filter(Boolean), ["git-tab-changes", "git-tab-graph", "git-tab-history"]);
});

test("should_not_start_graph_reads_while_the_graph_feature_is_disabled", () => {
  const { view, state, cx } = harness();
  view.graphRows = Array.from(parseCommitGraph(logOutput(1)));
  view.graphCommitCount = 1;
  view.graphHasMore = true;
  view.refreshGraph(cx);
  assert.equal(state.tasks.length, 0);
  assert.equal(state.calls.length, 0);
  assert.equal(view.graphRows.length, 0);
  assert.equal(view.graphCommitCount, 0);
  assert.equal(view.graphHasMore, false);
});

test("should_read_the_graph_from_the_workspace_repository_and_machine", async () => {
  const { view, state, cx } = harness({ cwd: "/repo/sub", on: "buildbox", root: "/repo", graphEnabled: true });
  view.refreshGraph(cx);
  await drain(state.tasks);
  assert.equal(state.calls.length, 1);
  assert.equal(state.calls[0].name, "git");
  assert.equal(state.calls[0].cwd, "/repo");
  assert.equal(state.calls[0].on, "buildbox");
  assert.ok(state.calls[0].args.includes("--graph"));
  assert.ok(state.calls[0].args.includes("--decorate=full"));
  assert.equal(view.graphCommitCount, 2);
  assert.equal(view.graphHasMore, false);
});

test("should_load_exactly_one_hundred_new_commits_per_graph_page", async () => {
  const { view, state, cx } = harness({ pages: [logOutput(101), logOutput(1, 100)], graphEnabled: true });
  view.refreshGraph(cx);
  await drain(state.tasks);
  assert.equal(commits(view.graphRows).length, 100);
  assert.equal(view.graphHasMore, true);
  view.loadMoreGraph(cx);
  await drain(state.tasks);
  assert.equal(view.graphCommitCount, 101);
  assert.equal(commits(view.graphRows).length, 101);
  assert.equal(view.graphHasMore, false);
  assert.equal(state.calls[1].args.includes("--skip=100"), true);
});

test("should_not_duplicate_the_first_commit_when_loading_the_next_page", async () => {
  const { view, state, cx } = harness({ log: logOutput(1, 100), graphEnabled: true });
  view.graphRows = Array.from(parseCommitGraph(logOutput(100)));
  view.graphCommitCount = 100;
  view.graphPage = 0;
  view.graphHasMore = true;
  view.loadMoreGraph(cx);
  await drain(state.tasks);
  assert.equal(commits(view.graphRows).length, 101);
  assert.equal(new Set(commits(view.graphRows).map((row) => row.sha)).size, 101);
});

test("should_ignore_graph_results_after_the_workspace_changes", async () => {
  const { view, state, cx } = harness({ cwd: "/old", root: "/old", log: logOutput(1) });
  view.refreshGraph(cx);
  state.cwd = "/new";
  view.context = JSON.stringify({ cwd: "/new", on: null, space: "space" });
  view.graphLoading = false;
  await drain(state.tasks);
  assert.deepEqual(Array.from(view.graphRows), []);
  assert.equal(view.graphError, null);
});

test("should_ignore_graph_failures_after_the_workspace_changes", async () => {
  const { view, state, cx } = harness({ cwd: "/old", root: "/old", log: "" });
  view.refreshGraph(cx);
  state.cwd = "/new";
  view.context = JSON.stringify({ cwd: "/new", on: null, space: "space" });
  view.graphLoading = false;
  await drain(state.tasks);
  assert.equal(view.graphError, null);
  assert.equal(view.graphLoading, false);
});

test("should_ignore_load_more_results_after_the_workspace_changes", async () => {
  const { view, state, cx } = harness({ cwd: "/old", root: "/old" });
  view.graphHasMore = true;
  view.loadMoreGraph(cx);
  state.cwd = "/new";
  view.context = JSON.stringify({ cwd: "/new", on: null, space: "space" });
  view.graphLoadingMore = false;
  await drain(state.tasks);
  assert.equal(view.graphLoadingMore, false);
  assert.equal(view.graphPage, 0);
});

test("should_show_a_graph_error_and_clear_stale_rows_when_git_log_fails", async () => {
  const { view, state, cx } = harness({ logCode: 128, graphEnabled: true });
  view.graphRows = Array.from(parseCommitGraph(logOutput(1)));
  view.graphCommitCount = 1;
  view.graphHasMore = true;
  view.refreshGraph(cx);
  await drain(state.tasks);
  assert.equal(view.graphRows.length, 0);
  assert.equal(view.graphCommitCount, 0);
  assert.equal(view.graphHasMore, false);
  assert.equal(view.graphError, "Error: cannot read graph");
  assert.equal(view.graphLoading, false);
});

test("should_not_start_graph_reads_without_a_resolved_repository", () => {
  const { view, state, cx } = harness({ root: null });
  view.refreshGraph(cx);
  assert.equal(state.tasks.length, 0);
  assert.equal(state.calls.length, 0);
});

test("should_draw_timeline_links_and_dots_with_gpui_boxes", () => {
  const { view } = harness();
  const rows = parseCommitGraph(logOutput(2));
  const layout = layoutCommitGraph([{ ...rows[0], parents: [rows[1].sha] }, rows[1]]);
  const spans = graphLineSpans(layout);
  const colors = { ansi4: "#3388ff", ansi2: "#22aa66", ansi3: "#ffaa33", ansi5: "#8855ff", ansi6: "#22aaaa", ansi1: "#ff4466", foreground: "#fff", background: "#000" };
  const first = view.graphLanes(layout.items[0], colors, spans).childList[0];
  const second = view.graphLanes(layout.items[1], colors, spans).childList[0];
  assert.equal(first.childValues.length, 2);
  assert.equal(first.childValues[0].topValue, 21);
  assert.equal(first.childValues[0].heightValue, 13);
  assert.equal(first.childValues[0].leftValue, 3.5);
  assert.equal(first.childValues[0].widthValue, 1);
  assert.equal(first.childValues[0].background, "#3388ff");
  assert.equal(first.childValues[1].widthValue, 7);
  assert.equal(first.childValues[1].heightValue, 7);
  assert.equal(first.childValues[1].topValue, 13.5);
  assert.equal(second.childValues[0].topValue, 0);
  assert.equal(second.childValues[0].heightValue, 13);
});

test("should_render_the_graph_list_and_body_without_native_paths", () => {
  const { view, cx } = harness();
  view.graphRows = parseCommitGraph(logOutput(2));
  view.graphCommitCount = 2;
  view.graphLoading = false;
  view.graphLoadingMore = false;
  view.graphHasMore = false;
  const colors = { border: "#444", dim: "#888", muted: "#aaa", raised: "#222", hover: "#334", selected: "#223344", foreground: "#fff", background: "#000", ansi4: "#3388ff", ansi2: "#22aa66", ansi3: "#ffaa33", ansi5: "#8855ff", ansi6: "#22aaaa", ansi1: "#ff4466" };
  const layout = layoutCommitGraph(view.graphRows, view.sha);
  assert.equal(view.graphList(colors, layout).childList.length, 2);
  assert.ok(view.graphBody(colors, cx));
});

test("should_render_an_empty_graph_without_adding_a_null_selection_child", () => {
  const { view, cx } = harness();
  view.graphRows = [];
  view.graphLoading = false;
  view.graphError = null;
  view.graphCommitCount = 0;
  view.graphHasMore = false;
  view.sha = null;
  const before = view.graphRows.slice();
  const body = view.graphBody({ border: "#444", dim: "#888", raised: "#222", hover: "#334455", selected: "#223344", foreground: "#fff", ansi4: "#3388ff" }, cx);
  assert.ok(body);
  assert.deepEqual(view.graphRows, before);
});

test("should_open_the_existing_read_only_commit_detail_when_a_graph_commit_is_clicked", () => {
  const { view, state, cx } = harness();
  view.openCommit = (sha, context) => state.opened.push({ sha, context });
  const row = parseCommitGraph(logOutput(1))[0];
  view.graphRows = [row];
  const item = { key: row.sha, kind: "commit", graph: row.graph, y: 0, height: 34, row };
  const layout = layoutCommitGraph(view.graphRows, view.sha);
  const rendered = view.graphRow(item, layout, graphLineSpans(layout), { hover: "#334455", selected: "#223344", dim: "#888", muted: "#aaa", foreground: "#fff", ansi4: "#3388ff", ansi2: "#22aa66", ansi3: "#ffaa33", ansi5: "#8855ff", ansi6: "#22aaaa", ansi1: "#ff4466" });
  const lanes = rendered.childValues[0].childList;
  assert.equal(lanes.length, 12);
  assert.equal(lanes[0].childValues.length, 1);
  assert.equal(lanes[1].childValues.length, 0);
  rendered.click(undefined, cx);
  assert.deepEqual(state.opened, [{ sha: row.sha, context: cx }]);
});

test("should_fit_all_history_panes_in_one_resizable_column", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cfiles = [];
  view.crows = [];

  const body = view.historyDetailBody(themeForHistory());
  const content = body.childValues[0];
  const split = content.childValues[0];

  assert.deepEqual(body.childValues.map((child) => child.identifier), ["git-commit-content", "git-commit-footer"]);
  assert.equal(content.identifier, "git-commit-content");
  assert.equal(content.flexGrow, 1);
  assert.equal(content.minimumHeight, 0);
  assert.equal(split.childValues.length, 3);
  assert.deepEqual(split.childValues.map((panel) => panel.minimumSize), [60, 60, 80]);
});

test("should_make_the_commit_details_resizable_when_viewing_history", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cinfo = null;
  view.cfiles = [];
  view.crows = [];

  const body = view.historyDetailBody(themeForHistory());
  const detailsPanel = body.childValues[0].childValues[0].childValues[0];

  assert.equal(detailsPanel.initialSize, 188);
  assert.equal(detailsPanel.minimumSize, 60);
  assert.equal(detailsPanel.justification, "start");
  assert.equal(detailsPanel.childValues[0].identifier, "git-commit-details");
});

test("should_keep_long_commit_messages_inside_a_scrollable_details_panel", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cinfo = { sha: SHA_A, subject: "Subject", body: "A very long commit message\n".repeat(50), author: "Ada", email: "ada@example.com", date: "2026-11-29" };
  view.cfiles = [];
  view.crows = [];

  const body = view.historyDetailBody(themeForHistory());
  const details = body.childValues[0].childValues[0].childValues[0].childValues[0];
  const infoArea = details.childValues[1].childValues[0];

  assert.equal(infoArea.identifier, "git-commit-info-scroll");
  assert.equal(infoArea.scrollableY, true);
  assert.equal(infoArea.childValues.length, 1);
});

test("should_keep_the_commit_file_list_and_diff_independently_resizable", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cinfo = null;
  view.cfiles = [];
  view.crows = [];

  const body = view.historyDetailBody(themeForHistory());
  const split = body.childValues[0].childValues[0];

  assert.equal(split.identifier, "git-commit-files-split-" + SHA_A + "-0");
  assert.deepEqual(split.childValues.map((panel) => panel.minimumSize), [60, 60, 80]);
});

test("should_describe_both_history_dividers_in_the_footer", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cinfo = null;
  view.cfiles = [];
  view.crows = [];

  const body = view.historyDetailBody(themeForHistory());

  assert.deepEqual(body.childValues.map((child) => child.identifier), ["git-commit-content", "git-commit-footer"]);
  assert.deepEqual(body.childValues[1].childValues, ["Read-only - click a file for its diff, drag either divider to resize"]);
});

test("should_size_the_commit_file_pane_to_its_rows_when_the_list_is_short", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cfiles = [{ path: "one.js" }, { path: "two.js" }];
  view.crows = [];

  const body = view.historyDetailBody(themeForHistory());
  const filesPanel = body.childValues[0].childValues[0].childValues[1];

  assert.equal(filesPanel.initialSize, 68);
  assert.equal(filesPanel.maximumSize, 188);
});

test("should_cap_the_initial_commit_file_height_when_the_list_is_long", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cfiles = Array.from({ length: 20 }, (_, index) => ({ path: "file-" + index + ".js" }));
  view.crows = [];

  const body = view.historyDetailBody(themeForHistory());
  const filesPanel = body.childValues[0].childValues[0].childValues[1];

  assert.equal(filesPanel.initialSize, 188);
  assert.equal(filesPanel.maximumSize, 188);
});

test("should_top_align_the_file_list_and_reserve_the_diff_height", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cfiles = [];
  view.crows = [];

  const body = view.historyDetailBody(themeForHistory());
  const split = body.childValues[0].childValues[0];
  const filesPanel = split.childValues[1];
  const filesBox = filesPanel.childValues[0];
  const diffPanel = split.childValues[2];

  assert.equal(filesBox.justification, "start");
  assert.equal(filesPanel.justification, "start");
  assert.equal(filesPanel.initialSize, 60);
  assert.deepEqual([filesPanel.minimumSize, filesPanel.maximumSize, diffPanel.minimumSize], [60, 188, 80]);
});

test("should_recalculate_the_file_pane_height_when_commit_files_finish_loading", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cfiles = [];
  view.crows = [];

  const loadingBody = view.historyDetailBody(themeForHistory());
  view.cfiles = [{ path: "one.js" }, { path: "two.js" }, { path: "three.js" }];
  const loadedBody = view.historyDetailBody(themeForHistory());
  const loadedPanel = loadedBody.childValues[0].childValues[0].childValues[1];

  assert.equal(loadingBody.childValues[0].childValues[0].identifier, "git-commit-files-split-" + SHA_A + "-0");
  assert.equal(loadedBody.childValues[0].childValues[0].identifier, "git-commit-files-split-" + SHA_A + "-3");
  assert.equal(loadedPanel.initialSize, 96);
});

test("should_keep_the_loaded_file_pane_identity_stable_across_redraws", () => {
  const { view } = harness();
  view.sha = SHA_A;
  view.cfiles = [{ path: "one.js" }];
  view.crows = [];

  const firstBody = view.historyDetailBody(themeForHistory());
  const secondBody = view.historyDetailBody(themeForHistory());

  assert.equal(firstBody.childValues[0].childValues[0].identifier, secondBody.childValues[0].childValues[0].identifier);
  assert.equal(secondBody.childValues[0].childValues[0].childValues[1].initialSize, 60);
});

function themeForHistory() {
  return { ansi4: "#3388ff", ansi3: "#ffaa33", ansi1: "#ff4466", ansi2: "#22aa66", foreground: "#ffffff", background: "#111111", selected: "#223344", hover: "#334455", dim: "#888888", muted: "#aaaaaa", border: "#444444", raised: "#222222" };
}
