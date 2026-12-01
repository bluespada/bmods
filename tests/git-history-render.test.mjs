import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../features/git/GitView.js", import.meta.url), "utf8")
  .replace(/^import .*;$/gm, "")
  .replace("export class GitView", "class GitView") + "\nglobalThis.GitView = GitView;";

function element() {
  const el = {
    kids: [],
    child(value) { this.kids.push(value); return this; },
    children(values) { this.kids.push(...values); return this; },
    when(condition, callback) { if (condition) callback(this); return this; },
  };
  const methods = [
    "id", "w_full", "min_w", "gap", "p", "rounded", "border_1", "border_color", "bg", "cursor_pointer",
    "hover", "on_click", "on_mouse_down", "flex_none", "px", "py", "text_size", "text_color", "tooltip",
    "truncate", "flex_1", "line_height", "items_center", "pt", "pb", "flex", "absolute", "inset_0",
    "overflow_y_scroll", "overflow_y_scrollbar", "mode", "track_scroll", "size_full", "min_h", "child_",
    "border_t", "font_family", "h", "mx", "my", "justify_center", "text_right", "text_left", "relative",
    "size", "flex", "items_center", "font_medium", "font_semibold", "pb",
  ];
  for (const name of methods) el[name] = () => el;
  return el;
}

function harness() {
  const context = vm.createContext({
    View: class {},
    div: () => element(), h_flex: () => element(), v_flex: () => element(), svg: () => element(),
    image: () => element(),
    Scrollbar: { vertical: () => element() },
    v_virtual_list: () => element(),
    v_resizable: () => element(),
    resizable_panel: () => element(),
    exec: async () => ({ code: 1, stdout: "", stderr: "" }),
    readTextFile: async () => null,
    watchFolder: () => ({ cancel() {} }),
    theme: () => new Proxy({}, { get: () => "#000000" }),
    settings: () => ({ font_family: "JetBrains Mono" }),
    fileIcon: () => "f.svg",
    uiIcon: (n) => n,
    zedIcon: (n) => n,
    iconForFile: () => "f.svg",
    workspaceLocation: () => ({ cwd: "/tmp", on: null }),
    GRAPH_ENABLED: false,
    formatCommitDate: () => "",
    graphLineSpans: () => [],
    graphPageRows: () => [],
    layoutCommitGraph: () => ({ lanes: 0, spans: [] }),
    parseCommitGraph: () => [],
    groupByDate: (list) => {
      const groups = [];
      for (const c of list ?? []) {
        const last = groups[groups.length - 1];
        if (last && last.date === c.date) last.commits.push(c);
        else groups.push({ date: c.date, commits: [c] });
      }
      return groups;
    },
    parseHistoryLine: (line) => (line ? { sha: line, short: line.slice(0, 7), author: "A", date: "2026-12-01", subject: "s", body: "" } : null),
    relativeAge: () => "1 hour ago",
    layout: () => ({ id: "root", children: [{ id: "main", pane: { radius: 10 } }] }),
    resolveRadius: () => ({ panel: 10, card: 8, row: 7, chip: 4 }),
  });
  new vm.Script(source).runInContext(context);
  return context;
}

test("should_render_a_card_for_a_commit_when_history_is_drawn", () => {
  const context = harness();
  const view = new context.GitView();
  view.copied = null;
  const t = new Proxy({}, { get: () => "#000000" });
  const card = view.commitCard({ sha: "abc123def", short: "abc123d", author: "Ada", date: "2026-12-01", subject: "feat: x", body: "why" }, t, Date.now());
  assert.ok(card);
});

test("should_draw_the_day_heading_for_a_commit_date", () => {
  const context = harness();
  const view = new context.GitView();
  const t = new Proxy({}, { get: () => "#000000" });
  const heading = view.dayHeading("2026-12-01", t);
  assert.ok(heading);
});

test("should_label_a_day_without_intl", () => {
  const context = harness();
  const view = new context.GitView();
  const t = new Proxy({}, { get: () => "#000000" });
  assert.ok(view.dayHeading("2026-12-01", t));
  assert.ok(view.dayHeading("", t));
});
