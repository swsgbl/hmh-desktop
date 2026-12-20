/**
 * 双端 1:1 结构导出的界面 → 区域表(对照表 docs/prompts/parity-matrix-v7.md §3;棒 W-P)。
 * 每个 interface = 要导出的区域,顺序即 JSON 里的区域顺序;元素归属"最近的区域祖先",嵌套的子区域不会被父区域重复导出。
 * 纯数据,不依赖 electron:单测 scripts/__tests__/parity-dump.test.mjs 锁定清单。
 */
import type { RegionSelector } from './parity-dump-dom.ts';

const r = (id: string, sel: string): RegionSelector => ({ id, sel });
const menu = (id: string): string => `[data-testid="${id}"]`;
export const INSPECTOR_TABS = '[data-testid="inspector"] [role="tablist"]';
export const INSPECTOR_BODY = '[data-testid="dock-body"]';
export const SETTINGS_TABS = '[data-testid="settings-panel"] [role="tablist"]';
export const SETTINGS_BODY = '[data-testid="settings-body"]';
export const DOCK = ['overview', 'files', 'diff', 'evidence', 'logs', 'remote', 'repos'];
export const SETTINGS = ['general', 'appearance', 'kernel', 'approval', 'providers', 'about'];
export const WIZARD = ['welcome', 'detect', 'select', 'install', 'config', 'done'];

const MAIN: ReadonlyArray<RegionSelector> = [
  r('toolbar', '.titlebar'), r('sidebar', '.sidebar'), r('stream', '.stream'),
  r('inspector-tabs', INSPECTOR_TABS), r('inspector-overview', INSPECTOR_BODY), r('composer', '[data-testid="composer"]'),
];

/** 标准界面清单(29 个):node scripts/parity-dump.mjs --surface <id|all>。 */
export const PARITY_SURFACES: Record<string, ReadonlyArray<RegionSelector>> = {
  main: MAIN,
  'title-menu': [r('menu-title', menu('doc-menu'))],
  'more-menu': [r('menu-more', menu('more-menu'))],
  'workspace-menu': [r('menu-workspace', menu('ws-menu'))],
  'model-menu': [r('menu-model', menu('model-menu'))],
  'session-menu': [r('menu-session', menu('session-menu'))],
  'composer-menu': [r('menu-composer', menu('composer-menu'))],
  palette: [r('palette', '.cmdk.spotlight')],
  shortcuts: [r('shortcuts', '.cmdk.shortcuts')],
  toast: [r('toast', '[data-testid="toast"]')],
};
for (const t of DOCK) PARITY_SURFACES[`inspector-${t}`] = [r('inspector-tabs', INSPECTOR_TABS), r(`inspector-${t}`, INSPECTOR_BODY)];
for (const t of SETTINGS) PARITY_SURFACES[`settings-${t}`] = [r('settings-tabs', SETTINGS_TABS), r(`settings-${t}`, SETTINGS_BODY)];
for (const t of WIZARD) PARITY_SURFACES[`wizard-${t}`] = [r('wizard', '.wizard-card')];
export const PARITY_SURFACE_IDS: readonly string[] = Object.keys(PARITY_SURFACES);

/** 证据图库专用界面(任务书 W3-5):只在 HMH_DESKTOP_PARITY_GALLERY=1 时可选,结构同样导出。 */
export const GALLERY_SURFACES: Record<string, ReadonlyArray<RegionSelector>> = {
  'gallery-empty': [r('stream', '.stream')],
  'gallery-drop': [r('composer', '[data-testid="composer"]')],
  'gallery-approval': [r('stream', '.stream')],
  'gallery-narrow-820': [r('toolbar', '.titlebar'), r('sidebar', '.sidebar'), r('composer', '[data-testid="composer"]')],
  'gallery-unfocused': MAIN,
};
export const GALLERY_SURFACE_IDS: readonly string[] = Object.keys(GALLERY_SURFACES);
