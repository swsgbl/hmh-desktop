// FIX-38: 元素锚点菜单按按钮定位(镜像 apps/ohos/entry/src/main/ets/components/Menu.ets placeMenuBelow;
// 基准 = Windows ui/position.ts placeFloating L24-46, side = DEFAULT_SIDE { align:'start', side:'bottom', offset:6 }, MARGIN 8)。
// 规则: left = 按钮左缘; top = 按钮底边 + 6; 下方放不下且上方放得下 → 翻到按钮上方(按钮顶边 - 6 - 高);
//       再整体钳进视口、四边留 8; maxH = vpH - 8 - top(与 placeFloating L43 同式)。
// 纯函数, 与 .ets 同构(无 60% 上限 —— 60vh 是 Menu.tsx 右键菜单的规则, 弹出钮菜单在 Windows 走 placeFloating 原值)。

export interface PlacedBelow { left: number; top: number; above: boolean; maxH: number }

export const MENU_MARGIN = 8     // Windows position.ts L13
export const BELOW_OFFSET = 6    // Windows position.ts L12 DEFAULT_SIDE.offset

export function placeMenuBelow(anchorLeft: number, anchorTop: number, anchorBottom: number,
  w: number, h: number, vpW: number, vpH: number): PlacedBelow {
  let left = anchorLeft
  let top = anchorBottom + BELOW_OFFSET
  let above = false
  if (top + h > vpH - MENU_MARGIN && anchorTop - BELOW_OFFSET - h >= MENU_MARGIN) {
    top = anchorTop - BELOW_OFFSET - h
    above = true
  }
  left = Math.max(MENU_MARGIN, Math.min(left, vpW - MENU_MARGIN - w))
  top = Math.max(MENU_MARGIN, Math.min(top, vpH - MENU_MARGIN))
  return { left, top, above, maxH: vpH - MENU_MARGIN - top }
}
