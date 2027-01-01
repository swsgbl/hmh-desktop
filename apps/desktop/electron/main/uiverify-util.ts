/**
 * UIVERIFY 分段步骤(uiverify-w2 / w3 …)共用的上下文与驱动小工具。
 *
 * 键盘事件一律派发在目标元素上并冒泡:与真实按键同路径(window 捕获 = Esc 层级 → 目标 →
 * window 冒泡 = 全局快捷键)。直接派发到 window 会让捕获 / 冒泡两个监听都跑,Esc 层级失真。
 */
import type { BrowserWindow } from 'electron';

export interface StepContext {
  win: BrowserWindow;
  js: <T>(code: string) => Promise<T>;
  step(name: string, fn: () => Promise<[boolean, string]>): Promise<void>;
  waitFor(label: string, predicateCode: string, timeoutMs: number): Promise<[boolean, string]>;
  shot(label: string): Promise<void>;
  typeInto(sel: string, text: string): Promise<unknown>;
  clickTab(scope: string, tab: string): Promise<unknown>;
  sleep(ms: number): Promise<void>;
  /** fake 模式专用:直接往 fake host 注入一帧事件(/api/fake/emit 测试钩子;真实 runtime 没有这个端点)。 */
  fakeEmit?: ((sessionId: string, runId: string, kind: string, payload: Record<string, unknown>) => Promise<boolean>) | undefined;
  /** fake 模式专用:直接调 fake host 的 HTTP 端点(GET /api/state、/api/fake/stats,POST /api/fake/reset);真实 runtime 没有 /api/fake/*。调不到返回 null。 */
  fakeRequest?: ((method: 'GET' | 'POST', path: string, body?: Record<string, unknown>) => Promise<unknown>) | undefined;
  /** keysetup 专用:把主进程的探测与密钥页外开换成计数替身(探测仍走真实代码);返回之后每一步都能读的计数器。 */
  keySetupStubs?: (() => { probes: string[]; opened: string[] }) | undefined;
  /** upd1 专用:主进程在验收下记下的「打开安装包所在位置」要选中的路径(不开资源管理器)。 */
  updateReveals?: (() => string[]) | undefined;
  /** upd1 专用:主进程到此刻打出来的日志行(UIVERIFY 下主进程自己留的一份)。 */
  mainLog?: (() => string[]) | undefined;
  /** upd1 专用:重新打开「安装程序正在启动」的闸(启动成功后它一直占着 —— 生产形态应用那时已经退出;验收形态应用不退出)。 */
  rearmInstaller?: (() => boolean) | undefined;
}

export type Pair = [boolean, string];

export const KEY = "new KeyboardEvent('keydown',{bubbles:true,cancelable:true,";
export const DOWN = 'ArrowDown';
const OUTSIDE = "new PointerEvent('pointerdown',{bubbles:true,cancelable:true})";

/** 在指定元素上派发 keydown(带冒泡、可取消)。target 是返回元素的表达式。 */
export function keyOn(ctx: StepContext, target: string, init: Record<string, unknown>): Promise<unknown> {
  return ctx.js(`(function(){ var el=${target}; if(!el) return false; el.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ bubbles: true, cancelable: true, ...init })})); return true; })()`);
}
/** Esc 作用在当前焦点元素上:有浮层 → 只关最上层;没有 → 落到搜索框清空等兜底。 */
export const esc = (ctx: StepContext): Promise<unknown> => keyOn(ctx, 'document.activeElement', { key: 'Escape' });
/** 全局快捷键:从 body 冒泡到 window。 */
export const globalKey = (ctx: StepContext, init: Record<string, unknown>): Promise<unknown> => keyOn(ctx, 'document.body', init);
/** 真实指针点击:按钮在 mousedown 时先获得焦点(脚本 .click() 不会),焦点回归的断言要按这个来。 */
export const realClick = (ctx: StepContext, sel: string): Promise<unknown> =>
  ctx.js(`(function(){ var el=document.querySelector('${sel}'); if(!el) return false; el.focus(); el.click(); return true; })()`);
