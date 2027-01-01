/**
 * UIVERIFY · 棒 POL2 步(2027-01-01):工作区的三处。
 *
 * 由 uiverify.ts 在 fake 模式下调用:完整验收里排在 keysetup 一节之后;迭代时 HMH_DESKTOP_UIVERIFY_SECTION=pol2 只跑这一段。
 *  1. 工作区菜单:三个前缀相同的很长路径的工作区 → 名字完整可读、路径一栏是所在位置的结尾、名字不小于菜单宽的 36%;深浅色各截一张。
 *  2. 添加工作区:输入框里填路径回车 → 成功提示、工作区弹出钮显示新加的、侧栏分组换到了它;同一个路径再添加 → 失败提示照旧。
 *  3. 「文件」页签:从当前工作区的根目录开始列(面包屑是它的路径);切换之后列的是新的根;
 *     当前工作区的目录不在了(内核 404)→ 退回列文件系统根,页签不停在「加载中」。
 * 工作区列表靠假主机的测试钩子摆(POST /api/fake/workspaces,POL3 起只动工作区列表 —— 以前走的 /api/fake/reset 会连带重置服务商与计数),
 * 每一步开头重新摆、末尾还原成默认;不依赖前面步骤留下的状态。
 * 证据图另存到 HMH_DESKTOP_UIVERIFY_EVIDENCE 指定的目录(没指定就不另存)。
 * pol3 一节(uiverify-pol3.ts)复用这里导出的 setTheme / settleMotion / settledShot / seedWorkspaces / restoreWorkspaces。
 */
import { evidenceShot, settledAfterReload } from './uiverify-wfb1-util.ts';
import { esc, globalKey, keyOn, type Pair, type StepContext } from './uiverify-util.ts';

const WS_BAR = '[data-testid="workspace-bar"]';
const WS_MENU = '[data-testid="ws-menu"]';
const WS_SELECT = '[data-testid="ws-select"]';
const WS_SELECT_MENU = '[data-testid="ws-select-menu"]';
const INSPECTOR = '[data-testid="inspector"]';
const SETTINGS = '[data-testid="settings-panel"]';
const DEEP = 'C:\\Users\\alice\\Documents\\projects';
interface Seed { name: string; path: string; shown: string }
/** 三个前缀相同的很长路径;名字刻意够长(自然宽度超过菜单宽的 36%),「名字没被挤」才量得出来。 */
const LONG: ReadonlyArray<Seed> = [
  { name: 'alpha-release-notes', path: `${DEEP}\\alpha\\alpha-release-notes`, shown: '…\\alpha' },
  { name: 'beta-picked-scripts', path: `${DEEP}\\beta\\beta-picked-scripts`, shown: '…\\beta' },
  { name: 'gamma-desktop-tools', path: `${DEEP}\\gamma\\gamma-desktop-tools`, shown: '…\\gamma' },
];
const DEMO: Seed = { name: 'demo-workspace', path: 'C:\\demo', shown: 'C:\\demo' };

const click = (ctx: StepContext, sel: string): Promise<unknown> => ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(sel)}); if(el) el.click(); return !!el; })()`);
const hostCall = (ctx: StepContext, method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<unknown> =>
  ctx.fakeRequest === undefined ? Promise.resolve(null) : ctx.fakeRequest(method, path, body);

/** 把假主机的工作区列表摆成给定的一组(current 指名谁当当前工作区,没指就是第一个),重载页面让界面重读。答复里带着列表(含 id)。 */
export async function seedWorkspaces(ctx: StepContext, items: ReadonlyArray<{ name: string; path: string }>, current?: string): Promise<Pair> {
  const r = (await hostCall(ctx, 'POST', '/api/fake/workspaces', { items, ...(current !== undefined ? { current } : {}) })) as { ok?: boolean; workspaces?: { items: Array<{ name: string }> } } | null;
  if (r === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
  if (r.ok !== true || r.workspaces === undefined) return [false, `假主机没收下工作区列表: ${JSON.stringify(r).slice(0, 200)}`];
  await settledAfterReload(ctx);
  const want = current ?? items[0]?.name ?? '';
  // 等界面把列表读回来:重载后到第一次 workspaces() 答复之前,工作区栏写着「加载中…」(只读一次会赶上这一拍)
  const shown = await ctx.waitFor('workspace bar shows the seeded current workspace', `var b=document.querySelector('${WS_BAR} .ws-bar-name'); var t=b ? b.textContent : ''; return {ok: t===${JSON.stringify(want)}, detail: '侧栏工作区栏显示「'+t+'」'};`, 8_000);
  return [shown[0], `列表 ${r.workspaces.items.map((w) => w.name).join('|')},当前工作区「${want}」; ${shown[1]}`];
}
export const restoreWorkspaces = (ctx: StepContext): Promise<unknown> => hostCall(ctx, 'POST', '/api/fake/workspaces', { items: 'default' });

/** 主题:设置 › 外观 里点一个选项(与 uiverify-main-narrow 的 setTheme 同一条路)。 */
export async function setTheme(ctx: StepContext, zh: string, en: string, want: string): Promise<Pair> {
  await globalKey(ctx, { key: ',', ctrlKey: true });
  const opened = await ctx.waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 5_000);
  if (!opened[0]) return opened;
  await ctx.clickTab(SETTINGS, 'appearance');
  const hit = (await ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('${SETTINGS} [data-testid="set-theme"] button')).find(function(x){ var t=x.textContent.trim(); return t===${JSON.stringify(zh)}||t===${JSON.stringify(en)}; }); if(b) b.click(); return !!b; })()`)) as boolean;
  await esc(ctx);
  await ctx.waitFor('settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
  return hit ? ctx.waitFor(`theme ${want}`, `return {ok: document.documentElement.dataset.theme===${JSON.stringify(want)}, detail: 'theme='+document.documentElement.dataset.theme};`, 5_000) : [false, `没有「${zh} / ${en}」这个主题选项`];
}

