/**
 * LOC-F3w2:行内重命名框「点到别处就提交」要用的三样东西(纯桥接, 不做别的)。
 *   Windows(components/Sidebar.tsx 的 RenameInput):点到别处 → 输入框失焦 → onBlur 提交。
 *   深开鸿:触摸别处 TextInput 不失焦(2026-12-18 取证机实测, 包 af3c9ab)→ 改由首页根节点把每一次按下(触摸 Down / 鼠标左键按下)
 *   记到 AppStorage(noteRootDown, 调用处是 pages/Index.ets 的 rootTouch / rootMouse 与 components/Toolbar.ets 的 btnTouch ——
 *   工具栏的按钮区自己拦下触摸, 根收不到), 重命名框拿自己记下的「框里的那一次按下」对一下(pressInside)。
 *   序号 rootDownRev 每按一次加一, 用来触发重命名框里的 @Watch。tests/root-down-ets.ts 是本文件的原样拷贝(宿主机单测用)。
 */

/** AppStorage 里的三个键 */
export const ROOT_DOWN_REV: string = 'rootDownRev'
export const ROOT_DOWN_X: string = 'rootDownX'
export const ROOT_DOWN_Y: string = 'rootDownY'

/** 记一次按下:窗口坐标 + 序号加一 */
export function noteRootDown(x: number, y: number): void {
  AppStorage.setOrCreate(ROOT_DOWN_X, x)
  AppStorage.setOrCreate(ROOT_DOWN_Y, y)
  AppStorage.setOrCreate(ROOT_DOWN_REV, nextRev(AppStorage.get<number>(ROOT_DOWN_REV)))
}

/** 序号加一:旧值读不到(或不是不小于 0 的数)当 0 */
export function nextRev(prev: number | undefined): number {
  return (typeof prev === 'number' && prev >= 0 ? Math.floor(prev) : 0) + 1
}

/** 这次按下在不在框里:框里记下的那一次与根上报的这一次, 横竖都差不过 3px(同一次按下会被触摸与鼠标各报一遍, 坐标相同);
 *  框里还没按下过(负数)不算 */
export function pressInside(pressX: number, pressY: number, rootX: number, rootY: number): boolean {
  if (pressX < 0 || pressY < 0) { return false }
  return Math.abs(pressX - rootX) <= 3 && Math.abs(pressY - rootY) <= 3
}
