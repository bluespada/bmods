import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, spaces, run } from "herdr";
import { uiIcon } from "../../assets/icons.js";
import { getGroups, setGroups, groupColor } from "./groups.js";

const groupDot = groupColor;

export default class SpaceGroup extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props() || {};
    this.renameId = p.rename || null;
    this.browseId = p.browse || null;
    const g = this.renameId && getGroups().find((x) => x.id === this.renameId);
    this.input = InputState.new({ value: g ? g.name : "", placeholder: this.renameId ? "Group name" : "New group name" });
    this.input.on("submit", (_e, cx) => this.renameId ? this.applyRename(cx) : this.create(cx));
    this.input.focus();
  }
  spaceId() { const p = props() || {}; return p.space || p.id || (p.target && p.target.id); }
  move(gid, cx) {
    const sid = this.spaceId();
    if (!sid) { closeOverlay(props() && props().overlay); return; }
    setGroups( getGroups().map((g) => ({
      ...g,
      spaces: gid && g.id === gid ? [...new Set([...(g.spaces || []), sid])] : (g.spaces || []).filter((s) => s !== sid),
    })));
    closeOverlay(props() && props().overlay);
    cx.notify();
  }
  create(cx) {
    const name = this.input.value().trim();
    if (!name) return;
    const sid = this.spaceId();
    const rid = Math.floor(Math.random() * 1296).toString(36).padStart(2, "0");
    const palette = ["ansi5", "ansi6", "ansi3", "ansi4", "ansi2", "ansi1"];
    const used = new Set(getGroups().map((x) => x.color));
    const color = palette.find((c) => !used.has(c)) ?? palette[getGroups().length % palette.length];
    const g = { id: "g" + Date.now().toString(36) + rid, name, spaces: sid ? [sid] : [], collapsed: false, color };
    setGroups( [...getGroups().map((x) => ({ ...x, spaces: (x.spaces || []).filter((s) => s !== sid) })), g]);
    closeOverlay(props() && props().overlay);
    cx.notify();
  }
  applyRename(cx) {
    let name = this.input.value().trim();
    if (name && this.renameId) {
      const taken = new Set(getGroups().filter((g) => g.id !== this.renameId).map((g) => g.name));
      const base = name; let i = 2;
      while (taken.has(name)) name = `${base} ${i++}`;
      setGroups( getGroups().map((g) => g.id === this.renameId ? { ...g, name } : g));
    }
    closeOverlay(props() && props().overlay);
    cx.notify();
  }
  renderBrowse(cx, t) {
    const g = getGroups().find((x) => x.id === this.browseId);
    const all = spaces();
    const members = ((g && g.spaces) || []).map((id) => all.find((s) => s.id === id)).filter(Boolean);
    const rows = [];
    for (const m of members) {
      rows.push(h_flex().id("space-group-pick-" + m.id).h(30).px(8).gap(8).items_center().rounded(7).cursor_pointer().when(m.active, (el) => el.bg(t.selected)).hover((s) => s.bg(m.active ? t.selected : t.hover)).on_click((_e, cx) => { run("space.select", { id: m.id }); closeOverlay(props() && props().overlay); cx.notify(); }).child(div().flex_1().min_w(0).truncate().child(m.name)).child(m.active ? div().text_size(11).text_color(t.muted).child("active") : div()));
    }
    if (!rows.length) rows.push(div().px(8).py(6).text_size(12).text_color(t.dim).child("Empty group"));
    return v_flex().id("space-group-browse").track_focus(this.handle).w_full().min_h(0).p(10).gap(4).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => { if (e.key === "escape") closeOverlay(props() && props().overlay); })
      .child(div().px(4).pb(4).text_size(11).text_color(t.dim).child(g ? g.name + " (" + members.length + ")" : "Group"))
      .child(v_flex().gap(2).children(rows));
  }
  render(cx) {
    const t = theme(), sid = this.spaceId(), groups = getGroups();
    const sp = spaces().find((s) => s.id === sid);
    if (this.browseId) return this.renderBrowse(cx, t);
    const rows = [];
    if (!this.renameId) {
      rows.push(h_flex().id("space-group-none").h(30).px(8).gap(8).items_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.move(null, cx)).child(div().flex_1().child("No group")));
      for (const g of groups) {
        rows.push(h_flex().id("space-group-" + g.id).h(30).px(8).gap(8).items_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.move(g.id, cx)).child(svg(uiIcon("folder.svg")).size(13).flex_none().text_color(groupDot(g, t))).child(div().flex_1().truncate().child(g.name + " (" + ((g.spaces || []).length) + ")")).when((g.spaces || []).includes(sid), (el) => el.bg(t.selected)));
      }
    }
    return v_flex().id("space-group").track_focus(this.handle).w_full().min_h(0).p(10).gap(4).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => { if (e.key === "escape") closeOverlay(props() && props().overlay); })
      .child(div().px(4).pb(4).text_size(11).text_color(t.dim).child(this.renameId ? "Rename group..." : sp ? "Move to..." : "Move to..."))
      .child(v_flex().gap(2).children(rows))
      .child(h_flex().pt(6).gap(6)
        .child(div().id("space-group-box").flex_1().min_w(0).h(30).px(8).flex().items_center().rounded(7).border_1().border_color(this.renameId ? t.accent : t.border).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
        .child(div().h(30).px(12).flex().items_center().rounded(7).bg(this.renameId ? t.solid : t.raised).text_color(this.renameId ? t.solid_foreground : t.foreground).text_size(12).cursor_pointer().hover((x) => x.opacity(0.9)).on_click((_e, cx) => this.renameId ? this.applyRename(cx) : this.create(cx)).child(this.renameId ? "Rename" : "Add")));
  }
}
