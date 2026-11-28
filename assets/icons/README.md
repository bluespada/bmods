# bmods icon packs

All SVG assets used by bmods are kept here. Add a new pack as a sibling folder and route it through `assets/icons.js` rather than scattering asset paths through views.

| Pack | Purpose | Count |
| --- | --- | ---: |
| `base-icons/` | Base collection of program and desktop-app icons: Herdr's 124 shipped SVGs plus WezTerm and Alacritty | 126 |
| `vsicons/` | File-type and folder icons from VS Code Material Icon Theme | 874 |
| `ui/` | bmods interface artwork: explorer, history, chevrons, folder states, menus, status glyphs, and Windows controls | 29 |
| `zed/` | Zed-derived Explorer tab icons: file tree, diff, and clock | 3 |

## Usage

`assets/icons.js` exposes `programIcon()`, `fileIcon()`, `uiIcon()`, and `zedIcon()`.

- `programIcon(program)` keeps a program-specific `program.icon` when present; otherwise it resolves a known program key against `base-icons/`, with a safe generic `program.svg` fallback.
- `fileIcon(name)` resolves a Material Icon Theme filename.
- `uiIcon(name)` resolves bmods' own UI artwork.
- `zedIcon(name)` resolves the theme-aware Zed-derived Explorer tab artwork.

Herdr paths are relative to the app home, for example `mods/bmods/assets/icons/base-icons/codex.svg`.

## Sources and licenses

See `licenses/SOURCES.md` for exact repository paths, commits, and notices.

- Base icons combine Simple Icons (CC0), Lucide/Feather (ISC/MIT), LobeHub (MIT), project marks, and the additions below.
- WezTerm: MIT.
- Alacritty: MIT or Apache-2.0.
- VS Code Material Icon Theme: MIT.
- Zed interface icons: Lucide ISC / Feather MIT; theme-aware color adaptation only.

Copyright licenses do not grant trademark rights.
