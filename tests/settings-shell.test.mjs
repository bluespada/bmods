import assert from "node:assert/strict";
import test from "node:test";
import { filterSections } from "../features/settings/shell.js";

const sections = [
  { id: "look", title: "Look" },
  { id: "keyboard", title: "Keyboard" },
  { id: "machines", title: "Machines" },
  { id: "alerts", title: "Alerts" },
  { id: "updates", title: "Updates" },
  { id: "privacy", title: "Privacy" },
];

test("should_keep_all_sections_for_an_empty_search", () => {
  assert.deepEqual(filterSections(sections, ""), sections);
  assert.deepEqual(filterSections(sections, "   "), sections);
});

test("should_match_section_titles_case_insensitively", () => {
  assert.deepEqual(filterSections(sections, "LOOK"), [sections[0]]);
});

test("should_find_machines_by_ssh_keyword", () => {
  assert.deepEqual(filterSections(sections, "ssh"), [sections[2]]);
});

test("should_find_look_by_font_keyword", () => {
  assert.deepEqual(filterSections(sections, "font"), [sections[0]]);
});

test("should_find_keyboard_by_option_keyword", () => {
  assert.deepEqual(filterSections(sections, "option"), [sections[1]]);
});

test("should_find_alerts_by_sound_keyword", () => {
  assert.deepEqual(filterSections(sections, "sound"), [sections[3]]);
});

test("should_find_updates_by_restart_keyword", () => {
  assert.deepEqual(filterSections(sections, "restart"), [sections[4]]);
});

test("should_find_privacy_by_telemetry_keyword", () => {
  assert.deepEqual(filterSections(sections, "telemetry"), [sections[5]]);
});

test("should_return_no_sections_for_an_unmatched_search", () => {
  assert.deepEqual(filterSections(sections, "not-a-setting"), []);
});
