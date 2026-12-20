/** 结构导出 / 证据图库共用的小工具与选项类型(页面侧驱动 + 一次采集)。 */
import { basename, join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { dumpDomJs, type RegionSelector } from './parity-dump-dom.ts';
import { GALLERY_SURFACES, PARITY_SURFACES } from './parity-surfaces.ts';
import { validateParityDoc, type ParityDoc, type ParityRegion } from './parity-schema.ts';
import type { Pair, StepContext } from './uiverify-util.ts';

export type Theme = 'light' | 'dark';
export interface Options {
  theme: Theme;
  lang: 'zh' | 'en';
  /** 目标内容区尺寸(图库的窄窗界面例外,以页面实际为准) */
  w: number;
  h: number;
  outDir: string;
  /** 要采集的界面 id;流程仍会完整走一遍(向导必须走完才进得了主界面) */
  only: readonly string[];
  /** 输出文件名前缀:parity → win-,图库 → apple- */
  prefix: string;
}
export type Capture = (surface: string) => Promise<Pair>;

const q = JSON.stringify;
export const present = (ctx: StepContext, sel: string, ms: number): Promise<Pair> =>
  ctx.waitFor(`present ${sel}`, `return {ok: !!document.querySelector('${sel}'), detail: document.querySelector('${sel}') ? 'present' : 'absent'};`, ms);
export const gone = (ctx: StepContext, sel: string, ms: number): Promise<Pair> =>
  ctx.waitFor(`gone ${sel}`, `return {ok: !document.querySelector('${sel}'), detail: document.querySelector('${sel}') ? 'still open' : 'gone'};`, ms);
export const click = (ctx: StepContext, sel: string): Promise<unknown> =>
  ctx.js(`(function(){ var e=document.querySelector('${sel}'); if(e) e.click(); return !!e; })()`);
/** 在 scope 内按可见文字(中 / 英任一)找按钮并点。 */
export const clickText = (ctx: StepContext, scope: string, zh: string, en: string): Promise<boolean> =>
  ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('${scope} button')).find(function(x){ var t=x.textContent||''; return t.indexOf(${q(zh)})>=0 || t.indexOf(${q(en)})>=0; }); if(b) b.click(); return !!b; })()`) as Promise<boolean>;
export const activeSession = (ctx: StepContext): Promise<string> =>
  ctx.js(`(function(){ var r=document.querySelector('.session-row.active'); return r ? (r.dataset.sessionId||'') : ''; })()`) as Promise<string>;

/** 截内容区并缩放到 w×h(与 viewport 一致)。刚重载 / 被遮挡时合成器还不出帧,capturePage 会抛 UnknownVizError:等一帧再试。
 *  截图前先收起 Tooltip:菜单关闭时焦点回到触发钮,若之前按过键,程序化聚焦会触发 :focus-visible 的即时提示,残留在后面的截图里。 */
export async function snap(ctx: StepContext, w: number, h: number): Promise<Buffer> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await ctx.js(`window.dispatchEvent(new Event('scroll')); new Promise(function(r){ requestAnimationFrame(function(){ r(true); }); })`);
      const img = await ctx.win.webContents.capturePage();
      if (!img.isEmpty()) return img.resize({ width: w, height: h }).toPNG();
    } catch (err) {
      if (attempt >= 6) throw err;
    }
    await ctx.sleep(300);
  }
}

/** 采集一个界面:导出 → 自校验 → 写 JSON 与同尺寸 PNG。不在 only 里的界面直接跳过。 */
export async function capture(ctx: StepContext, surface: string, o: Options): Promise<Pair> {
  if (!o.only.includes(surface)) return [true, 'skipped'];
  const regions: ReadonlyArray<RegionSelector> | undefined = PARITY_SURFACES[surface] ?? GALLERY_SURFACES[surface];
  if (regions === undefined) return [false, `unknown surface: ${surface}`];
  let parsed: { regions: ParityRegion[]; missing: string[] };
  try {
    parsed = JSON.parse((await ctx.js(dumpDomJs(regions))) as string) as typeof parsed;
  } catch (err) {
    return [false, `dump failed: ${String(err).slice(0, 160)}`];
  }
  if (parsed.missing.length > 0) return [false, `region root missing: ${parsed.missing.join(', ')}`];
  // 视口 = 页面当前实际内容区(图库的窄窗界面不是 o.w × o.h)
  const vp = JSON.parse((await ctx.js(`JSON.stringify({ w: window.innerWidth, h: window.innerHeight })`)) as string) as { w: number; h: number };
  const doc: ParityDoc = { platform: 'windows', theme: o.theme, viewport: vp, regions: parsed.regions };
  const errs = validateParityDoc(doc);
  if (errs.length > 0) return [false, `schema: ${errs.slice(0, 3).join('; ')}`];
  const base = join(o.outDir, `${o.prefix}-${surface}-${o.theme}${o.lang === 'en' ? '-en' : ''}`);
  await writeFile(`${base}.json`, `${JSON.stringify(doc, null, 2)}\n`);
  await writeFile(`${base}.png`, await snap(ctx, vp.w, vp.h));
  const items = doc.regions.reduce((sum, x) => sum + x.items.length, 0);
  const detail = `items=${items} ${doc.regions.map((x) => `${x.id}:${x.items.length}`).join(' ')} file=${basename(base)}.json/.png`;
  console.log(`PARITY-DUMP surface=${surface} theme=${o.theme} lang=${o.lang} viewport=${vp.w}x${vp.h} ${detail}`);
  return [items > 0, detail];
}

export const needsWizardConstruction = (): Pair => [false, 'skipped: wizard surfaces need the construction mode (HMH_DESKTOP_UIVERIFY_WIZARD=fake + fake host)'];
export const wizardConstructed = (): boolean => process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'fake' && process.env.HMH_DESKTOP_FAKE === '1';
