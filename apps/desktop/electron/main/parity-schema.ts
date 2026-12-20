/**
 * 双端 1:1 结构导出的 schema(对照表 docs/prompts/parity-matrix-v7.md §3)。纯数据与校验,不依赖 electron:
 * 主进程写盘前自校验,单测 scripts/__tests__/parity-dump.test.mjs 直接测同一份代码。
 *
 * item 的取值规则(两端导出脚本须一致):
 * - 顺序 = 文档顺序;bounds = [x, y, w, h],相对内容区左上角,单位 CSS px,取整;
 * - role = 元素的显式 role,否则按标签推断(button·summary → button / a[href]→link / h1–h6→heading / img /
 *   input·textarea→textbox / select→combobox);集合外的显式 role 按容器处理继续下钻,例外:radio·checkbox → button,radiogroup → group;
 * - name = 可见文字(折叠空白;块级子元素之间补一个空格);无可见文字时取 aria-label;img 取 alt;textbox 再退到 placeholder;
 * - 不可见的节点不出现在导出里:display:none、visibility:hidden、aria-hidden="true" 子树、零尺寸、被滚动祖先完全裁掉、
 *   折叠的 <details> 里 summary 之外的内容;
 * - 相邻的行内文本合并成一个 text;块级容器本身不输出。
 */
export const PARITY_ROLES = ['button', 'text', 'textbox', 'tab', 'tablist', 'menuitem', 'switch', 'heading', 'link', 'img', 'combobox', 'option', 'dialog', 'group'] as const;
export type ParityRole = (typeof PARITY_ROLES)[number];

export const PARITY_REGION_IDS = [
  'toolbar', 'sidebar', 'stream', 'inspector-tabs',
  'inspector-overview', 'inspector-files', 'inspector-diff', 'inspector-evidence', 'inspector-logs', 'inspector-remote', 'inspector-repos',
  'composer',
  'menu-title', 'menu-more', 'menu-workspace', 'menu-model', 'menu-session', 'menu-composer',
  'settings-tabs', 'settings-general', 'settings-appearance', 'settings-kernel', 'settings-approval', 'settings-providers', 'settings-about',
  'palette', 'shortcuts', 'wizard', 'toast',
] as const;
export type ParityRegionId = (typeof PARITY_REGION_IDS)[number];

export interface ParityItem { role: ParityRole; name: string; bounds: [number, number, number, number] }
export interface ParityRegion { id: ParityRegionId; items: ParityItem[] }
export interface ParityDoc {
  platform: string;
  theme: 'light' | 'dark';
  viewport: { w: number; h: number };
  regions: ParityRegion[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 返回全部不符合 schema 之处;空数组 = 合法。 */
export function validateParityDoc(doc: unknown): string[] {
  const errs: string[] = [];
  if (!isRecord(doc)) return ['doc: not an object'];
  if (typeof doc.platform !== 'string' || doc.platform === '') errs.push('platform: missing');
  if (doc.theme !== 'light' && doc.theme !== 'dark') errs.push(`theme: ${JSON.stringify(doc.theme)} is not light|dark`);
  const vp = doc.viewport;
  if (!isRecord(vp) || typeof vp.w !== 'number' || typeof vp.h !== 'number' || !(vp.w > 0) || !(vp.h > 0)) errs.push('viewport: {w,h} must be positive numbers');
  if (!Array.isArray(doc.regions)) return [...errs, 'regions: not an array'];
  const seen = new Set<string>();
  doc.regions.forEach((region, ri) => {
    const at = `regions[${ri}]`;
    if (!isRecord(region)) { errs.push(`${at}: not an object`); return; }
    if (typeof region.id !== 'string' || !(PARITY_REGION_IDS as readonly string[]).includes(region.id)) errs.push(`${at}.id: ${JSON.stringify(region.id)} not in region set`);
    else if (seen.has(region.id)) errs.push(`${at}.id: duplicate ${region.id}`);
    else seen.add(region.id);
    if (!Array.isArray(region.items)) { errs.push(`${at}.items: not an array`); return; }
    region.items.forEach((item, ii) => {
      const ia = `${at}.items[${ii}]`;
      if (!isRecord(item)) { errs.push(`${ia}: not an object`); return; }
      if (typeof item.role !== 'string' || !(PARITY_ROLES as readonly string[]).includes(item.role)) errs.push(`${ia}.role: ${JSON.stringify(item.role)} not in role set`);
      if (typeof item.name !== 'string') errs.push(`${ia}.name: not a string`);
      const b = item.bounds;
      const boundsOk = Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number' && Number.isFinite(n));
      if (!boundsOk) errs.push(`${ia}.bounds: ${JSON.stringify(b)} is not [x, y, w, h] of finite numbers`);
      else if (b[2] < 0 || b[3] < 0) errs.push(`${ia}.bounds: negative size`);
    });
  });
  return errs;
}
