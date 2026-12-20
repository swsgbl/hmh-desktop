/**
 * 结构导出 · 向导六个界面。运行在 UIVERIFY 的向导构造模式下(HMH_DESKTOP_UIVERIFY_WIZARD=fake + fake host):
 * 启动即弹向导,检测可伪造(FAKE_DETECT_FOUND=1 → "检测到已装"三选项),安装为模拟进度(不落盘、不发 done)。
 */
import { globalKey, type StepContext } from './uiverify-util.ts';
import { click, clickText, gone, needsWizardConstruction, present, wizardConstructed, type Capture, type Options } from './parity-util.ts';

export async function wizardFlow(ctx: StepContext, o: Options, capture: Capture): Promise<void> {
  const t = o.theme;
  await ctx.step(`parity ${t}: wizard-welcome`, async () => {
    if (!wizardConstructed()) return needsWizardConstruction();
    const w = await present(ctx, '.wizard-card.wizard-page-welcome', 15_000);
    if (!w[0]) return [false, `wizard not shown: ${w[1]}`];
    await ctx.sleep(500);
    return capture('wizard-welcome');
  });
  await ctx.step(`parity ${t}: wizard-detect`, async () => {
    if (!wizardConstructed()) return needsWizardConstruction();
    process.env.HMH_DESKTOP_UIVERIFY_FAKE_DETECT_FOUND = '1';
    await clickText(ctx, '.wizard-card', '开始配置', 'Start setup');
    const d = await ctx.waitFor('detect page', `var p=document.querySelector('.wizard-page-detect'); var n=p?p.querySelectorAll('.wizard-opt').length:0; return {ok: n===3, detail:'options='+n};`, 8_000);
    if (!d[0]) return d;
    await ctx.sleep(300);
    return capture('wizard-detect');
  });
  await ctx.step(`parity ${t}: wizard-select`, async () => {
    if (!wizardConstructed()) return needsWizardConstruction();
    await clickText(ctx, '.wizard-card', '仍要下载新版', 'Download a fresh copy instead');
    const s = await ctx.waitFor('select page', `var p=document.querySelector('.wizard-page-select'); var n=p?p.querySelectorAll('.wizard-opt').length:0; return {ok: n===3, detail:'options='+n};`, 6_000);
    if (!s[0]) return s;
    await ctx.sleep(300);
    return capture('wizard-select');
  });
  // 安装页取"未检测到 → 自动安装"路径(首启最常见,且只有这一态带说明横幅与两个切换链接);
  // 从选择页主动进入的安装态没有横幅,也无法在模拟安装下继续前进
  await ctx.step(`parity ${t}: wizard-install`, async () => {
    if (!wizardConstructed()) return needsWizardConstruction();
    await clickText(ctx, '.wizard-card .wizard-footer', '取消', 'Cancel');
    const closed = await gone(ctx, '.wizard-overlay', 5_000);
    if (!closed[0]) return [false, `cancel: ${closed[1]}`];
    process.env.HMH_DESKTOP_UIVERIFY_FAKE_DETECT_FOUND = undefined;
    await globalKey(ctx, { key: 'p', ctrlKey: true, shiftKey: true });
    const settings = await present(ctx, '[data-testid="settings-panel"]', 5_000);
    if (!settings[0]) return [false, `settings (wizard re-entry): ${settings[1]}`];
    await ctx.clickTab('[data-testid="settings-panel"]', 'kernel');
    await click(ctx, '[data-testid="rerun-wizard"]');
    const reopened = await present(ctx, '.wizard-card.wizard-page-welcome', 6_000);
    if (!reopened[0]) return [false, `wizard re-entry: ${reopened[1]}`];
    await clickText(ctx, '.wizard-card', '开始配置', 'Start setup');
    const i = await present(ctx, '.wizard-page-install .wizard-progress', 12_000);
    if (!i[0]) return i;
    await ctx.sleep(900);
    return capture('wizard-install');
  });
  await ctx.step(`parity ${t}: wizard-config`, async () => {
    if (!wizardConstructed()) return needsWizardConstruction();
    // fake host 已有密钥,配置页会在 500ms 后自动跳到完成页:把这一拍延长到 1500ms 留给采集(只影响本测试页)
    await ctx.js(`(function(){ if (window.__paritySt) return; window.__paritySt = window.setTimeout; window.setTimeout = function(fn, ms){ return window.__paritySt.apply(window, [fn, ms === 500 ? 1500 : ms].concat([].slice.call(arguments, 2))); }; })()`);
    await clickText(ctx, '.wizard-page-install', '改用内置精简内核', 'Use the built-in kernel instead');
    const c = await present(ctx, '.wizard-card.wizard-page-config', 6_000);
    if (!c[0]) return c;
    await ctx.sleep(250);
    return capture('wizard-config');
  });
  await ctx.step(`parity ${t}: wizard-done`, async () => {
    if (!wizardConstructed()) return needsWizardConstruction();
    const d = await present(ctx, '.wizard-card.wizard-page-done', 6_000);
    if (!d[0]) return d;
    await ctx.js(`(function(){ if (window.__paritySt) { window.setTimeout = window.__paritySt; window.__paritySt = null; } })()`);
    await ctx.sleep(300);
    const shot = await capture('wizard-done');
    await clickText(ctx, '.wizard-card', '开始使用', 'Start using');
    const closed = await gone(ctx, '.wizard-overlay', 5_000);
    return [shot[0] && closed[0], `${shot[1]}; close: ${closed[1]}`];
  });
}