export const outsideClick = (ctx: StepContext): Promise<unknown> => ctx.js(`(function(){ var bd=document.querySelector('.overlay-backdrop'); if(bd) bd.dispatchEvent(${OUTSIDE}); return !!bd; })()`);
/** 当前焦点元素的简述(断言失败时写进 detail,定位"焦点去哪了")。 */
export const AE = `(function(a){ return !a ? 'null' : a.tagName.toLowerCase()+'.'+String(a.className).split(' ')[0]+'['+(a.dataset.sessionId||a.dataset.tab||a.dataset.testid||a.dataset.command||'')+']"'+(a.textContent||'').trim().slice(0,10)+'"'; })(document.activeElement)`;
/** 安装 focusin / focusout 记录器(页面有系统焦点时才派发焦点事件)。 */
export const FOCUS_LOG = `(function(){ window.__uvFocus=[]; ['focusin','focusout'].forEach(function(t){ document.addEventListener(t, function(e){ window.__uvFocus.push(t+':'+(e.target.className||e.target.tagName)); }, true); }); })()`;

/** 把窗口调到指定尺寸并等页面重排(屏幕小于目标尺寸时如实失败,不假装量过)。 */
export function resize(ctx: StepContext, w: number, h: number): Promise<Pair> {
  try { ctx.win.setSize(w, h); } catch { /* best effort */ }
  return ctx.waitFor(`window ${w}x${h}`, `return {ok: Math.abs(window.innerWidth-${w})<=1 && Math.abs(window.innerHeight-${h})<=1, detail:'inner='+window.innerWidth+'x'+window.innerHeight};`, 5_000);
}

/** 点「发送」:文字按钮或圆形图标按钮都认(可见文字 / aria-label)。 */
export function clickSend(ctx: StepContext): Promise<unknown> {
  return ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('.composer button')).find(function(x){ var t=x.textContent.trim(), a=x.getAttribute('aria-label')||''; return t==='发送'||t==='Send'||a==='发送'||a==='Send'; }); if(b) b.click(); return !!b; })()`);
}

/** 起点归一:侧栏偏好为"展开"。被中断的验收运行、取证流程(结构导出 / 图库)都可能把偏好留成"收起",
 *  而多数步骤与导出都以"侧栏在"为前提。已是展开态时不动。 */
export async function normalizeSidebar(ctx: StepContext): Promise<Pair> {
  const collapsed = (await ctx.js(`(function(){ var c=document.querySelector('.app-shell'); return c ? c.classList.contains('no-sidebar') : null; })()`)) as boolean | null;
  if (collapsed === null) return [false, 'no .app-shell'];
  if (!collapsed) return [true, '已展开'];
  await ctx.js(`(function(){ var b=document.querySelector('.titlebar button'); if(b) b.click(); })()`);
  return ctx.waitFor('sidebar expanded', `var sb=document.querySelector('.sidebar'), c=document.querySelector('.app-shell');
    return {ok: !!sb && getComputedStyle(sb).display !== 'none' && !!c && !c.classList.contains('no-sidebar'), detail: 'display='+(sb?getComputedStyle(sb).display:'none')+' collapsed='+(c?c.classList.contains('no-sidebar'):'?')};`, 5_000);
}

/** 读一个 CSS 变量在本页的实际颜色(计算值;探针元素用完即删)。 */
export const UV_VAR = `(function(n){ var d=document.createElement('div'); d.style.cssText='position:fixed;visibility:hidden;pointer-events:none;background:var('+n+')'; document.body.appendChild(d); var c=getComputedStyle(d).backgroundColor; d.remove(); return c; })`;
/** 在页面里安装 __uvVar(每个用到它的步骤开头调用一次即可)。 */
export const installVar = (ctx: StepContext): Promise<unknown> => ctx.js(`window.__uvVar = ${UV_VAR}; true;`);
