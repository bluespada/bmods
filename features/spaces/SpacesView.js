// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, agents, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout } from "herdr";
import { uiIcon } from "../../assets/icons.js";
import { findLayoutNode } from "../../shared/layout.js";
import { getGroups, setGroups, groupOf, groupColor, groupLabel, GROUP_MARK } from "./groups.js";
import { PALETTE, readColorMap, resolveColor } from "../../shared/colors.js";
import { spacePlace as place, spaceWhere as where, pathBase as base } from "./model.js";
import { glyph, tone, sessionCount, sessionTone } from "./presentation.js";

const find = findLayoutNode;

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
// Manual space groups: shared("space.groups") = [{ id, name, spaces: [space ids], collapsed }].
// A space keeps Herdr's real order; its group only decides which header it renders under.
// Spaces in no group render under their machine header as before.
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.overGroup = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    // shared.json can be written from outside (or by another mod): re-render when groups change.
    const gkey = JSON.stringify(shared("space.groups") ?? null);
    if (gkey !== this._gkey) { this._gkey = gkey; this.sanitizeGroups(); cx.notify(); return; }
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
    this.claimPendingGroup(cx);
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repo.endsWith("/.git") ? base(repo.slice(0, -5)) : base(repo).replace(/\.git$/, "");
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  // The compact switcher: one line per group, folded or open, then loose spaces.
  switcher() {
    openOverlay({ mod: "bmods", kind: "popup", width: 260, height: 380, props: { view: "spaces-switcher" } });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "bmods", kind: "popup", width: 200, height: 260, props: { view: "menu", tab: "space", target: { id: w.id } } });
  }

  color(w) {
    openOverlay({ mod: "bmods", kind: "dialog", width: 340, props: { view: "color-picker", kind: "space", id: w.id, title: w.name + " color" } });
  }

  newSpaceInGroup(groupId, cx) {
    const before = new Set(spaces().map((w) => w.id));
    this.pendingGroup = { group: groupId, before, until: Date.now() + 8000 };
    const g = getGroups().find((x) => x.id === groupId);
    const machine = g ? (spaces().find((w) => w.id === (g.spaces ?? [])[0])?.machine ?? spaces().find((w) => w.active)?.machine ?? null) : null;
    run("space.new", { machine: machine ?? "" });
    cx.notify();
  }

  claimPendingGroup(cx) {
    if (!this.pendingGroup) return;
    const now = spaces();
    const fresh = now.filter((w) => !this.pendingGroup.before.has(w.id));
    if (!fresh.length) {
      if (Date.now() > this.pendingGroup.until) this.pendingGroup = null;
      return;
    }
    const gid = this.pendingGroup.group;
    const groups = getGroups().map((g) => ({ ...g, spaces: (g.spaces ?? []).filter((s) => !fresh.some((w) => w.id === s)) }));
    const g = groups.find((x) => x.id === gid);
    if (g) g.spaces = [...(g.spaces ?? []), ...fresh.map((w) => w.id)];
    setGroups(groups);
    this.pendingGroup = null;
    cx.notify();
  }

  newGroup(cx) {
    const groups = getGroups();
    const names = new Set(groups.map((g) => g.name));
    let n = groups.length + 1;
    while (names.has(`Group ${n}`)) n++;
    const rid = Math.floor(Math.random() * 1296).toString(36).padStart(2, "0");
    const g = { id: `g${Date.now().toString(36)}${rid}`, name: `Group ${n}`, spaces: [], collapsed: false, color: null };
    setGroups([...groups, g]);
    cx.notify();
  }

  // Write missed cleanups (dead space ids, same-named empty dupes) back to
  // shared.json. Called from the 250ms tick, never from render, so the
  // render path stays pure and cannot loop on its own writes.
  sanitizeGroups() {
    const groups = getGroups();
    const merged = this.normalizeGroups(groups);
    const same = merged.length === groups.length && merged.every((g, i) =>
      g.id === groups[i].id && g.color === groups[i].color && g.collapsed === groups[i].collapsed &&
      (g.spaces ?? []).length === (groups[i].spaces ?? []).length &&
      (g.spaces ?? []).every((s, j) => s === groups[i].spaces[j]));
    if (!same) setGroups(merged);
  }

  readGroups() { return this.normalizeGroups(getGroups()); }

  normalizeGroups(groups) {
    const byName = new Map();
    for (const g of groups) {
      const cur = byName.get(g.name);
      if (!cur) {
        const legacy = typeof g.color === "string" && Object.hasOwn(GROUP_MARK, g.color);
        byName.set(g.name, { ...g, color: legacy ? null : g.color, spaces: [...(g.spaces ?? [])] });
        continue;
      }
      const aEmpty = !(cur.spaces ?? []).length, bEmpty = !(g.spaces ?? []).length;
      if (aEmpty && bEmpty) { cur.collapsed = cur.collapsed && g.collapsed; continue; }
      // Same-named groups that have members: give a unique name, never merge.
      let n = g.name, i = 2;
      while (byName.has(n)) { n = `${g.name} ${i++}`; }
      const legacy = typeof g.color === "string" && Object.hasOwn(GROUP_MARK, g.color);
      byName.set(n, { ...g, name: n, color: legacy ? null : g.color, spaces: [...(g.spaces ?? [])] });
    }
    const live = new Set(spaces().map((w) => w.id));
    for (const g of byName.values()) {
      const kept = (g.spaces ?? []).filter((id) => live.has(id));
      if (kept.length !== (g.spaces ?? []).length) { g.spaces = kept; }
    }
    return [...byName.values()];
  }

  removeGroup(id) {
    setGroups(getGroups().filter((g) => g.id !== id));
  }

  toggleGroup(id, cx) {
    if (Date.now() - (this._droppedAt ?? 0) < 500) return; // a drop just landed here; don't toggle
    setGroups(getGroups().map((g) => g.id === id ? { ...g, collapsed: !g.collapsed } : g));
    cx.notify();
  }

  groupMenu(id, cx) {
    // Group popup menu (like the menu mod): rename / collapse / ungroup all / delete
    openOverlay({ mod: "bmods", kind: "popup", width: 200, height: 200, props: { view: "menu", tab: "group", target: { id } } });
  }

  moveToGroup(spaceId, groupId, cx) {
    const groups = getGroups().map((g) => ({ ...g, spaces: (g.spaces ?? []).filter((s) => s !== spaceId) }));
    if (groupId) {
      const g = groups.find((x) => x.id === groupId);
      if (g) g.spaces = [...(g.spaces ?? []), spaceId];
    }
    setGroups(groups);
    cx.notify();
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // The rows, under a header per machine once one isn't this computer.
  // Spaces in a manual group render under a group header instead of their machine header.
  grouped(t, collapsed) {
    const rows = this.ordered();
    const draw = (r) => (collapsed ? this.compact(r, t) : this.row(r, t));
    const groups = this.readGroups();
    const groupedIds = new Set(groups.flatMap((g) => g.spaces ?? []));
    const attention = (g) => (g.collapsed ? ["blocked", "done"].find((s) => rows.some((r) => (g.spaces ?? []).includes(r.w.id) && r.w.status === s)) ?? null : null);
    const groupHead = (g, gi) => h_flex().id(`group-${g.id}`).h(26).flex_none().pl(collapsed ? 0 : 8).pr(collapsed ? 0 : 4).gap(7).items_center().rounded(0).text_size(11).text_color(t.muted)
      .when(collapsed, (el) => el.mt(4).h(26).w(RAIL_CELL).justify_center().items_center().rounded(0).tooltip(`${g.name} (${(g.spaces ?? []).length})`).child(svg(uiIcon("folder.svg")).size(15).flex_none().text_color(groupColor(g, t))))
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .when(this.pressed && this.overGroup === g.id, (el) => el.bg(t.selected))
      .on_mouse_move((_e, cx) => {
        if (this.pressed && this.overGroup !== g.id) { this.overGroup = g.id; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        if (this.pressed && this.overGroup === g.id) {
          this.moveToGroup(this.pressed, g.id, cx);
          this.pressed = null; this.over = null; this.overGroup = null;
          this._droppedAt = Date.now();
        }
        cx.notify();
      })
      .on_click((e, cx) => {
        if (Date.now() - (this._droppedAt ?? 0) < 500) return;
        if (collapsed) { openOverlay({ mod: "bmods", kind: "popup", width: 300, height: 320, props: { view: "space-group", browse: g.id } }); return; }
        if (e.click_count === 2) { openOverlay({ mod: "bmods", kind: "dialog", width: 360, props: { view: "space-group", rename: g.id } }); return; }
        this.toggleGroup(g.id, cx);
      })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.groupMenu(g.id, cx); })
      .when(!collapsed, (el) => el.child(svg(uiIcon("folder.svg")).size(14).flex_none().text_color(groupColor(g, t))))
      .when(!collapsed, (el) => el
        .child(div().flex_1().min_w(0).truncate().font_medium().child(g.name))
        .when(Boolean(attention(g)), (el) => el.child(div().flex_none().text_color(tone(t, attention(g))).child(glyph(attention(g)))))
        .when(Boolean(g.collapsed) && (g.spaces ?? []).length > 0, (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(String((g.spaces ?? []).length))))
        .child(div().px(4).rounded(0).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("New space in this group")
          .on_click((_e, cx) => { cx.stop_propagation(); this.newSpaceInGroup(g.id, cx); }).child("+"))
        .child(div().px(4).rounded(0).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.ansi1))
          .tooltip("Ungroup all (spaces stay)")
          .on_click((_e, cx) => { cx.stop_propagation(); this.removeGroup(g.id); cx.notify(); }).child("×")))
      .when(!collapsed, (el) => el.child(svg(uiIcon(`chevron-${g.collapsed ? "right" : "down"}.svg`)).size(11).flex_none()));
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    const groupBlock = (g, gi) => {
      const mine = rows.filter((r) => (g.spaces ?? []).includes(r.w.id));
      if (collapsed) return [railCell(groupHead(g, gi))];
      const indented = (r) => v_flex().pl(16).pr(4).children([draw(r)]);
      const emptyHint = (!g.collapsed && !mine.length) ? [v_flex().pl(16).pr(4).child(
        h_flex().h(26).flex_none().px(8).items_center().rounded(0).text_size(11.5).text_color(t.dim)
          .child("Drop a space here"))] : [];
      const items = [groupHead(g, gi), ...(g.collapsed ? [] : mine.length ? mine.map(indented) : emptyHint)];
      const first = g.collapsed ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + first;
      before += items.length;
      return items;
    };
    if (!remote.length) {
      if (loading(null) && !rows.length && !groups.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active);
      const plain = rows.filter((r) => !groupedIds.has(r.w.id)).map(draw);
      return [...groups.flatMap(groupBlock), ...plain];
    }
    const machineNames = [null, ...remote];
    const machineBlocks = machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m && !groupedIds.has(r.w.id));
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(uiIcon(`${m ? "server" : "monitor"}.svg`)).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(0).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(0).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { openOverlay({ mod: "bmods", kind: "dialog", width: 940, height: 650, props: { view: "settings", section: "machines" } }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(0).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(0).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(uiIcon(`chevron-${folded ? "right" : "down"}.svg`)).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(0)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(0).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(0).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg(uiIcon("plus.svg")).size(10))))
        .when(!collapsed, el => el.child(svg(uiIcon("plus.svg")).size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(0)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
    return [...groups.flatMap(groupBlock), ...machineBlocks];
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const same = (a) => a.toLowerCase() === name.toLowerCase();
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_size(9.5).font_medium().text_color(t.ansi2).opacity(0.9).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_size(9.5).font_medium().text_color(t.ansi1).opacity(0.9).child(`\u2193${g.behind}`)));
  }

  // How many agent sessions a space has, on its avatar's corner: a solid dot in the
  // color of the most urgent session, quiet while they are all idle. A hairline in
  // the row's own color separates it from the avatar without a heavy ring.
  sessionBadge(n, status, selected, t, inline = false) {
    const loud = status === "blocked" || status === "done" || status === "working";
    const badge = h_flex().h(12).min_w(12).px(n > 9 ? 3 : 0).rounded_full()
      .bg(loud ? tone(t, status) : t.dim)
      .items_center().justify_center()
      .text_size(8.5).font_semibold().text_color(t.chrome)
      .child(String(n));
    return div().when(!inline, (el) => el.absolute().top(-5).right(-6)).when(inline, (el) => el.ml(-5))
      .flex_none().child(badge);
  }

  row({ w, i, g, tree }, t, groups) {
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = readColorMap(shared("space.colors"));
    const fill = resolveColor(colors[w.id], t, resolveColor("ansi6", t));
    const myGroup = groups ? groupOf(groups, w.id) : null;
    const mine = agents().filter((a) => a.space === w.id);
    const sessions = sessionCount(mine);
    const urgent = sessionTone(mine, shared("agents.unread"));
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(0)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          this.overGroup = null;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (this.overGroup && from !== null) {
          this.moveToGroup(from, this.overGroup, cx);
          this.overGroup = null;
          return;
        }
        this.overGroup = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg(uiIcon("branch.svg")).size(13).flex_none().text_color(t.dim)))
          .when(Boolean(tree) && sessions > 0, el => el.child(this.sessionBadge(sessions, urgent, on, t, true)))
          .when(!tree, el => el.child(div().relative().size(18).flex_none()
            .child(h_flex().id("space-avatar-" + w.id).size_full().rounded(0).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").cursor_pointer().tooltip("Change space color").on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.color(w); }).child([...w.name][0]?.toUpperCase() ?? "?"))
            .when(sessions > 0, el => el.child(this.sessionBadge(sessions, urgent, on, t)))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_size(12.5).text_color(t.foreground).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
      );
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(0)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const palette = PALETTE;
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const colors = readColorMap(shared("space.colors"));
    const kept = Object.fromEntries(Object.entries(colors).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(colors).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).text_size(13)
      .child(h_flex().h(31).pl(16).pr(10).items_center().gap(4).text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child(div().id("spaces-switcher-open").flex_1().cursor_pointer().hover(x => x.text_color(t.foreground)).tooltip("Open the spaces switcher").on_click((_e, cx) => { cx.stop_propagation(); this.switcher(); }).child("Spaces")))
        .when(!collapsed, el => el.child(div().id("group-new").size(26).flex_none().flex().items_center().justify_center().rounded(0).text_color(t.dim).hover(x => x.bg(t.hover).text_color(t.foreground)).tooltip("New group").on_click((_e, cx) => this.newGroup(cx)).child(svg(uiIcon("folder-plus.svg")).size(14))))
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(0).hover(x => x.bg(t.hover).text_color(t.foreground)).on_click(() => run("space.new")).child(svg(uiIcon("plus.svg")).size(14))))
.child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).gap(1).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list));
  }
}