/* ---------- 1. 工作区菜单 ---------- */

/** 工作区菜单里带路径的那几行:名字与路径各占多宽、有没有被省略号砍(看 scrollWidth 与 overflow-x,不只看计算样式里的 ellipsis)。 */
const MENU_ROWS = `(function(){ var m=document.querySelector('${WS_MENU}'); if(!m) return JSON.stringify({found:false});
  var mr=m.getBoundingClientRect(), mw=mr.width;
  function cut(el){ return el.scrollWidth > el.clientWidth + 1; }
  function clips(el){ var o=getComputedStyle(el).overflowX; return o==='hidden' || o==='clip'; }
  var rows=[].slice.call(m.querySelectorAll('.menu-item')).filter(function(b){ return b.querySelector('.menu-meta'); }).map(function(b){
    var t=b.querySelector('.menu-text'), meta=b.querySelector('.menu-meta'), tail=b.querySelector('.menu-tail'), tw=t.getBoundingClientRect().width;
    return {name:t.textContent, textW:Math.round(tw*10)/10, share:Math.round(tw/mw*1000)/10, textCut:cut(t), textClips:clips(t), meta:meta.textContent, metaCut:cut(meta), metaClips:clips(meta), tailCut:cut(tail)};
  });
  return JSON.stringify({found:true, theme:document.documentElement.dataset.theme, menuW:Math.round(mw*10)/10,
    inWindow: mr.left>=-0.5 && mr.top>=-0.5 && mr.right<=window.innerWidth+0.5 && mr.bottom<=window.innerHeight+0.5, rows:rows}); })()`;
interface MenuRow { name: string; textW: number; share: number; textCut: boolean; textClips: boolean; meta: string; metaCut: boolean; metaClips: boolean; tailCut: boolean }
interface MenuState { found: boolean; theme?: string; menuW?: number; inWindow?: boolean; rows?: MenuRow[] }
const judgeMenu = (raw: string): { ok: boolean; theme: string; detail: string } => {
  const s = JSON.parse(raw) as MenuState;
  if (!s.found || s.rows === undefined) return { ok: false, theme: '?', detail: raw };
  const want = [...LONG, DEMO];
  const rowsOk = s.rows.length === want.length && s.rows.every((r, i) => {
    const w = want[i];
    return w !== undefined && r.name === w.name && r.meta === w.shown && !r.textCut && r.textClips && !r.metaCut && r.metaClips && !r.tailCut && (i >= LONG.length || r.share >= 36);
  });
  return { ok: rowsOk && s.inWindow === true, theme: s.theme ?? '?', detail: `菜单宽 ${s.menuW}(在窗口内=${s.inWindow}); ` + s.rows.map((r) => `${r.name}: 名字宽 ${r.textW} = 菜单宽的 ${r.share}%(省略号=${r.textCut}) 路径「${r.meta}」(省略号=${r.metaCut},整栏溢出=${r.tailCut})`).join('; ') };
};
async function readMenu(ctx: StepContext): Promise<{ ok: boolean; theme: string; detail: string }> {
  const open = await ctx.waitFor('ws menu open', `return {ok: !!document.querySelector('${WS_MENU}'), detail:'open'};`, 3_000);
  if (!open[0]) return { ok: false, theme: '?', detail: `工作区菜单: ${open[1]}` };
  return judgeMenu((await ctx.js(MENU_ROWS)) as string);
}
const openMenu = async (ctx: StepContext): Promise<{ ok: boolean; theme: string; detail: string }> => {
  await click(ctx, WS_BAR);
  return readMenu(ctx);
};
/** 入场的动效走完(菜单 120ms 淡入 + 缩放、Toast 滑入):断言在 DOM 上,刚挂上就成立,可这时候量到 / 截到的还是中间帧。 */
export const settleMotion = (ctx: StepContext): Promise<Pair> =>
  ctx.waitFor('entrance motion finished', `var running=document.getAnimations().filter(function(a){ return a.playState==='running' && a.effect && a.effect.getTiming().iterations!==Infinity; }); return {ok: running.length===0, detail: 'running='+running.length};`, 3_000);
