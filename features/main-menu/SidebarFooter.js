import { View, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, theme, layout } from "herdr";
import { uiIcon } from "../../assets/icons.js";
import { findLayoutNode } from "../../shared/layout.js";

// The sidebar rail goes by its width, matching Spaces.
const collapsed = () => (findLayoutNode(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

export default class SidebarFooter extends View {
  row(id, icon, label, action) {
    const t = theme();
    const narrow = collapsed();
    return h_flex().id(id).h(28).px(8).gap(9).items_center().rounded(0)
      .when(narrow, (el) => el.relative().w(32).px(0).justify_center().tooltip(label))
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
      .child(svg(uiIcon(icon)).size(14))
      .when(!narrow, (el) => el.child(label));
  }

  render() {
    const t = theme();
    const narrow = collapsed();
    return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(4).pb(8).text_size(13)
      .when(narrow, (el) => el.px(0).items_center())
      .child(this.row("settings", "settings.svg", "Settings", () => run("mod.open", { name: "bmods" })))
      .child(this.row("machine", "plus.svg", "Add machine", () => run("mod.open", { name: "machine-add" })));
  }
}
