/**
 * 菜单的键盘导航(LOC-F3l, 2026-12-13;基准 = Windows ui/Menu.tsx L48-54 nextSelectable 与 L167-186 onKeyDown):
 * 哪些项能用键盘选中、光标怎么移、一个按键算什么动作。只放判定, 不碰界面、不碰焦点;AppMenu / ComposerMenu 按这里的结论改自己的状态。
 * 与 tests/menu-keys.ts 一字不差(绑定测试盯着)。
 */

/** 键值(ArkUI KeyCode 实值, 以 SDK 的 @ohos.multimodalInput.keyCode.d.ts 为准;不引 @ohos.multimodalInput 以便单测) */
export class MenuKeyCodes {
  UP: number = 2012
  DOWN: number = 2013
  LEFT: number = 2014
  RIGHT: number = 2015
  ENTER: number = 2054
  SPACE: number = 2050
  TAB: number = 2049
  HOME: number = 2081
  END: number = 2082
  ESC: number = 2070
}
export const MK: MenuKeyCodes = new MenuKeyCodes()

/**
 * 菜单里的一个按键算什么动作。
 * none = 菜单不管这个键(继续往根容器冒);
 * stay = 菜单此刻没有动作、但这个键要拦下 —— 这个平台上没人处理的方向键会触发系统的焦点导航, 把焦点从菜单里移走(取证机实测 2026-12-13);
 *        Windows 上这些键什么都不发生、焦点留在菜单里, 所以这里必须拦。
 */
export type MenuKeyAction = 'none' | 'down' | 'up' | 'home' | 'end' | 'right' | 'left' | 'enter' | 'tab' | 'stay' | 'escape'

/** 判按键的时候菜单是什么状况 */
export class MenuKeyContext {
  /** 键盘光标在哪一项上;-1 = 没有光标 */
  cursor: number = -1
  /** 光标所在的那一项有没有子菜单 */
  cursorHasSub: boolean = false
  /** 本菜单自己是不是子菜单(← 只在子菜单里有关闭的意思) */
  isSub: boolean = false
  /** Esc 在这里关自己:不在根容器层栈里的菜单(侧栏过滤 / 文件页工作区)才要;根层的菜单交给根容器去关最上面一层 */
  escCloses: boolean = false
}

/**
 * Windows Menu.tsx L167-186 onKeyDown:
 * ↓ ↑ 移一格;Home / End 跳到第一个 / 最后一个能选的项;→ 只有在光标所在的项有子菜单时才是「展开」;
 * ← 只有在子菜单里才是「关自己」;Enter / 空格 = 选中;Tab 被拦住(焦点不离开菜单);其余的键菜单不管(none)。
 * 这个平台多两条:没有动作的 ← → 是 stay(见上);Esc 由宿主说明要不要自己关(Windows 每个菜单都挂 useEscapeLayer)。
 */
export function menuKeyAction(code: number, ctx: MenuKeyContext): MenuKeyAction {
  if (code === MK.DOWN) {
    return 'down'
  }
  if (code === MK.UP) {
    return 'up'
  }
  if (code === MK.HOME) {
    return 'home'
  }
  if (code === MK.END) {
    return 'end'
  }
  if (code === MK.RIGHT) {
    return ctx.cursor >= 0 && ctx.cursorHasSub ? 'right' : 'stay'
  }
  if (code === MK.LEFT) {
    return ctx.isSub ? 'left' : 'stay'
  }
  if (code === MK.ENTER || code === MK.SPACE) {
    return 'enter'
  }
  if (code === MK.TAB) {
    return 'tab'
  }
  if (code === MK.ESC) {
    return ctx.escCloses ? 'escape' : 'none'
  }
  return 'none'
}

/**
 * 命令面板 / 快捷键面板盖在菜单上面的时候, 这个动作要不要「拦住不动」。
 * Windows(ui/dialog.ts useDialogFocus):面板打开时焦点进面板, 按键归面板、菜单不动;面板关掉时焦点回到菜单项, 菜单接着认键盘。
 * 这个平台面板的搜索框自己拿不到焦点(取证机实测 2026-12-13), 焦点还留在菜单里 —— 所以移动 / 选中 / 拦下的键在这里挡住、不动、焦点不挪
 * (放过去的话, 没人处理的方向键会触发系统的焦点导航, 焦点就离开菜单了);Esc 与没动作的键照旧往根容器冒:Esc 关最上面一层, 面板关掉之后菜单接着认键盘。
 */
export function menuKeyHeldWhileCovered(act: MenuKeyAction): boolean {
  return act !== 'none' && act !== 'escape'
}

/**
 * Windows Menu.tsx L48-54 nextSelectable:从 from 出发按 dir(+1 / -1)找下一个能选中的项, 到头绕回另一头;
 * 跳过不能选的项(分隔线、标题行、禁用项)。from < 0 = 还没有光标:↓ 从头找, ↑ 从尾找(Home / End 也走这一条)。
 * 一个能选的项都没有 = -1。
 */
export function nextSelectableIndex(selectable: boolean[], from: number, dir: number): number {
  const n = selectable.length
  for (let k = 0; k < n; k++) {
    const i = ((from < 0 ? (dir > 0 ? -1 : 0) : from) + dir * (k + 1) + n * 2) % n
    if (selectable[i]) {
      return i
    }
  }
  return -1
}
