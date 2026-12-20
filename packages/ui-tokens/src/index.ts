/**
 * 设计 token 的 TS 侧(与 tokens.css 同源;Apple 设计语言蓝本 §1–§6)。
 * 间距单位 = 4px 网格。语义状态色对应八态:planning/running/waiting_approval/verifying/
 * recovering/completed/failed/cancelled。
 */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** 统一工具栏 52;侧栏 250–280;检查器 360(min 320 / max 420)。 */
export const layout = {
  toolbarPx: 52,
  sidebarMinPx: 250,
  sidebarMaxPx: 280,
  dockPx: 360,
  dockMinPx: 320,
  dockMaxPx: 420,
  readingWidthPx: 760,
} as const;

export const runStatusColor: Record<string, string> = {
  planning: 'var(--hmh-status-planning)',
  running: 'var(--hmh-status-running)',
  waiting_approval: 'var(--hmh-status-waiting)',
  verifying: 'var(--hmh-status-verifying)',
  recovering: 'var(--hmh-status-recovering)',
  completed: 'var(--hmh-status-completed)',
  failed: 'var(--hmh-status-failed)',
  cancelled: 'var(--hmh-status-cancelled)',
};

interface TextStyle {
  fontWeight: 400 | 500 | 600;
  fontSize: number;
  lineHeight: number;
  /** 字距(em),逐字取自 HIG macOS text styles 表。 */
  tracking: number;
}

/** 蓝本 §1.2 字阶(macOS built-in text styles,px = pt 1:1)。 */
export const typeScale = {
  largeTitle: { fontWeight: 400, fontSize: 26, lineHeight: 32, tracking: 0.0031 },
  title1: { fontWeight: 400, fontSize: 22, lineHeight: 26, tracking: -0.0055 },
  title2: { fontWeight: 400, fontSize: 17, lineHeight: 22, tracking: -0.0253 },
  title3: { fontWeight: 400, fontSize: 15, lineHeight: 20, tracking: -0.0153 },
  headline: { fontWeight: 600, fontSize: 13, lineHeight: 16, tracking: -0.0062 },
  body: { fontWeight: 400, fontSize: 13, lineHeight: 16, tracking: -0.0062 },
  callout: { fontWeight: 400, fontSize: 12, lineHeight: 15, tracking: 0 },
  subheadline: { fontWeight: 400, fontSize: 11, lineHeight: 14, tracking: 0.0055 },
  footnote: { fontWeight: 400, fontSize: 10, lineHeight: 13, tracking: 0.012 },
} as const satisfies Record<string, TextStyle>;

/** 蓝本 §1.3 会话正文(阅读层)。 */
export const proseScale = {
  prose: { fontWeight: 400, fontSize: 15, lineHeight: 24 },
  h1: { fontWeight: 600, fontSize: 20, lineHeight: 26 },
  h2: { fontWeight: 600, fontSize: 17, lineHeight: 22 },
  h3: { fontWeight: 600, fontSize: 15, lineHeight: 20 },
  code: { fontWeight: 400, fontSize: 12, lineHeight: 18 },
} as const;

/** 蓝本 §4 控件几何(px)。 */
export const control = {
  height: 28,
  heightSm: 22,
  iconButton: 28,
  listRow: 28,
  toggleWidth: 38,
  toggleHeight: 22,
} as const;

/** 蓝本 §4 圆角档(px)。 */
export const radius = { r4: 4, r6: 6, r8: 8, r10: 10, r12: 12, r16: 16, r18: 18, r20: 20 } as const;

/** 蓝本 §6 动效(毫秒)。 */
export const motion = { fast: 120, base: 200, slow: 320, sheet: 400 } as const;
