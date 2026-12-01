// The compact Spaces switcher, drawn like the sidebar but only one line per
// group: folder, name, color dot, count, and a chevron to fold it. Spaces in no
// group follow with their avatar. Opened as a popup to jump between spaces.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { props, run, closeOverlay, theme, spaces, shared, setShared, layout } from "herdr";
import { resolveRadius } from "../../shared/radius.js";

// The radii the shown layout draws with, so rows follow it.
const radii = () => resolveRadius(layout());
import { uiIcon } from "../../assets/icons.js";
import { readColorMap, resolveColor } from "../../shared/colors.js";
import { getGroups, setGroups, groupColor, groupDot } from "../spaces/groups.js";
import { ungroupedSpaces } from "./switcher.js";

/**
 * @typedef {object} SwitcherState
 * @property {import("gpui-base").ScrollHandle} scroll
 */

export default class Switcher extends View {
  init() {
    /** @type {SwitcherState} */
    this.state = { scroll: ScrollHandle.new() };
  }

  /** Folds or unfolds one group, keeping every other group as it was. */
  toggle(id) {
    setGroups((getGroups() ?? []).map((group) => (group.id === id ? { ...group, collapsed: !group.collapsed } : group)));
  }

  render() {
    const t = theme();
    const overlay = props()?.overlay;
    const groups = getGroups();
    const all = spaces();
    const colors = readColorMap(shared("space.colors"));
    const close = () => { if (overlay) closeOverlay(overlay); };

    const rows = [];
    for (const group of groups) {
      const open = !group.collapsed;
      rows.push(
        h_flex().id("switcher-group-" + group.id).h(28).px(8).gap(8).items_center().rounded(radii().row).cursor_pointer()
          .text_color(t.foreground).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.toggle(group.id); cx.notify(); })
          .child(svg(uiIcon("folder.svg")).size(13).flex_none().text_color(groupColor(group, t)))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(String(group.name ?? "Group")))
          .when(Boolean(groupDot(group, t)), (el) => el.child(div().size(8).flex_none().rounded_full().bg(groupDot(group, t))))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(String((group.spaces ?? []).length)))
          .child(svg(uiIcon(open ? "chevron-down.svg" : "chevron-right.svg")).size(11).flex_none().text_color(t.dim)),
      );
      if (group.collapsed) continue;
      for (const id of group.spaces ?? []) {
        const space = all.find((s) => s.id === id);
        if (!space) continue;
        rows.push(this.spaceRow(space, t, colors, close, true));
      }
    }
    for (const space of ungroupedSpaces(all, groups)) rows.push(this.spaceRow(space, t, colors, close, false));
    if (!rows.length) rows.push(div().px(10).py(10).text_size(12).text_color(t.dim).child("No spaces yet"));

    return v_flex().id("spaces-switcher").size_full().min_h(0).bg(t.popover).text_size(12)
      .on_key_down((e) => { if (e.key === "escape") close(); })
      .child(h_flex().h(30).pl(14).pr(10).items_center().gap(4).text_size(11.5).text_color(t.dim)
        .child(div().flex_1().child("Spaces")))
      .child(v_flex().flex_1().min_h(0).px(6).pb(8).gap(1).overflow_y_scrollbar().mode("always")
        .track_scroll(this.state.scroll).children(rows));
  }

  spaceRow(space, t, colors, close, indented) {
    const fill = resolveColor(colors[space.id], t, resolveColor("ansi6", t));
    const letter = [...String(space.name ?? "?")][0]?.toUpperCase() ?? "?";
    return h_flex().id("switcher-space-" + space.id).h(28).pr(8).gap(8).items_center().rounded(radii().row).cursor_pointer()
      .when(indented, (el) => el.pl(22)).when(!indented, (el) => el.pl(8))
      .when(space.active, (el) => el.bg(t.selected)).when(!space.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => { run("space.select", { id: space.id }); close(); })
      .child(h_flex().size(18).flex_none().rounded(radii().chip).bg(fill).items_center().justify_center()
        .text_size(10.5).font_bold().text_color("#ffffff").child(letter))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(String(space.name ?? "Space")))
      .child(svg(uiIcon("chevron-right.svg")).size(11).flex_none().text_color(t.dim));
  }
}
