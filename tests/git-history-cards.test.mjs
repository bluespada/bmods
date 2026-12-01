import assert from "node:assert/strict";
import test from "node:test";
import { groupByDate, parseHistoryLine, relativeAge } from "../features/git/history-cards.js";

const SHA = "c77d3b9f1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f";

test("should_read_a_history_line_into_its_fields", () => {
  const line = [SHA, "Ada", "2026-12-01", "feat: pin the tree", "body text"].join("\u001f");
  const commit = parseHistoryLine(line);
  assert.equal(commit.sha, SHA);
  assert.equal(commit.short, "c77d3b9");
  assert.equal(commit.author, "Ada");
  assert.equal(commit.date, "2026-12-01");
  assert.equal(commit.subject, "feat: pin the tree");
  assert.equal(commit.body, "body text");
});

test("should_treat_everything_after_the_subject_as_the_body", () => {
  const line = [SHA, "Ada", "2026-12-01", "subject", "line one", "line two"].join("\u001f");
  assert.equal(parseHistoryLine(line).body, "line one\nline two");
});

test("should_leave_the_body_empty_when_the_commit_has_none", () => {
  const line = [SHA, "Ada", "2026-12-01", "subject"].join("\u001f");
  assert.equal(parseHistoryLine(line).body, "");
});

test("should_ignore_a_blank_line", () => {
  assert.equal(parseHistoryLine(""), null);
});

test("should_ignore_a_line_without_a_sha", () => {
  assert.equal(parseHistoryLine(["", "Ada", "2026-12-01", "subject"].join("\u001f")), null);
});

test("should_group_commits_under_their_date", () => {
  const commits = [
    { sha: "a", date: "2026-12-01" },
    { sha: "b", date: "2026-12-01" },
    { sha: "c", date: "2026-11-30" },
  ];
  const groups = groupByDate(commits);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].date, "2026-12-01");
  assert.deepEqual(groups[0].commits.map((c) => c.sha), ["a", "b"]);
  assert.equal(groups[1].date, "2026-11-30");
});

test("should_return_no_groups_for_no_commits", () => {
  assert.deepEqual(groupByDate([]), []);
});

test("should_keep_the_order_commits_arrive_in", () => {
  const commits = [{ sha: "c", date: "2026-11-30" }, { sha: "a", date: "2026-12-01" }];
  assert.deepEqual(groupByDate(commits).map((g) => g.date), ["2026-11-30", "2026-12-01"]);
});

test("should_say_just_now_under_a_minute", () => {
  assert.equal(relativeAge(30 * 1000), "just now");
});

test("should_count_minutes_and_hours", () => {
  assert.equal(relativeAge(5 * 60 * 1000), "5 minutes ago");
  assert.equal(relativeAge(5 * 60 * 60 * 1000), "5 hours ago");
});

test("should_count_days_weeks_and_months", () => {
  assert.equal(relativeAge(3 * 24 * 60 * 60 * 1000), "3 days ago");
  assert.equal(relativeAge(10 * 24 * 60 * 60 * 1000), "1 week ago");
  assert.equal(relativeAge(70 * 24 * 60 * 60 * 1000), "2 months ago");
});

test("should_use_one_unit_for_a_single", () => {
  assert.equal(relativeAge(60 * 1000), "1 minute ago");
  assert.equal(relativeAge(2 * 60 * 60 * 1000), "2 hours ago");
});
