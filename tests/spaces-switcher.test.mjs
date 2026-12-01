import assert from "node:assert/strict";
import test from "node:test";
import { switcherRows, ungroupedSpaces } from "../features/menus/switcher.js";

test("should_list_no_rows_without_groups_or_spaces", () => {
  assert.deepEqual(switcherRows([], []), []);
});

test("should_put_a_group_row_before_its_members_when_open", () => {
  const groups = [{ id: "g1", name: "Open source", spaces: ["a"], collapsed: false }];
  const all = [{ id: "a", name: "herdr-app" }];
  assert.deepEqual(switcherRows(groups, all).map((r) => [r.kind, r.name]), [["group", "Open source"], ["space", "herdr-app"]]);
});

test("should_keep_a_folded_group_closed", () => {
  const groups = [{ id: "g1", name: "Lab", spaces: ["a"], collapsed: true }];
  const all = [{ id: "a", name: "fieldnotes" }];
  assert.deepEqual(switcherRows(groups, all).map((r) => [r.kind, r.name]), [["group", "Lab"]]);
});

test("should_count_a_group_members_on_its_row", () => {
  const groups = [{ id: "g1", name: "Clients", spaces: ["a", "b"], collapsed: true }];
  const rows = switcherRows(groups, [{ id: "a", name: "atlas-api" }, { id: "b", name: "nimbus" }]);
  assert.equal(rows[0].count, 2);
});

test("should_mark_a_group_row_as_a_group", () => {
  const rows = switcherRows([{ id: "g1", name: "Lab", spaces: [] }], []);
  assert.equal(rows[0].kind, "group");
  assert.equal(rows[0].id, "g1");
});

test("should_list_a_space_in_no_group_after_the_groups", () => {
  const groups = [{ id: "g1", name: "Lab", spaces: ["a"], collapsed: true }];
  const all = [{ id: "a", name: "lab-space" }, { id: "b", name: "fieldnotes" }];
  assert.deepEqual(switcherRows(groups, all).map((r) => r.name), ["Lab", "fieldnotes"]);
});

test("should_mark_a_space_in_no_group_as_a_space", () => {
  const rows = switcherRows([], [{ id: "b", name: "fieldnotes" }]);
  assert.equal(rows[0].kind, "space");
  assert.equal(rows[0].id, "b");
});

test("should_skip_a_group_member_that_no_longer_exists", () => {
  const groups = [{ id: "g1", name: "Lab", spaces: ["gone"], collapsed: false }];
  assert.deepEqual(switcherRows(groups, []).map((r) => r.kind), ["group"]);
});

test("should_keep_the_stored_order_of_groups", () => {
  const groups = [
    { id: "g2", name: "Second", spaces: [], collapsed: true },
    { id: "g1", name: "First", spaces: [], collapsed: true },
  ];
  assert.deepEqual(switcherRows(groups, []).map((r) => r.name), ["Second", "First"]);
});

test("should_return_only_spaces_outside_every_group", () => {
  const groups = [{ id: "g1", name: "Lab", spaces: ["a"] }];
  const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(ungroupedSpaces(all, groups).map((s) => s.id), ["b", "c"]);
});

test("should_tolerate_a_null_group_list", () => {
  assert.deepEqual(ungroupedSpaces([{ id: "a" }], null).map((s) => s.id), ["a"]);
});
