import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Slider, SliderIndicator, SliderState, SliderThumb, SliderTrack } from "gpui-base";
import { closeOverlay, props, setShared, shared, spaces, theme } from "herdr";
import { getGroups, groupColor, setGroups } from "../spaces/groups.js";
import { PALETTE, clampChannel, hexToRgb, normalizeHex, readColorMap, removeColor, resolveColor, rgbToHex, setColor } from "../../shared/colors.js";

const CHANNELS = ["r", "g", "b"];

export default class ColorPicker extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.kind = p.kind;
    this.id = p.id ?? null;
    this.title = p.title || (this.kind === "group" ? "Group color" : "Space color");
    this.handle = cx.focus_handle();
    this.handle.focus();

    const t = theme();
    const colors = readColorMap(shared("space.colors"));
    const group = this.kind === "group" ? getGroups().find((g) => g.id === this.id) : null;
    const current = this.kind === "group" ? groupColor(group, t) : resolveColor(colors[this.id], t, resolveColor("ansi6", t));
    this.rgb = hexToRgb(current) ?? { r: 128, g: 128, b: 128 };
    this.hex = InputState.new({ value: rgbToHex(this.rgb) });
    this.hex.on("submit", (_e, cx) => this.applyHex(cx));
    this.hex.on("blur", (_e, cx) => this.applyHex(cx));
    this.sliders = CHANNELS.map((channel) => {
      const state = SliderState.new({ min: 0, max: 255, step: 1, value: this.rgb[channel] });
      state.on("change", (value, cx) => this.changeChannel(channel, value, cx));
      return state;
    });
  }

  target() {
    if (this.kind === "space") return spaces().find((space) => space.id === this.id) ?? null;
    if (this.kind === "group") return getGroups().find((group) => group.id === this.id) ?? null;
    return null;
  }

  rgbValue() {
    return Object.fromEntries(CHANNELS.map((channel, index) => {
      const value = this.sliders[index].value();
      return [channel, typeof value === "number" ? value : this.rgb[channel]];
    }));
  }

  choose(color, cx) {
    const rgb = hexToRgb(color);
    if (!rgb) return;
    this.rgb = rgb;
    this.sliders.forEach((state, index) => state.set_value(this.rgb[CHANNELS[index]]));
    this.hex.set_value(rgbToHex(this.rgb));
    cx.notify();
  }

  changeChannel(channel, value, cx) {
    if (typeof value !== "number") return;
    this.rgb[channel] = clampChannel(value);
    this.hex.set_value(rgbToHex(this.rgb));
    cx.notify();
  }

  applyHex(cx) {
    const color = normalizeHex(this.hex.value());
    if (!color) {
      this.hex.set_value(rgbToHex(this.rgbValue()));
      cx.notify();
      return;
    }
    this.choose(color, cx);
  }

  save(color, cx) {
    if (!this.target()) return;
    const hex = normalizeHex(color) ?? rgbToHex(this.rgbValue());
    if (this.kind === "space") setShared("space.colors", setColor(readColorMap(shared("space.colors")), this.id, hex));
    else if (this.kind === "group") setGroups(getGroups().map((group) => group.id === this.id ? { ...group, color: hex } : group));
    else return;
    closeOverlay(props()?.overlay);
    cx.notify();
  }

  reset(cx) {
    if (!this.target()) return;
    if (this.kind === "space") setShared("space.colors", removeColor(readColorMap(shared("space.colors")), this.id));
    else if (this.kind === "group") setGroups(getGroups().map((group) => group.id === this.id ? { ...group, color: null } : group));
    else return;
    closeOverlay(props()?.overlay);
    cx.notify();
  }

  close() {
    this.sliders.forEach((state) => state.release());
    this.hex.release();
  }

  swatch(color, t) {
    const hex = resolveColor(color, t, "#808080");
    const active = rgbToHex(this.rgbValue()) === normalizeHex(hex);
    return div().id("color-swatch-" + color).size(28).rounded(7).bg(hex).border_1().border_color(active ? t.foreground : t.border).cursor_pointer()
      .hover((s) => s.border_color(t.foreground))
      .on_click((_e, cx) => this.choose(hex, cx));
  }

  channel(name, state, t) {
    const tint = { r: "#d9649a", g: "#3fae6a", b: "#5b8def" }[name];
    return h_flex().id("color-channel-" + name).h(28).gap(9).items_center()
      .child(div().w(14).text_size(11).font_semibold().text_color(tint).child(name.toUpperCase()))
      .child(Slider.new(state).flex_1().min_w(0).child(
        SliderTrack.new(state).w_full().h(22).flex().items_center().child(
          SliderIndicator.new(state).relative().w_full().h(5).rounded(3).bg(t.border)
            .range_style((fill) => fill.rounded(3).bg(tint))
            .child(SliderThumb.new(state).size(13).rounded(7).bg(tint).border_1().border_color(t.popover)),
        ),
      ))
      .child(div().w(28).text_size(11).text_color(t.muted).child(String(this.rgb[name]).padStart(3, "0")));
  }

  button(id, label, primary, action, t) {
    return div().id(id).h(30).px(12).flex().items_center().justify_center().rounded(7).text_size(12).font_medium().cursor_pointer()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((s) => s.opacity(0.9)).on_click(action).child(label);
  }

  render() {
    const t = theme();
    const target = this.target();
    const preview = rgbToHex(this.rgbValue());
    return v_flex().id("color-picker").track_focus(this.handle).w_full().min_h(0).p(14).gap(12).bg(t.popover).text_size(12.5).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") closeOverlay(props()?.overlay); })
      .child(h_flex().gap(9).items_center()
        .child(div().size(30).rounded(8).bg(preview).border_1().border_color(t.border))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().font_semibold().child(this.title))
          .child(div().text_size(11).text_color(t.dim).truncate().child(target?.name ?? "Missing target"))))
      .child(h_flex().gap(8).items_center().children(PALETTE.map((color) => this.swatch(color, t))))
      .child(v_flex().gap(2).children(CHANNELS.map((name, index) => this.channel(name, this.sliders[index], t))))
      .child(h_flex().h(32).gap(8).items_center()
        .child(div().text_size(11).text_color(t.muted).child("Hex"))
        .child(div().id("color-hex").flex_1().min_w(0).h_full().px(9).flex().items_center().rounded(7).border_1().border_color(t.border).bg(t.background).cursor_text()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.hex).w_full().text_size(12).text_color(t.foreground)))
        .child(div().size(26).rounded(6).bg(preview).border_1().border_color(t.border)))
      .child(h_flex().gap(8)
        .child(this.button("color-reset", "Reset", false, (_e, cx) => this.reset(cx), t).flex_1())
        .child(this.button("color-cancel", "Cancel", false, (_e, cx) => closeOverlay(props()?.overlay), t).flex_1())
        .child(this.button("color-apply", "Apply", true, (_e, cx) => this.save(preview, cx), t).flex_1()));
  }
}
