/**
 * UIVERIFY · 棒 POL3 步(2027-01-01):工作区可以移除。
 *
 * 由 uiverify.ts 在 fake 模式下调用:完整验收里排在 pol2 一节之后;迭代时 HMH_DESKTOP_UIVERIFY_SECTION=pol3 只跑这一段。
 *  1. 工作区:移除 —— 放工作区行的三处(工具栏的工作区菜单、侧栏的工作区菜单、「文件」页签的弹出列表)每行行尾一枚叉,
 *     在次要说明之后;当前工作区那行的叉禁用(无障碍名说明原因);「添加工作区…」那行没有叉。
 *     点当前行的叉:菜单还开着、列表不变、没有提示;点别的行的叉:菜单关掉、列表里不再有它、提示「已移除工作区「…」」、
 *     当前工作区不变、没有新会话、没有别的提示(点叉不算选中那一行)。深色、浅色各截一张。
 *     窄窗(560)里一个很长的名字:菜单被窗口宽卡住时名字让位(省略号),叉仍在菜单框里、菜单仍在窗口里。
 *  2. 打开任何一处工作区菜单都重拉一次列表:每处菜单打开之前,假主机上的列表都换成界面还不知道的另一组(三处共用一份界面状态,
 *     只在第一处之前换一次的话,后两处看到的是第一处重拉的结果);↑↓ 照旧在行间走;Tab 从行走到它行尾的叉
 *     (叉拿到焦点时这一行高亮),Shift+Tab 走回来;在叉上回车,菜单不把它当「选中这一行」。
 * 工作区列表靠假主机的测试钩子摆(POST /api/fake/workspaces,只动工作区列表),每一步开头重新摆、末尾还原成默认。
 * 键盘事件都是合成的:合成的回车不会带来浏览器对按钮的默认动作(真键盘上 = 点它),那一下由驱动补上(click),
 * 并单独断言「菜单没把这次回车当成选行」。
 * 证据图另存到 HMH_DESKTOP_UIVERIFY_EVIDENCE 指定的目录(没指定就不另存)。
 */
import { hostCall } from './uiverify-wfb1-util.ts';
import { restoreWorkspaces, seedWorkspaces, setTheme, settleMotion, settledShot } from './uiverify-pol2.ts';
import { AE, esc, keyOn, type Pair, type StepContext } from './uiverify-util.ts';

const WS_BAR = '[data-testid="workspace-bar"]';
const WS_BTN = '[data-testid="ws-menu-btn"]';
const WS_MENU = '[data-testid="ws-menu"]';
const WS_SELECT = '[data-testid="ws-select"]';
const WS_SELECT_MENU = '[data-testid="ws-select-menu"]';
const INSPECTOR = '[data-testid="inspector"]';
const DEEP = 'C:\\Users\\alice\\Documents\\projects';
const A = { name: 'alpha-notes', path: `${DEEP}\\alpha\\alpha-notes` };
const B = { name: 'beta-tools', path: `${DEEP}\\beta\\beta-tools` };
const C = { name: 'gamma-tools', path: `${DEEP}\\gamma\\gamma-tools` };
const D = { name: 'delta-scripts', path: `${DEEP}\\delta\\delta-scripts` };
const E = { name: 'epsilon-docs', path: `${DEEP}\\epsilon\\epsilon-docs` };
/** 窄窗里那个很长的名字(96 个字符,自然宽度超过 560 宽的窗口)。 */
const LONG = 'x'.repeat(96);
const REMOVED_B = '已移除工作区「beta-tools」';
interface Ws { id: string; name: string; path: string }
interface WsList { current: string; items: Ws[] }
/** 一行该有的样子:名字 + 行尾的叉禁不禁;cut = 名字预期带省略号(窄窗里让位)。 */
interface Want { name: string; disabled: boolean; cut?: boolean | undefined }
const CURRENT: Want = { name: A.name, disabled: true };
const OTHER_B: Want = { name: B.name, disabled: false };
const OTHER_C: Want = { name: C.name, disabled: false };
interface Rows { ok: boolean; theme: string; detail: string }
const OFF = '当前工作区(先切换到别的工作区才能移除)';
const ariaOf = (w: Want): string => (w.disabled ? `${OFF} ${w.name}` : `移除工作区 ${w.name}`);
const of = (w: { name: string }, disabled = false): Want => ({ name: w.name, disabled });

