// Parsing and grouping for the History cards: one commit per card, grouped under
// the day it landed, with a relative age beside the author.

/**
 * @typedef {object} HistoryCommit
 * @property {string} sha
 * @property {string} short
 * @property {string} author
 * @property {string} date
 * @property {string} subject
 * @property {string} body
 */

const SEP = "\u001f";

/**
 * One `git log` line: sha, author, date, subject, then the body.
 * @param {string} line
 * @returns {HistoryCommit | null}
 */
export function parseHistoryLine(line) {
  if (!line) return null;
  const parts = line.split(SEP);
  const sha = parts[0];
  if (!sha) return null;
  return {
    sha,
    short: sha.slice(0, 7),
    author: parts[1] || "",
    date: parts[2] || "",
    subject: parts[3] || "",
    body: parts.slice(4).join("\n"),
  };
}

/**
 * Commits under their day, in the order they arrive.
 * @param {Array<{ date?: string }>} commits
 * @returns {Array<{ date: string, commits: Array<{ date?: string }> }>}
 */
export function groupByDate(commits) {
  /** @type {Array<{ date: string, commits: Array<{ date?: string }> }>} */
  const groups = [];
  for (const commit of commits ?? []) {
    const date = String(commit?.date ?? "");
    const last = groups[groups.length - 1];
    if (last && last.date === date) last.commits.push(commit);
    else groups.push({ date, commits: [commit] });
  }
  return groups;
}

const UNITS = [
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["week", 7 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

/**
 * How long ago, in one unit: "just now", "5 minutes ago", "2 months ago".
 * @param {number} ms
 * @returns {string}
 */
export function relativeAge(ms) {
  const elapsed = Math.max(0, Number(ms) || 0);
  if (elapsed < 60000) return "just now";
  for (const [name, size] of UNITS) {
    if (elapsed >= size) {
      const count = Math.floor(elapsed / size);
      return `${count} ${name}${count === 1 ? "" : "s"} ago`;
    }
  }
  return "just now";
}
