/**
 * UIVERIFY · 棒 WFB1 共用的小工具与常量(步骤体在 uiverify-wfb1.ts / uiverify-wfb1-tail.ts)。
 * fake host 的场景编排与事件注入、证据图另存、新建会话 / 发送、重载;全程不连真实内核、不用真实密钥。
 * 证据图另存到 HMH_DESKTOP_UIVERIFY_EVIDENCE 指定的目录(没指定就不另存):wfb1-waiting / wfb1-thinking-collapsed /
 * wfb1-thinking-open / wfb1-error-merged / wfb1-queued / wfb1-session-local-time(.png);另有两张补充图在 wfb1/ 子目录
 * (等待超过 5 秒的状态、思考进行中的折叠态)。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { clickSend, globalKey, type Pair, type StepContext } from './uiverify-util.ts';

/** 2026-12-09 深开鸿虚拟机本地内核上实测到的原文:被限流的主错误,与跟在后面的内核子进程内部警告。 */
export const RATE_LIMITED_ERROR = 'provider: failed after 6 attempts (https://example.invalid/v1): HTTP 429 (rate limited): limit resets at 16:06';
export const INTERNAL_WARNING = 'task child exit 1: [chat] fetch unavailable (jitless/no-wasm) — using node:http transport';
export const OTHER_ERROR = String.raw`EACCES: permission denied, open 'C:\demo\out.txt'`;
/** 连不上(连接中途被断开):内核重试耗尽时的包装 + 固定提示(provider.ts:224、:35),Windows 版内核(undici)下的原文。措辞取自内核源码,不是实测抄录。 */
export const CUT_ERROR = 'provider: failed after 6 attempts (https://example.invalid/v1): TypeError: terminated - the connection was cut mid-response (gateway dropped a long stream or a proxy reset it)';
export const ANSWER = '这个项目分三层:界面(renderer)、主进程(electron/main)与内核适配(packages/host-adapter)。';
/** 思考增量里的第一句(正文里不该出现)。 */
export const THOUGHT_HEAD = '用户想让我介绍这个项目的结构。';

export const WAIT = '[data-testid="assistant-wait"]';
export const THINK = '[data-testid="thinking-block"]';
export const CARDS = '[data-testid="error-card"]';
export const TAG = '[data-testid="user-queued"]';
export const TA = '.composer textarea';
/** 页面里取"最后一张失败卡"与它的「查看详情」。 */
export const LAST_CARD = `[].slice.call(document.querySelectorAll('${CARDS}')).pop()`;
export const LAST_DETAILS = `${LAST_CARD}.querySelector('[data-testid="error-raw"]')`;
/** 最后一条已落定的助手回答(不是流式中的那条,也不是等待占位)。 */
export const LAST_ANSWER = `[].slice.call(document.querySelectorAll('.turn.assistant:not(.streaming):not(.wait)')).pop()`;
/** 占位上「已等待 N 秒」的 N(不是这个形态时是 NaN)。 */
export const SLOW_SECONDS = `Number((/^模型响应较慢,已等待 (\\d+) 秒…$/.exec((document.querySelector('${WAIT} .wait-text') || { textContent: '' }).textContent) || [])[1])`;
/** 折叠预览的期望值:正文的最后一行,超过 80 个字留末尾。 */
export const PREVIEW_OF = `(function(text){ var line=text.split('\\n').map(function(x){return x.trim();}).filter(function(x){return x!=='';}).pop()||''; var a=Array.from(line); return a.length<=80 ? line : '…'+a.slice(a.length-80).join(''); })`;

export interface HostStats { tasks: number; scenarios: string[] }
export interface HostSession { id: string; updatedAt: string }