export const settledShot = async (ctx: StepContext, file: string): Promise<string> => {
  const settled = await settleMotion(ctx);
  return `${await evidenceShot(ctx, file)}${settled[0] ? '' : `(动效没走完: ${settled[1]})`}`;
};

/* ---------- 2 / 3. 添加工作区与「文件」页签 ---------- */

const ADDED_PATH = 'C:\\fake\\pol2-added-ws';
/** 添加之后的界面:弹出钮显示谁、侧栏工作区栏显示谁、输入框、面包屑。 */
const WS_STATE = `(function(){ var pick=document.querySelector('${WS_SELECT} .pop-up-text'), bar=document.querySelector('${WS_BAR} .ws-bar-name'), input=document.querySelector('.ws-add');
  return JSON.stringify({picker: pick ? pick.textContent : null, bar: bar ? bar.textContent : null, input: input ? input.value : null, crumbs:(document.querySelector('.fs-path')||{}).textContent||null}); })()`;
const TOASTS = `[].slice.call(document.querySelectorAll('.toast')).map(function(t){ return t.textContent; })`;
const toastsAre = (needle: string): string => `var ts=${TOASTS}; return {ok: ts.some(function(t){ return t.indexOf(${JSON.stringify(needle)})>=0; }), detail: 'toasts='+JSON.stringify(ts)};`;
/** 「同一个路径再添加」的失败提示该有的样子:有一句逐字是「添加工作区失败:workspace already registered」,且没有任何提示带 JSON 的花括号。 */
const DUPLICATE_TOAST = '添加工作区失败:workspace already registered';
const toastVerdict = `(function(){ var ts=${TOASTS}; var exact=ts.indexOf(${JSON.stringify(DUPLICATE_TOAST)})>=0, bad=ts.filter(function(t){ return /[{}]/.test(t); });
  return JSON.stringify({ok: exact && bad.length===0, detail: 'toasts='+JSON.stringify(ts)+'(是内核那句原话='+exact+';带花括号的提示='+(bad.length===0 ? '无' : '有 ✗ '+JSON.stringify(bad))+')'}); })()`;
/** 「文件」页签现状:面包屑、列出来的行、是不是停在「加载中」;ok = 面包屑是指定路径、要有的行都在。 */
const FILES = (crumbs: string, rows: ReadonlyArray<string>): string => `(function(){ var cell=document.querySelector('.dock-group.fs-browser'); if(!cell) return JSON.stringify({found:false});
  var c=(cell.querySelector('.fs-path')||{}).textContent||'', rs=[].slice.call(cell.querySelectorAll('.fs-row')).map(function(r){ return r.textContent; }), hint=(cell.querySelector('.empty-hint')||{}).textContent||null, up=cell.querySelector('.fs-up');
  return JSON.stringify({found:true, crumbs:c, rows:rs, hint:hint, upDisabled: up ? up.disabled : null,
    ok: c===${JSON.stringify(crumbs)} && ${JSON.stringify(rows)}.every(function(n){ return rs.indexOf(n)>=0; }) && hint===null}); })()`;
const filesAre = (ctx: StepContext, label: string, crumbs: string, rows: ReadonlyArray<string>, ms = 6_000): Promise<Pair> => ctx.waitFor(label, `var s=JSON.parse(${FILES(crumbs, rows)}); return {ok: !!s.found && s.ok, detail: s.found ? ('面包屑='+s.crumbs+' 行='+s.rows.join('|')+(s.hint ? ' 提示='+s.hint : '')+' 上级钮禁用='+s.upDisabled) : 'no files group'};`, ms);

