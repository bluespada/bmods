// Workspace location shared by file browsing, Git, and context menus.
import { focused, panes, spaces } from "herdr";

export function workspaceLocation() {
  const space = spaces().find((s) => s.active);
  const focus = focused();
  const pane = focus?.pane ? panes().find((p) => p.pane === focus.pane) : null;
  const on = focus?.pane === null
    ? (focus?.terminal?.includes("/") ? focus.terminal.split("/")[0] : null)
    : space?.machine ?? null;
  return {
    cwd: pane?.cwd || focus?.cwd || space?.folder,
    on,
    space: space?.id,
  };
}
