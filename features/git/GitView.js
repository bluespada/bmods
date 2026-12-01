import { View, div, image, svg } from "gpui-kit";
import { iconForFile } from "../../vsicons.js";
import { formatCommitDate, graphLineSpans, graphPageRows, layoutCommitGraph, parseCommitGraph } from "./graph.js";
import { groupByDate, parseHistoryLine, relativeAge } from "./history-cards.js";
import { resolveRadius } from "../../shared/radius.js";
import { GRAPH_ENABLED } from "./graph-feature.js";
import { v_flex, h_flex, Scrollbar, v_virtual_list, v_resizable, resizable_panel } from "gpui-base";
import { exec, readTextFile, watchFolder, theme, settings, layout } from "herdr";
import { fileIcon, uiIcon, zedIcon } from "../../assets/icons.js";
import { workspaceLocation } from "../../shared/workspace.js";
// Read-only git panel: uncommitted changes plus commit history. No staging, no commits.

const gitLocation = workspaceLocation;
const gitKey = () => JSON.stringify(gitLocation());
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A day as "Dec 1, 2026". The runtime has no Intl, so the parts come from Date.
 * @param {number} ms
 * @returns {string}
 */
function formatDay(ms) {
  const day = new Date(ms);
  return MONTHS[day.getMonth()] + " " + day.getDate() + ", " + day.getFullYear();
}

const countLines = (text) => text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;
const GRAPH_PAGE = 100;
const GRAPH_COLUMNS = [{ name: "Graph", width: 112 }, { name: "Description", width: 310 }, { name: "Date", width: 70 }, { name: "Author", width: 116 }, { name: "Commit", width: 76 }];
const GRAPH_LANE_COLORS = ["ansi4", "ansi2", "ansi3", "ansi5", "ansi6", "ansi1"];

/** @param {string} text @param {number} width @returns {string} */
function fitText(text, width) {
  const characters = Array.from(text);
  return characters.length > width ? characters.slice(0, Math.max(0, width - 1)).join("") + "…" : text;
}

// Text draws a tab as nothing: pad each to the next 4-column stop.
const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// Numbers each diff line once, so a frame only draws the rows on screen.
function diffRows(lines) {
  let old = 0, next = 0;
  return lines.map((line) => {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (match) { old = +match[1]; next = +match[2]; return { kind: "@", text: line }; }
    const kind = line[0];
    if (kind === "-") return { kind, number: old++, text: untab(line.slice(1)) || " " };
    if (kind === "+") return { kind, number: next++, text: untab(line.slice(1)) || " " };
    if (kind === " ") { old++; return { kind, number: next++, text: untab(line.slice(1)) || " " }; }
    return { kind: "", text: line };
  });
}

export class GitView extends View {
  init(_props, cx) {
    this.tab = "changes";
    this.files = []; this.rows = []; this.diffWidth = 300;
    this.commits = []; this.sha = null; this.crows = []; this.cdiffWidth = 300; this.cinfo = null; this.cfiles = []; this.openCommitFile = null; this.frows = []; this.fdiffWidth = 300; this.copied = null;
    /** @type {import("./graph.js").GraphRow[]} */
    this.graphRows = [];
    this.graphError = null; this.graphLoading = false; this.graphLoadingMore = false; this.graphPage = 0; this.graphHasMore = false; this.graphCommitCount = 0;
    this.error = null; this.herror = null; this.limited = false; this.hpage = 0; this.hasMoreHistory = false; this.loadingMore = false;
    this.refresh(cx);
    cx.timer.every(10000, (cx) => this.refresh(cx));
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    cx.spawn(async (cx) => {
      try {
        while (this.watched === root) {
          await watchFolder(root);
          if (this.watched === root) this.refresh(cx);
        }
      } catch { this.watched = null; }
    });
  }