export async function runPol2Steps(ctx: StepContext): Promise<void> {
  const { js, step, waitFor } = ctx;
  await step('工作区菜单(POL2):三个前缀相同的很长路径的工作区 → 名字完整可读(没有省略号)、路径一栏是所在位置的结尾(…\\alpha 这种,没有被省略号再砍)、名字不小于菜单宽的 36%;短路径照旧原样;深色、浅色各量一遍各截一张图', async () => {
    const pref0 = (await js(`localStorage.getItem('hmh.theme')`)) as string | null;
    const theme0 = (await js(`document.documentElement.dataset.theme`)) as string;
    try {
      const seeded = await seedWorkspaces(ctx, [...LONG, DEMO], DEMO.name);
      if (!seeded[0]) return seeded;
      const notes: string[] = [];
      let ok = true;
      const shots: string[] = [];
      for (const [label, zh, en, want] of [['深色', '深色', 'Dark', 'dark'], ['浅色', '浅色', 'Light', 'light']] as const) {
        const theme = await setTheme(ctx, zh, en, want);
        if (!theme[0]) { ok = false; notes.push(`${label}主题: ${theme[1]}`); break; }
        const read = await openMenu(ctx);
        ok = ok && read.ok && read.theme === want;
        shots.push(`${label}: ${await settledShot(ctx, `pol2-workspace-menu-${want}.png`)}`);
        notes.push(`${label}(${read.theme}): ${read.detail}${read.ok ? '' : ' ✗'}`);
        await esc(ctx);
        await waitFor('ws menu closed', `return {ok: !document.querySelector('${WS_MENU}'), detail:'closed'};`, 3_000);
      }
      return [ok, `${seeded[1]}; ${notes.join('; ')}; 证据图: ${shots.join(' / ')}`];
    } finally {
      // 还原主题偏好(这一步里切过)与工作区列表
      await esc(ctx).catch(() => undefined);
      try {
        const [zh, en, want] = pref0 === 'light' ? ['浅色', 'Light', 'light'] : pref0 === 'dark' ? ['深色', 'Dark', 'dark'] : ['跟随系统', 'System', theme0];
        await setTheme(ctx, zh, en, want);
      } catch { /* 还原尽力而为 */ }
      await restoreWorkspaces(ctx);
    }
  });

  await step('添加工作区(POL2):「文件」页签的输入框里填一个绝对路径、回车 → 成功提示「已添加工作区「…」」、输入框清空、工作区弹出钮显示的是新加的这个、侧栏分组换到了它、「文件」页签列的是它的根目录;同一个路径再添加一次 → 失败提示是内核那句原话「添加工作区失败:workspace already registered」,不是一整串 JSON', async () => {
    try {
      const seeded = await seedWorkspaces(ctx, [DEMO], DEMO.name);
      if (!seeded[0]) return seeded;
      await ctx.clickTab(INSPECTOR, 'files');
      const ready = await waitFor('workspace picker and the add box', `var i=document.querySelector('.ws-add'), s=document.querySelector('${WS_SELECT}'); return {ok: !!i && !!s, detail: 'input='+(!!i)+' select='+(!!s)};`, 5_000);
      if (!ready[0]) return ready;
      await ctx.typeInto('.ws-add', ADDED_PATH);
      await keyOn(ctx, "document.querySelector('.ws-add')", { key: 'Enter' });
      const toast = await waitFor('success toast', toastsAre('已添加工作区「pol2-added-ws」'), 5_000);
      const state = JSON.parse((await js(WS_STATE)) as string) as { picker: string | null; bar: string | null; input: string | null; crumbs: string | null };
      const files = await filesAre(ctx, 'files tab lists the new workspace root', ADDED_PATH, ['README.md', 'package.json']);
      // 新会话建在当前工作区里 → 侧栏按工作区分组,它所在的组就是新工作区,而且排在最前(当前工作区组置顶)
      await globalKey(ctx, { key: 'n', ctrlKey: true });
      const group = await waitFor('the new session sits in the new workspace group, on top', `
        var row=document.querySelector('.session-row.active'), g=row ? row.closest('.ws-group') : null, first=document.querySelector('.ws-group');
        return {ok: !!g && g===first && (g.querySelector('.ws-group-name')||{}).textContent==='pol2-added-ws', detail: 'active='+!!row+' group='+(g ? (g.querySelector('.ws-group-name')||{}).textContent : 'none')+' first='+(!!g && g===first)};`, 5_000);
      const shot = await settledShot(ctx, 'pol2-add-workspace.png');
      // 同一个路径再添加一次,假主机回 409(workspace already registered):失败提示是内核那句原话,不是一整串 JSON(POL3)。
      // 先等「失败提示出现了」再逐字比:提示条 4 秒后自己没了,等逐字相等的话红了也看不到它当时写的是什么
      await ctx.typeInto('.ws-add', ADDED_PATH);
      await keyOn(ctx, "document.querySelector('.ws-add')", { key: 'Enter' });
      const failed = await waitFor('error toast for the duplicate', toastsAre('添加工作区失败:'), 5_000);
      const verdict = JSON.parse((await js(toastVerdict)) as string) as { ok: boolean; detail: string };
      const after = JSON.parse((await js(WS_STATE)) as string) as { picker: string | null; input: string | null };
      const ok = toast[0] && state.picker === 'pol2-added-ws' && state.bar === 'pol2-added-ws' && state.input === '' && files[0] && group[0] && failed[0] && verdict.ok && after.picker === 'pol2-added-ws';
      return [ok, `${seeded[1]}; 成功提示: ${toast[1]}; 添加之后: ${JSON.stringify(state)}; 「文件」页签: ${files[1]}; 侧栏分组: ${group[1]}; 证据图: ${shot}; 同一个路径再添加: ${verdict.detail},弹出钮仍是「${after.picker}」`];
    } finally {
      await restoreWorkspaces(ctx);
    }
  });

  await step('「文件」页签(POL2):切到页签时列的是当前工作区根目录下的内容、面包屑是它的路径(不再先列文件系统根);「上级」在工作区根上能往上走;切换工作区之后列的是新工作区的根目录;当前工作区的目录不在了(内核 404)→ 退回列文件系统根、面包屑是「(选择工作区根)」,页签不停在「加载中」', async () => {
    try {
      const seeded0 = await seedWorkspaces(ctx, [DEMO], DEMO.name);
      if (!seeded0[0]) return seeded0;
      await ctx.clickTab(INSPECTOR, 'files');
      const first = await filesAre(ctx, 'files tab lists the workspace root', DEMO.path, ['README.md', 'package.json', 'src']);
      // 工作区根上「上级」钮是可点的(内核给了上级目录),点了到盘符根
      let up: Pair = [false, '没量(页签没列到工作区根)'];
      if (first[0]) {
        await click(ctx, '.fs-up');
        up = await filesAre(ctx, 'up from the workspace root lands on the drive root', 'C:\\', ['README.md', 'package.json']);
      }
      const upOk = up[0];
      const upNote = up[1];
      // 切换工作区:列表摆成 A(当前)与 B,切到页签先列 A;经弹出钮切到 B → 列的是 B 的根
      const A = { name: 'alpha-notes', path: `${DEEP}\\alpha\\alpha-notes` };
      const B = { name: 'beta-tools', path: `${DEEP}\\beta\\beta-tools` };
      const seeded = await seedWorkspaces(ctx, [A, B], A.name);
      if (!seeded[0]) return seeded;
      await ctx.clickTab(INSPECTOR, 'files');
      const a = await filesAre(ctx, 'files tab lists the current workspace root', A.path, ['README.md', 'package.json']);
      const shot = await settledShot(ctx, 'pol2-files-tab-workspace-root.png');
      await click(ctx, WS_SELECT);
      const menu = await waitFor('workspace picker menu', `var m=document.querySelector('${WS_SELECT_MENU}'); return {ok: !!m, detail:'open'};`, 3_000);
      if (!menu[0]) return [false, `${seeded[1]}; 列当前工作区 A: ${a[1]}; 弹出菜单: ${menu[1]}`];
      await js(`(function(){ var it=[].slice.call(document.querySelectorAll('${WS_SELECT_MENU} [role="menuitem"]')).find(function(x){ return x.textContent.indexOf('beta-tools')>=0; }); if(it) it.click(); return !!it; })()`);
      const b = await filesAre(ctx, 'after the switch the tab lists the new workspace root', B.path, ['README.md', 'package.json']);
      // 当前工作区的目录不在了:内核 404 → 退回列文件系统根(假主机的根列表里是 demo-workspace),不停在「加载中」
      const gone = await seedWorkspaces(ctx, [{ name: 'missing-ws', path: 'C:\\gone\\missing-ws' }]);
      if (!gone[0]) return gone;
      await ctx.clickTab(INSPECTOR, 'files');
      const c = await filesAre(ctx, 'a missing workspace dir falls back to the filesystem root', '(选择工作区根)', ['demo-workspace']);
      return [first[0] && upOk && a[0] && b[0] && c[0], `默认工作区: ${first[1]}; 工作区根上的「上级」: ${upNote}; 列当前工作区 A: ${a[1]}(证据图: ${shot}); 经弹出钮切到 B 之后: ${b[1]}; 目录不在了(404): ${c[1]}`];
    } finally {
      await restoreWorkspaces(ctx);
    }
  });
}
