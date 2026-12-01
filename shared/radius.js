// Corner radii for bmods surfaces, read from the shown layout so a mod follows the
// window it draws in. Herdr has no global radius: each layout node may name one
// (`pane.radius`, else a node's own `radius`), and a layout that names none gets
// the fallback here. Cards, rows and chips scale from the panel's radius.

/** @typedef {{ panel: number, card: number, row: number, chip: number }} Radii */

const FALLBACK = 10;

/** @param {unknown} node @returns {import("gpui-kit").Element | null} */
const asNode = (node) => (node && typeof node === "object" ? /** @type {Record<string, unknown>} */ (node) : null);

/**
 * A positive radius, or null when the value says nothing usable.
 * @param {unknown} value
 * @returns {number | null}
 */
function radiusOf(value) {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : null;
}

/**
 * The first radius a node declares, pane first: what the layout's panes are drawn with.
 * @param {unknown} node
 * @param {(node: Record<string, unknown>) => number | null} read
 * @returns {number | null}
 */
function firstRadius(node, read) {
  const current = asNode(node);
  if (!current) return null;
  const own = read(current);
  if (own !== null) return own;
  const children = Array.isArray(current.children) ? current.children : [];
  for (const child of children) {
    const found = firstRadius(child, read);
    if (found !== null) return found;
  }
  return null;
}

/**
 * The radius the layout draws its panes with.
 * @param {unknown} layout
 * @returns {number | null}
 */
export function findPaneRadius(layout) {
  return firstRadius(layout, (node) => {
    // A tab block keeps its pane frame under content: { tab: "active", pane: {...} }.
    const pane = radiusOf(asNode(node.pane)?.radius);
    if (pane !== null) return pane;
    return radiusOf(asNode(asNode(node.content)?.pane)?.radius);
  });
}

/**
 * The first plain node radius, for a layout that has no pane frame.
 * @param {unknown} layout
 * @returns {number | null}
 */
export function findNodeRadius(layout) {
  return firstRadius(layout, (node) => radiusOf(node.radius));
}

/**
 * The radii a mod should draw with: the pane's from the layout, scaled down for
 * cards, rows and chips, or the whole set from `fallback`.
 * @param {unknown} layout
 * @param {number} [fallback]
 * @returns {Radii}
 */
export function resolveRadius(layout, fallback = FALLBACK) {
  const found = findPaneRadius(layout) ?? findNodeRadius(layout);
  const panel = found === null ? fallback : found;
  const at = (share) => Math.round(panel * share);
  return {
    panel,
    card: at(0.8),
    row: at(0.7),
    chip: at(0.4),
  };
}
