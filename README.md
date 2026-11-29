# bmods

A feature-based suite of Herdr views. `main.js` is only a dispatcher: layouts and overlays select a view with `props.view`, and the feature owns the implementation.

## Structure

```text
features/
├── spaces/       Spaces, groups, worktrees, machines, and the group picker
├── tabs/         Tab strip and per-space side-panel memory
├── explorer/     Combined Files / Changes / History view and file tree
├── git/          Read-only Git changes, history, diff, and disabled Graph code
├── status/       Status bar and panel toggles
├── main-menu/    Reserved section and sidebar footer
├── settings/     Searchable settings dialog
└── menus/        Space, group, tab, and terminal context menus

shared/
├── layout.js     Layout-tree lookup
└── workspace.js  Focused pane / terminal location

assets/
├── icons.js      Icon-pack access and safe program-icon fallback
└── icons/        base-icons, vsicons, ui, licenses, and provenance
```

Each feature exposes an `index.js` entry point. Keep feature state and feature-specific helpers inside that feature. Move a helper into `shared/` only after at least two features need the same behavior.

## Stable view names

The dispatcher keeps the existing public names: `spaces`, `tabs`, `explorer`, `status`, `space-group`, and `menu`. It also exposes `git` as a standalone read-only Git panel, `color-picker` for space and group colors, the reserved `main-menu` section, and `sidebar-footer`. Opening `bmods` as an overlay without an explicit view selects `settings`; normal copies still default to `spaces`.

`Ctrl+,` and the sidebar **Settings** row open the same centered settings dialog. The implementation stays in `features/settings/`; no separate settings mod or dedicated settings pane is required.

The **Graph** view is currently disabled and hidden from Explorer and the standalone Git header. Its implementation remains in `features/git/`; set `GRAPH_ENABLED` in `features/git/graph-feature.js` to `true` to re-enable it.

Space avatars open their color picker when clicked; groups expose **Color…** in their right-click menu. Group folders default to the theme's muted text gray, and **Reset** restores that default. Space colors keep their automatic assignment until changed or reset.

## Checks

```sh
node --check mods/bmods/main.js
node --test mods/bmods/tests/*.test.mjs
herdr-app check ~/.config/herdr-app/mods/bmods
herdr-app status
```
