import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { exec, readTextFile, watchFolder, theme, settings, window } from "herdr";
import { iconForFile, iconForFolder } from "../../vsicons.js";
import { fileIcon, uiIcon } from "../../assets/icons.js";
import { workspaceLocation } from "../../shared/workspace.js";
// A lazy file browser for the focused pane's folder, with bounded read-only previews.

const fileLocation = workspaceLocation;
const fileKey = () => JSON.stringify(fileLocation());
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;
// Same reads as the Git panel: nothing under .git is written, so the folder watch
// does not see our own look and start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ROW_H = 22;
const INDENT = 14;

// Git decides what a rule means, including nested .gitignore files, negations,
// global excludes, and tracked files whose names still match an ignore rule.
async function ignoredPaths(cwd, on) {
  if (!cwd) return null;
  try {
    const top = await exec("git", [...READ, "rev-parse", "--show-toplevel"], { cwd, on });
    if (top.code !== 0 || !top.stdout.trim()) return null;
    const root = top.stdout.trim();
    const list = async (args) => {
      const r = await exec("git", [...READ, "ls-files", ...args], { cwd: root, on });
      return r.code === 0 ? r.stdout.split("\0").filter(Boolean) : [];
    };
    // Tracked ignored files still follow the rules. --directory collapses
    // a wholly ignored folder, so opening it is never necessary to hide it.
    const [tracked, untracked] = await Promise.all([
      list(["-z", "-ci", "--exclude-standard", "--full-name"]),
      list(["-z", "-oi", "--exclude-standard", "--directory", "--full-name"]),
    ]);
    return new Set([...tracked, ...untracked]);
  } catch { return null; }
}

function filterIgnored(entries, path, ignored) {
  if (!ignored?.size) return entries;
  const segments = path ? path.split("/") : [];
  for (let i = 1; i <= segments.length; i++) {
    if (ignored.has(segments.slice(0, i).join("/") + "/")) return [];
  }
  const prefix = path ? path + "/" : "";
  return entries.filter((entry) => {
    const relative = prefix + entry.name;
    return !ignored.has(relative) && !(entry.dir && ignored.has(relative + "/"));
  });
}

// Today shows the time it was written, this year the day, older the year: what
// the row has room for, and what tells days apart while working.
function stamp(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  const month = MONTHS[d.getMonth()];
  if (d.getFullYear() !== now.getFullYear()) return month + " " + d.getFullYear();
  return month + " " + String(d.getDate()).padStart(2, "0");
}

