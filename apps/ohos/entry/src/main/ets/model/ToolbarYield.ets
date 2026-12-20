/**
 * LOC-F3t 主界面窄窗:工具栏按窗口宽让位的规矩(Windows 基准:components/Toolbar.tsx 的 MERGE_AT / TEXT_AT / RUNNING_TIGHT 与 app.css 的四档断点)。
 * 纯函数、纯数据(不引 ArkUI,宿主机上按字节拷贝直接测:tests/toolbar-yield-ets.ts)。输入窗口宽(vw, px, 内容区的宽)与三样状态
 * (运行中 / 自动批准 / 已连接),输出哪一档收起、哪一项并进 ⋯ 菜单。
 *   - 档位(Windows Level / FullLevel):neither / run(运行中)/ auto(自动批准)/ both;名字带 Off 的是未连接;
 *   - 让位的先后:② 检查器钮并进 ⋯ 菜单(窗口宽小于 MERGE_AT_INSPECTOR[档位])→ ③ 未连接的状态文字收起、红点留下(窗口宽小于 TEXT_AT[档位]);
 *     Windows 的「① 更新胶囊并进 ⋯」在深开鸿上不存在(没有更新胶囊);
 *   - 运行中且窗口宽小于 RUNNING_TIGHT:标题区与连接状态点让给运行状态(状态胶囊里已有圆点;未连接时状态文字照旧);
 *   - app.css 的四档:小于 TIER_LABEL(1100)新建钮 / 停止钮只留图标;小于 RUNNING_TIGHT(900)模型钮最宽 172;
 *     小于 TIER_BADGE_DOT(800)「演示模式 / 未配置模型服务」徽标只留 22 的圆点;小于 TIER_TITLE_OFF(710)标题与它后面的 ▾ 收起、模型只留图标。
 * 数字照 Windows 抄(都是窗口宽 px,与窗口内容区的宽比);0 = 最窄的 560 也放得下,不让。
 * 让位的两头(Toolbar.ets):标题区常驻、是工具栏里唯一的弹性项,先让,到下限为止(标题文字最窄 24);模型钮的上限 = 窗口宽 − 别的控件,
 * 名字放不下就带省略号(最窄 48)。放不放得下由断点管:每一档在 560 起都留得下别的控件 + 模型钮的下限(tests/locf3t-toolbar-yield.test.ts 逐宽核过)。
 */
export type YieldLevel = 'neither' | 'run' | 'auto' | 'both'
export type YieldFullLevel = 'neither' | 'run' | 'auto' | 'both' | 'neitherOff' | 'runOff' | 'autoOff' | 'bothOff'

/** 检查器钮并进 ⋯ 的断点(Windows MERGE_AT.inspector) */
export const MERGE_AT_INSPECTOR: Record<YieldFullLevel, number> = {
  'neither': 0, 'run': 0, 'auto': 566, 'both': 594,
  'neitherOff': 587, 'runOff': 570, 'autoOff': 627, 'bothOff': 610
}
/** 未连接的状态文字收起的断点(Windows TEXT_AT):检查器并进去了还放不下,文字收起 */
export const TEXT_AT: Record<YieldFullLevel, number> = {
  'neither': 0, 'run': 0, 'auto': 0, 'both': 0,
  'neitherOff': 0, 'runOff': 0, 'autoOff': 579, 'bothOff': 0
}
/** 运行中且窗口宽小于它:标题区与连接状态点让给运行状态(Windows RUNNING_TIGHT) */
export const RUNNING_TIGHT: number = 900
/** 新建钮 / 停止钮只留图标的断点(Windows app.css 的 max-width 1100 那一档) */
export const TIER_LABEL: number = 1100
/** 窄窗里模型钮的上限(Windows app.css 的 max-width 899 那一档:.topbar-model max-width 172) */
export const MODEL_MAX_NARROW: number = 172
/** 宽窗里模型钮的上限(Windows .topbar-model max-width 220) */
export const MODEL_MAX_WIDE: number = 220
/** 模型钮的下限(Windows .topbar-model min-width 48;= 图标 16 + 间距 4 + 上下箭头 12 + 内边距 8 × 2,只留图标时的宽度) */
export const MODEL_MIN: number = 48
/** 标题文字 / ▾ / 模型名收起的断点(Windows app.css 的 max-width 709 那一档) */
export const TIER_TITLE_OFF: number = 710
/** 徽标只留圆点的断点(Windows app.css 的 max-width 799 那一档) */
export const TIER_BADGE_DOT: number = 800
/** 标题文字最窄多少(Windows .toolbar-title min-width 24) */
export const TITLE_MIN: number = 24
/** 徽标最窄多少(Windows .guide-pill min-width 22) */
export const BADGE_MIN: number = 22
/** 标题区的下限(Windows .toolbar-title-group min-width 52;带徽标 74) */
export const TITLE_GROUP_MIN: number = 52
/** 带徽标时标题区的下限(Windows .toolbar-title-group:has(.guide-pill) min-width 74) */
export const TITLE_GROUP_BADGE_MIN: number = 74

