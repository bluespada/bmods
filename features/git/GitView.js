import { View, div, image } from "gpui-kit";
import { iconForFile } from "../../vsicons.js";
import { v_flex, h_flex, Scrollbar, v_virtual_list, v_resizable, resizable_panel } from "gpui-base";
import { exec, readTextFile, watchFolder, theme, settings } from "herdr";
import { fileIcon } from "../../assets/icons.js";
import { workspaceLocation } from "../../shared/workspace.js";
// Read-only git panel: uncommitted changes plus commit history. No staging, no commits.

const gitLocation = workspaceLocation;
const gitKey = () => JSON.stringify(gitLocation());
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const countLines = (text) => text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;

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
    this.commits = []; this.sha = null; this.crows = []; this.cdiffWidth = 300; this.cinfo = null; this.cfiles = []; this.openCommitFile = null; this.frows = []; this.fdiffWidth = 300;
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
      this.watched = null; this.closed = false; this.limited = false; this.hpage = 0; this.hasMoreHistory = false; this.loadingMore = false;
    }
    if (!cwd) return;
    this.refreshHistory(cx);
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (gitKey() !== context) return;
        if (top.code !== 0) { this.root = null; this.files = []; this.setLines([]); this.open = null; this.error = "Not a git repository"; return; }
        const root = top.stdout.trim();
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
        this.root = root; this.on = on; this.hasHead = head.code === 0; this.files = files; this.limited = entries.length > 1000; this.error = null;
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
        const log = await exec("git", [...READ, "log", "--pretty=format:%H%x00%an%x00%ad%x00%s", "--date=short", "-n", "101", "--skip=" + (page * 100)], { cwd: root, on });
        if (gitKey() !== context || this.hpage !== page - 1) return;
        if (log.code !== 0) throw new Error(log.stderr);
        const out = [];
        for (const line of log.stdout.split("\n")) {
          if (!line) continue;
          const parts = line.split("\0");
          if (!parts[0]) continue;
          out.push({ sha: parts[0], short: parts[0].slice(0, 7), author: parts[1] || "", date: parts[2] || "", msg: parts.slice(3).join("\0") });
        }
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
        const log = await exec("git", [...READ, "log", "--pretty=format:%H%x00%an%x00%ad%x00%s", "--date=short", "-n", "101", "--skip=" + (page * 100)], { cwd: root, on });
        if (gitKey() !== context) return;
        if (log.code !== 0) throw new Error(log.stderr);
        const out = [];
        const rawLines = log.stdout.split("\n");
        for (const line of rawLines) {
          if (!line) continue;
          const parts = line.split("\0");
          const sha = parts[0];
          if (!sha) continue;
          out.push({ sha, short: sha.slice(0, 7), author: parts[1] || "", date: parts[2] || "", msg: parts.slice(3).join("\0") });
        }
        this.hasMoreHistory = out.length > 100;
        this.commits = out.slice(0, 100);
        this.herror = null;
        if (this.sha && !this.commits.some((c) => c.sha === this.sha)) {
          this.sha = null; this.crows = []; this.cinfo = null; this.cfiles = []; this.openCommitFile = null; this.frows = [];
        }
      } catch (e) { if (gitKey() === context) this.herror = String(e); }
      finally { this.hloading = false; cx.notify(); }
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
    const el = div().id("git-tab-" + id).h(26).px(10).flex().items_center().rounded(6).text_size(12);
    const styled = on ? el.bg(t.selected).text_color(t.foreground) : el.bg(t.chrome).text_color(t.muted);
    return styled.hover((s) => s.bg(t.hover)).cursor_pointer().on_click((_e, cx) => { this.tab = id; cx.notify(); }).child(label);
  }

  fileRow(f, t) {
    const parts = f.path.split("/");
    const name = parts.pop();
    const dir = parts.length ? parts.join("/") + "/" : "";
    let row = h_flex().id("gitchange-" + f.path).h(28).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer();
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
    let row = h_flex().id("gitcommit-back").h(28).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer();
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
    let row = h_flex().id("gitcfile-" + f.path).h(28).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer();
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

  commitRow(c, t) {
    const font = settings().font_family || "JetBrains Mono";
    let row = h_flex().id("gitcommit-" + c.sha).h(30).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer();
    if (this.sha === c.sha) row = row.bg(t.selected);
    row = row.hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.openCommit(c.sha, cx));
    row = row.child(div().text_size(11).font_family(font).text_color(t.dim).child(c.short));
    row = row.child(div().flex_1().min_w(0).truncate().child(c.msg));
    row = row.child(div().text_size(11).text_color(t.dim).child(c.author));
    row = row.child(div().text_size(11).text_color(t.dim).child(c.date));
    return row;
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

  splitRows(id, top, bottom) {
    const upper = resizable_panel().size_range(60).child(top);
    const lower = resizable_panel().size_range(80).child(bottom);
    return v_resizable(id).size_full().min_h(0).child(upper).child(lower);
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
    const listRows = this.commits.length ? this.commits.map((c) => this.commitRow(c, t)) : [div().p(8).text_size(12).text_color(t.dim).child(empty)];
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
    let btn = h_flex().id("git-history-more").h(32).flex_none().mx(6).my(4).px(10).gap(8).items_center().justify_center().rounded(8).border_1().border_color(t.border).text_size(12);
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

  historyDetailBody(t) {
    const fileRows = this.cfiles.length ? this.cfiles.map((f) => this.commitFileRow(f, t)) : [div().p(8).text_color(t.dim).child("No files in this commit")];
    const list = v_flex().id("git-commit-files").absolute().inset_0().overflow_y_scroll().p(6).children(fileRows);
    const listScroll = Scrollbar.vertical("git-commit-files").absolute().inset_0();
    const listBox = div().size_full().min_h(0).relative().border_b(1).border_color(t.border).child(list).child(listScroll);
    const head = v_flex().flex_none().border_b(1).border_color(t.border).child(this.backRow(t)).child(this.infoBox(t));
    const foot = div().flex_none().px(12).py(6).text_size(11).text_color(t.dim).border_t(1).border_color(t.border).child("Read-only - click a file for its diff, drag the divider to resize");
    const bodySplit = this.splitRows("git-commit-split", listBox, this.commitFileDiffBox(t));
    return v_flex().size_full().min_h(0).child(head).child(bodySplit).child(foot);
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
      const badge = div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(this.files.length + " files");
      const plus = div().text_size(11).text_color(t.ansi2).child("+" + add);
      const minus = div().text_size(11).text_color(t.ansi1).child("-" + del);
      stats = h_flex().gap(8).items_center().child(badge).child(plus).child(minus);
    } else {
      stats = div().text_size(11).text_color(t.dim).child(this.commits.length + (this.hasMoreHistory ? "+" : "") + " commits");
    }
    const header = h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border).child(div().font_semibold().child("Git")).when(!this.hideTabs, (el) => el.child(this.tabButton("changes", "Changes")).child(this.tabButton("history", "History")) ).child(div().flex_1()).child(stats);
    const body = this.tab === "history" ? this.historyBody(t, cx) : this.changesBody(t);
    return v_flex().id("exp-git").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13).child(header).child(body);
  }
}
