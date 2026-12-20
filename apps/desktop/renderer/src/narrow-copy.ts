/**
 * 随窄窗布局变化的可访问名字与文案(纯函数;单测见 scripts/__tests__/ui-narrow-copy.test.mjs)。
 */
import type { Strings } from './i18n.ts';

/** ⋯ 钮的可访问名字:更新胶囊并进 ⋯ 菜单时带上「有更新」——钮上的圆点对读屏不可见;检查器钮并进去时不改名字。 */
export function moreButtonName(T: Strings['toolbar'], updateMerged: boolean): string {
  return updateMerged ? T.moreAriaUpdate : T.moreAria;
}

/** 没有会话时的副标题:侧栏已收成抽屉(窗口宽 ≤ 820,从左上角的按钮打开)时不再说「从左侧选择」。 */
export function emptyBodyNoSession(S: Strings['stream'], sidebarIsDrawer: boolean): string {
  return sidebarIsDrawer ? S.emptyBodyNoSessionNarrow : S.emptyBodyNoSession;
}
