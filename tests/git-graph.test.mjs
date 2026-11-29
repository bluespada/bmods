import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { formatCommitDate, graphLineSpans, graphPageRows, layoutCommitGraph, parseCommitGraph } from "../features/git/graph.js";

const SHA_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SHA_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SHA_C = "cccccccccccccccccccccccccccccccccccccccc";
const NOW = new Date("2026-11-28T05:00:00Z");

function record({ graph = "* ", sha = SHA_A, parents = "", refs = "", author = "Ada", date = "2026-11-28T03:00:00Z", subject = "feat: add graph" } = {}) {
  return graph + "<R>" + [sha, parents, refs, author, date, subject].join("\u001f");
}

function branchRecords() {
  return [
    record({ graph: "*   ", parents: SHA_A }),
    "|\\  ",
    record({ graph: "| * ", sha: SHA_B, parents: SHA_A, subject: "feat: branch" }),
    record({ graph: "* | ", sha: SHA_C, parents: SHA_A, refs: "refs/remotes/origin/main", subject: "fix: branch" }),
    "|/  ",
    record({ graph: "*   ", sha: "d".repeat(40) }),
  ].join("\n");
}

test("should_parse_commit_fields_and_preserve_graph_lane_padding", () => {
  const commits = parseCommitGraph(branchRecords()).filter((row) => row.kind === "commit");
  assert.equal(commits.length, 4);
  assert.equal(commits[0].graph, "*   ");
  assert.equal(commits[0].sha, SHA_A);
  assert.deepEqual(commits[0].parents, [SHA_A]);
  assert.equal(commits[0].author, "Ada");
  assert.equal(commits[0].date, "2026-11-28T03:00:00Z");
  assert.equal(commits[0].subject, "feat: add graph");
});

test("should_classify_head_branch_remote_and_tag_decorations", () => {
  const refs = "HEAD -> refs/heads/main, refs/remotes/origin/main, tag: v1.2.3, refs/heads/main~1";
  const rows = parseCommitGraph(record({ refs }));
  assert.deepEqual(rows[0].refs, [
    { kind: "head", name: "HEAD", decoration: "->" },
    { kind: "branch", name: "main", decoration: null },
    { kind: "remote", name: "origin/main", decoration: null },
    { kind: "tag", name: "v1.2.3", decoration: null },
  ]);
});

test("should_return_no_rows_for_empty_or_missing_graph_output", () => {
  assert.deepEqual(parseCommitGraph(""), []);
  assert.deepEqual(parseCommitGraph(null), []);
});

test("should_skip_records_with_invalid_hashes_parents_or_graph_prefixes", () => {
  const output = ["garbage", record({ sha: "short" }), record({ parents: "bad-parent" }), record({ graph: "not-a-graph " }), record()].join("\n");
  const rows = parseCommitGraph(output);
  const commits = rows.filter((row) => row.kind === "commit");
  assert.equal(commits.length, 1);
  assert.equal(commits[0].sha, SHA_A);
});

test("should_keep_connector_rows_and_their_exact_symbols", () => {
  const rows = parseCommitGraph(branchRecords());
  assert.deepEqual(rows.map((row) => row.kind), ["commit", "edge", "commit", "commit", "edge", "commit"]);
  assert.equal(rows[1].graph, "|\\  ");
  assert.equal(rows[4].graph, "|/  ");
});

test("should_keep_branch_and_main_commits_on_git_lanes", () => {
  const layout = layoutCommitGraph(parseCommitGraph(branchRecords()));
  assert.equal(layout.width, 44);
  assert.equal(layout.height, 156);
  assert.deepEqual(layout.nodes, [
    { sha: SHA_A, lane: 0, y: 17, selected: false },
    { sha: SHA_B, lane: 2, y: 61, selected: false },
    { sha: SHA_C, lane: 0, y: 95, selected: false },
    { sha: "d".repeat(40), lane: 0, y: 139, selected: false },
  ]);
});

test("should_use_compact_connector_heights_between_commit_rows", () => {
  const layout = layoutCommitGraph(parseCommitGraph(branchRecords()));
  assert.deepEqual(layout.items.map(({ key, height, y }) => ({ key, height, y })), [
    { key: SHA_A, height: 34, y: 0 },
    { key: "edge:1", height: 10, y: 34 },
    { key: SHA_B, height: 34, y: 44 },
    { key: SHA_C, height: 34, y: 78 },
    { key: "edge:4", height: 10, y: 112 },
    { key: "d".repeat(40), height: 34, y: 122 },
  ]);
});

test("should_mark_only_the_selected_commit_node", () => {
  const layout = layoutCommitGraph(parseCommitGraph(branchRecords()), SHA_B);
  assert.deepEqual(layout.nodes.map((node) => node.selected), [false, true, false, false]);
});

test("should_bound_very_wide_graphs_to_twelve_visible_columns", () => {
  const layout = layoutCommitGraph(parseCommitGraph(record({ graph: " ".repeat(12) + "* " })));
  assert.equal(layout.width, 108);
  assert.equal(layout.nodes[0].lane, 12);
});

test("should_keep_all_rows_up_to_the_requested_commit_boundary", () => {
  const rows = parseCommitGraph(branchRecords());
  assert.deepEqual(graphPageRows(rows, 2).map((row) => row.kind), ["commit", "edge", "commit"]);
  assert.equal(graphPageRows(rows, 2)[2].sha, SHA_B);
});

