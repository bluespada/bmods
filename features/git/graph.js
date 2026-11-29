/** @typedef {{ sha: string, lane: number, y: number, selected: boolean }} GraphNode */
/** @typedef {{ kind: string, name: string, decoration: string | null }} GraphRef */
/** @typedef {{ graph: string, kind: "edge" }} GraphEdge */
/** @typedef {{ kind: "commit", graph: string, sha: string, short: string, parents: string[], refs: GraphRef[], author: string, date: string, subject: string }} GraphCommit */
/** @typedef {GraphEdge | GraphCommit} GraphRow */
/** @typedef {{ key: string, kind: "commit", graph: string, y: number, height: number, row: GraphCommit }} GraphCommitItem */
/** @typedef {{ key: string, kind: "edge", graph: string, y: number, height: number, row: GraphEdge }} GraphEdgeItem */
/** @typedef {GraphCommitItem | GraphEdgeItem} GraphItem */
/** @typedef {{ width: number, height: number, items: GraphItem[], nodes: GraphNode[], segments: Array<{lane: number, startY: number, endY: number}> }} GraphLayout */

const MAX_GRAPH_COLUMNS = 12;
const CHARACTER_WIDTH = 8;
const COMMIT_HEIGHT = 34;
const EDGE_HEIGHT = 10;
const SHA_PATTERN = /^[0-9a-f]{40,64}$/i;

/** @param {string} name @returns {"remote" | "branch"} */
function refKind(name) {
  return name.startsWith("refs/remotes/") || name.includes(":") ? "remote" : "branch";
}

