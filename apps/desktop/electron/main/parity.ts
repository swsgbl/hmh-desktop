/**
 * 双端 1:1 结构导出 + 同尺寸截图(对照表 docs/prompts/parity-matrix-v7.md §3;棒 W-P)。
 * HMH_DESKTOP_UIVERIFY_SECTION=parity 时由 uiverify.ts 调用;驱动:node scripts/parity-dump.mjs / scripts/apple-gallery.mjs。
 * 流程(每个主题一遍):重载到该主题 → 向导六界面(构造态下启动即弹)→ 主界面数据 → 菜单 / 检查器 / 设置 / 浮层
 * → (图库模式)空状态 / 拖放 / 审批卡 / 窄窗 / 失焦 / 空闲采样。每个界面:页面内 DOM 遍历导出区域结构
 * (parity-dump-dom.ts)→ 按 parity-schema.ts 自校验 → 写 JSON 与同尺寸 PNG。全程 fake host,不碰磁盘与网络。
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { galleryFlow } from './parity-gallery.ts';
import { GALLERY_SURFACE_IDS, PARITY_SURFACE_IDS, SETTINGS, SETTINGS_TABS, DOCK } from './parity-surfaces.ts';
import { activeSession, capture, click, gone, present, type Capture, type Options, type Theme } from './parity-util.ts';
import { wizardFlow } from './parity-wizard.ts';
import { esc, globalKey, keyOn, normalizeSidebar, type Pair, type StepContext } from './uiverify-util.ts';

const MD = {
  zh: ['改动已完成,小结如下:', '', '## 说明', '', '- 新增 `parseBlocks` 解析器', '- 代码块带拷贝按钮', '', '```ts', 'export const answer = 42;', '```'].join('\n'),
  en: ['Done. Summary of the change:', '', '## Notes', '', '- Added the `parseBlocks` parser', '- Code blocks get a copy button', '', '```ts', 'export const answer = 42;', '```'].join('\n'),
} as const;

/** 主界面数据:新会话 + 一轮带工具的示例任务(用户气泡 / 工具行 / 回答 / 回合汇总)。 */
async function seedStream(ctx: StepContext, lang: 'zh' | 'en'): Promise<Pair> {
  await ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('.runtime-guide button')).find(function(x){ return /演示|demo/i.test(x.textContent); }); if(b) b.click(); })()`);
  if ((await activeSession(ctx)) === '') await globalKey(ctx, { key: 'n', ctrlKey: true });
  const en = await ctx.waitFor('composer enabled', `var t=document.querySelector('.composer textarea'); return {ok: !!t && t.disabled===false, detail:'enabled='+(t?!t.disabled:false)};`, 6_000);
  if (!en[0]) return en;
  const sid = await activeSession(ctx);
  if (sid === '' || ctx.fakeEmit === undefined) return [false, 'no active session or fakeEmit'];
  const runId = `parity-${Date.now()}`;
  const task = lang === 'en' ? 'Add a code block with a copy button' : '给代码块加一个拷贝按钮';
  await ctx.fakeEmit(sid, runId, 'run.started', { task, mode: 'auto' });
  await ctx.fakeEmit(sid, runId, 'tool.started', { name: 'read_file', argsPreview: JSON.stringify({ path: 'README.md' }) });
  await ctx.fakeEmit(sid, runId, 'tool.completed', { name: 'read_file', isError: false, outputPreview: '# demo workspace' });
  await ctx.fakeEmit(sid, runId, 'run.completed', { text: MD[lang], turns: 1, toolUses: 1 });
  return ctx.waitFor('stream seeded', `var a=[].slice.call(document.querySelectorAll('.turn.assistant')).filter(function(x){ return x.textContent.indexOf('parseBlocks')>=0; }); return {ok: a.length>=1, detail:'assistant='+a.length};`, 8_000);
}

/** 菜单类界面:点触发钮 → 采集 → Esc 关闭。 */
async function menuSurface(ctx: StepContext, surface: string, btn: string, menuId: string, o: Options, capture: Capture): Promise<void> {
  await ctx.step(`parity ${o.theme}: ${surface}`, async () => {
    await click(ctx, btn);
    const open = await present(ctx, `[data-testid="${menuId}"]`, 4_000);
    if (!open[0]) return [false, `menu not open (${btn}): ${open[1]}`];
    await ctx.sleep(250);
    const shot = await capture(surface);
    await esc(ctx);
    const closed = await gone(ctx, `[data-testid="${menuId}"]`, 3_000);
    return [shot[0] && closed[0], `${shot[1]}; close: ${closed[1]}`];
  });
}

async function mainSurfaces(ctx: StepContext, o: Options, capture: Capture): Promise<void> {
  const t = o.theme;
  await ctx.step(`parity ${t}: main`, async () => {
    const seeded = await seedStream(ctx, o.lang);
    if (!seeded[0]) return seeded;
    await ctx.sleep(300);
    return capture('main');
  });
  await menuSurface(ctx, 'title-menu', '[data-testid="doc-menu-btn"]', 'doc-menu', o, capture);
  await menuSurface(ctx, 'more-menu', '[data-testid="more-menu-btn"]', 'more-menu', o, capture);
  await menuSurface(ctx, 'workspace-menu', '[data-testid="ws-menu-btn"]', 'ws-menu', o, capture);
  await menuSurface(ctx, 'model-menu', '[data-testid="model-picker"]', 'model-menu', o, capture);
  if (o.only.includes('session-menu')) {
    await ctx.step(`parity ${t}: session-menu`, async () => {
      await ctx.js(`(function(){ var r=document.querySelector('.session-row.active'); if(r) r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:220,clientY:220})); })()`);
      const open = await present(ctx, '[data-testid="session-menu"] [role="menuitem"]', 4_000);
      if (!open[0]) return [false, `session menu not open: ${open[1]}`];
      await ctx.sleep(250);
      const shot = await capture('session-menu');
      await esc(ctx);
      const closed = await gone(ctx, '[data-testid="session-menu"]', 3_000);
      return [shot[0] && closed[0], `${shot[1]}; close: ${closed[1]}`];
    });
  }
  if (o.only.includes('composer-menu')) {
    await ctx.step(`parity ${t}: composer-menu`, async () => {
      await keyOn(ctx, `document.querySelector('[data-testid="composer-add"]')`, { key: 'ArrowDown' });
      const open = await present(ctx, '[data-testid="composer-menu"]', 4_000);
      if (!open[0]) return [false, `composer menu not open: ${open[1]}`];
      await ctx.sleep(250);
      const shot = await capture('composer-menu');
      await esc(ctx);
      const closed = await gone(ctx, '[data-testid="composer-menu"]', 3_000);
      return [shot[0] && closed[0], `${shot[1]}; close: ${closed[1]}`];
    });
  }
  if (DOCK.some((tab) => o.only.includes(`inspector-${tab}`))) {
    await ctx.step(`parity ${t}: inspector tabs`, async () => {
      if (!(await ctx.js(`!!document.querySelector('[data-testid="inspector"]')`))) await click(ctx, '[data-testid="inspector-toggle"]');
      const open = await present(ctx, '[data-testid="inspector"]', 4_000);
      if (!open[0]) return [false, `inspector not open: ${open[1]}`];
      const shots: Pair[] = [];
      for (const tab of DOCK) {
        await ctx.clickTab('[data-testid="inspector"]', tab);
        const on = await ctx.waitFor(`tab ${tab} active`, `var b=document.querySelector('[data-testid="inspector"] [data-tab="${tab}"]'); return {ok: !!b && b.getAttribute('aria-selected')==='true', detail:'selected='+(b?b.getAttribute('aria-selected'):'none')};`, 4_000);
        await ctx.sleep(500);
        shots.push(on[0] ? await capture(`inspector-${tab}`) : on);
      }
      return [shots.every((s) => s[0]), shots.map((s) => s[1]).join('; ')];
    });
  }
}

async function overlaySurfaces(ctx: StepContext, o: Options, capture: Capture): Promise<void> {
  const want = (surface: string): boolean => o.only.includes(surface);
  const t = o.theme;
  // 背景收成默认态:面板类界面的背景里检查器不要停在上一界面留下的页签
  if (SETTINGS.some((tab) => want(`settings-${tab}`)) || want('palette') || want('shortcuts') || want('toast')) await ctx.clickTab('[data-testid="inspector"]', 'overview');
  if (SETTINGS.some((tab) => want(`settings-${tab}`))) {
    await ctx.step(`parity ${t}: settings tabs`, async () => {
      await globalKey(ctx, { key: ',', ctrlKey: true });
      const open = await present(ctx, '[data-testid="settings-panel"]', 5_000);
      if (!open[0]) return [false, `settings not open: ${open[1]}`];
      const shots: Pair[] = [];
      for (const tab of SETTINGS) {
        await ctx.clickTab('[data-testid="settings-panel"]', tab);
        const on = await ctx.waitFor(`settings tab ${tab}`, `var b=document.querySelector('${SETTINGS_TABS} [data-tab="${tab}"]'); return {ok: !!b && b.getAttribute('aria-selected')==='true', detail:'selected='+(b?b.getAttribute('aria-selected'):'none')};`, 4_000);
        await ctx.sleep(350);
        shots.push(on[0] ? await capture(`settings-${tab}`) : on);
      }
      await esc(ctx);
      const closed = await gone(ctx, '[data-testid="settings-body"]', 3_000);
      return [closed[0] && shots.every((s) => s[0]), `${shots.map((s) => s[1]).join('; ')}; close: ${closed[1]}`];
    });
  }
  for (const [surface, key, sel] of [['palette', 'k', '.cmdk.spotlight'], ['shortcuts', '/', '.cmdk.shortcuts']] as const) {
    if (!want(surface)) continue;
    await ctx.step(`parity ${t}: ${surface}`, async () => {
      await globalKey(ctx, { key, ctrlKey: true });
      const open = await present(ctx, sel, 5_000);
      if (!open[0]) return [false, `${surface} not open: ${open[1]}`];
      await ctx.sleep(300);
      const shot = await capture(surface);
      await esc(ctx);
      const closed = await gone(ctx, sel, 3_000);
      return [shot[0] && closed[0], `${shot[1]}; close: ${closed[1]}`];
    });
  }
  if (want('toast')) {
    await ctx.step(`parity ${t}: toast`, async () => {
      await click(ctx, '[data-testid="model-picker"]');
      const menuOpen = await present(ctx, '[data-testid="model-menu"] [role="menuitem"]', 4_000);
      if (!menuOpen[0]) return [false, `model menu not open: ${menuOpen[1]}`];
      await ctx.js(`(function(){ var it=document.querySelector('[data-testid="model-menu"] [role="menuitem"]'); if(it) it.click(); })()`);
      const shown = await present(ctx, '[data-testid="toast"]', 5_000);
      if (!shown[0]) return [false, `toast not shown: ${shown[1]}`];
      await ctx.sleep(250);
      const shot = await capture('toast');
      const left = await gone(ctx, '[data-testid="toast"]', 6_000);
      return [shot[0] && left[0], `${shot[1]}; auto-dismiss: ${left[1]}`];
    });
  }
}

/** 内容区调到 w×h(先放宽最小尺寸),以页面 innerWidth / innerHeight 为准。 */
async function fitContent(ctx: StepContext, w: number, h: number): Promise<Pair> {
  try { ctx.win.setMinimumSize(320, 360); ctx.win.setContentSize(w, h); } catch { /* best effort */ }
  return ctx.waitFor(`content ${w}x${h}`, `return {ok: Math.abs(window.innerWidth-${w})<=1 && Math.abs(window.innerHeight-${h})<=1, detail:'inner='+window.innerWidth+'x'+window.innerHeight};`, 5_000);
}

export async function runParity(ctx: StepContext): Promise<void> {
  const env = process.env;
  const outDir = env.HMH_DESKTOP_PARITY_OUT ?? join(process.cwd(), 'evidence', 'parity');
  const size = /^(\d+)x(\d+)$/.exec(env.HMH_DESKTOP_PARITY_SIZE ?? '1160x696');
  const themeRaw = env.HMH_DESKTOP_PARITY_THEME ?? 'all';
  const themes = (themeRaw === 'all' ? ['light', 'dark'] : themeRaw.split(',')).filter((x): x is Theme => x === 'light' || x === 'dark');
  const lang = env.HMH_DESKTOP_PARITY_LANG === 'en' ? 'en' : 'zh';
  const gallery = env.HMH_DESKTOP_PARITY_GALLERY === '1';
  const prefix = gallery ? 'apple' : 'win';
  const onlyRaw = (env.HMH_DESKTOP_PARITY_SURFACE ?? 'all').split(',').filter((s) => s !== '');
  const known = new Set(gallery ? [...PARITY_SURFACE_IDS, ...GALLERY_SURFACE_IDS] : PARITY_SURFACE_IDS);
  const unknown = onlyRaw.filter((s) => s !== 'all' && !known.has(s));
  await mkdir(outDir, { recursive: true });
  await ctx.step('parity: arguments', async () => {
    if (size === null || themes.length === 0) return [false, `bad --size or --theme (size=${env.HMH_DESKTOP_PARITY_SIZE ?? ''} theme=${env.HMH_DESKTOP_PARITY_THEME ?? ''})`];
    return unknown.length === 0 ? [true, `size=${size[0]}x${size[1]} themes=${themes.join(',')} lang=${lang} gallery=${gallery}`] : [false, `unknown surface: ${unknown.join(', ')} (known: ${[...PARITY_SURFACE_IDS, ...GALLERY_SURFACE_IDS].join(', ')})`];
  });
  if (size === null || themes.length === 0 || unknown.length > 0) return;
  const only = onlyRaw.includes('all') ? [...PARITY_SURFACE_IDS] : onlyRaw;
  // 快照整份 localStorage:流程会改主题 / 语言,意外时还可能改到别的偏好;结束时逐键还原(多出的删、少的补、改的写回)
  const saved = (await ctx.js(`(function(){ var o = {}; for (var i = 0; i < localStorage.length; i += 1) { var k = localStorage.key(i); o[k] = localStorage.getItem(k); } return JSON.stringify(o); })()`)) as string;
  try {
    for (const theme of themes) {
      const o: Options = { theme, lang, w: Number(size[1]), h: Number(size[2]), outDir, only, prefix };
      const captureFor = (surface: string): Promise<Pair> => capture(ctx, surface, o);
      await ctx.step(`parity ${theme}: viewport`, async () => {
        await ctx.js(`(function(){ localStorage.setItem('hmh.theme', ${JSON.stringify(theme)}); ${lang === 'en' ? "localStorage.setItem('hmh.locale', 'en');" : "localStorage.removeItem('hmh.locale');"} })()`);
        const loaded = new Promise<void>((resolve) => ctx.win.webContents.once('did-finish-load', () => resolve()));
        ctx.win.webContents.reload();
        await loaded;
        await ctx.waitFor('host ready after reload', `return {ok: !!document.querySelector('.host-dot.on'), detail:'host='+(document.querySelector('.host-dot.on')?'ready':'starting')};`, 20_000);
        const norm = await normalizeSidebar(ctx);
        if (!norm[0]) return [false, `sidebar normalize: ${norm[1]}`];
        return fitContent(ctx, o.w, o.h);
      });
      await wizardFlow(ctx, o, captureFor);
      await mainSurfaces(ctx, o, captureFor);
      await overlaySurfaces(ctx, o, captureFor);
      if (gallery) await galleryFlow(ctx, o, captureFor);
    }
  } finally {
    process.env.HMH_DESKTOP_UIVERIFY_FAKE_DETECT_FOUND = undefined;
    await ctx.js(`(function(){ try { var p = JSON.parse(${JSON.stringify(saved)});
      var extra = []; for (var i = 0; i < localStorage.length; i += 1) { var k = localStorage.key(i); if (!(k in p)) extra.push(k); }
      extra.forEach(function(k){ localStorage.removeItem(k); });
      Object.keys(p).forEach(function(k){ if (localStorage.getItem(k) !== p[k]) localStorage.setItem(k, p[k]); });
    } catch (e) { /* 还原失败不影响已写出的结果 */ } return true; })()`).catch(() => undefined);
  }
}
