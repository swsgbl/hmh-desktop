/**
 * 配置模型服务这一块界面上的纯计算(LOC-F3m, 2026-12-13):模型下拉菜单的定位与滚动、服务商 chip 的颜色、模型下拉钮的底。
 * 不碰界面、不引主题, 宿主机上可单测。基准 = Windows ui/apple-design @ 1d08821:
 *   - 菜单:ui/position.ts DEFAULT_SIDE(左对齐 · 下方 · 间距 6)+ placeFloating L24-46(下方放不下且上方放得下 → 翻上;四边留 8;
 *     maxHeight = 视口高 − 8 − 钳位后的 top);ui/Menu.tsx L195(再与窗高 60% 取小);光标行 scrollIntoView nearest。
 *     左 / 上 / 翻转与 Menu.ets 的 placeMenuBelow 是同一条规则(菜单文件里的函数引不进测试, 所以这里照着写一份;
 *     有测试拿 tests/fix38-menu-below.ts 逐项相减)。模型列表只有普通行(每行 22 高、上下内边距 5)。
 *   - chip:panels.css L124-132(未选中 = fill-secondary 底 + 0.5px border 描边;选中 = accent-fill 底 + 0.5px accent 描边)。
 *     Windows 的底与描边是半透明的, 叠在卡片 / 分组底上;0.5px 的描边在这台平台上画不出来, 这里按 Windows 实际渲染出的
 *     颜色逐通道算出不透明的等效色(浅色白卡、深色白卡两组与截图逐像素对过, 误差 ≤ 1;其余按令牌推算)。
 * 与 tests/provider-setup-view.ts 一字不差(绑定测试盯着)。
 */

/* ================= 菜单 ================= */

/** Windows ui.css L11 .menu padding 5;ui.css L19 .menu-item height control-h-sm 22(= Theme 的 Metrics.menuPad / menuItemH, 有测试盯着相等) */
const MENU_PAD: number = 5
const MENU_ROW_H: number = 22
/** Windows ui/position.ts L13 MARGIN 8 */
const MARGIN: number = 8
/** Windows ui/position.ts L12 DEFAULT_SIDE.offset 6 */
const BELOW_OFFSET: number = 6
/** Windows ui/Menu.tsx L195: 菜单最高到窗高的 60% */
const VIEWPORT_SHARE: number = 0.6

export class ModelMenuPlace {
  left: number = 0
  top: number = 0
  above: boolean = false
  /** 可视高度上限:自然高度超过它才限高滚动 */
  maxH: number = 0
}

/** count 个模型的自然高度 */
export function modelMenuHeight(count: number): number {
  return MENU_PAD * 2 + count * MENU_ROW_H
}

export function placeModelMenu(anchorLeft: number, anchorTop: number, anchorBottom: number, w: number, h: number,
  vpW: number, vpH: number): ModelMenuPlace {
  const p: ModelMenuPlace = new ModelMenuPlace()
  p.left = anchorLeft
  p.top = anchorBottom + BELOW_OFFSET
  if (p.top + h > vpH - MARGIN && anchorTop - BELOW_OFFSET - h >= MARGIN) {
    p.top = anchorTop - BELOW_OFFSET - h
    p.above = true
  }
  p.left = Math.max(MARGIN, Math.min(p.left, vpW - MARGIN - w))
  p.top = Math.max(MARGIN, Math.min(p.top, vpH - MARGIN))
  p.maxH = Math.min(vpH - MARGIN - p.top, vpH * VIEWPORT_SHARE)
  return p
}

/** 让第 cursor 行(从 0 数)进视野要滚到的位置;已经在视野里 = 原样不动。maxH = 可视高度, y = 当前滚动位置。 */
export function modelMenuScroll(cursor: number, maxH: number, y: number): number {
  const top = MENU_PAD + cursor * MENU_ROW_H
  const bottom = top + MENU_ROW_H
  if (top < y) {
    return top
  }
  if (bottom > y + maxH) {
    return bottom - maxH
  }
  return y
}

/** 模型下拉打开的那一刻定下来的位置与高度(表单写、根层读;经 AppStorage 传递) */
export class ModelMenuBox {
  left: number = 0
  top: number = 0
  /** 可视高度上限:自然高度超过它才限高滚动 */
  maxH: number = 0
  /** 菜单的自然高度(内边距 + 每行 22) */
  naturalH: number = 0
  /** 键盘打开的 = 一开始高亮第一行(Windows initialActive) */
  startAtFirst: boolean = false
}

/* ================= chip 的颜色 ================= */

