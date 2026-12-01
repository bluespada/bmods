import assert from "node:assert/strict";
import test from "node:test";
import { sessionCount, sessionTone } from "../features/spaces/presentation.js";

test("should_count_no_sessions_for_a_missing_list", () => {
  assert.equal(sessionCount(null), 0);
  assert.equal(sessionCount(undefined), 0);
});

test("should_count_no_sessions_for_an_empty_list", () => {
  assert.equal(sessionCount([]), 0);
});

test("should_count_each_agent_session_in_a_space", () => {
  assert.equal(sessionCount([{ status: "idle" }, { status: "working" }]), 2);
});

test("should_report_idle_when_a_space_has_no_agents", () => {
  assert.equal(sessionTone([], {}), "idle");
  assert.equal(sessionTone(null, {}), "idle");
});

test("should_let_a_blocked_agent_outrank_every_other_status", () => {
  const sessions = [{ status: "idle" }, { status: "working" }, { status: "blocked" }, { status: "done" }];
  assert.equal(sessionTone(sessions, {}), "blocked");
});

test("should_let_a_done_agent_outrank_a_working_one", () => {
  assert.equal(sessionTone([{ status: "working" }, { status: "done" }], {}), "done");
});

test("should_let_a_working_agent_outrank_an_idle_one", () => {
  assert.equal(sessionTone([{ status: "idle" }, { status: "working" }], {}), "working");
});

test("should_report_idle_when_every_agent_is_idle", () => {
  assert.equal(sessionTone([{ status: "idle" }, { status: "idle" }], {}), "idle");
});

test("should_count_an_unread_idle_agent_as_done", () => {
  const sessions = [{ address: "t1", status: "idle" }];
  assert.equal(sessionTone(sessions, { t1: true }), "done");
});

test("should_keep_a_read_idle_agent_idle", () => {
  const sessions = [{ address: "t1", status: "idle" }];
  assert.equal(sessionTone(sessions, { t1: false }), "idle");
});

test("should_let_a_blocked_agent_outrank_an_unread_idle_one", () => {
  const sessions = [{ address: "t1", status: "idle" }, { address: "t2", status: "blocked" }];
  assert.equal(sessionTone(sessions, { t1: true }), "blocked");
});

test("should_ignore_agents_without_a_status", () => {
  assert.equal(sessionTone([{ status: undefined }], {}), "idle");
});