/** 档位:运行中 × 自动批准 × 已连接 / 未连接 */
export function yieldLevel(busy: boolean, auto: boolean, connected: boolean): YieldFullLevel {
  if (busy) {
    if (connected) {
      return auto ? 'both' : 'run'
    }
    return auto ? 'bothOff' : 'runOff'
  }
  if (connected) {
    return auto ? 'auto' : 'neither'
  }
  return auto ? 'autoOff' : 'neitherOff'
}

/** ② 检查器钮并进 ⋯ 菜单 */
export function inspectorMerged(vw: number, level: YieldFullLevel): boolean {
  return vw < MERGE_AT_INSPECTOR[level]
}

/** 运行中且窗口窄于 900(标题区、连接状态点让出,尾随区组间距 12 → 8) */
export function runningTight(vw: number, busy: boolean): boolean {
  return busy && vw < RUNNING_TIGHT
}

/** 未连接的状态文字显示与否:已连接没有文字;运行中收紧时不出;窄于本档断点时收起(红点留下) */
export function hostLabelShown(vw: number, busy: boolean, connected: boolean, level: YieldFullLevel): boolean {
  return !connected && !runningTight(vw, busy) && vw >= TEXT_AT[level]
}

/** 标题区里的徽标(演示模式 / 未配置模型服务)显示与否:运行中收紧时不显示 */
export function titleGroupShown(vw: number, busy: boolean, badge: boolean): boolean {
  return !runningTight(vw, busy) && (vw >= TIER_TITLE_OFF || badge)
}

/** 标题文字与它后面的 ▾(文档菜单)显示与否:运行中收紧时不显示,另外小于 710 收起 */
export function titleShown(vw: number, busy: boolean): boolean {
  return !runningTight(vw, busy) && vw >= TIER_TITLE_OFF
}

/** 徽标只留圆点(小于 800) */
export function badgeDot(vw: number): boolean {
  return vw < TIER_BADGE_DOT
}

/** 模型钮在本档的上限 */
export function modelMaxW(vw: number): number {
  return vw < RUNNING_TIGHT ? MODEL_MAX_NARROW : MODEL_MAX_WIDE
}

/**
 * 模型钮能占的宽度 = 窗口宽 − 其它控件(others):不窄于 48,不宽于本档上限。
 * 模型钮自己的自然宽度不超过它,所以这里只是上限;名字放不下时带省略号。
 */
export function modelRoom(vw: number, others: number): number {
  const room = vw - others
  if (room < MODEL_MIN) {
    return MODEL_MIN
  }
  const cap = modelMaxW(vw)
  return room > cap ? cap : room
}

/** 标题区的下限(Windows .toolbar-title-group min-width 52 / 74):标题区只在运行中收紧时整个让出;小于 710 只剩徽标的位置(有徽标时 22, 没有 0) */
export function titleMin(vw: number, busy: boolean, badge: boolean): number {
  if (runningTight(vw, busy)) {
    return 0
  }
  if (vw < TIER_TITLE_OFF) {
    return badge ? BADGE_MIN : 0
  }
  return badge ? TITLE_GROUP_BADGE_MIN : TITLE_GROUP_MIN
}
