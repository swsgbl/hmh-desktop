// FIX-12 ①: 右键菜单按窗口边界钳位(镜像 apps/ohos/entry/src/main/ets/components/Menu.ets placeMenuPoint / menuHeight;
// 基准 = Windows ui/position.ts placeFloating L24-46 + Menu.tsx L195 maxHeight = min(placed.maxHeight, innerHeight * 0.6))。
// 纯函数, 与 .ets 同构; 行高规则同 Menu.ets rowH: 标题行 21 / 普通行 22 / 分隔线另计 11(1 + 上下 margin 5)。

export interface MenuItemLike { separatorAbove?: boolean; isLabel?: boolean; children?: unknown[] }

export const MENU_PAD = 5
export const MENU_ITEM_H = 22
export const MENU_MARGIN = 8   // Windows position.ts MARGIN

/** 行高: 标题行 21(4+14+3) / 普通行 22; 分隔线另计 11 */
export function rowH(m: MenuItemLike): number {
  if (m.separatorAbove) {
    return 11 + (m.isLabel ? 21 : MENU_ITEM_H)
  }
  return m.isLabel ? 21 : MENU_ITEM_H
}

/** 菜单内容总高(含上下 padding 5) */
export function menuHeight(items: MenuItemLike[]): number {
  let h = MENU_PAD * 2
  for (const m of items) h += rowH(m)
  return h
}

export interface PlacedMenu { left: number; top: number; above: boolean; maxH: number }

/**
 * 光标点锚点(右键菜单): 左上角落在点击点(offset 0 = Windows Sidebar.tsx L189 offset={0})。
 * 下方放不下且上方放得下 → 向上翻(anchor.top - height); left 钳到 [MARGIN, vpW - MARGIN - w]; top 钳到 [MARGIN, vpH - MARGIN]。
 * maxH = min(下方剩余, vpH * 0.6)(Windows Menu.tsx L195 maxHeight: min(placed.maxHeight, innerHeight * 0.6))。
 */
export function placeMenuPoint(x: number, y: number, w: number, h: number, vpW: number, vpH: number): PlacedMenu {
  let left = x
  let top = y
  let above = false
  if (top + h > vpH - MENU_MARGIN && y - h >= MENU_MARGIN) {
    top = y - h
    above = true
  }
  left = Math.max(MENU_MARGIN, Math.min(left, vpW - MENU_MARGIN - w))
  const topClamped = Math.max(MENU_MARGIN, Math.min(top, vpH - MENU_MARGIN))
  const maxH = Math.min(vpH - MENU_MARGIN - topClamped, Math.round(vpH * 0.6))
  return { left, top: topClamped, above, maxH }
}
