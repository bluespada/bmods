import assert from "node:assert/strict";
import test from "node:test";
import { findNodeRadius, findPaneRadius, resolveRadius } from "../shared/radius.js";

const tree = (children) => ({ id: "root", type: "row", children });

test("should_read_the_pane_radius_the_layout_draws", () => {
  const layout = tree([{ id: "main", pane: { radius: 10 } }]);
  assert.equal(findPaneRadius(layout), 10);
});

test("should_read_a_pane_frame_kept_under_a_blocks_content", () => {
  const layout = tree([{ id: "main", content: { tab: "active", pane: { radius: 4 } } }]);
  assert.equal(findPaneRadius(layout), 4);
});

test("should_prefer_a_direct_pane_over_one_under_content", () => {
  const layout = tree([{ id: "main", pane: { radius: 9 }, content: { pane: { radius: 2 } } }]);
  assert.equal(findPaneRadius(layout), 9);
});

test("should_read_a_pane_radius_below_the_root", () => {
  const layout = tree([{ id: "work", children: [{ id: "main", pane: { radius: 6 } }] }]);
  assert.equal(findPaneRadius(layout), 6);
});

test("should_take_the_first_pane_radius_it_finds", () => {
  const layout = tree([
    { id: "a", pane: { radius: 4 } },
    { id: "b", pane: { radius: 12 } },
  ]);
  assert.equal(findPaneRadius(layout), 4);
});

test("should_report_no_pane_radius_when_a_pane_has_none", () => {
  assert.equal(findPaneRadius(tree([{ id: "main", pane: { gap: 0 } }])), null);
});

test("should_report_no_pane_radius_without_a_pane", () => {
  assert.equal(findPaneRadius(tree([{ id: "sidebar" }])), null);
  assert.equal(findPaneRadius(null), null);
});

test("should_fall_back_to_a_plain_node_radius", () => {
  const layout = tree([{ id: "panel", radius: 12 }]);
  assert.equal(findPaneRadius(layout), null);
  assert.equal(findNodeRadius(layout), 12);
});

test("should_prefer_the_pane_radius_over_another_nodes", () => {
  const layout = tree([{ id: "panel", radius: 12, pane: { radius: 5 } }]);
  assert.equal(resolveRadius(layout).panel, 5);
});

test("should_scale_a_pane_radius_into_cards_rows_and_chips", () => {
  const radii = resolveRadius(tree([{ id: "main", pane: { radius: 10 } }]));
  assert.equal(radii.panel, 10);
  assert.equal(radii.card, 8);
  assert.equal(radii.row, 7);
  assert.equal(radii.chip, 4);
});

test("should_follow_a_square_pane_layout", () => {
  const radii = resolveRadius(tree([{ id: "main", pane: { radius: 0 } }]));
  assert.equal(radii.panel, 0);
  assert.equal(radii.card, 0);
  assert.equal(radii.chip, 0);
});

test("should_use_the_fallback_when_the_layout_names_no_radius", () => {
  assert.deepEqual(resolveRadius(tree([{ id: "main" }])), resolveRadius(null));
  assert.equal(resolveRadius(null).panel, 10);
});

test("should_take_a_custom_fallback", () => {
  assert.equal(resolveRadius(null, 20).panel, 20);
});