/** @param {string} name @returns {string} */
function shortRef(name) {
  return name.replace(/^refs\/(?:heads|remotes)\//, "");
}

/** @param {unknown} value @returns {GraphRef[]} */
function decorations(value) {
  if (typeof value !== "string" || !value) return [];
  /** @type {GraphRef[]} */
  const refs = [];
  for (const raw of value.split(",")) {
    const text = raw.trim();
    if (!text || text.includes("~") || text.includes("^")) continue;
    const tag = text.startsWith("tag: ") ? { kind: "tag", name: shortRef(text.slice(5)), decoration: null } : null;
    const head = /^HEAD( -> )?/.exec(text);
    if (head) {
      refs.push({ kind: "head", name: "HEAD", decoration: head[1]?.trim() ?? null });
      const branch = text.slice(head[0].length).trim();
      if (branch) refs.push({ kind: refKind(branch), name: shortRef(branch), decoration: null });
    } else if (tag) refs.push(tag);
    else if (text.startsWith("refs/tags/")) refs.push({ kind: "tag", name: shortRef(text), decoration: null });
    else if (text.startsWith("refs/remotes/")) refs.push({ kind: "remote", name: shortRef(text), decoration: null });
    else if (text.startsWith("refs/heads/")) refs.push({ kind: "branch", name: shortRef(text), decoration: null });
    else if (!text.startsWith("refs/")) refs.push({ kind: refKind(text), name: text, decoration: null });
  }
  return refs;
}

/**
 * Parse Git's preformatted graph without trimming its lane padding. Those
 * trailing spaces are meaningful: they keep branches in stable columns.
 * @param {unknown} output
 * @returns {GraphRow[]}
 */
export function parseCommitGraph(output) {
  if (typeof output !== "string" || !output) return [];
  /** @type {GraphRow[]} */
  const rows = [];
  for (const line of output.replace(/\n$/, "").split("\n")) {
    const marker = line.indexOf("<R>");
    if (marker < 0) {
      if (line.trim() && /^[*|\\/ ._-]+$/.test(line)) rows.push({ kind: "edge", graph: line });
      continue;
    }
    const graph = line.slice(0, marker);
    const fields = line.slice(marker + 3).split("\u001f");
    const sha = fields[0] || "";
    const parents = (fields[1] || "").trim().split(/\s+/).filter(Boolean);
    if (!SHA_PATTERN.test(sha) || parents.some((parent) => !SHA_PATTERN.test(parent)) || !/^[*|\\/ ._-]+$/.test(graph) || !graph.includes("*")) continue;
    rows.push({
      kind: "commit",
      graph,
      sha,
      short: sha.slice(0, 7),
      parents,
      refs: decorations(fields[2]),
      author: fields[3] || "",
      date: fields[4] || "",
      subject: fields.slice(5).join("\u001f"),
    });
  }
  return rows;
}

/**
 * Preserve Git's graph topology and assign compact heights: full commit rows
 * and short connector rows. The view paints each lane character natively.
 * @param {GraphRow[]} rows
 * @param {string | null} [selectedSha]
 * @returns {GraphLayout}
 */
export function layoutCommitGraph(rows, selectedSha = null) {
  if (!rows?.length) return { width: 0, height: 0, items: [], nodes: [], segments: [] };
  const widest = rows.reduce((width, row) => Math.max(width, row.graph.length), 0);
  const columns = Math.min(MAX_GRAPH_COLUMNS, widest);
  /** @type {GraphItem[]} */
  const items = [];
  /** @type {GraphNode[]} */
  const nodes = [];
  let y = 0;
  rows.forEach((row, index) => {
    const height = row.kind === "commit" ? COMMIT_HEIGHT : EDGE_HEIGHT;
    const key = row.kind === "commit" ? row.sha : "edge:" + index;
    if (row.kind === "commit") {
      items.push({ key, kind: "commit", graph: row.graph, y, height, row });
      nodes.push({ sha: row.sha, lane: row.graph.indexOf("*"), y: y + height / 2, selected: row.sha === selectedSha });
    } else items.push({ key, kind: "edge", graph: row.graph, y, height, row });
    y += height;
  });
  const bySha = new Map(nodes.map((node) => [node.sha, node]));
  const commitsBySha = new Map(rows.filter((row) => row.kind === "commit").map((row) => [row.sha, row]));
  /** @type {Array<{lane: number, startY: number, endY: number}>} */
  const segments = [];
  for (const node of nodes) {
    const row = commitsBySha.get(node.sha);
    for (const parent of row.parents) {
      const target = bySha.get(parent);
      if (target && target.lane === node.lane) segments.push({ lane: node.lane, startY: node.y, endY: target.y });
    }
  }
  return { width: columns * CHARACTER_WIDTH + 12, height: y, items, nodes, segments };
}

/**
 * Split straight parent links into spans that stop outside commit markers.
 * This keeps timeline boxes from painting through their own commit dots.
 * @param {GraphLayout} layout
 * @returns {Array<{lane: number, startY: number, endY: number}>}
 */
export function graphLineSpans(layout) {
  /** @type {Array<{lane: number, startY: number, endY: number}>} */
  const spans = [];
  for (const segment of layout.segments) {
    const startY = Math.min(segment.startY, segment.endY) + 4;
    const endY = Math.max(segment.startY, segment.endY) - 4;
    if (endY > startY) spans.push({ lane: segment.lane, startY, endY });
  }
  return spans;
}

/**
 * Limit a page by commits rather than raw graph lines, so a merge's
 * connector rows never become detached from the commit they introduce.
 * @param {GraphRow[]} rows
 * @param {number} limit
 * @returns {GraphRow[]}
 */
export function graphPageRows(rows, limit) {
  if (!Array.isArray(rows) || !rows.length || !Number.isFinite(limit) || limit <= 0) return [];
  /** @type {GraphRow[]} */
  const page = [];
  let commits = 0;
  let index = 0;
  while (index < rows.length) {
    const row = rows[index];
    if (row.kind === "commit") {
      if (commits >= limit) break;
      commits++;
    }
    page.push(row);
    index++;
  }
  return page;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * @param {unknown} value
 * @param {Date} [now]
 * @returns {string}
 */
export function formatCommitDate(value, now = new Date()) {
  if (typeof value !== "string" || !value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const elapsed = now.getTime() - date.getTime();
  if (elapsed < 0) return "now";
  const hours = Math.floor(elapsed / 3600000);
  if (hours < 24) return hours < 1 ? "now" : hours + "h";
  const days = Math.floor(hours / 24);
  if (days < 7) return days + "d";
  if (date.getFullYear() === now.getFullYear()) return MONTHS[date.getMonth()] + " " + date.getDate();
  return MONTHS[date.getMonth()] + " " + date.getDate() + ", " + date.getFullYear();
}
