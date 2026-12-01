# bmods

A suite of Herdr views that replaces the stock sidebar and panels with a denser,
quieter set: spaces with agent-count badges and coloured group folders, an agents
list whose rows lead with their status, a compact spaces switcher, and a git
history of dated commit cards. One mod folder exposes every view through
`props.view`, so a layout picks them by name and nothing else changes.

## What you see

The mod draws blocks the layout places. Each block is one view, chosen by
`content.props.view`. All of them use `theme()` colours, so they follow light
and dark themes without a palette of their own.

**Spaces** (`view: "spaces"`) — the sidebar list. A header row reads `Spaces` at
11.5px in `t.dim`, with a folder-plus and a plus control on the right at 14px.
Below it, groups of spaces:

- A group header is 26px: a folder glyph at 14px tinted with the group's colour,
  the group name at 11px in `t.medium`, then — only while the group is folded —
  a count at 10px in `t.dim`, then a chevron at 11px. A folded group whose
  members include a blocked or done agent also shows a status dot before the count.
- A space row is 30px (28px for a worktree). A 18px square avatar carries the
  first letter of the name in white at 10.5px bold, filled with the space's
  assigned colour. Worktree rows show a branch glyph at 13px instead, indented 22px.
  The name follows at 12.5px, then a git tail on the right at 11px in `t.dim`:
  the repo and branch joined by `·` when they differ from the name, with `↑n` in
  `t.ansi2` and `↓n` in `t.ansi1` at 9.5px.
- A space with agent sessions wears a badge on the avatar's top-right corner:
  a rounded pill 12px tall, at least 12px wide, showing the count at 8.5px semibold
  in `t.chrome`. Its fill is the most urgent session's colour — `t.blocked`,
  `t.done` or `t.working` — or `t.dim` when every session is idle.
- Below the sidebar's rail width the list collapses to 32px cells: a folder glyph
  per group and a numbered cell per space with a status glyph.

**Agents** (`view: "agents"`) — the agent list. A header reads `Agents` at 11.5px
with a sort control on the right. Rows are 30px and read left to right: the status
indicator, the program icon at 16px, the title at 12.5px, then the space and branch
right-aligned at 10.5px in `t.dim`, then the elapsed time at 10.5px. Rows sit under
11px section headers — `Pinned`, `Needs you`, `Done`, `Working`, `Idle` — each
followed by its count.

**Spaces switcher** (`view: "spaces-switcher"`) — a compact popup, 260×380. Group
rows are 28px: folder glyph, name at 12.5px, then a colour dot only when someone
picked a colour, the member count at 11px, and a chevron. Open groups list their
members indented 22px; spaces in no group follow at 8px indent. Space rows are 28px
with an 18px avatar and the name at 12.5px, and no count.

**Explorer** (`view: "explorer"`) — a 42px tab strip of `Files`, `Changes` and
`History` at 12px, then the chosen view. History draws commit cards.

A commit card is padded 10px horizontally, 8px top and 9px bottom, with 6px gaps.
Line one is the author at 10.5px in `t.muted`, then `committed <age>` in `t.dim`,
then the 7-character hash at 10px in the terminal font, and a `copy` control that
reads `copied` for a moment after a click. The subject follows at 12.5px in
`t.foreground`, then the commit body at 11.5px in `t.dim` with 16px line height,
cut at 400 characters. Above each day's cards sits a heading: a history glyph at
11px and `Commits on Dec 1, 2026` at 11px in `t.dim`, with 12px above and 5px below.

**Status** (`view: "status"`) — a bar reading the machine, the branch, and
`n agents` with `· n needs you` in `t.blocked` when any agent is blocked, plus
Explorer and Changes toggles on the right.

**Tabs** (`view: "tabs"`) — tabs as 29px cells at 12.8px, with a panel strip at
26px for the explorer.