test("should_keep_connectors_after_the_last_commit_on_a_partial_page", () => {
  const rows = parseCommitGraph(branchRecords());
  assert.deepEqual(graphPageRows(rows, 3).map((row) => row.kind), ["commit", "edge", "commit", "commit", "edge"]);
});

test("should_return_no_rows_for_invalid_limits_or_empty_pages", () => {
  const rows = parseCommitGraph(branchRecords());
  assert.deepEqual(graphPageRows(rows, 0), []);
  assert.deepEqual(graphPageRows(rows, -1), []);
  assert.deepEqual(graphPageRows(rows, Number.NaN), []);
  assert.deepEqual(graphPageRows([], 100), []);
  assert.deepEqual(graphPageRows(null, 100), []);
});

test("should_connect_linear_commits_with_vertical_timeline_segments", () => {
  const rows = parseCommitGraph([
    record({ graph: "* ", sha: SHA_A, parents: SHA_B }),
    record({ graph: "* ", sha: SHA_B, parents: SHA_C }),
    record({ graph: "* ", sha: SHA_C }),
  ].join("\n"));
  assert.deepEqual(layoutCommitGraph(rows).segments, [
    { lane: 0, startY: 17, endY: 51 },
    { lane: 0, startY: 51, endY: 85 },
  ]);
});

test("should_not_draw_straight_segments_across_different_lanes", () => {
  const rows = parseCommitGraph([
    record({ graph: "*   ", sha: SHA_A, parents: SHA_B }),
    "|\\  ",
    record({ graph: "| * ", sha: SHA_B, parents: SHA_C }),
  ].join("\n"));
  assert.deepEqual(layoutCommitGraph(rows).segments, []);
});

test("should_split_timeline_lines_around_commit_dots", () => {
  const layout = layoutCommitGraph(parseCommitGraph([
    record({ graph: "* ", sha: SHA_A, parents: SHA_B }),
    record({ graph: "* ", sha: SHA_B, parents: SHA_C }),
    record({ graph: "* ", sha: SHA_C }),
  ].join("\n")));
  assert.deepEqual(graphLineSpans(layout), [
    { lane: 0, startY: 21, endY: 47 },
    { lane: 0, startY: 55, endY: 81 },
  ]);
});

test("should_not_draw_a_line_inside_a_commit_dot", () => {
  const layout = layoutCommitGraph(parseCommitGraph([
    record({ graph: "* ", sha: SHA_A, parents: SHA_B }),
    record({ graph: "* ", sha: SHA_B }),
  ].join("\n")));
  assert.deepEqual(graphLineSpans(layout), [{ lane: 0, startY: 21, endY: 47 }]);
});

test("should_return_no_line_spans_for_an_empty_graph", () => {
  assert.deepEqual(graphLineSpans(layoutCommitGraph([])), []);
});

test("should_return_an_empty_layout_for_no_graph_rows", () => {
  assert.deepEqual(layoutCommitGraph([]), { width: 0, height: 0, items: [], nodes: [], segments: [] });
});

test("should_show_recent_commit_dates_in_hours_and_days", () => {
  assert.equal(formatCommitDate("2026-11-28T03:00:00Z", NOW), "2h");
  assert.equal(formatCommitDate("2026-11-27T05:00:00Z", NOW), "1d");
  assert.equal(formatCommitDate("2026-11-26T05:00:00Z", NOW), "2d");
});

test("should_show_older_commit_dates_with_month_day_and_year", () => {
  assert.equal(formatCommitDate("2026-11-20T03:00:00Z", NOW), "Nov 20");
  assert.equal(formatCommitDate("2025-01-02T03:00:00Z", NOW), "Jan 2, 2025");
});

test("should_return_an_empty_date_for_invalid_missing_or_future_timestamps", () => {
  assert.equal(formatCommitDate("", NOW), "");
  assert.equal(formatCommitDate(null, NOW), "");
  assert.equal(formatCommitDate("not-a-date", NOW), "");
  assert.equal(formatCommitDate("2026-11-28T06:00:00Z", NOW), "now");
});

test("should_parse_real_git_graph_output_with_merge_connectors", (t) => {
  const root = mkdtempSync(join(tmpdir(), "bmods-graph-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Graph Test");
  git("config", "user.email", "graph@example.invalid");
  writeFileSync(join(root, "base.txt"), "base\n");
  git("add", "base.txt");
  git("commit", "-qm", "base");
  git("switch", "-qc", "feature/one");
  writeFileSync(join(root, "one.txt"), "one\n");
  git("add", "one.txt");
  git("commit", "-qm", "feature one");
  git("switch", "-q", "main");
  writeFileSync(join(root, "main.txt"), "main\n");
  git("add", "main.txt");
  git("commit", "-qm", "main work");
  git("merge", "-q", "--no-ff", "feature/one", "-m", "merge feature");
  const output = git("log", "--graph", "--decorate=full", "--pretty=tformat:<R>%H%x1f%P%x1f%D%x1f%an%x1f%aI%x1f%s", "--all");
  const rows = parseCommitGraph(output);
  const commits = rows.filter((row) => row.kind === "commit");
  assert.deepEqual(commits.map((row) => row.subject), ["merge feature", "feature one", "main work", "base"]);
  assert.equal(commits[0].parents.length, 2);
  assert.deepEqual(commits[0].refs.map((ref) => ref.name), ["HEAD", "main"]);
  const layout = layoutCommitGraph(rows);
  assert.deepEqual(layout.nodes.map((node) => node.lane), [0, 2, 0, 0]);
});