/** 一套主题下 chip 用到的令牌(Windows packages/ui-tokens/src/tokens.css;有测试拿源文件逐个相减) */
export interface ChipTokens {
  /** 强调色(选中的描边) */
  accent: number[]
  /** 选中底 = 强调色的透明度(浅 12% / 深 22%) */
  accentFillAlpha: number
  /** 未选中的底:什么颜色、多少透明度(浅 = 黑 6% / 深 = 白 12%) */
  fillInk: number[]
  fillAlpha: number
  /** 悬停的底(浅 = 黑 10% / 深 = 白 18%) */
  hoverAlpha: number
  /** 描边:什么颜色、多少透明度(浅 = 黑 12% / 深 = 白 16%) */
  borderInk: number[]
  borderAlpha: number
  /** 次要文字色(按下时未选中 chip 的描边) */
  labelSecondary: number[]
  /** chip 所在的两种底:设置页的白卡 / 向导的分组底 */
  cardBg: number[]
  groupedBg: number[]
}

const LIGHT: ChipTokens = {
  accent: [0, 122, 255], accentFillAlpha: 0.12,
  fillInk: [0, 0, 0], fillAlpha: 0.06, hoverAlpha: 0.1,
  borderInk: [0, 0, 0], borderAlpha: 0.12,
  labelSecondary: [99, 99, 104],
  cardBg: [255, 255, 255], groupedBg: [242, 242, 247]
}
const DARK: ChipTokens = {
  accent: [10, 132, 255], accentFillAlpha: 0.22,
  fillInk: [255, 255, 255], fillAlpha: 0.12, hoverAlpha: 0.18,
  borderInk: [255, 255, 255], borderAlpha: 0.16,
  labelSecondary: [161, 161, 166],
  cardBg: [44, 44, 46], groupedBg: [27, 27, 29]
}

/** 一个颜色叠在另一个颜色上(透明度 a), 逐通道算、四舍五入(屏幕上是 8 位, 一步一步取整与它一致) */
function over(bg: number[], ink: number[], alpha: number): number[] {
  const out: number[] = []
  for (let i = 0; i < 3; i++) {
    out.push(Math.round(bg[i] + (ink[i] - bg[i]) * alpha))
  }
  return out
}

/** 0.5px 的描边只盖住半个像素:描边色按一半的透明度叠上去 */
function hairline(fill: number[], ink: number[], alpha: number): number[] {
  return over(fill, ink, alpha * 0.5)
}

function hexOf(c: number[]): string {
  const two = (v: number): string => {
    const s = Math.round(v).toString(16)
    return s.length < 2 ? '0' + s : s
  }
  return '#' + two(c[0]) + two(c[1]) + two(c[2])
}

function tokensFor(dark: boolean): ChipTokens {
  return dark ? DARK : LIGHT
}

/** chip 的底(不透明等效色):选中 = 强调色浅染;未选中 = fill-secondary, 悬停 = fill-primary */
export function chipFill(on: boolean, hover: boolean, dark: boolean, grouped: boolean): string {
  const t = tokensFor(dark)
  const bg = grouped ? t.groupedBg : t.cardBg
  if (on) {
    return hexOf(over(bg, t.accent, t.accentFillAlpha))
  }
  return hexOf(over(bg, t.fillInk, hover ? t.hoverAlpha : t.fillAlpha))
}

/** chip 的 1 像素描边(Windows 的 0.5px 描边实际渲染出的颜色):选中 = 强调色;按下 = 次要文字色;其余 = border */
export function chipRing(on: boolean, pressed: boolean, dark: boolean, grouped: boolean): string {
  const t = tokensFor(dark)
  const bg = grouped ? t.groupedBg : t.cardBg
  if (on) {
    return hexOf(hairline(over(bg, t.accent, t.accentFillAlpha), t.accent, 1))
  }
  const fill = over(bg, t.fillInk, pressed ? t.hoverAlpha : t.fillAlpha)
  return hexOf(hairline(fill, pressed ? t.labelSecondary : t.borderInk, pressed ? 1 : t.borderAlpha))
}

/** 模型下拉钮(Windows .pop-up, app.css L113-117)的底, 不透明等效色:平时 = bg-elevated;悬停 = fill-secondary 浅染;按下 = fill-primary 浅染。
 *  Windows 的悬停 / 按下是一整层 inset 浅染叠在钮自己的白底上(与 chip 不同: chip 的悬停是 fill-primary), 所以一律叠在 cardBg 上。 */
export function popupFill(hover: boolean, pressed: boolean, dark: boolean): string {
  const t = tokensFor(dark)
  if (pressed) {
    return hexOf(over(t.cardBg, t.fillInk, t.hoverAlpha))
  }
  if (hover) {
    return hexOf(over(t.cardBg, t.fillInk, t.fillAlpha))
  }
  return hexOf(t.cardBg)
}
