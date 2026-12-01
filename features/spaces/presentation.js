// Presentation-only helpers for the Spaces feature.
export const GROUP_MARK = {
  ansi6: "#22a99a",
  ansi3: "#e3814f",
  ansi4: "#5b8def",
  ansi5: "#8b7cf6",
  ansi2: "#3fae6a",
  ansi1: "#d9649a",
};

export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(theme, status) {
  return theme[status] ?? theme.unknown;
}

/**
 * How many agent sessions a space holds.
 * @param {Array<{ status?: string }> | null | undefined} sessions
 * @returns {number}
 */
export function sessionCount(sessions) {
  return Array.isArray(sessions) ? sessions.length : 0;
}

/**
 * The most urgent status among a space's sessions. An idle agent the person
 * has not read yet counts as done, as the agents list marks it.
 * @param {Array<{ address?: string, status?: string }> | null | undefined} sessions
 * @param {Record<string, boolean> | null | undefined} unread
 * @returns {"blocked" | "done" | "working" | "idle"}
 */
export function sessionTone(sessions, unread) {
  if (!Array.isArray(sessions) || !sessions.length) return "idle";
  const seen = new Set();
  for (const session of sessions) {
    const status = session?.status;
    if (status !== "blocked" && status !== "done" && status !== "working" && status !== "idle") continue;
    const counted = status === "idle" && unread && session?.address && unread[session.address] ? "done" : status;
    seen.add(counted);
  }
  if (seen.has("blocked")) return "blocked";
  if (seen.has("done")) return "done";
  if (seen.has("working")) return "working";
  return "idle";
}
