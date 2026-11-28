import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, shared, setShared, nextCommand, layout } from "herdr";
import { uiIcon } from "../../assets/icons.js";
import { findLayoutNode } from "../../shared/layout.js";

const find = findLayoutNode;

function toggleExplorerTab(tab, cx) {
  setShared("explorer.tab", tab);
  if (cx) cx.notify();
  togglePanel("explorer");
}

function togglePanel(id) {
  const root = layout();
  const panel = find(root, "panel");
  const body = find(root, "panel-body");
  if (!panel || panel.hidden) {
    if (id) run("layout.select", { stack: "panel-body", child: id });
    run("layout.show", { id: "panel" });
  } else if (id && body?.active !== id) {
    run("layout.select", { stack: "panel-body", child: id });
  } else {
    run("layout.hide", { id: "panel" });
  }
}

export default class StatusPanels extends View {
  init(_props, cx) {
    const enabled = shared("workspace.panels");
    if (!Array.isArray(shared("workspace.panels"))) setShared("workspace.panels", []);
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "toggle") togglePanel(null);
        else if (c === "explorer") togglePanel("explorer");
        else if (c === "files") toggleExplorerTab("files", cx);
        else if (c === "changes") toggleExplorerTab("changes", cx);
        else if (c === "history") toggleExplorerTab("history", cx);
        cx.notify();
      }
    });
  }
  hint() {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "\u2318" : "Ctrl+", ctrl: mac ? "\u2303" : "Ctrl+", shift: mac ? "\u21e7" : "Shift+", alt: mac ? "\u2325" : "Alt+", option: mac ? "\u2325" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }
  panelButton(id, icon, label) {
    const t = theme();
    const root = layout();
    const panel = find(root, "panel");
    const body = find(root, "panel-body");
    const on = panel && !panel.hidden && body?.active === id;
    return h_flex().id(`status-${id}`).h(22).px(7).flex_none().gap(5).items_center().rounded(6)
      .text_size(11.8).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => togglePanel(id))
      .child(svg(icon).size(13))
      .child(label);
  }
  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const list = agents();
    const needs = list.filter((a) => a.status === "blocked").length;
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(uiIcon(`${icon}.svg`)).size(13)).child(text);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), (el) => el.child(label("branch", space.branch)))
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${list.length} agents`)
        .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`\u00b7 ${needs} needs you`))))
      .child(div().flex_1())
      .child(this.panelButton("explorer", uiIcon("tree.svg"), "Explorer"))

      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(this.hint()));
  }
}
