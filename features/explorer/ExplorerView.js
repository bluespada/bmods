// Explorer: file tree plus git changes and history; Graph is currently disabled.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, shared, setShared } from "herdr";
import { FileTree } from "./FileTreeView.js";
import { GitView } from "../git/GitView.js";
import { uiIcon, zedIcon } from "../../assets/icons.js";
import { GRAPH_ENABLED } from "../git/graph-feature.js";

const TABS = [
  { id: "files", label: "Files", icon: zedIcon("files.svg"), tint: true },
  { id: "changes", label: "Changes", icon: zedIcon("changes.svg"), tint: true },
  ...(GRAPH_ENABLED ? [{ id: "graph", label: "Graph", icon: uiIcon("branch.svg"), tint: true }] : []),
  { id: "history", label: "History", icon: zedIcon("history.svg"), tint: true },
];

export default class Explorer extends View {
  init(_props, cx) {
    const t0 = shared("explorer.tab");
    this.tab = (t0 === "files" || t0 === "changes" || t0 === "history" || (GRAPH_ENABLED && t0 === "graph")) ? t0 : "files";
    this.ft = new FileTree();
    this.gv = new GitView();
    this.gv.hideTabs = true;
    this.ft.init(null, cx);
    this.gv.init(null, cx);
  }
  pick(id, cx) {
    if (id === "graph" && !GRAPH_ENABLED) return;
    this.tab = id;
    setShared("explorer.tab", id);
    cx.notify();
  }
  tabButton(tab, t) {
    const on = this.tab === tab.id;
    let el = h_flex().id("exp-tab-" + tab.id).h(26).px(8).gap(6).flex_none().items_center().rounded(6).text_size(12);
    el = on ? el.bg(t.selected).text_color(t.foreground) : el.text_color(t.muted);
    return el.hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .on_click((_e, cx) => this.pick(tab.id, cx))
      .child(svg(tab.icon).size(14))
      .child(tab.label);
  }
  render(cx) {
    const t = theme();
    if (this.tab === "history") this.gv.tab = "history";
    else if (this.tab === "graph" && GRAPH_ENABLED) this.gv.tab = "graph";
    else if (this.tab === "changes") this.gv.tab = "changes";
    const head = h_flex().h(42).flex_none().px(10).gap(4).items_center().border_b(1).border_color(t.border)
      .children(TABS.map((tab) => this.tabButton(tab, t)));
    let body;
    if (this.tab === "files") body = this.ft.render(cx);
    else body = this.gv.tab === "history" && this.gv.sha ? this.gv.historyDetailBody(t) : this.gv.tab === "history" ? this.gv.historyListBody(t) : this.gv.tab === "graph" && GRAPH_ENABLED ? this.gv.graphBody(t, cx) : this.gv.changesBody(t);
    const summary = this.ft.file ? null : this.ft.summary(t);
    const frame = v_flex().id("explorer").size_full().min_h(0).rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13);
    frame.child(head);
    if (summary) frame.child(summary);
    return frame.child(v_flex().flex_1().min_h(0).child(body));
  }
}
