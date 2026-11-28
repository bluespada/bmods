import { View } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme } from "herdr";

// Reserved for future navigation. The layout owns this panel's height.
export default class MainMenu extends View {
  render() {
    return v_flex().id("main-menu").size_full().min_h(0).bg(theme().chrome);
  }
}