  refresh(cx) {
    if (this.loading) return;
    const loc = gitLocation(), context = gitKey();
    const cwd = loc.cwd, on = loc.on;
    if (context !== this.context) {
      this.context = context; this.root = null; this.files = []; this.open = null;
      this.setLines([]); this.error = null; this.herror = null;
      this.commits = []; this.sha = null; this.crows = []; this.cinfo = null; this.cfiles = []; this.openCommitFile = null; this.frows = [];
      this.graphRows = []; this.graphError = null; this.graphLoading = false; this.graphLoadingMore = false; this.graphPage = 0; this.graphHasMore = false; this.graphCommitCount = 0;
      this.watched = null; this.closed = false; this.limited = false; this.hpage = 0; this.hasMoreHistory = false; this.loadingMore = false;
    }
    if (!cwd) return;
    this.refreshHistory(cx);
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (gitKey() !== context) return;
        if (top.code !== 0) { this.root = null; this.graphRows = []; this.graphCommitCount = 0; this.graphHasMore = false; this.graphError = "Not a git repository"; this.files = []; this.setLines([]); this.open = null; this.error = "Not a git repository"; return; }
        const root = top.stdout.trim();
        this.root = root; this.on = on;
        this.refreshGraph(cx);
        const git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        const status = await git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);
        if (status.code !== 0) throw new Error(status.stderr);
        const head = await git(["rev-parse", "--verify", "HEAD"]);
        const stats = {};
        const results = head.code === 0 ? [await git(["diff", "HEAD", "--numstat", "-z", "--no-renames"])] : [await git(["diff", "--cached", "--numstat", "-z", "--no-renames"]), await git(["diff", "--numstat", "-z", "--no-renames"])];
        for (const result of results) {
          if (result.code !== 0) throw new Error(result.stderr);
          const chunks = result.stdout.split("\0");
          for (const entry of chunks) {
            const parts = entry.split("\t");
            const a = parts[0], d = parts[1];
            const rest = parts.slice(2);
            if (!rest.length) continue;
            const path = rest.join("\t");
            const old = stats[path] || { add: 0, del: 0 };
            stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
          }
        }
        const files = [];
        const entries = status.stdout.split("\0").filter(Boolean);
        const sliced = entries.slice(0, 1000);
        for (const entry of sliced) {
          const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
          const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
          const s = conflict ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
          const stat = stats[path] || { add: 0, del: 0 };
          files.push({ path, status: s, fresh, add: stat.add, del: stat.del, binary: stat.binary });
        }
        if (gitKey() !== context) return;
        this.hasHead = head.code === 0; this.files = files; this.limited = entries.length > 1000; this.error = null;
        this.watch(root, cx);
        if (this.open && !files.some((f) => f.path === this.open)) { this.open = null; this.setLines([]); }
        if (!this.open && !this.closed && files.length) this.open = files[0].path;
        if (this.open) {
          try { await this.load(this.open, context); }
          catch { if (gitKey() === context) this.setLines(["Cannot preview this diff (too large or unreadable)"]); }
        }
      } catch (e) { if (gitKey() === context) this.error = String(e); }
      finally { this.loading = false; cx.notify(); }
    });
  }

  loadMoreHistory(cx) {
    if (this.loadingMore || !this.hasMoreHistory || !this.root) return;
    const context = this.context, root = this.root, on = this.on, page = this.hpage + 1;
    this.loadingMore = true;
    cx.spawn(async (cx) => {
      try {
        const log = await exec("git", [...READ, "log", "--pretty=format:%H%x1f%an%x1f%ad%x1f%s%x1f%b%x00", "--date=short", "-n", "101", "--skip=" + (page * 100)], { cwd: root, on });
        if (gitKey() !== context || this.hpage !== page - 1) return;
        if (log.code !== 0) throw new Error(log.stderr);
        const out = log.stdout.split("\u0000").map(parseHistoryLine).filter(Boolean);
        this.hasMoreHistory = out.length > 100;
        this.commits = this.commits.concat(out.slice(0, 100));
        this.hpage = page;
      } catch (e) { if (gitKey() === context) this.herror = String(e); }
      finally { this.loadingMore = false; cx.notify(); }
    });
  }

  refreshHistory(cx) {
    if (this.hloading) return;
    const loc = gitLocation(), context = gitKey();
    const cwd = loc.cwd, on = loc.on;
    if (!cwd || context !== this.context) return;
    this.hloading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (gitKey() !== context) return;
        if (top.code !== 0) { this.commits = []; this.sha = null; this.crows = []; this.cinfo = null; this.cfiles = []; this.herror = "Not a git repository"; return; }
        const root = top.stdout.trim();
        const page = this.hpage || 0;
        const log = await exec("git", [...READ, "log", "--pretty=format:%H%x1f%an%x1f%ad%x1f%s%x1f%b%x00", "--date=short", "-n", "101", "--skip=" + (page * 100)], { cwd: root, on });
        if (gitKey() !== context) return;
        if (log.code !== 0) throw new Error(log.stderr);
        const out = log.stdout.split("\u0000").map(parseHistoryLine).filter(Boolean);
        this.hasMoreHistory = out.length > 100;
        this.commits = out.slice(0, 100);
        this.herror = null;
        if (this.sha && !this.commits.some((c) => c.sha === this.sha) && !this.graphRows.some((c) => c.kind === "commit" && c.sha === this.sha)) {
          this.sha = null; this.crows = []; this.cinfo = null; this.cfiles = []; this.openCommitFile = null; this.frows = [];
        }
      } catch (e) { if (gitKey() === context) this.herror = String(e); }
      finally { this.hloading = false; cx.notify(); }
    });
  }

  /** @param {number} page @returns {string[]} */
  graphArgs(page) {
    return ["log", "--graph", "--decorate=full", "--no-color", "--all", "--pretty=tformat:<R>%H%x1f%P%x1f%D%x1f%an%x1f%aI%x1f%s", "-n", String(GRAPH_PAGE + 1), "--skip=" + (page * GRAPH_PAGE)];
  }

  /**
   * @param {import("./graph.js").GraphRow[]} rows
   * @param {number} page
   */
  appendGraphRows(rows, page) {
    const fresh = graphPageRows(rows, GRAPH_PAGE);
    const count = fresh.filter((row) => row.kind === "commit").length;
    this.graphRows = this.graphRows.concat(fresh);
    this.graphCommitCount += count;
    this.graphPage = page;
    this.graphHasMore = this.graphCommitCount < rows.filter((row) => row.kind === "commit").length || fresh.length < rows.length;
  }

  /** @param {import("gpui-kit").Context} cx */
  loadMoreGraph(cx) {
    if (!GRAPH_ENABLED || this.graphLoadingMore || !this.graphHasMore || !this.root) return;
    this.graphLoadingMore = true;
    const context = this.context, root = this.root, on = this.on, page = this.graphPage + 1;
    cx.spawn(async (cx) => {
      try {
        const log = await exec("git", [...READ, ...this.graphArgs(page)], { cwd: root, on });
        if (gitKey() !== context || this.graphPage !== page - 1) return;
        if (log.code !== 0) throw new Error(log.stderr);
        this.appendGraphRows(parseCommitGraph(log.stdout), page);
        this.graphError = null;
      } catch (e) { if (this.context === context) this.graphError = String(e); }
      finally { if (this.context === context) { this.graphLoadingMore = false; cx.notify(); } }
    });
  }

  /** @param {import("gpui-kit").Context} cx */
  refreshGraph(cx) {
    if (!GRAPH_ENABLED) {
      this.graphRows = [];
      this.graphCommitCount = 0;
      this.graphHasMore = false;
      this.graphLoading = false;
      this.graphLoadingMore = false;
      this.graphError = null;
      return;
    }
    if (this.graphLoading || !this.root) return;
    const context = gitKey();
    if (context !== this.context) return;
    this.graphLoading = true;
    const root = this.root, on = this.on;
    cx.spawn(async (cx) => {
      try {
        const log = await exec("git", [...READ, ...this.graphArgs(0)], { cwd: root, on });
        if (gitKey() !== context) return;
        if (log.code !== 0) throw new Error(log.stderr);
        const rows = parseCommitGraph(log.stdout);
        this.graphRows = graphPageRows(rows, GRAPH_PAGE);
        this.graphCommitCount = this.graphRows.filter((row) => row.kind === "commit").length;
        this.graphPage = 0;
        this.graphHasMore = this.graphCommitCount < rows.filter((row) => row.kind === "commit").length || this.graphRows.length < rows.length;
        this.graphError = null;
      } catch (e) { if (this.context === context) { this.graphRows = []; this.graphCommitCount = 0; this.graphHasMore = false; this.graphError = String(e); } }
      finally { if (this.context === context) { this.graphLoading = false; cx.notify(); } }
    });
  }

  async load(path, context) {
    const file = this.files.find((f) => f.path === path), root = this.root, on = this.on;
    if (!file) return;
    let lines;
    if (file.fresh || (!this.hasHead && file.status === "A")) {
      const text = await readTextFile(root + "/" + path, { on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file - no text diff"];
      else {
        file.add = countLines(text);
        const shown = text.slice(0, 400000).replace(/\n$/, "").split("\n").slice(0, 1500);
        lines = ["@@ -0,0 +1" + file.add + " @@"].concat(shown.map((l) => "+" + l));
      }
    } else {
      const args = this.hasHead ? ["diff", "HEAD"] : ["diff"];
      const full = args.concat(["--no-ext-diff", "--no-textconv", "--no-color", "--", path]);
      const r = await exec("git", [...READ].concat(full), { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n");
      const first = all.findIndex((l) => l.startsWith("@@"));
      lines = first < 0 ? [file.binary ? "Binary file changed" : "No text diff available"] : all.slice(first);
    }
    if (gitKey() !== context || this.open !== path) return;
    const trimmed = lines.slice(0, 1500).map((line) => line.length > 4000 ? line.slice(0, 4000) + " - line truncated" : line);
    this.setLines(trimmed);
  }

  setLines(lines) {
    this.rows = diffRows(lines);
    let w = 300;
    for (const row of this.rows) w = Math.max(w, (row.text.length + 1) * 7 + 50);
    this.diffWidth = w;
  }

  pick(path, cx) {
    this.open = this.open === path ? null : path; this.setLines([]);
    this.closed = !this.open;
    const context = this.context;
    if (this.open) cx.spawn(async (cx) => {
      try { await this.load(path, context); }
      catch { if (gitKey() === context && this.open === path) this.setLines(["Cannot preview this diff (too large or unreadable)"]); }
      cx.notify();
    });
    cx.notify();
  }

  openCommit(sha, cx) {    this.sha = sha; this.crows = []; this.cinfo = null; this.cfiles = []; this.openCommitFile = null; this.frows = []; this.fdiffWidth = 300;
    const context = this.context;
    cx.spawn(async (cx) => {
      try { await this.loadCommitFull(sha, context); }
      catch (e) { if (gitKey() === context) this.herror = String(e); }
      cx.notify();
    });
    cx.notify();
  }

  backToHistory(cx) {
    this.sha = null; this.crows = []; this.cinfo = null; this.cfiles = []; this.openCommitFile = null; this.frows = [];
    cx.notify();
  }

  async loadCommitFull(sha, context) {
    const loc = gitLocation();
    const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: loc.cwd, on: loc.on });
    if (top.code !== 0) throw new Error(top.stderr);
    const root = top.stdout.trim();
    const info = await exec("git", [...READ, "show", "--no-ext-diff", "--no-textconv", "--no-color", "--pretty=format:%H%x00%an%x00%ae%x00%ad%x00%cn%x00%ce%x00%s%x00%b", "--no-patch", sha, "--"], { cwd: root, on: loc.on });
    if (info.code !== 0) throw new Error(info.stderr);
    const bits = info.stdout.split("\0");
    const stat = await exec("git", [...READ, "show", "--numstat", "--pretty=format:", sha, "--"], { cwd: root, on: loc.on });
    if (stat.code !== 0) throw new Error(stat.stderr);
    const files = [];
    for (const line of stat.stdout.split("\n")) {
      if (!line.trim()) continue;
      const sp = line.split("\t");
      if (sp.length < 3) continue;
      const fname = sp.slice(2).join("\t");
      files.push({ path: fname, add: Number(sp[0]) || 0, del: Number(sp[1]) || 0, binary: sp[0] === "-" });
    }
    const r = await exec("git", [...READ, "show", "--no-ext-diff", "--no-textconv", "--no-color", "--pretty=format:", "--unified=3", sha, "--"], { cwd: root, on: loc.on });
    if (r.code !== 0) throw new Error(r.stderr);
    const all = r.stdout.replace(/\n$/, "").split("\n");
    const first = all.findIndex((l) => l.startsWith("@@"));
    const base = first < 0 ? ["No text diff available"] : all.slice(first);
    const lines = base.slice(0, 1500).map((line) => line.length > 4000 ? line.slice(0, 4000) + " - line truncated" : line);
    if (gitKey() !== context || this.sha !== sha) return;
    this.cinfo = { sha: bits[0] || sha, short: (bits[0] || sha).slice(0, 7), author: bits[1] || "", email: bits[2] || "", date: bits[3] || "", committer: bits[4] || "", cemail: bits[5] || "", subject: bits[6] || "", body: (bits.slice(7).join("\0") || "").trim() };
    this.cfiles = files;
    this.crows = diffRows(lines);
    let w = 300;
    for (const row of this.crows) w = Math.max(w, (row.text.length + 1) * 7 + 50);
    this.cdiffWidth = w;
  }

  async loadCommitFile(sha, path, context) {
    const loc = gitLocation();
    const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: loc.cwd, on: loc.on });
    if (top.code !== 0) throw new Error(top.stderr);
    const root = top.stdout.trim();
    const r = await exec("git", [...READ, "show", "--no-ext-diff", "--no-textconv", "--no-color", "--pretty=format:", "--unified=3", sha, "--", path], { cwd: root, on: loc.on });
    if (r.code !== 0) throw new Error(r.stderr);
    const all = r.stdout.replace(/\n$/, "").split("\n");
    const first = all.findIndex((l) => l.startsWith("@@"));
    const base = first < 0 ? ["No text diff available"] : all.slice(first);
    const lines = base.slice(0, 1500).map((line) => line.length > 4000 ? line.slice(0, 4000) + " - line truncated" : line);
    if (gitKey() !== context || this.sha !== sha || this.openCommitFile !== path) return;
    this.frows = diffRows(lines);
    let w = 300;
    for (const row of this.frows) w = Math.max(w, (row.text.length + 1) * 7 + 50);
    this.fdiffWidth = w;
  }

  pickCommitFile(path, cx) {
    this.openCommitFile = this.openCommitFile === path ? null : path; this.frows = [];
    if (!this.openCommitFile) { cx.notify(); return; }
    const context = this.context, sha = this.sha;
    cx.spawn(async (cx) => {
      try { await this.loadCommitFile(sha, path, context); }
      catch { if (gitKey() === context) this.frows = []; }
      cx.notify();
    });
    cx.notify();
  }

  async loadCommit(sha, context) {
    const loc = gitLocation();
    const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: loc.cwd, on: loc.on });
    if (top.code !== 0) throw new Error(top.stderr);
    const r = await exec("git", [...READ, "show", "--no-ext-diff", "--no-textconv", "--no-color", "--pretty=format:", "--unified=3", sha, "--"], { cwd: top.stdout.trim(), on: loc.on });
    if (r.code !== 0) throw new Error(r.stderr);
    const all = r.stdout.replace(/\n$/, "").split("\n");
    const first = all.findIndex((l) => l.startsWith("@@"));
    const base = first < 0 ? ["No text diff available"] : all.slice(first);
    const lines = base.slice(0, 1500).map((line) => line.length > 4000 ? line.slice(0, 4000) + " - line truncated" : line);
    if (gitKey() !== context || this.sha !== sha) return;
    this.crows = diffRows(lines);
    let w = 300;
    for (const row of this.crows) w = Math.max(w, (row.text.length + 1) * 7 + 50);
    this.cdiffWidth = w;
  }

  diffRow(row, t) {
    const kind = row.kind, number = row.number, text = row.text;
    if (kind === "@") return div().w_full().px(12).h(20).flex_none().truncate().bg(t.raised).text_color(t.dim).child(text);
    let el = h_flex().w_full().h(20).flex_none().gap(10);
    if (kind === "+") el = el.bg(t.ansi2 + "18");
    if (kind === "-") el = el.bg(t.ansi1 + "18");
    const num = number === undefined ? "" : String(number);
    return el.child(div().w(30).flex_none().text_right().text_color(t.dim).child(num)).child(div().flex_1().min_w(0).truncate().child(text));
  }

  tabButton(id, label) {
    const t = theme();
    const on = this.tab === id;
    const el = div().id("git-tab-" + id).h(26).px(10).flex().items_center().rounded(0).text_size(12);
    const styled = on ? el.bg(t.selected).text_color(t.foreground) : el.bg(t.chrome).text_color(t.muted);
    return styled.hover((s) => s.bg(t.hover)).cursor_pointer().on_click((_e, cx) => { this.tab = id; cx.notify(); }).child(label);
  }

  fileRow(f, t) {
    const parts = f.path.split("/");
    const name = parts.pop();
    const dir = parts.length ? parts.join("/") + "/" : "";
    let row = h_flex().id("gitchange-" + f.path).h(28).flex_none().px(8).gap(8).items_center().rounded(0).cursor_pointer();
    if (this.open === f.path) row = row.bg(t.selected);
    row = row.hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.pick(f.path, cx));
    let badge = t.blocked;
    if (f.status === "A") badge = t.ansi2;
    else if (f.status === "D" || f.status === "U") badge = t.ansi1;
    row = row.child(div().w(14).text_size(11).text_color(badge).child(f.status));
    row = row.child(image(fileIcon(iconForFile(name))).w(14).h(14).flex_none());
    row = row.child(h_flex().flex_1().min_w(0).child(div().text_color(t.dim).truncate().child(dir)).child(div().max_w(260).min_w(0).truncate().child(name)));
    if (f.add > 0) row = row.child(div().text_size(11).text_color(t.ansi2).child("+" + f.add));
    if (f.del > 0) row = row.child(div().text_size(11).text_color(t.ansi1).child("-" + f.del));
    return row;
  }

  backRow(t) {
    let row = h_flex().id("gitcommit-back").h(28).flex_none().px(8).gap(8).items_center().rounded(0).cursor_pointer();
    row = row.hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.backToHistory(cx));
    row = row.child(div().text_size(13).text_color(t.muted).child("<-"));
    row = row.child(div().text_size(12).text_color(t.muted).child("All commits"));
    return row;
  }

  infoBox(t) {
    const c = this.cinfo;
    if (!c) return div().p(8).text_size(12).text_color(t.dim).child(this.hloading ? "Loading commit..." : "Select a commit");
    const line = (k, val) => h_flex().gap(8).child(div().w(72).flex_none().text_size(11).text_color(t.dim).child(k)).child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(val));
    const meta = v_flex().gap(2).child(line("commit", c.sha)).child(line("Author", c.author + (c.email ? " <" + c.email + ">" : ""))).child(line("Date", c.date));
    const hasCommitter = c.committer && (c.committer !== c.author || c.cemail !== c.email);
    const metaFull = hasCommitter ? meta.child(line("Commit", c.committer + (c.cemail ? " <" + c.cemail + ">" : ""))) : meta;
    const title = div().py(4).text_size(13).font_semibold().text_color(t.foreground).child(c.subject || "(no subject)");
    const body = c.body ? div().pb(4).text_size(12).text_color(t.muted).child(c.body) : null;
    let box = v_flex().p(10).gap(2).child(title);
    if (body) box = box.child(body);
    box = box.child(metaFull);
    const total = this.cfiles.reduce((n, f) => n + f.add, 0) + " + / " + this.cfiles.reduce((n, f) => n + f.del, 0) + " -";
    box = box.child(div().pt(4).text_size(11).text_color(t.dim).child(this.cfiles.length + " files changed (" + total + ")"));
    return box;
  }

  commitFileRow(f, t) {
    const parts = f.path.split("/");
    const name = parts.pop();
    const dir = parts.length ? parts.join("/") + "/" : "";
    let row = h_flex().id("gitcfile-" + f.path).h(28).flex_none().px(8).gap(8).items_center().rounded(0).cursor_pointer();
    if (this.openCommitFile === f.path) row = row.bg(t.selected);
    row = row.hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.pickCommitFile(f.path, cx));
    row = row.child(div().w(14).text_size(11).text_color(f.binary ? t.dim : t.muted).child(f.binary ? "B" : "M"));
    row = row.child(image(fileIcon(iconForFile(name))).w(14).h(14).flex_none());
    row = row.child(h_flex().flex_1().min_w(0).child(div().text_color(t.dim).truncate().child(dir)).child(div().max_w(260).min_w(0).truncate().child(name)));
    if (!f.binary) {
      if (f.add > 0) row = row.child(div().text_size(11).text_color(t.ansi2).child("+" + f.add));
      if (f.del > 0) row = row.child(div().text_size(11).text_color(t.ansi1).child("-" + f.del));
    }
    return row;
  }

  // One commit as a card: the subject, the body it explains, the short sha and a
  // copy control, then who committed it and how long ago. The day is a heading
  // above its cards, so a long history reads as a log rather than a table.
  commitCard(c, t, now) {
    const font = settings().font_family || "JetBrains Mono";
    const selected = this.sha === c.sha;
    const when = c.date ? relativeAge(now - Date.parse(c.date)) : "";
    // Reading order: who and when on top (quiet), the subject, then the body that
    // explains it. The hash and copy sit on their own line so the subject keeps the width.
    let card = v_flex()
      .id("gitcommit-" + c.sha)
      .flex_none()
      .w_full()
      .min_w(0)
      .gap(6)
      .px(10)
      .pt(8)
      .pb(9)
      .rounded(resolveRadius(layout()).card)
      .border_1()
      .border_color(selected ? t.accent : t.border)
      .bg(selected ? t.selected : t.raised)
      .cursor_pointer();
    card = card.hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.openCommit(c.sha, cx));
    card = card.child(
      h_flex().w_full().min_w(0).gap(6).items_center()
        .child(div().flex_none().text_size(10.5).font_medium().text_color(t.muted).child(c.author || "unknown"))
        .when(Boolean(when), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child("committed " + when)))
        .child(div().flex_1())
        .child(div().flex_none().text_size(10).font_family(font).text_color(t.dim).child(c.short))
        .child(div().id("gitcopy-" + c.sha).flex_none().px(5).py(1).rounded(resolveRadius(layout()).chip).text_size(10).text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Copy commit hash")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(c.sha); this.copied = c.sha; cx.notify(); })
          .child(this.copied === c.sha ? "copied" : "copy")),
    );
    card = card.child(div().w_full().min_w(0).text_size(12.5).line_height("17px").text_color(t.foreground).child(c.subject));
    if (c.body) {
      card = card.child(div().w_full().min_w(0).text_size(11.5).line_height("16px").text_color(t.dim).child(c.body.length > 400 ? c.body.slice(0, 400) + "…" : c.body));
    }
    return card;
  }

  // The day a card falls under: "Commits on Dec 1, 2026".
  dayHeading(date, t) {
    const parsed = date ? Date.parse(date) : NaN;
    const label = Number.isNaN(parsed)
      ? date || "Unknown date"
      : formatDay(parsed);
    return h_flex().w_full().flex_none().pt(12).pb(5).gap(6).items_center()
      .child(svg(zedIcon("history.svg")).size(11).flex_none().text_color(t.dim))
      .child(div().text_size(11).text_color(t.dim).child("Commits on " + label));
  }

  diffList(listId, diffId, rows, width, emptyHint, t) {
    const font = settings().font_family || "JetBrains Mono";
    const list = v_flex().id(listId).absolute().inset_0().overflow_y_scroll().p(6).children(rows);
    const scroll = Scrollbar.vertical(listId).absolute().inset_0();
    const top = div().flex_1().min_h(44).relative().border_b(1).border_color(t.border).child(list).child(scroll);
    const items = rows.length ? rows : [div().p(8).text_color(t.dim).child(emptyHint)];
    void items;
    const keyFn = (i) => String(i);
    const rowFn = (range) => rows.slice(range.start, range.end).map((row) => this.diffRow(row, t));
    const virtual = v_virtual_list(diffId, this.activeRowsLength(rows), 20, keyFn, rowFn).size_full();
    const mid = div().id(diffId + "-x").size_full().overflow_x_scrollbar().child(div().w_full().min_w(width).h_full().child(virtual));
    const dscroll = Scrollbar.vertical(diffId).viewport_from_layout().absolute().inset_0();
    const bottom = div().flex_1().min_h(0).relative().font_family(font).text_size(11).child(mid).child(dscroll);
    return v_flex().size_full().min_h(0).child(top).child(bottom);
  }

  activeRowsLength(rows) {    return rows.length;
  }

  /** @param {string} id @param {import("gpui-kit").Element} top @param {import("gpui-kit").Element} bottom @param {number | null} [topSize] @returns {import("gpui-kit").Element} */
  splitRows(id, top, bottom, topSize = null) {
    const upper = topSize === null
      ? resizable_panel().size_range(60)
      : resizable_panel().size(topSize).size_range(60, 188).justify_start();
    const lower = resizable_panel().size_range(80).child(bottom);
    return v_resizable(id).size_full().min_h(0).child(upper.child(top)).child(lower);
  }

  /**
   * @param {string} id
   * @param {import("gpui-kit").Element} details
   * @param {import("gpui-kit").Element} files
   * @param {import("gpui-kit").Element} diff
   * @param {number} fileSize
   * @returns {import("gpui-kit").Element}
   */
  historySplit(id, details, files, diff, fileSize) {
    const detailsPanel = resizable_panel().size(188).size_range(60, 260).justify_start().child(details);
    const filesPanel = resizable_panel().size(fileSize).size_range(60, 188).justify_start().child(files);
    const diffPanel = resizable_panel().size_range(80).child(diff);
    return v_resizable(id).size_full().min_h(0)
      .child(detailsPanel).child(filesPanel).child(diffPanel);
  }

  changesBody(t) {
    const empty = this.error || (this.loading ? "Loading changes..." : this.root ? "No uncommitted changes" : "No folder");
    const listRows = this.files.length ? this.files.map((f) => this.fileRow(f, t)) : [div().p(8).text_color(t.dim).child(empty)];
    const list = v_flex().id("git-changes-list").absolute().inset_0().overflow_y_scroll().p(6).children(listRows);
    const listScroll = Scrollbar.vertical("git-changes-list").absolute().inset_0();
    const listBox = div().size_full().min_h(0).relative().border_b(1).border_color(t.border).child(list).child(listScroll);
    const shown = this.rows.length ? this.rows : [];
    const keyFn = (i) => String(i);
    const self = this;
    const rowFn = (range) => shown.slice(range.start, range.end).map((row) => self.diffRow(row, t));
    const virtual = v_virtual_list("git-changes-diff", shown.length, 20, keyFn, rowFn).size_full();
    const mid = div().id("git-changes-diff-x").size_full().overflow_x_scrollbar().child(div().w_full().min_w(this.diffWidth).h_full().child(virtual));
    const dscroll = Scrollbar.vertical("git-changes-diff").viewport_from_layout().absolute().inset_0();
    const font = settings().font_family || "JetBrains Mono";
    let diffBox = div().flex_1().min_h(0).relative().font_family(font).text_size(11).child(mid).child(dscroll);
    if (!this.open && this.files.length > 0) diffBox = diffBox.child(div().absolute().top(6).px(12).text_color(t.dim).child("Select a file to view its changes"));
    const foot = div().flex_none().px(12).py(6).text_size(11).text_color(t.dim).border_t(1).border_color(t.border).child("Read-only - drag the divider to resize, commit from the terminal");
    const split = this.splitRows("git-changes-split", listBox, diffBox);
    return v_flex().size_full().min_h(0).child(split).child(foot);
  }

  historyListBody(t, cx) {
    const empty = this.herror || (this.hloading ? "Loading history..." : "No commits yet");
    const now = Date.now();
    const listRows = this.commits.length
      ? groupByDate(this.commits).flatMap((group) => [
          this.dayHeading(group.date, t),
          ...group.commits.map((c) => div().pb(6).child(this.commitCard(c, t, now))),
        ])
      : [div().p(8).text_size(12).text_color(t.dim).child(empty)];
    const moreRow = this.hasMoreHistory || this.loadingMore ? [this.moreButton(t, cx)] : [];
    const endRow = !this.hasMoreHistory && !this.loadingMore && this.commits.length ? [div().p(8).text_size(11).text_color(t.dim).child("All commits loaded")] : [];
    const list = v_flex().id("git-history-list").absolute().inset_0().overflow_y_scroll().p(6).children(listRows.concat(moreRow).concat(endRow));
    const listScroll = Scrollbar.vertical("git-history-list").absolute().inset_0();
    const listBox = div().flex_1().min_h(0).relative().child(list).child(listScroll);
    let status;
    if (this.hloading && !this.commits.length) status = "Loading history...";
    else if (this.loadingMore) status = "Loading more commits... (" + this.commits.length + (this.hasMoreHistory ? "+" : "") + ")";
    else if (this.herror) status = String(this.herror);
    else status = this.commits.length + (this.hasMoreHistory ? "+" : "") + " commits loaded" + (this.hasMoreHistory ? " - more available" : " - all loaded");
    const foot = div().flex_none().px(12).py(6).text_size(11).text_color(t.dim).border_t(1).border_color(t.border).child(status);
    return v_flex().size_full().min_h(0).child(listBox).child(foot);
  }

  moreButton(t, cx) {
    const label = this.loadingMore ? "Loading more commits..." : "Load 100 more commits";
    let btn = h_flex().id("git-history-more").h(32).flex_none().mx(6).my(4).px(10).gap(8).items_center().justify_center().rounded(0).border_1().border_color(t.border).text_size(12);
    btn = this.loadingMore ? btn.text_color(t.dim) : btn.text_color(t.foreground).bg(t.raised).hover((s) => s.bg(t.hover)).cursor_pointer().on_click((_e, c) => this.loadMoreHistory(c));
    return btn.child(label);
  }

  commitFileDiffBox(t) {
    const font = settings().font_family || "JetBrains Mono";
    const shown = this.openCommitFile ? this.frows : this.crows;
    const width = this.openCommitFile ? this.fdiffWidth : this.cdiffWidth;
    const self = this;
    const keyFn = (i) => String(i);
    const rowFn = (range) => shown.slice(range.start, range.end).map((row) => self.diffRow(row, t));
    const virtual = v_virtual_list("git-commitfile-diff", shown.length, 20, keyFn, rowFn).size_full();
    const mid = div().id("git-commitfile-diff-x").size_full().overflow_x_scrollbar().child(div().w_full().min_w(width).h_full().child(virtual));
    const dscroll = Scrollbar.vertical("git-commitfile-diff").viewport_from_layout().absolute().inset_0();
    let box = div().flex_1().min_h(120).relative().font_family(font).text_size(11).child(mid).child(dscroll);
    if (!shown.length) box = box.child(div().absolute().top(6).px(12).text_color(t.dim).child(this.openCommitFile ? "Loading file diff..." : "Loading full diff..."));
    return box;
  }
  /** @param {import("./graph.js").GraphItem} item @param {import("./graph.js").GraphLayout} layout @param {Array<{lane: number, startY: number, endY: number}>} spans @param {Record<string, string>} t */
  graphRow(item, layout, spans, t) {
    const row = item.row;
    let el = h_flex().id("git-graph-" + item.key).w_full().h(item.height).min_w(0).items_center().whitespace_nowrap();
    if (item.kind === "commit") {
      el = el.cursor_pointer().on_click((_e, cx) => this.openCommit(row.sha, cx)).hover((style) => style.bg(t.hover));
      if (row.sha === this.sha) el = el.bg(t.selected);
    }
    el = el.child(this.graphLanes(item, t, spans));
    if (item.kind === "commit") {
      el = el.child(div().w(GRAPH_COLUMNS[1].width).flex_none().h_full().min_w(0).px(8).child(this.graphDescription(row, t)));
      el = el.child(div().w(GRAPH_COLUMNS[2].width).flex_none().h_full().px(8).items_center().text_size(10).text_color(t.dim).child(formatCommitDate(row.date)));
      el = el.child(div().w(GRAPH_COLUMNS[3].width).flex_none().h_full().px(8).items_center().text_size(10).text_color(t.muted).child(div().max_w(100).min_w(0).truncate().child(row.author)));
      el = el.child(div().w(GRAPH_COLUMNS[4].width).flex_none().h_full().px(8).items_center().font_family(settings().font_family || "JetBrains Mono").text_size(9.5).text_color(t.dim).child(row.short));
    }
    return el;
  }

  /**
   * @param {import("./graph.js").GraphItem} item
   * @param {Record<string, string>} t
   * @param {Array<{lane: number, startY: number, endY: number}>} spans
   * @returns {import("gpui-kit").Element}
   */
  graphLanes(item, t, spans) {
    const font = settings().font_family || "JetBrains Mono";
    const cells = [];
    for (let lane = 0; lane < 12; lane++) {
      const symbol = item.graph[lane] ?? " ";
      const color = t[GRAPH_LANE_COLORS[lane % GRAPH_LANE_COLORS.length]];
      let cell = div().id("git-graph-lane-" + item.key + "-" + lane).w(8).h_full().flex_none().relative().items_center().justify_center().font_family(font).text_size(14).text_color(color);
      for (const span of spans) {
        if (span.lane !== lane) continue;
        const top = Math.max(0, span.startY - item.y);
        const bottom = Math.min(item.height, span.endY - item.y);
        if (bottom > top) cell = cell.child(div().absolute().left(3.5).top(top).w(1).h(bottom - top).bg(color));
      }
      if (symbol === "*") {
        const size = item.kind === "commit" && item.row.sha === this.sha ? 8 : 7;
        const dot = div().absolute().left((8 - size) / 2).top((item.height - size) / 2).w(size).h(size).rounded(0).bg(color);
        cell = cell.child(item.kind === "commit" && item.row.sha === this.sha ? dot.border_2().border_color(t.background) : dot);
      } else if (symbol !== " ") cell = cell.child(symbol);
      cells.push(cell);
    }
    return h_flex().w(GRAPH_COLUMNS[0].width).h_full().px(8).flex_none().items_center().children(cells);
  }

  /**
   * @param {Record<string, string>} t
   * @param {import("./graph.js").GraphLayout} layout
   * @returns {import("gpui-kit").Element}
   */
  graphList(t, layout = layoutCommitGraph(this.graphRows, this.sha)) {
    const width = GRAPH_COLUMNS.reduce((sum, column) => sum + column.width, 0);
    const spans = graphLineSpans(layout);
    return v_flex().relative().w(width).h(Math.max(layout.height, 1)).children(layout.items.map((item) => this.graphRow(item, layout, spans, t)));
  }

  /** @param {Record<string, string>} t */
  graphColumns(t) {
    let left = 0;
    return h_flex().h(28).flex_none().relative().items_center().text_size(11).text_color(t.dim).border_b(1).border_color(t.border)
      .children(GRAPH_COLUMNS.map((column, index) => {
        const cell = div().absolute().left(left).top(0).w(column.width).h_full().flex_none().items_center().px(8)
          .border_r(index < GRAPH_COLUMNS.length - 1 ? 1 : 0).border_color(t.border)
          .child(index === 0 ? h_flex().gap(4).items_center().child(svg(uiIcon("branch.svg")).size(12)).child(column.name) : column.name);
        left += column.width;
        return cell;
      }));
  }

  /** @param {import("./graph.js").GraphCommit} row @param {Record<string, string>} t */
  graphDescription(row, t) {
    const font = settings().font_family || "JetBrains Mono";
    let el = h_flex().size_full().min_w(0).gap(6).items_center().whitespace_nowrap();
    const shownRefs = row.refs.filter((ref) => ref.name !== "HEAD" || row.refs.length === 1).slice(0, 2);
    for (const ref of shownRefs) {
      const color = ref.kind === "tag" ? t.ansi3 : ref.kind === "remote" ? t.ansi1 : t.ansi2;
      const text = ref.kind === "head" ? "HEAD" : ref.name;
      el = el.child(div().id("git-graph-ref-" + row.sha + "-" + ref.name).flex_none().px(4).py(1).rounded(0).bg(color + "26").border_1().border_color(color + "66").text_size(9.5).font_family(font).text_color(color).child(fitText(text, 28)));
    }
    return el.child(div().min_w(0).truncate().font_family(font).text_size(10.5).text_color(t.foreground).child(row.subject || "(no subject)"));
  }

  /** @param {Record<string, string>} t @returns {import("gpui-kit").Element | null} */
  graphSelection(t) {
    if (!this.sha) return null;
    const row = this.graphRows.find((candidate) => candidate.kind === "commit" && candidate.sha === this.sha);
    if (!row || row.kind !== "commit") return null;
    const parents = row.parents.map((parent) => parent.slice(0, 7)).join(", ");
    const title = h_flex().gap(8).px(10).pt(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(t.foreground).child(row.subject || "(no subject)"))
      .child(this.backRow(t));
    const meta = h_flex().gap(12).px(10).py(5).text_size(10).text_color(t.dim)
      .child(div().flex_none().child("Commit " + row.short))
      .child(div().min_w(0).truncate().child(parents ? "Parents " + parents : "No parents"))
      .child(div().min_w(0).truncate().child(row.author))
      .child(div().flex_none().child(formatCommitDate(row.date)));
    return v_flex().flex_none().border_t(1).border_color(t.border).child(title).child(meta);
  }

  /** @param {Record<string, string>} t @param {import("gpui-kit").Context} cx @returns {import("gpui-kit").Element} */
  graphBody(t, cx) {
    const empty = this.graphError || (this.graphLoading ? "Loading graph..." : "No commits yet");
    const width = GRAPH_COLUMNS.reduce((sum, column) => sum + column.width, 0);
    const layout = layoutCommitGraph(this.graphRows, this.sha);
    const content = this.graphRows.length ? this.graphList(t, layout) : div().h(60).p(12).text_size(12).text_color(t.dim).child(empty);
    const table = v_flex().w(width).h(Math.max(layout.height + 28, 88)).flex_none().child(this.graphColumns(t)).child(content);
    const scroller = div().id("git-graph-scroll").size_full().min_h(0).relative().overflow_scroll().child(table)
      .child(Scrollbar.vertical("git-graph-scroll").absolute().inset_0())
      .child(Scrollbar.horizontal("git-graph-scroll").absolute().inset_0());
    const more = this.graphHasMore || this.graphLoadingMore ? [this.graphMoreButton(t, cx)] : [];
    const footText = this.graphError ? String(this.graphError) : this.graphCommitCount + (this.graphHasMore ? "+" : "") + " commits loaded";
    const foot = div().flex_none().px(12).py(6).text_size(11).text_color(t.dim).border_t(1).border_color(t.border).child(footText);
    const selection = this.graphSelection(t);
    const body = v_flex().size_full().min_h(0).child(scroller).child(v_flex().flex_none().min_h(0).children(more));
    return (selection ? body.child(selection) : body).child(foot);
  }

  /** @param {Record<string, string>} t @param {import("gpui-kit").Context} cx @returns {import("gpui-kit").Element} */
  graphMoreButton(t, cx) {
    const label = this.graphLoadingMore ? "Loading more commits..." : "Load 100 more commits";
    let button = h_flex().id("git-graph-more").h(30).flex_none().mx(8).mt(6).px(10).items_center().justify_center().rounded(0).border_1().border_color(t.border).text_size(11);
    button = this.graphLoadingMore ? button.text_color(t.dim) : button.text_color(t.foreground).bg(t.raised).cursor_pointer().hover((style) => style.bg(t.hover)).on_click((_e, cx) => this.loadMoreGraph(cx));
    return button.child(label);
  }

  historyDetailBody(t) {
    const fileRows = this.cfiles.length ? this.cfiles.map((f) => this.commitFileRow(f, t)) : [div().p(8).text_color(t.dim).child("No files in this commit")];
    const list = v_flex().id("git-commit-files").absolute().inset_0().overflow_y_scroll().p(6).children(fileRows);
    const listScroll = Scrollbar.vertical("git-commit-files").absolute().inset_0();
    const listBox = div().size_full().min_h(0).relative().justify_start().border_b(1).border_color(t.border).child(list).child(listScroll);
    const info = v_flex().id("git-commit-info-scroll").size_full().min_h(0).overflow_y_scrollbar().child(this.infoBox(t));
    const infoScroll = Scrollbar.vertical("git-commit-info-scroll").absolute().inset_0();
    const details = v_flex().id("git-commit-details").size_full().min_h(0).border_b(1).border_color(t.border)
      .child(this.backRow(t)).child(div().flex_1().min_h(0).relative().child(info).child(infoScroll));
    const foot = div().id("git-commit-footer").flex_none().px(12).py(6).text_size(11).text_color(t.dim).border_t(1).border_color(t.border).child("Read-only - click a file for its diff, drag either divider to resize");
    const fileHeight = Math.min(188, Math.max(60, fileRows.length * 28 + 12));
    const fileSplitId = "git-commit-files-split-" + (this.sha ?? "loading") + "-" + this.cfiles.length;
    const split = this.historySplit(fileSplitId, details, listBox, this.commitFileDiffBox(t), fileHeight);
    const content = v_flex().id("git-commit-content").flex_1().min_h(0).overflow_hidden().child(split);
    return v_flex().size_full().min_h(0).child(content).child(foot);
  }

  historyBody(t, cx) {
    if (this.sha) return this.historyDetailBody(t);
    return this.historyListBody(t, cx);
  }

  render(cx) {
    if (gitKey() !== this.context) this.refresh(cx);
    const t = theme();
    let add = 0, del = 0;
    for (const f of this.files) { add += f.add; del += f.del; }
    let stats;
    if (this.tab === "changes") {
      const badge = div().px(5).py(1).rounded(0).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(this.files.length + " files");
      const plus = div().text_size(11).text_color(t.ansi2).child("+" + add);
      const minus = div().text_size(11).text_color(t.ansi1).child("-" + del);
      stats = h_flex().gap(8).items_center().child(badge).child(plus).child(minus);
    } else {
      stats = div().text_size(11).text_color(t.dim).child(this.commits.length + (this.hasMoreHistory ? "+" : "") + " commits");
    }
    const header = h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border).child(div().font_semibold().child("Git")).when(!this.hideTabs, (el) => el.child(this.tabButton("changes", "Changes")).when(GRAPH_ENABLED, (el) => el.child(this.tabButton("graph", "Graph"))).child(this.tabButton("history", "History")) ).child(div().flex_1()).child(stats);
    const body = this.tab === "history" ? this.historyBody(t, cx) : this.tab === "graph" && GRAPH_ENABLED ? this.graphBody(t, cx) : this.changesBody(t);
    return v_flex().id("exp-git").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13).child(header).child(body);
  }
}
