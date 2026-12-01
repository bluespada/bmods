// bmods: one suite, feature-based views.
// props.view selects the feature entry point; existing layout names stay stable.
import { View } from "gpui-kit";
import { props } from "herdr";
import Spaces from "./features/spaces/index.js";
import Tabs from "./features/tabs/index.js";
import Explorer from "./features/explorer/index.js";
import StatusPanels from "./features/status/index.js";
import SpaceGroup from "./features/spaces/space-group.js";
import Menu from "./features/menus/index.js";
import Switcher from "./features/menus/SwitcherView.js";
import Agents from "./features/agents/index.js";
import GitPanelView from "./features/git/GitPanelView.js";
import ColorPicker from "./features/colors/index.js";
import MainMenu from "./features/main-menu/index.js";
import Settings from "./features/settings/index.js";
import SidebarFooter from "./features/main-menu/SidebarFooter.js";

const VIEWS = {
  "spaces": Spaces,
  "tabs": Tabs,
  "explorer": Explorer,
  "status": StatusPanels,
  "space-group": SpaceGroup,
  "menu": Menu,
  "spaces-switcher": Switcher,
  "agents": Agents,
  "git": GitPanelView,
  "color-picker": ColorPicker,
  "main-menu": MainMenu,
  "settings": Settings,
  "sidebar-footer": SidebarFooter,
};

/**
 * @param {Record<string, unknown> | null | undefined} p
 * @returns {string}
 */
function requestedView(p) {
  if (typeof p?.view === "string" && p.view) return p.view;
  return typeof p?.overlay === "string" && p.overlay.length > 0 ? "settings" : "spaces";
}

export default class Bmods extends View {
  /** @param {Record<string, unknown> | null} p @param {import("gpui-kit").Context} cx */
  init(p, cx) {
    const view = requestedView(p ?? props());
    const Component = VIEWS[view] ?? Spaces;
    /** @type {View} */
    this.inner = new Component();
    this.view = VIEWS[view] ? view : "spaces";
    if (typeof this.inner.init === "function") this.inner.init(p, cx);
  }

  close(cx) {
    if (typeof this.inner?.close === "function") return this.inner.close(cx);
  }

  render(cx) {
    const view = requestedView(props());
    if (view !== this.view) {
      const Component = VIEWS[view] ?? Spaces;
      this.inner = new Component();
      this.view = VIEWS[view] ? view : "spaces";
      if (typeof this.inner.init === "function") this.inner.init(props(), cx);
    }
    return this.inner.render(cx);
  }
}
