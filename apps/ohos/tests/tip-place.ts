// LOC-3K: 工具提示定位(镜像 apps/ohos/entry/src/main/ets/components/Tooltip.ets placeTip / toRootOffset;
// 基准 = Windows ui/Tooltip.tsx L82-85: 按钮正下方 6px、以按钮为中心左右居中, left 夹在 [8, 窗口宽 - 8 - 提示宽];
// 下方放不下(钮底 + 6 + 提示高 > 窗口高 - 8)就翻到按钮上方(钮顶 - 6 - 提示高))。
// 纯函数, 与 .ets 同构; TipAnchor 在这里换成 interface TipBox { x; y; w; h }, 其余一字不差。

export interface TipBox { x: number; y: number; w: number; h: number }

export interface PlacedTip { left: number; top: number; below: boolean }
export const TIP_OFFSET = 6
export const TIP_MARGIN = 8
export function placeTip(ax: number, ay: number, aw: number, ah: number, w: number, h: number, vpW: number, vpH: number): PlacedTip {
  const below = ay + ah + TIP_OFFSET + h <= vpH - TIP_MARGIN
  const p: PlacedTip = { left: 0, top: 0, below: below }
  p.left = Math.max(TIP_MARGIN, Math.min(ax + (aw - w) / 2, vpW - TIP_MARGIN - w))
  p.top = below ? ay + ah + TIP_OFFSET : ay - TIP_OFFSET - h
  return p
}
export function toRootOffset(a: TipBox, root: TipBox | null): TipBox {
  const t: TipBox = { x: 0, y: 0, w: 0, h: 0 }
  t.x = a.x - (root === null ? 0 : root.x)
  t.y = a.y - (root === null ? 0 : root.y)
  t.w = a.w
  t.h = a.h
  return t
}
