/**
 * 窗口 chrome 配色策略(蓝本 §3 材质阶梯 / §5.8 统一工具栏):主题 × 材质档。
 *
 * 原生窗口控制条(titleBarOverlay.color)实测(Electron 44.7.0 / Windows 11 26340,
 * 桌面级截图 + 像素采样,探针 .hm-tmp/probe/overlay-probe.cjs):
 *  - color 支持 alpha,颜色盖在**网页内容**上混合(不是盖在系统材质上);
 *    有效不透明度被 gamma 抬高(请求 0x80 → 实测 ≈0.70,0xd1 → ≈0.91),无法与 CSS 染色精确对齐;
 *  - 全透明 #00000000 时控制条下方就是工具栏本身:ΔRGB(工具栏, 控制条) = 0.0;
 *  - 不透明档用与 CSS 同值的不透明色,ΔRGB = 0.0。
 * 主进程读不到 CSS 变量,下面的常量须与 packages/ui-tokens/src/tokens.css 同值。
 */
export type MaterialTier = 'acrylic' | 'off';

export const TOOLBAR_H = 52; // = --hmh-toolbar-h
/** = --hmh-bg-glass-solid(无材质时的玻璃不透明回退)。 */
export const GLASS_SOLID = { light: '#ebebf0', dark: '#29292b' } as const;
/** = --hmh-bg-window(内容层;acrylic 档须带 alpha 通道系统材质才透出)。 */
export const WINDOW_BG = { light: '#ffffff', dark: '#1e1e1e' } as const;

/** 与 Electron.TitleBarOverlay 同形,但三个字段都是必填(策略值确定,验收要逐字段读回)。 */
export interface ChromeStyle { color: string; symbolColor: string; height: number }

export function chromeFor(dark: boolean, tier: MaterialTier): ChromeStyle {
  return {
    color: tier === 'acrylic' ? '#00000000' : dark ? GLASS_SOLID.dark : GLASS_SOLID.light,
    symbolColor: dark ? '#ffffff' : '#000000',
    height: TOOLBAR_H,
  };
}

export function windowBgFor(dark: boolean, tier: MaterialTier): string {
  return tier === 'acrylic' ? `${dark ? WINDOW_BG.dark : WINDOW_BG.light}00` : dark ? WINDOW_BG.dark : WINDOW_BG.light;
}