export const hostCall = (ctx: StepContext, method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<unknown> =>
  ctx.fakeRequest === undefined ? Promise.resolve(null) : ctx.fakeRequest(method, path, body);
export const scenario = (ctx: StepContext, body: Record<string, unknown>): Promise<unknown> => hostCall(ctx, 'POST', '/api/fake/scenario', body);
export const statsLine = async (ctx: StepContext): Promise<string> => {
  const st = (await hostCall(ctx, 'GET', '/api/fake/stats')) as HostStats | null;
  return st === null ? 'host: n/a' : `host: tasks=${st.tasks} lastScenario=${st.scenarios[st.scenarios.length - 1] ?? 'none'}`;
};
export function emit(ctx: StepContext, sessionId: string, runId: string, kind: string, payload: Record<string, unknown>): Promise<boolean> {
  if (ctx.fakeEmit === undefined) return Promise.resolve(false);
  return ctx.fakeEmit(sessionId, runId, kind, payload);
}

/** 证据图:驱动器指定了目录(env HMH_DESKTOP_UIVERIFY_EVIDENCE)才另存;返回给人看的落盘情况。 */
export async function evidenceShot(ctx: StepContext, file: string): Promise<string> {
  const dir = process.env.HMH_DESKTOP_UIVERIFY_EVIDENCE ?? '';
  if (dir === '') return '未指定目录';
  try {
    // 断言刚成立时合成器多半还没画出新一帧,capturePage 拿到的是改动之前的画面(实测:占位出现后 3ms 截到的
    // 还是点发送之前的样子,断言却是过的)。先等页面连出两帧再截;窗口被完全盖住时 rAF 不触发,所以带超时兜底。
    await ctx.js(`new Promise(function(r){ var done=false; function fin(){ if(!done){ done=true; r(true); } } setTimeout(fin, 400); requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(fin, 0); }); }); })`);
    const img = await ctx.win.webContents.capturePage();
    const target = join(dir, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, img.toPNG());
    return file;
  } catch (err) {
    return `存盘失败: ${String(err).slice(0, 80)}`;
  }
}

export const dismissGuide = (ctx: StepContext): Promise<unknown> => ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('.runtime-guide button')).find(function(x){ return x.textContent.indexOf('演示')>=0 || x.textContent.indexOf('demo')>=0; }); if(b) b.click(); })()`);
/**
 * 向导构造下重载后向导会自动弹回欢迎页、挡住主界面:取消它(不带该构造时是空操作)。
 * 取消按钮没有稳定的标记,只能按文字找,中英都认 —— 英文文案步里重载后它是 "Cancel"。取消不掉就抛错:
 * 放任下去,后面的步骤会在被遮住的界面上继续跑,报出来的失败原因离真正的成因很远。
 */
export async function dismissWizard(ctx: StepContext): Promise<void> {
  if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD !== 'fake') return;
  await ctx.waitFor('wizard re-opened after reload', `return {ok: !!document.querySelector('.wizard-overlay'), detail:'open'};`, 10_000);
  const hit = (await ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay .wizard-footer button')).find(function(x){ var t=x.textContent.trim(); return t==='取消' || t==='Cancel'; }); if(b) b.click(); return !!b; })()`)) as boolean;
  const closed = await ctx.waitFor('wizard dismissed', `return {ok: !document.querySelector('.wizard-overlay'), detail:'closed'};`, 5_000);
  if (hit !== true || !closed[0]) throw new Error(`向导没取消掉(按「取消 / Cancel」找按钮: hit=${String(hit)}): ${closed[1]}`);
}
export const activeSession = (ctx: StepContext): Promise<string> =>
  ctx.js(`(function(){ var r=document.querySelector('.session-row.active'); return r ? r.dataset.sessionId : ''; })()`) as Promise<string>;

/** 新建会话(Ctrl+N)并确认会话流是干净的;成功时 detail 是新会话 id。 */
export async function freshSession(ctx: StepContext): Promise<Pair> {
  await globalKey(ctx, { key: 'n', ctrlKey: true });
  const ready = await ctx.waitFor('fresh session', `
    var t=document.querySelector('${TA}'), turns=document.querySelectorAll('.turn').length;
    var id=(document.querySelector('.session-row.active')||{dataset:{}}).dataset.sessionId||'';
    var why = id !== '' ? id : 'no active session (composerDisabled='+(t?String(t.disabled):'no composer')+' rows='+document.querySelectorAll('.session-row').length+' turns='+turns+')';
    return {ok: !!t && t.disabled===false && turns===0 && !document.querySelector('${WAIT}') && id!=='', detail: why};`, 5_000);
  return ready;
}

/** 输入并发送,记下点发送的时刻(占位必须在 1 秒内出现)。 */
export async function send(ctx: StepContext, text: string): Promise<void> {
  await ctx.typeInto(TA, text);
  await ctx.sleep(150);
  await ctx.js(`window.__wfb1T0 = performance.now(); true;`);
  await clickSend(ctx);
}

/** 重载页面并等 composer 挂载(语言 / 主题偏好只在挂载时读)。 */
export async function reloadPage(ctx: StepContext): Promise<void> {
  const loaded = new Promise<void>((r) => ctx.win.webContents.once('did-finish-load', () => r()));
  ctx.win.webContents.reload();
  await loaded;
  await ctx.waitFor('composer mounted after reload', `var t=document.querySelector('${TA}'); return {ok: !!t, detail:'mounted'};`, 20_000);
}

/**
 * 重载后等界面把内核的会话列表读完、行数稳定了再往下走。内核就绪时界面会拿内核的列表整表替换侧栏,
 * 那之前在本窗口新建、还没发过消息的会话会被冲掉 —— 紧接着 Ctrl+N 的步骤要避开这个窗口。
 */
export async function settledAfterReload(ctx: StepContext): Promise<void> {
  await reloadPage(ctx);
  await dismissWizard(ctx);
  await ctx.waitFor('host dot on', `var d=document.querySelector('.host-dot'); return {ok: !!d && d.classList.contains('on'), detail: d ? d.className : 'no dot'};`, 20_000);
  const list = (await hostCall(ctx, 'GET', '/api/sessions')) as { sessions?: unknown[] } | null;
  const count = list?.sessions?.length ?? 0;
  if (count > 0) {
    await ctx.waitFor('sidebar lists the kernel sessions and stops changing', `
      var n=document.querySelectorAll('.session-item').length, stable=window.__wfb1Rows===n; window.__wfb1Rows=n;
      return {ok: n >= ${count} && stable, detail: 'rows='+n+' kernel=${count} stable='+stable};`, 15_000);
  }
  await dismissGuide(ctx);
  await ctx.waitFor('guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 5_000);
}