const click = (ctx: StepContext, sel: string): Promise<unknown> => ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(sel)}); if(el) el.click(); return !!el; })()`);
const menuOpen = (sel: string): string => `return {ok: !!document.querySelector(${JSON.stringify(sel)}), detail:'open'};`;
const menuClosed = (sel: string): string => `var m=document.querySelector(${JSON.stringify(sel)}); return {ok: !m, detail: m ? 'still open' : 'closed'};`;
const closeMenu = async (ctx: StepContext, sel: string, label: string): Promise<Pair> => {
  await esc(ctx);
  return ctx.waitFor(label, menuClosed(sel), 3_000);
};
const innerIs = (w: number, h: number): string => `return {ok: Math.abs(window.innerWidth-${w})<=0.5 && Math.abs(window.innerHeight-${h})<=0.5, detail: 'inner='+window.innerWidth+'x'+window.innerHeight};`;
const BAR_NAME = `(function(){ var b=document.querySelector('${WS_BAR} .ws-bar-name'); return b ? b.textContent : ''; })()`;
const TOASTS = `[].slice.call(document.querySelectorAll('.toast')).map(function(t){ return t.textContent; })`;
const toastHas = (text: string): string => `var ts=${TOASTS}; return {ok: ts.indexOf(${JSON.stringify(text)})>=0, detail: 'toasts='+JSON.stringify(ts)};`;
const toastNoneLike = (needle: string): string => `var ts=${TOASTS}.filter(function(t){ return t.indexOf(${JSON.stringify(needle)})>=0; }); return {ok: ts.length===0, detail: 'toasts='+JSON.stringify(ts)};`;
/** 点叉之后不该发生的两件事:多了别的提示(选了这一行会切换工作区,切到一个刚移除的工作区会报错)、多了会话(选了这一行会新建会话)。 */
const SIDE_EFFECTS = `(function(){ var ts=${TOASTS}; return JSON.stringify({ wsToasts: ts.filter(function(t){ return t.indexOf('工作区')>=0; }), sessions: document.querySelectorAll('.session-item').length }); })()`;
interface Side { wsToasts: string[]; sessions: number }
const sideEffects = async (ctx: StepContext): Promise<Side> => JSON.parse((await ctx.js(SIDE_EFFECTS)) as string) as Side;
const hostList = async (ctx: StepContext): Promise<WsList | null> => (await hostCall(ctx, 'GET', '/api/workspaces')) as WsList | null;
const names = (list: WsList | null): string => (list === null ? 'n/a' : list.items.map((w) => w.name).join('|'));
const currentName = (list: WsList | null): string => (list === null ? 'n/a' : (list.items.find((w) => w.id === list.current)?.name ?? '?'));
/** 只换假主机上的列表(界面不重载、还不知道)—— 「别处刚加的 / 刚移除的」。 */
const seedHost = (ctx: StepContext, items: ReadonlyArray<{ name: string; path: string }>, current: string = A.name): Promise<unknown> => hostCall(ctx, 'POST', '/api/fake/workspaces', { items, current });
const PICKER_THERE = `var s=document.querySelector('${WS_SELECT}'); return {ok: !!s, detail:'picker='+(!!s)};`;

/** 菜单里的行:名字、行尾有没有叉、禁不禁、无障碍名;叉是真按钮、在菜单框内、排在尾部(次要说明 / 名字)之后;名字有没有被省略号砍。 */
const rowsJs = (menu: string): string => `(function(){ var m=document.querySelector(${JSON.stringify(menu)}); if(!m) return JSON.stringify({found:false});
  var mr=m.getBoundingClientRect();
  var rows=[].slice.call(m.querySelectorAll('.menu-item')).map(function(b){
    var t=b.querySelector('.menu-text'), tail=b.querySelector('.menu-tail'), x=b.parentElement && b.parentElement.classList.contains('menu-row') ? b.parentElement.querySelector('.menu-remove') : null;
    var xr=x ? x.getBoundingClientRect() : null, tr=tail ? tail.getBoundingClientRect() : null;
    return { name:(t||{}).textContent||'', hasX: !!x, disabled: x ? x.disabled : null, aria: x ? x.getAttribute('aria-label') : null,
      textCut: t ? t.scrollWidth > t.clientWidth + 1 : null,
      xInside: xr ? (xr.left >= mr.left - 0.5 && xr.right <= mr.right + 0.5 && xr.top >= mr.top - 0.5 && xr.bottom <= mr.bottom + 0.5) : null,
      xAfterTail: xr && tr ? xr.left >= tr.right - 0.5 : null,
      xIsButton: x ? x.tagName === 'BUTTON' : null };
  });
  return JSON.stringify({found:true, theme: document.documentElement.dataset.theme, menuW: Math.round(mr.width*10)/10, menuLeft: Math.round(mr.left*10)/10, vw: window.innerWidth,
    inWindow: mr.left >= -0.5 && mr.top >= -0.5 && mr.right <= window.innerWidth + 0.5 && mr.bottom <= window.innerHeight + 0.5,
    xs: m.querySelectorAll('.menu-remove').length, rows: rows}); })()`;
interface RowState { name: string; hasX: boolean; disabled: boolean | null; aria: string | null; textCut: boolean | null; xInside: boolean | null; xAfterTail: boolean | null; xIsButton: boolean | null }
interface RowsState { found: boolean; theme?: string; menuW?: number; menuLeft?: number; vw?: number; inWindow?: boolean; xs?: number; rows?: RowState[] }
/** addRow = 菜单末尾还有一行「添加工作区…」(它不该有叉)。 */
const judgeRows = (raw: string, want: ReadonlyArray<Want>, addRow: boolean): Rows => {
  const s = JSON.parse(raw) as RowsState;
  if (!s.found || s.rows === undefined) return { ok: false, theme: '?', detail: raw.slice(0, 200) };
  const rows = s.rows;
  const rowsOk = rows.length === want.length + (addRow ? 1 : 0) && want.every((w, i) => {
    const r = rows[i];
    return r !== undefined && r.name === w.name && r.hasX && r.disabled === w.disabled && r.aria === ariaOf(w) && r.textCut === (w.cut === true) && r.xInside === true && r.xAfterTail === true && r.xIsButton === true;
  }) && rows.slice(want.length).every((r) => !r.hasX) && s.xs === want.length;
  const short = (n: string): string => (n.length > 24 ? `${n.slice(0, 12)}…(${n.length} 个字符)` : n);
  const describe = (r: RowState): string => (r.hasX
    ? `${short(r.name)}: 叉(真按钮=${r.xIsButton},禁用=${r.disabled},在菜单内=${r.xInside},在尾部之后=${r.xAfterTail}),无障碍名「${short(r.aria ?? '')}」,名字省略号=${r.textCut}`
    : `${r.name}: 没有叉,名字省略号=${r.textCut}`);
  return { ok: rowsOk && s.inWindow === true, theme: s.theme ?? '?', detail: `菜单宽 ${s.menuW}(左缘 ${s.menuLeft},窗口宽 ${s.vw},在窗口内=${s.inWindow}); ${rows.map(describe).join('; ')}` };
};
/** 菜单开了、入场的缩放走完(scale .98 → 1,不然量到的宽度都差 2%)再读。 */
const readRows = async (ctx: StepContext, menu: string, want: ReadonlyArray<Want>, addRow: boolean): Promise<Rows> => {
  const open = await ctx.waitFor('menu open', menuOpen(menu), 3_000);
  if (!open[0]) return { ok: false, theme: '?', detail: `菜单 ${menu}: ${open[1]}` };
  await settleMotion(ctx);
  return judgeRows((await ctx.js(rowsJs(menu))) as string, want, addRow);
};
/** 点某一行的行尾的叉。禁用的按钮 click() 什么都不做 —— 与真鼠标点不着一样。 */
const clickX = (ctx: StepContext, menu: string, name: string): Promise<unknown> =>
  ctx.js(`(function(){ var m=document.querySelector(${JSON.stringify(menu)}); var b=m ? [].slice.call(m.querySelectorAll('.menu-item')).find(function(x){ return ((x.querySelector('.menu-text')||{}).textContent||'')===${JSON.stringify(name)}; }) : null;
    var x=b && b.parentElement.classList.contains('menu-row') ? b.parentElement.querySelector('.menu-remove') : null; if(x) x.click(); return !!x; })()`);
/** 焦点元素是什么:kind = 'item'(某一行)/ 'x'(行尾的叉),并且这一行高亮。 */
const focusIs = (kind: 'item' | 'x', name: string): string => `var a=document.activeElement; var row=a && a.parentElement ? a.parentElement.querySelector('.menu-item') : null;
  var t=row ? ((row.querySelector('.menu-text')||{}).textContent||'') : '';
  var cls='${kind === 'item' ? 'menu-item' : 'menu-remove'}';
  return {ok: !!a && a.tagName==='BUTTON' && a.classList.contains(cls) && t===${JSON.stringify(name)} && (row===a || (a.disabled===false && a.getAttribute('aria-label')==='移除工作区 '+t)) && !!row && row.classList.contains('is-active'), detail: '焦点='+(${AE})+' 行='+t+' 行高亮='+(row ? row.classList.contains('is-active') : '?')};`;
/** 点叉、等菜单关掉、等成功提示,再等一拍读副作用:除了这一句成功提示,没有别的提示、没有多出会话。 */
async function removeByCross(ctx: StepContext, menu: string, name: string, before: Side): Promise<{ ok: boolean; detail: string; list: WsList | null; bar: string }> {
  await clickX(ctx, menu, name);
  const closed = await ctx.waitFor('menu closed after removing', menuClosed(menu), 3_000);
  const toast = await ctx.waitFor('success toast', toastHas(REMOVED_B), 5_000);
  await ctx.sleep(400);
  const after = await sideEffects(ctx);
  const list = await hostList(ctx);
  const bar = (await ctx.js(BAR_NAME)) as string;
  const clean = after.wsToasts.length === 1 && after.wsToasts[0] === REMOVED_B && after.sessions === before.sessions;
  return { ok: closed[0] && toast[0] && clean, list, bar, detail: `${closed[1]}; ${toast[1]}; 别的提示 / 新会话=${clean ? '没有' : `有 ✗ ${JSON.stringify(after)}`})(点前 ${before.sessions} 个会话)` };
}

export async function runPol3Steps(ctx: StepContext): Promise<void> {
  const { js, step, waitFor } = ctx;
  await step('工作区:移除(POL3):放工作区行的三处(工具栏的工作区菜单、侧栏的工作区菜单、「文件」页签的弹出列表)每行行尾一枚叉,当前工作区那行的禁用并说明原因,「添加工作区…」那行没有叉 → 点当前行的叉:菜单还开着、列表不变、没有提示 → 点别的行的叉:菜单关掉、列表里不再有它、提示「已移除工作区「…」」、当前工作区不变、没有新会话也没有别的提示(点叉不算选中那一行);窄窗 560 里很长的名字让位、叉仍在菜单里;深色、浅色各量一遍各截一张图', async () => {
    const pref0 = (await js(`localStorage.getItem('hmh.theme')`)) as string | null;
    const theme0 = (await js(`document.documentElement.dataset.theme`)) as string;
    try {
      const seeded = await seedWorkspaces(ctx, [A, B, C], A.name);
      if (!seeded[0]) return seeded;
      const THREE: ReadonlyArray<Want> = [CURRENT, OTHER_B, OTHER_C];
      const TWO: ReadonlyArray<Want> = [CURRENT, OTHER_C];
      const notes: string[] = [];
      const shots: string[] = [];
      let ok = true;
      for (const [label, zh, en, want] of [['深色', '深色', 'Dark', 'dark'], ['浅色', '浅色', 'Light', 'light']] as const) {
        const theme = await setTheme(ctx, zh, en, want);
        if (!theme[0]) { ok = false; notes.push(`${label}主题: ${theme[1]}`); break; }
        await click(ctx, WS_BTN);
        const read = await readRows(ctx, WS_MENU, THREE, true);
        ok = ok && read.ok && read.theme === want;
        shots.push(`${label}: ${await settledShot(ctx, `pol3-workspace-remove-${want}.png`)}`);
        notes.push(`${label}(${read.theme}) 工具栏的工作区菜单: ${read.detail}${read.ok ? '' : ' ✗'}`);
        await closeMenu(ctx, WS_MENU, 'ws menu closed');
      }
      // 点当前工作区那行的叉(禁用):菜单还开着、列表不变、没有提示、没有新会话
      await click(ctx, WS_BTN);
      const opened = await waitFor('ws menu open', menuOpen(WS_MENU), 3_000);
      if (!opened[0]) return [false, `${notes.join('; ')}; 工具栏的工作区菜单: ${opened[1]}`];
      const before0 = await sideEffects(ctx);
      await clickX(ctx, WS_MENU, A.name);
      await ctx.sleep(400);
      const stillOpen = (await js(`!!document.querySelector('${WS_MENU}')`)) as boolean;
      const sameRows = judgeRows((await js(rowsJs(WS_MENU))) as string, THREE, true);
      const list0 = await hostList(ctx);
      const sameList = names(list0) === [A, B, C].map((w) => w.name).join('|');
      const noToast = await waitFor('no toast after clicking the disabled cross', toastNoneLike('移除工作区'), 1_000);
      const untouched = JSON.stringify(await sideEffects(ctx)) === JSON.stringify(before0);
      ok = ok && stillOpen && sameRows.ok && sameList && noToast[0] && untouched;
      notes.push(`点当前工作区那行的叉(禁用): 菜单还开着=${stillOpen},列表 ${names(list0)}(不变=${sameList}),${noToast[1]},界面与点之前一样=${untouched}`);
      // 点别的行的叉:菜单关掉、列表里不再有它、成功提示、当前工作区不变、没有新会话也没有别的提示
      const removed = await removeByCross(ctx, WS_MENU, B.name, before0);
      const listOk = names(removed.list) === `${A.name}|${C.name}` && currentName(removed.list) === A.name;
      ok = ok && removed.ok && listOk && removed.bar === A.name;
      notes.push(`点「${B.name}」行尾的叉: ${removed.detail}; 假主机列表 ${names(removed.list)}(当前 ${currentName(removed.list)}); 侧栏工作区栏显示「${removed.bar}」`);
      // 移除之后再打开三处:叉在、当前行禁用、列表是移除之后的
      await click(ctx, WS_BTN);
      const tb = await readRows(ctx, WS_MENU, TWO, true);
      await closeMenu(ctx, WS_MENU, 'ws menu closed');
      await click(ctx, WS_BAR);
      const sb = await readRows(ctx, WS_MENU, TWO, true);
      await closeMenu(ctx, WS_MENU, 'sidebar ws menu closed');
      await ctx.clickTab(INSPECTOR, 'files');
      const picker = await waitFor('workspace picker', PICKER_THERE, 5_000);
      let fl: Rows = { ok: false, theme: '?', detail: `「文件」页签的弹出钮: ${picker[1]}` };
      if (picker[0]) {
        await click(ctx, WS_SELECT);
        fl = await readRows(ctx, WS_SELECT_MENU, TWO, false);
        shots.push(`「文件」页签的弹出列表: ${await settledShot(ctx, 'pol3-files-tab-workspace-remove.png')}`);
        await closeMenu(ctx, WS_SELECT_MENU, 'picker menu closed');
      }
      ok = ok && tb.ok && sb.ok && fl.ok;
      notes.push(`移除之后 —— 工具栏的工作区菜单: ${tb.detail}${tb.ok ? '' : ' ✗'}; 侧栏的工作区菜单: ${sb.detail}${sb.ok ? '' : ' ✗'}; 「文件」页签的弹出列表: ${fl.detail}${fl.ok ? '' : ' ✗'}`);
      // 窄窗(560)里一个很长的名字:菜单被窗口宽卡住 → 名字让位(省略号),叉仍在菜单框里、菜单仍在窗口里
      const [w0 = 0, h0 = 0] = ctx.win.getSize();
      let narrow: Rows = { ok: false, theme: '?', detail: '没量' };
      try {
        // 等上一步的提示条自己消失(4 秒):证据图里它正压在菜单上
        await waitFor('toasts gone', `var ts=${TOASTS}; return {ok: ts.length===0, detail: 'toasts='+ts.length};`, 6_000);
        await seedHost(ctx, [B, { name: LONG, path: 'C:\\long' }], B.name);
        // innerWidth 立刻就是新值,resize 事件却要到下一帧才派发 —— 菜单听到 resize 就关,所以等它到齐、再歇一拍才开菜单
        await js(`window.__uvResize = 0; window.addEventListener('resize', function(){ window.__uvResize += 1; }); true`);
        ctx.win.setSize(560, 640);
        const sized = await waitFor('window 560x640 and its resize event delivered', `return {ok: Math.abs(window.innerWidth-560)<=0.5 && Math.abs(window.innerHeight-640)<=0.5 && window.__uvResize > 0, detail: 'inner='+window.innerWidth+'x'+window.innerHeight+' resize='+window.__uvResize};`, 5_000);
        if (!sized[0]) narrow = { ok: false, theme: '?', detail: `窗口: ${sized[1]}` };
        else {
          await ctx.sleep(400);
          await click(ctx, WS_BTN);
          narrow = await readRows(ctx, WS_MENU, [of(B, true), { name: LONG, disabled: false, cut: true }], true);
          shots.push(`窄窗 560: ${await settledShot(ctx, 'pol3-workspace-remove-narrow-560.png')}`);
          await closeMenu(ctx, WS_MENU, 'ws menu closed');
        }
      } finally {
        ctx.win.setSize(w0, h0);
        await waitFor(`window ${w0}x${h0} restored`, innerIs(w0, h0), 5_000);
      }
      ok = ok && narrow.ok;
      notes.push(`窄窗 560、名字 ${LONG.length} 个字符: ${narrow.detail}${narrow.ok ? '' : ' ✗'}`);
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

  await step('工作区菜单(POL3):打开时重拉一次列表 —— 别处刚加的、刚移除的工作区,工具栏的工作区菜单、侧栏的工作区菜单、「文件」页签的弹出列表一打开就看得到(每处打开之前列表都换过);↑↓ 照旧在行间走;Tab 从行走到它行尾的叉(叉拿到焦点时这一行高亮),Shift+Tab 走回来;在叉上回车,菜单不把它当「选中这一行」', async () => {
    try {
      const seeded = await seedWorkspaces(ctx, [A, B], A.name);
      if (!seeded[0]) return seeded;
      // 每处菜单打开之前,假主机上多一个界面还不知道的工作区:打开后这一处就看得到它
      await seedHost(ctx, [A, B, C]);
      await click(ctx, WS_BTN);
      const tb = await readRows(ctx, WS_MENU, [CURRENT, OTHER_B, OTHER_C], true);
      await closeMenu(ctx, WS_MENU, 'ws menu closed');
      await seedHost(ctx, [A, B, C, D]);
      await click(ctx, WS_BAR);
      const sb = await readRows(ctx, WS_MENU, [CURRENT, OTHER_B, OTHER_C, of(D)], true);
      await closeMenu(ctx, WS_MENU, 'sidebar ws menu closed');
      await ctx.clickTab(INSPECTOR, 'files');
      const picker = await waitFor('workspace picker', PICKER_THERE, 5_000);
      let fl: Rows = { ok: false, theme: '?', detail: `「文件」页签的弹出钮: ${picker[1]}` };
      if (picker[0]) {
        await seedHost(ctx, [A, B, C, D, E]);
        await click(ctx, WS_SELECT);
        fl = await readRows(ctx, WS_SELECT_MENU, [CURRENT, OTHER_B, OTHER_C, of(D), of(E)], false);
        await closeMenu(ctx, WS_SELECT_MENU, 'picker menu closed');
      }
      // 键盘:侧栏工作区栏上按 ↓ 打开(高亮并聚焦第一行 = 当前工作区那行)→ ↓ 到下一行(↑↓ 照旧)→ Tab 到这一行行尾的叉 → Shift+Tab 回到这一行 → Tab 再到叉
      await keyOn(ctx, `document.querySelector('${WS_BAR}')`, { key: 'ArrowDown' });
      const first = await waitFor('opened by keyboard: first row focused', focusIs('item', A.name), 3_000);
      await keyOn(ctx, 'document.activeElement', { key: 'ArrowDown' });
      const down = await waitFor('ArrowDown: next row', focusIs('item', B.name), 3_000);
      await keyOn(ctx, 'document.activeElement', { key: 'Tab' });
      const tab1 = await waitFor('Tab: the cross of that row', focusIs('x', B.name), 3_000);
      await keyOn(ctx, 'document.activeElement', { key: 'Tab', shiftKey: true });
      const back = await waitFor('Shift+Tab: back to the row', focusIs('item', B.name), 3_000);
      await keyOn(ctx, 'document.activeElement', { key: 'Tab' });
      const tab2 = await waitFor('Tab: the cross again', focusIs('x', B.name), 3_000);
      // 在叉上回车:菜单不把它当「选中这一行」—— 菜单还开着、当前工作区没变、没有提示、没有新会话
      const beforeEnter = await sideEffects(ctx);
      await keyOn(ctx, 'document.activeElement', { key: 'Enter' });
      await ctx.sleep(300);
      const keptOpen = (await js(`!!document.querySelector('${WS_MENU}')`)) as boolean;
      const bar = (await js(BAR_NAME)) as string;
      const afterEnter = await sideEffects(ctx);
      const notSelected = keptOpen && bar === A.name && JSON.stringify(afterEnter) === JSON.stringify(beforeEnter);
      // 浏览器对拿到焦点的按钮,回车的默认动作是点它;合成事件不带默认动作,驱动补上这一下
      const removed = await removeByCross(ctx, WS_MENU, B.name, beforeEnter);
      // 别处刚移除了(界面里还有):一打开就看得到
      await seedHost(ctx, [A]);
      await click(ctx, WS_BAR);
      const gone = await readRows(ctx, WS_MENU, [CURRENT], true);
      await closeMenu(ctx, WS_MENU, 'sidebar ws menu closed');
      const ok = tb.ok && sb.ok && fl.ok && first[0] && down[0] && tab1[0] && back[0] && tab2[0] && notSelected && removed.ok
        && names(removed.list) === `${A.name}|${C.name}|${D.name}|${E.name}` && currentName(removed.list) === A.name && removed.bar === A.name && gone.ok;
      return [ok, `${seeded[1]}; 别处刚加了 C → 工具栏的工作区菜单: ${tb.detail}${tb.ok ? '' : ' ✗'}; 刚加了 D → 侧栏的工作区菜单: ${sb.detail}${sb.ok ? '' : ' ✗'}; 刚加了 E → 「文件」页签的弹出列表: ${fl.detail}${fl.ok ? '' : ' ✗'}; `
        + `键盘: ${first[1]} → ${down[1]} → ${tab1[1]} → ${back[1]} → ${tab2[1]}; 在叉上回车: 菜单还开着=${keptOpen},侧栏工作区栏「${bar}」,界面与回车之前一样=${notSelected}(提到工作区的提示=${JSON.stringify(afterEnter.wsToasts)}); `
        + `补上浏览器的默认动作(点叉): ${removed.detail}; 假主机列表 ${names(removed.list)}(当前 ${currentName(removed.list)}); 别处刚移除了 B、C、D、E → 侧栏的工作区菜单: ${gone.detail}${gone.ok ? '' : ' ✗'}`];
    } finally {
      await esc(ctx).catch(() => undefined);
      await restoreWorkspaces(ctx);
    }
  });
}
