// Search aliases keep the compact sidebar useful without changing page code.
const KEYWORDS = {
  look: "layout theme appearance color font size zoom terminal interface",
  keyboard: "option alt key shortcuts mac",
  machines: "computer ssh remote core connection login",
  alerts: "sound notification agent blocked done",
  updates: "app core release restart version check",
  privacy: "telemetry usage data report anonymous",
};

export function filterSections(sections, query) {
  const q = query.trim().toLowerCase();
  if (!q) return sections;
  return sections.filter((section) => (section.title + " " + (KEYWORDS[section.id] ?? "")).toLowerCase().includes(q));
}
