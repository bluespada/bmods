// Location and ordering helpers for the Spaces feature.
export function spacePlace(space, panes) {
  const tabs = new Set((space.tabs ?? []).map((tab) => tab.id));
  return panes.find((pane) => tabs.has(pane.tab) && pane.cwd)?.cwd || space.folder;
}

export function spaceWhere(space, panes) {
  return JSON.stringify([space.machine ?? null, spacePlace(space, panes)]);
}

export function pathBase(path) {
  return path.replace(/\/+$/, "").split("/").pop();
}
