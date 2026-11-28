# Icon sources

Assets are copied from shallow-cloned source repositories; no icon download endpoints are used at runtime.

## Base icons

- Herdr's shipped `icons/*.svg`, copied from the local Herdr installation. The installation records its sources in `licenses/LICENSES.md`: Simple Icons (CC0), Lucide/Feather (ISC/MIT), LobeHub (MIT), and project-specific marks.
- `wezterm.svg`: `assets/icon/wezterm-icon.svg` from [wezterm/wezterm](https://github.com/wezterm/wezterm), commit `1026152aa1e6ed6f98e6dc73eda2a98a5c0ef575`. Copied unchanged. MIT; see `WEZTERM-MIT.txt`.
- `alacritty.svg`: `extra/logo/alacritty-simple.svg` from [alacritty/alacritty](https://github.com/alacritty/alacritty), commit `791efff6d74c66bee390c259e322626ca93aadb6`. Copied unchanged. MIT or Apache-2.0; see `ALACRITTY-MIT.txt` and `ALACRITTY-APACHE.txt`.

## File and folder icons

- `vsicons/`: the SVG set from [material-extensions/vscode-material-icon-theme](https://github.com/material-extensions/vscode-material-icon-theme), commit `3bf5135d7cb7c41ffcd1c60c5f6afdb6c6e6cc41`. `vsicons.js` maps extensions, filenames, and folder names to these assets. MIT; see `MATERIAL-ICON-THEME-MIT.txt`.

## Interface icons

- `ui/` contains bmods artwork moved from the original explorer and tabs mods. It includes Lucide-derived explorer icons and existing Windows control glyphs. Lucide's ISC notice and MIT-licensed Feather-derived notice are in `LICENSE-Lucide.txt`.
- `zed/`: `file_tree.svg`, `diff.svg`, and `clock.svg` from [zed-industries/zed](https://github.com/zed-industries/zed) `assets/icons/`, commit `11e4141daab052916566e2f617f128b15b5b7d1c`. Renamed to `files.svg`, `changes.svg`, and `history.svg`; geometry is unchanged. Fixed black/gray paint was replaced with `currentColor` in the bmods copies so they follow the active theme. Zed records these icons under the Lucide ISC license; see `zed/LUCIDE-LICENSE.txt`.

All product names, logos, and trademarks remain the property of their respective owners. Repository licenses do not grant trademark rights.