Other views in the suite: `space-group` (move-to-group popup and member browse),
`menu` (context menus for spaces, groups, tabs and panes), `git` (a standalone
read-only git panel), `color-picker` (space and group colours), `main-menu`, and
`sidebar-footer` (Settings and Add machine rows at 28px).

## How it behaves

**Agent statuses.** The sessions badge and the agents list both read `agents()`.
A space's badge counts its sessions and takes the most urgent status in this order:
`blocked`, then `done`, then `working`, then `idle`. An idle agent whose address
appears in `shared("agents.unread")` counts as `done`. In the agents list the
status indicator is a 12px spinning glyph for `working`, a red `Needs you` pill
for `blocked`, a hollow 7px ring for `idle`, and a 7px filled dot for `done`.

**Clicks.** A space row selects that space; a right-click opens its context menu;
dragging reorders it and the drop line shows where it lands. Dragging onto a group
header files the space there. Clicking a group header folds or unfolds it, and a
double-click opens the rename dialog. The avatar opens the colour picker. In the
agents list a click focuses the pane, hovering reveals a pin control, and clicking
the program icon folds that agent's sub-agents. In the switcher a group row folds
and a space row selects and closes the popup. A commit card opens that commit;
`copy` writes the hash and never opens the commit.

**Keys.** Escape closes the switcher, the context menus and the group dialogs.

**Refresh.** Git state is read with two `exec` pairs per place, six places at a
time, with a 60-second fallback while the window is in front. Local repos are
watched with `watchFolder` so a commit updates the tail. Nothing is polled faster
than 250ms.

## Built from

- The repository root is the mod folder: `main.js`, `mod.json`, `features/`,
  `shared/` and `assets/` sit at the top, and the whole tree is copied to
  `mods/bmods/` under the Herdr home. Every asset path is written as
  `mods/bmods/assets/...`, so the folder must keep that name.
- `main.js` is only a dispatcher. It maps `props.view` to a feature class and
  re-instantiates when the view changes. The names it must keep are
  `spaces`, `tabs`, `explorer`, `status`, `space-group`, `menu`,
  `spaces-switcher`, `agents`, `git`, `color-picker`, `main-menu`, `settings`
  and `sidebar-footer`. An overlay without an explicit view opens `settings`;
  a normal copy defaults to `spaces`.
- `features/spaces/` — `SpacesView.js` (the list, drag and reorder, machine
  headers), `SpaceGroupView.js` (move-to-group and browse), `groups.js`
  (`shared("space.groups")` storage, `groupColor`, `groupDot`), `model.js`
  (place/where), `presentation.js` (`sessionCount`, `sessionTone`, `glyph`, `tone`).
- `features/agents/AgentsView.js` — the agents list, ported from Herdr's shipped
  `agents` mod with the row order changed. Uses `agents()`, `terminals()`,
  `panes()`, `focused()`, `spaces()`, `setAgentOrder`, `run("pane.focus")`,
  `run("terminal.pin")` and `run("terminal.peek")`.
- `features/menus/` — `MenuView.js` (context menus) and `SwitcherView.js` plus
  `switcher.js` (the compact switcher; `switcherRows` and `ungroupedSpaces` are pure).
- `features/git/` — `GitView.js` (changes, history cards, diffs), `history-cards.js`
  (`parseHistoryLine`, `groupByDate`, `relativeAge`), `graph.js` and
  `graph-feature.js` (the commit graph, off by default).
- `features/explorer/` — `ExplorerView.js` and `FileTreeView.js`.
- `features/settings/`, `features/colors/`, `features/status/`, `features/tabs/`,
  `features/main-menu/` — the remaining views.
- `shared/` — `colors.js` (`PALETTE`, `readColorMap`, `resolveColor`, hex helpers),
  `layout.js` (`findLayoutNode`), `workspace.js` (`workspaceLocation`),
  `radius.js` (`resolveRadius`).
- `assets/icons.js` — `uiIcon`, `zedIcon`, `fileIcon`, `programIcon`, all paths under
  `mods/bmods/assets/icons`. `vsicons.js` is a lookup table mapping file names and
  folders to icon file names.