// Modification times for one folder, in one stat call. GNU and BSD spell both the
// format and the output differently; when neither answers, rows show no date.
async function statTimes(path, on) {
  const script = '[ -e "$1" ] || exit 0; if stat -c "%Y" -- "$1" >/dev/null 2>&1; then stat -c "%Y%n" -- "$1"/* "$1"/.[!.]* "$1"/..?* 2>/dev/null; else stat -f "%m%N" -- "$1"/* "$1"/.[!.]* "$1"/..?* 2>/dev/null; fi';
  try {
    const r = await exec("sh", ["-c", script, "times", path], { on });
    const out = {};
    // "%Y%n" prints the seconds and the path, the path's own newline ending each line.
    for (const line of (r.stdout || "").split("\n")) {
      const match = /^(\d+)(.+)$/.exec(line);
      if (!match) continue;
      out[match[2].split("/").pop()] = Number(match[1]) * 1000;
    }
    return out;
  } catch { return {}; }
}

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export class FileTree extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set();
    this.changed = {}; // absolute path -> { status, fresh, add, del }
    this.agg = {}; // folder path -> changed descendants by status
    this.refresh(cx);
    cx.timer.every(10000, cx => this.refresh(cx));
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    const context = this.context;
    cx.spawn(async cx => {
      try { while (this.context === context) { await watchFolder(root); if (this.current(context)) this.refresh(cx); } }
      catch { if (this.context === context) this.watched = null; }
    });
  }

  current(context) {
    return this.context === context && fileKey() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const listed = await directory(path ? `${root}/${path}` : root, on);
    const entries = filterIgnored(listed, path, context.ignored);
    // Times rarely change; ask again only when the folder's own entries did.
    const previous = this.entries.get(path);
    const same = previous && previous.length === entries.length && previous.every((e, i) => e.name === entries[i].name && e.dir === entries[i].dir);
    if (same) entries.forEach((entry, i) => { entry.mtime = previous[i].mtime; });
    else {
      const times = await statTimes(path ? `${root}/${path}` : root, on);
      for (const entry of entries) entry.mtime = times[entry.name];
    }
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = fileLocation(), next = fileKey();
    if (next !== this.context?.key) {
      if (this.context) this.saved.set(this.context.key, { folders: this.folders, file: this.file });
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, ignored: null }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.changed = {}; this.agg = {}; this.show(null); this.watched = null; this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    if (!cwd || this.loading) return;
    const context = this.context;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        context.ignored = await ignoredPaths(cwd, on);
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        const changed = {};
        if (top?.code === 0) {
          // Writes nothing under .git (index lock, fsmonitor cookie): the folder watch would refresh again.
          const status = await exec("git", [...READ, "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd, on }).catch(() => null);
          if (status?.code === 0) {
            const list = status.stdout.split("\0").filter(Boolean).slice(0, TOTAL);
            for (const entry of list) {
              const xy = entry.slice(0, 2), fresh = xy === "??";
              const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
              const statusKey = conflict ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
              changed[`${top.stdout.trim()}/${entry.slice(3)}`] = { status: statusKey, fresh, add: 0, del: 0 };
            }
            // Line totals for tracked edits: one read, only when something changed.
            if (list.length) {
              const head = await exec("git", ["rev-parse", "--verify", "HEAD"], { cwd, on }).catch(() => null);
              if (head?.code === 0) {
                const numstat = await exec("git", [...READ, "diff", "HEAD", "--numstat", "-z", "--no-renames"], { cwd, on }).catch(() => null);
                if (numstat?.code === 0) for (const chunk of numstat.stdout.split("\0")) {
                  const parts = chunk.split("\t");
                  if (parts.length < 3) continue;
                  const info = changed[`${top.stdout.trim()}/${parts.slice(2).join("\t")}`];
                  if (!info) continue;
                  info.add = Number(parts[0]) || 0;
                  info.del = Number(parts[1]) || 0;
                }
              }
            }
          }
        }
        // The branch line above the tree: what it is on and how far from its remote.
        let branch = null;
        if (top?.code === 0) {
          const [name, upstream] = await Promise.all([
            exec("git", [...READ, "symbolic-ref", "-q", "--short", "HEAD"], { cwd, on }).catch(() => null),
            exec("git", [...READ, "rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }).catch(() => null),
          ]);
          const [ahead, behind] = upstream?.code === 0 ? upstream.stdout.trim().split(/\s+/).map(Number) : [0, 0];
          const tracking = await exec("git", [...READ, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], { cwd, on }).catch(() => null);
          branch = {
            name: name?.code === 0 ? name.stdout.trim() : "(detached)",
            ahead: ahead || 0,
            behind: behind || 0,
            upstream: tracking?.code === 0 ? tracking.stdout.trim() : null,
          };
        }
        if (!this.current(context)) return;
        this.changed = changed;
        this.agg = this.rollup(changed, cwd);
        this.branch = branch;
        this.error = null; this.watch(cwd, cx);
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally { if (this.context === context) this.loading = false; cx.notify(); }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(`${root}/${path}`, { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          font_family: settings().font_family, font_size: 12,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  vsFolder(name, open) {
    if (open) return fileIcon("folder-open.svg");
    const mapped = iconForFolder(name);
    if (mapped && mapped !== "folder.svg") return fileIcon(mapped);
    return fileIcon("folder.svg");
  }

  // The strip above the tree: branch, distance from upstream, and what the
  // working tree holds, as a proportion bar plus a legend.
  summary(t) {
    const files = Object.values(this.changed);
    if (!files.length && !this.branch) return null;
    let add = 0, del = 0, fresh = 0, modified = 0, removed = 0, conflicted = 0;
    for (const info of files) {
      add += info.add; del += info.del;
      if (info.status === "A") fresh++;
      else if (info.status === "D") removed++;
      else if (info.status === "U") conflicted++;
      else modified++;
    }
    const b = this.branch;
    const bits = [];
    if (b) {
      bits.push(h_flex().flex_1().min_w(0).gap(5).items_center().text_size(11.5)
        .child(svg(uiIcon("branch.svg")).size(11).flex_none().text_color(t.ansi3))
        .child(div().min_w(0).truncate().text_color(t.foreground).child(b.name))
        .when(b.ahead > 0, el => el.child(div().flex_none().text_color(t.ansi4).child("\u2191" + b.ahead)))
        .when(b.behind > 0, el => el.child(div().flex_none().text_color(t.ansi1).child("\u2193" + b.behind))));
    } else bits.push(div().flex_1());
    if (add > 0) bits.push(div().flex_none().text_size(11).text_color(t.ansi2).child("+" + add));
    if (del > 0) bits.push(div().flex_none().text_size(11).text_color(t.ansi1).child("-" + del));
    const row1 = h_flex().px(9).pt(6).gap(8).items_center().children(bits);
    // Each kind takes its share of the bar; a sliver still shows.
    const segment = (n, color) => n > 0 ? div().h(3).flex_shrink_0().flex_grow(n).flex_basis(0).rounded(2).bg(color) : div();
    const bar = h_flex().px(9).pt(5).gap(0).h(4).children([
      segment(modified, t.ansi3), segment(fresh, t.ansi2), segment(removed, t.ansi1), segment(conflicted, t.blocked),
      div().flex_grow(0).flex_none().min_w(0),
    ]);
    const legend = (n, color, label) => n > 0
      ? h_flex().flex_none().gap(4).items_center().text_size(10)
        .child(div().size(7).rounded(2).bg(color))
        .child(div().text_color(t.muted).child(n + " " + label))
      : null;
    const row3 = h_flex().px(9).pt(5).pb(6).gap(9).items_center().children([
      legend(modified, t.ansi3, "modified"),
      legend(fresh, t.ansi2, "new"),
      legend(removed, t.ansi1, "deleted"),
      legend(conflicted, t.blocked, "conflicted"),
      div().flex_1(),
      b?.upstream ? div().min_w(0).truncate().text_size(10).text_color(t.dim).child(b.upstream) : div(),
    ].filter(Boolean));
    return v_flex().flex_none().border_b(1).border_color(t.border).pb(7).child(row1).child(bar).child(row3);
  }

  // Changed files counted under each folder that contains them.
  rollup(changed, root) {
    const agg = {};
    for (const [abs, info] of Object.entries(changed)) {
      if (!abs.startsWith(root + "/")) continue;
      const segments = abs.slice(root.length + 1).split("/");
      const key = info.fresh ? "?" : info.status;
      for (let i = 1; i < segments.length; i++) {
        const folder = segments.slice(0, i).join("/");
        const counts = agg[folder] ??= {};
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }
    return agg;
  }

  // A file's right edge: its line changes and letter, or when it was last written
  // (and "?" while git does not track it yet).
  fileMeta(path, entry, t) {
    const info = this.changed[`${this.root}/${path}`];
    const when = stamp(entry.mtime);
    if (!info) return when ? [div().child(when)] : [];
    if (info.fresh) return [...(when ? [div().child(when)] : []), div().text_color(t.ansi3).child("?")];
    const out = [];
    if (info.add > 0) out.push(div().text_color(t.ansi2).child("+" + info.add));
    if (info.del > 0) out.push(div().text_color(t.ansi1).child("-" + info.del));
    const color = info.status === "A" ? t.ansi2 : info.status === "D" || info.status === "U" ? t.ansi1 : t.ansi3;
    out.push(div().text_color(color).child(info.status));
    return out;
  }

  // A folder's right edge: how many changed files are under it, by status.
  folderMeta(path, t) {
    const counts = this.agg[path];
    if (!counts) return [];
    const out = [];
    for (const [key, color, text] of [["?", t.ansi3, "?"], ["M", t.ansi3, "M"], ["A", t.ansi2, "A"], ["D", t.ansi1, "D"], ["U", t.ansi1, "U"]]) {
      const n = counts[key];
      if (!n) continue;
      out.push(h_flex().flex_none().items_center()
        .child(div().text_color(color).child(text))
        .child(div().text_color(t.dim).child(key === "?" ? String(n) : ":" + n)));
    }
    return out;
  }

  row(entry, path, depth, t) {
    const open = this.folders.has(path);
    const selected = this.file === path;
    const meta = entry.dir ? this.folderMeta(path, t) : this.fileMeta(path, entry, t);
    // A folder with changed files under it stands out, the way an editor marks
    // a dirty buffer: the row is tinted, the counts say how much.
    const dirty = entry.dir && Boolean(this.agg[path]);
    return h_flex().id(`file-${path}`).h(ROW_H).flex_none().pl(6 + depth * INDENT).pr(8).gap(6).items_center().rounded(6)
      .cursor_pointer()
      .when(selected, el => el.bg(t.selected))
      .when(!selected && dirty, el => el.bg(t.raised))
      .when(!selected, el => el.hover(s => s.bg(t.hover)))
      .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))
      .child(entry.dir ? svg(uiIcon(`chevron-${open ? "down" : "right"}.svg`)).size(10).flex_none().text_color(t.dim) : div().w(10).flex_none())
      .child(image(entry.dir ? this.vsFolder(entry.name, open) : fileIcon(iconForFile(entry.name))).w(14).h(14).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(12).child(entry.name))
      .when(meta.length > 0, el => el.child(h_flex().flex_none().gap(7).items_center().text_size(10.5).text_color(t.dim).children(meta)));
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      out.push(this.row(entry, path, depth, t));
      if (entry.dir && this.folders.has(path)) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (fileKey() !== this.context?.key) this.refresh(cx);
    const t = theme();
    const summary = this.summary(t);
    return v_flex().id("exp-files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!this.file && Boolean(summary), el => el.child(summary))
      .when(Boolean(this.file), el => el.child(h_flex().h(26).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border)
        .child(div().id("files-back").w(14).cursor_pointer().text_size(12).text_color(t.muted).on_click((_e, cx) => { this.show(null); cx.notify(); }).child("←"))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(this.file ?? ""))))
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(4).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(11.5).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(10.5).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.code ? Editor.new(this.code).flex_1().min_h(0) : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