- Radii come from the layout, not the mod. `resolveRadius(layout())` walks the tree
  for the first `pane.radius` (or a node's own `radius`), then scales cards to 0.8×,
  rows to 0.7× and chips to 0.4×, falling back to 10 when the layout names none.
  A layout with `"radius": 0` draws every surface square.
- Commands called: `space.select`, `space.new`, `space.move`, `space.rename`,
  `space.close`, `tab.new`, `tab.close`, `tab.rename`, `pane.split`, `pane.zoom`,
  `pane.close`, `pane.focus`, `terminal.pin`, `terminal.peek`, `terminal.park`,
  `terminal.right_click`, `layout.resize`, `layout.show`, `mod.open`, `app.help`,
  `app.theme`, `app.settings`.
- Programs run: `git` (read-only: `log`, `show`, `diff`, `status`, `rev-parse`,
  `rev-list`, `symbolic-ref`), `sh` for listing a folder on Linux and macOS,
  `powershell` for the same on Windows, and `hc machine ls` / `hc machine add` /
  `hc machine rm` / `hc machine login` for machines.
- Art: `assets/icons/` holds `ui/` (this mod's own), `zed/` (from zed-industries),
  `base-icons/` (program marks), `vsicons/` (Material Icon Theme) and `settings/`,
  with licences in `assets/icons/licenses/`.
- No network access. No writes outside the user's own Herdr folder.

## Watch out

- **Herdr has no global radius.** It is a per-node layout property only, so a mod
  cannot ask for it. `resolveRadius()` reads `layout()` instead — and a tab block
  keeps its pane frame under `content`, so `node.content.pane.radius` must be
  checked as well as `node.pane.radius`, or every surface silently falls back to 10.
- **No `Intl` in this runtime.** `new Intl.DateTimeFormat(...)` throws
  `Intl is not defined` and the whole view fails to render. Format dates by hand.
- **A commit body spans lines.** Reading `git log` with `%b` separated by newlines
  yields one record per line and phantom empty commits. End each record with
  `%x00` and split on NUL.
- **`zedIcon` is easy to forget.** `uiIcon` and `zedIcon` both come from
  `assets/icons.js`; importing one alone breaks any view that uses the other.
- The agents view is a port of Herdr's shipped `agents` mod. Herdr replaces that
  mod on start, so keep this copy inside this mod's folder and point the layout's
  agents block at `{ "mod": "bmods", "props": { "view": "agents" } }`.
- Group counts show only while a group is folded; an open group shows none.
- A group dot appears only when someone picked a colour. A group storing a legacy
  auto-assigned token renders no dot rather than a guessed colour.
- Git reads run six at a time (`AT_ONCE = 6`) because a core allows 16 execs; more
  spaces than that wait for the fallback.
- Space order is written back with `space.move` after the list resolves, so a
  conflicting sync can make it retry about a second later.
- The commit graph (`features/git/graph.js`) is complete but disabled:
  `GRAPH_ENABLED` in `graph-feature.js` is `false`, so no Graph tab appears.
- Worktree rows nest under their checkout and carry the badge beside the branch
  glyph, not on an avatar.

## Done when

- `node --check main.js` passes.
- `node --test tests/*.test.mjs` passes.
- `herdr-app check <mod folder>` reports `check passed`.
- `herdr-app status` shows an empty `errors` list after the layout loads.
- With the layout pointing `spaces` at this view, the sidebar lists the spaces;
  a space running an agent shows a count on its avatar in that agent's status colour.
- Folding a group shows its member count and hides its rows; unfolding hides the count.
- With `"radius": 0` on the layout's pane frame, selected rows and commit cards are
  square; with `"radius": 10` they are rounded.
- The agents list shows the status indicator before the program icon, and the space
  name right-aligned on the same row.
- The History tab shows commit cards under `Commits on <date>` headings, each with
  its author, subject, body, hash and a working `copy`.
