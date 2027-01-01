/**
 * UIVERIFY · 棒 WPROV1 步(只配了一个模型服务时能用它)。
 *
 * 由 uiverify.ts 在 fake 模式下调用:
 *  - runWProv1WizardStep:向导构造(--wizard 变体)里、欢迎页之后 —— 向导的检测 / 安装只有在该变体下才是模拟的
 *    (不带 --wizard 时走真实检测与真实安装,验收不碰);
 *  - runWProv1Steps:完整验收的 W3 步之后。
 * 迭代时 HMH_DESKTOP_UIVERIFY_SECTION=wprov1 只跑这一段(完整验收不带该变量,步数只增不减)。
 * 全程 fake host:Provider 的地址与密钥都是占位值,不连真实内核。断言的权威是 fake host 的
 * GET /api/state(model / chatProvider)与 GET /api/fake/stats(/api/task 计数、/api/model 调用记录),
 * 界面上的文字只是第二道印证。证据图另存到 HMH_DESKTOP_UIVERIFY_EVIDENCE 指定的目录(没指定就不另存)。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { wizardConstructed } from './parity-util.ts';
import { clickSend, esc, globalKey, installVar, keyOn, type Pair, type StepContext } from './uiverify-util.ts';

/** 2026-12-09 深开鸿虚拟机本地内核上实测到的原文(Windows 代码路径相同);内核给这类失败的 code 是 RUNTIME_CRASHED。 */
const LIVE_ERROR = 'Error: provider: failed after 6 attempts (): Error: fetch failed invalid URL: TypeError: Invalid URL - the provider endpoint was unreachable (network/DNS)';
const OTHER_ERROR = String.raw`EACCES: permission denied, open 'C:\demo\out.txt'`;
/** 不是「模型没配置好」的占位地址:保留域名,保证谁也不会真的连出去。 */
const BASE_URL = 'https://example.invalid/v1';

interface HostState { model?: string; chatProvider?: string; providersDetail?: Array<{ name: string }> }
interface HostStats { tasks: number; modelCalls: string[] }

const SETTINGS = '[data-testid="settings-panel"]';
const PICKER = '[data-testid="model-picker"]';
const TA = '.composer textarea';
const ALERT = '[data-testid="composer-no-model"]';
const SETUP_BTN = '[data-testid="composer-setup-model"]';
const LAST_ERROR_CARD = `[].slice.call(document.querySelectorAll('.turn.system')).pop()`;

const hostCall = (ctx: StepContext, method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<unknown> =>
  ctx.fakeRequest === undefined ? Promise.resolve(null) : ctx.fakeRequest(method, path, body);
const hostGet = async <T>(ctx: StepContext, path: string): Promise<T | null> => (await hostCall(ctx, 'GET', path)) as T | null;
function emit(ctx: StepContext, sessionId: string, runId: string, kind: string, payload: Record<string, unknown>): Promise<boolean> {
  if (ctx.fakeEmit === undefined) return Promise.resolve(false);
  return ctx.fakeEmit(sessionId, runId, kind, payload);
}

/** 重载页面:界面丢弃缓存的模型 / Provider,挂载时重新读(attachUiVerify 只挂一次,验收循环不受影响)。 */
async function reload(ctx: StepContext): Promise<void> {
  const loaded = new Promise<void>((r) => ctx.win.webContents.once('did-finish-load', () => r()));
  ctx.win.webContents.reload();
  await loaded;
}

/** 证据图:驱动器指定了目录(env HMH_DESKTOP_UIVERIFY_EVIDENCE)才另存;返回给人看的落盘情况。 */
async function evidenceShot(ctx: StepContext, file: string): Promise<string> {
  const dir = process.env.HMH_DESKTOP_UIVERIFY_EVIDENCE ?? '';
  if (dir === '') return '未指定目录';
  try {
    const img = await ctx.win.webContents.capturePage();
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, file), img.toPNG());
    return file;
  } catch (err) {
    return `存盘失败: ${String(err).slice(0, 80)}`;
  }
}

const wizardButton = (text: string): string =>
  `(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()===${JSON.stringify(text)};}); if(b) b.click(); return !!b; })()`;
/** 点开顶栏模型菜单并断言:只有 expected 项、当前项带勾。调用方负责之后 Esc 关闭。 */
async function openPickerMenu(ctx: StepContext, expectedItems: number): Promise<Pair> {
  await ctx.js(`(function(){ var b=document.querySelector('${PICKER}'); if(b) b.click(); })()`);
  return ctx.waitFor('model menu', `
    var m=document.querySelector('[data-testid="model-menu"]'); if(!m) return {ok:false, detail:'no menu'};
    var items=m.querySelectorAll('.menu-item').length, cur=m.querySelectorAll('.menu-check svg').length;
    var act=m.querySelectorAll('.menu-item.is-active').length, ae=document.activeElement;
    return {ok: items === ${expectedItems} && cur === 1, detail: 'items='+items+' current='+cur+' hoveredOrFocused='+act+' focusOn='+(ae?ae.className:'none')+' text='+m.textContent};`, 4_000);
}
/** 收掉演示模式的引导层(fake 模式下它总会出现;它的遮罩会盖住整张截图,也会挡住命中测试)。 */
const dismissGuide = (ctx: StepContext): Promise<unknown> => ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('.runtime-guide button')).find(function(x){ return x.textContent.indexOf('演示')>=0 || x.textContent.indexOf('demo')>=0; }); if(b) b.click(); })()`);

/** 「去配置」落点:设置 › 模型服务。此时一个服务商都没有,配置表单(KEY1 起是 ProviderSetup)必须已经展开,不用再点「添加」。 */
const SETTINGS_ON_PROVIDERS = `
  var s=document.querySelector('${SETTINGS}'); if(!s) return {ok:false, detail:'settings not open'};
  var t=s.querySelector('.sheet-tab[data-tab="providers"]'), f=s?s.querySelector('[data-testid="provider-setup"]'):null, add=s?s.querySelector('[data-testid="provider-add"]'):null;
  return {ok: !!t && t.getAttribute('aria-selected')==='true' && !!f && !add, detail: 'tabSelected='+(t?t.getAttribute('aria-selected'):'none')+' formOpen='+(!!f)+' addBtn='+(!!add)};`;
const SETUP = `${SETTINGS} [data-testid="provider-setup"]`;
const CUSTOM_KEY = 'sk-test-not-a-real-key';
/** 自定义服务商:选「自定义」chip(「高级」随之默认展开)→ 填接口地址(名称自动取主机名,再改成指定的)→ 模型 → 密钥。不提交。 */
async function fillCustom(ctx: StepContext, scope: string, name: string, baseUrl: string, model: string): Promise<void> {
  await ctx.js(`(function(){ var c=document.querySelector('${scope} [data-testid="provider-chip-custom"]'); if(c) c.click(); })()`);
  await ctx.typeInto(`${scope} [data-testid="provider-base-url"]`, baseUrl);
  await ctx.typeInto(`${scope} [data-testid="provider-name"]`, name);
  await ctx.typeInto(`${scope} [data-testid="provider-model"]`, model);
  await ctx.typeInto(`${scope} [data-testid="provider-api-key"]`, CUSTOM_KEY);
}
const setupValues = (scope: string, expect: { name: string; baseUrl: string; model: string }): string => `
  var f=document.querySelector('${scope}'); if(!f) return {ok:false, detail:'no form'};
  var v=function(t){ var el=f.querySelector('[data-testid="'+t+'"]'); return el ? el.value : null; };
  var custom=f.querySelector('[data-testid="provider-chip-custom"]'), checked=custom ? custom.getAttribute('aria-checked') : 'none';
  var ok = v('provider-name') === ${JSON.stringify(expect.name)} && v('provider-base-url') === ${JSON.stringify(expect.baseUrl)} && v('provider-model') === ${JSON.stringify(expect.model)} && v('provider-api-key') === ${JSON.stringify(CUSTOM_KEY)} && checked === 'true';
  return {ok: ok, detail: 'custom='+checked+' name='+v('provider-name')+' baseUrl='+v('provider-base-url')+' model='+v('provider-model')+' keyLen='+(v('provider-api-key')||'').length};`;
const closeSettings = (ctx: StepContext): Promise<Pair> =>
  ctx.waitFor('settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);

/* ========== 向导构造里的一步 ========== */
export async function runWProv1WizardStep(ctx: StepContext): Promise<void> {
  const { js, step, waitFor, sleep } = ctx;
  const NAME = 'deepseek-wprov1';
  const MODEL = 'wprov1-chat';
  await step('向导(模型服务):全新环境(没有任何 Provider)→ 配置页出现表单 → 保存第一个 Provider → 已自动选用(state 的 model / chatProvider)→ 完成页写明「已保存并选用」且 360×640 窄窗下说明行与「开始使用」可点;关闭向导后顶栏显示它、模型按钮可点、菜单只有一项且带勾', async () => {
    // 构造全新环境:清空 fake host 的 Provider 与 chat 路由(界面进配置页时会重新读)
    if (await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'none' }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
    await js(wizardButton('开始配置'));
    // 伪造未装 → 自动进安装页(模拟进度,不落盘)→「改用内置精简内核」→ 配置页
    const install = await waitFor('wizard auto install page', `var c=document.querySelector('.wizard-card'); return {ok: !!c && c.classList.contains('wizard-page-install'), detail: c ? c.className : 'no wizard'};`, 12_000);
    if (!install[0]) return install;
    await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-page-install .wizard-alt-link')).find(function(x){return x.textContent.indexOf('改用内置精简内核')>=0;}); if(b) b.click(); })()`);
    // 配置页上是 ProviderSetup(与设置页同一个组件):服务商 chips + 密钥框;接口地址与名称在「高级」里
    const form = await waitFor('config form (no provider has a key)', `
      var f=document.querySelector('.wizard-overlay [data-testid="provider-setup"]');
      // KEY5:四张免费卡片 + 「其他服务商」里 7 个 chips(收着的 <details> 里的内容也在结构里)
      return {ok: !!f && f.querySelectorAll('[role="radio"]').length === 11 && f.querySelectorAll('[data-testid="provider-free"] [role="radio"]').length === 4, detail: f ? ('radios='+f.querySelectorAll('[role="radio"]').length) : ('no form; card='+(document.querySelector('.wizard-card')||{}).className)};`, 12_000);
    if (!form[0]) return form;
    await fillCustom(ctx, '.wizard-overlay', NAME, BASE_URL, MODEL);
    const filled = await waitFor('config form filled', setupValues('.wizard-overlay [data-testid="provider-setup"]', { name: NAME, baseUrl: BASE_URL, model: MODEL }), 4_000);
    if (!filled[0]) return filled;
    await js(wizardButton('保存并继续'));
    const done = await waitFor('done page states the saved provider', `
      var d=document.querySelector('.wizard-card.wizard-page-done'), n=document.querySelector('[data-testid="wizard-saved-provider"]');
      var why=[].slice.call(document.querySelectorAll('.wizard-card [role="status"]')).map(function(x){return x.textContent;}).join('|');
      return {ok: !!d && !!n && n.textContent === ${JSON.stringify(`已保存并选用 ${NAME}`)}, detail: n ? n.textContent : (d ? 'done page without the note' : 'not on done page; form hint=' + why)};`, 8_000);
    const state = await hostGet<HostState>(ctx, '/api/state');
    const stats = await hostGet<HostStats>(ctx, '/api/fake/stats');
    const names = (state?.providersDetail ?? []).map((p) => p.name);
    const routed = state?.model === MODEL && state.chatProvider === NAME && names.length === 1 && names[0] === NAME;
    const called = stats?.modelCalls.includes(NAME) === true;
    // 任务书 W3-3:向导在 360px 窄窗下全元素可达不得回退。完成页多了一行保存说明,不能把「开始使用」挤出可点范围。
    const size0 = ctx.win.getSize();
    let narrow: Pair = [false, 'not measured'];
    try {
      ctx.win.setSize(360, 640);
      narrow = await waitFor('done page reachable at 360x640', `
        var card=document.querySelector('.wizard-card.wizard-page-done'); if(!card) return {ok:false, detail:'no done card'};
        function hit(el){ if(!el) return false; el.scrollIntoView({block:'nearest'}); var r=el.getBoundingClientRect(), e=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return !!e && (e===el || el.contains(e)); }
        var btn=[].slice.call(card.querySelectorAll('button')).find(function(x){return x.textContent.trim()==='开始使用';}), n=document.querySelector('[data-testid="wizard-saved-provider"]');
        return { ok: window.innerWidth <= 380 && hit(btn) && hit(n), detail: 'vp='+window.innerWidth+'x'+window.innerHeight+' beginHit='+hit(btn)+' noteHit='+hit(n)};`, 5_000);
    } catch (err) {
      narrow = [false, `resize failed: ${String(err).slice(0, 80)}`];
    } finally {
      ctx.win.setSize(size0[0] ?? 1280, size0[1] ?? 800);
    }
    await waitFor('window size restored', `return {ok: window.innerWidth === ${size0[0] ?? 1280}, detail: 'vp='+window.innerWidth+'x'+window.innerHeight};`, 5_000);
    await sleep(300);
    const evidence1 = await evidenceShot(ctx, 'wprov1-wizard-first-provider.png');
    await js(wizardButton('开始使用'));
    const closed = await waitFor('wizard closed', `return {ok: !document.querySelector('.wizard-overlay'), detail:'closed'};`, 6_000);
    // 向导一关,演示模式的引导层就露出来盖在主界面上:截图前点掉,否则整张图被它的遮罩压暗
    await dismissGuide(ctx);
    const guideGone = await waitFor('guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 4_000);
    const picker = await waitFor('model picker shows the saved provider', `
      var b=document.querySelector('${PICKER}'); if(!b) return {ok:false, detail:'no picker'};
      return {ok: b.disabled === false && b.textContent.indexOf(${JSON.stringify(MODEL)}) >= 0, detail: 'disabled='+b.disabled+' text='+b.textContent};`, 6_000);
    let menu: Pair = [false, 'skipped'];
    let menuClosed: Pair = [false, 'skipped'];
    let evidence2 = '未截';
    if (picker[0]) {
      menu = await openPickerMenu(ctx, 1);
      await sleep(250); // 菜单 120ms 淡入
      evidence2 = await evidenceShot(ctx, 'wprov1-picker-one-provider.png');
      await esc(ctx);
      menuClosed = await ctx.waitFor('model menu closed', `return {ok: !document.querySelector('[data-testid="model-menu"]'), detail:'closed'};`, 3_000);
    }
    // 恢复:fake host 回到默认的两个 Provider;重载页面让界面重读(向导随挂载重新弹回欢迎页,后面的向导步接着用)
    await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'default' });
    await reload(ctx);
    const back = await waitFor('wizard back on the welcome page; default providers restored', `
      var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始配置';});
      var p=document.querySelector('${PICKER}');
      return {ok: !!b && !!p && p.textContent.indexOf('fake-m') >= 0 && !!document.querySelector('.host-dot.on'), detail: 'welcomeBtn='+!!b+' picker='+(p?p.textContent:'none')+' hostDot='+!!document.querySelector('.host-dot.on')};`, 20_000);
    return [done[0] && routed && called && narrow[0] && closed[0] && guideGone[0] && picker[0] && menu[0] && menuClosed[0] && back[0],
      `完成页: ${done[1]}; host: model=${JSON.stringify(state?.model)} chatProvider=${JSON.stringify(state?.chatProvider)} providers=${JSON.stringify(names)} /api/model 调用=${JSON.stringify(stats?.modelCalls)}; 窄窗 360×640: ${narrow[1]}; 关闭向导=${closed[1]} / 引导层=${guideGone[1]}; 顶栏: ${picker[1]}; 菜单: ${menu[1]} / ${menuClosed[1]}; 证据图: ${evidence1}、${evidence2}; 恢复: ${back[1]}`];
  });
}

/* ========== 完整验收里的三步 ========== */
export async function runWProv1Steps(ctx: StepContext): Promise<void> {
  const { js, step, waitFor, sleep, shot } = ctx;
  await installVar(ctx);
  /** 向导构造下重载后向导会自动弹回欢迎页、挡住主界面:主界面上的三步开工前先取消它(完整验收里向导早已关闭,这里是空操作)。 */
  const dismissWizard = async (): Promise<Pair> => {
    if (!wizardConstructed()) return [true, 'no wizard variant'];
    await waitFor('wizard re-opened', `return {ok: !!document.querySelector('.wizard-overlay'), detail:'open'};`, 10_000);
    await js(wizardButton('取消'));
    return waitFor('wizard dismissed', `return {ok: !document.querySelector('.wizard-overlay'), detail:'closed'};`, 5_000);
  };

  /* ========== 1. 没有可用模型:发送前拦下 ========== */
  await step('模型服务(发送前):没有可用的对话模型 → 输入框下方常驻「还没有配置模型服务」+「去配置」(符号 + 文字);点发送不发请求(fake host 的 /api/task 计数不变)、不进运行态、草稿保留,Enter 同样被拦;「去配置」打开设置 › 模型服务', async () => {
    // 进全新环境:清空 fake host 的 Provider 与 chat 路由,重载页面让界面重读(model 为空)
    if (await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'none' }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
    await reload(ctx);
    await installVar(ctx); // 页面重载后辅助变量没了
    const mounted = await waitFor('composer mounted after reload', `var t=document.querySelector('${TA}'); return {ok: !!t, detail:'mounted'};`, 20_000);
    const hint = await waitFor('no-model hint shown (model read back empty)', `
      var a=document.querySelector('${ALERT}');
      return {ok: !!a && !!document.querySelector('.host-dot.on'), detail: 'alert='+(a?a.textContent:'none')+' hostDot='+!!document.querySelector('.host-dot.on')};`, 15_000);
    const wizardGone = await dismissWizard();
    if (!mounted[0] || !hint[0] || !wizardGone[0]) return [false, `${mounted[1]}; ${hint[1]}; 向导: ${wizardGone[1]}`];
    await dismissGuide(ctx); // 重载后引导层又会出现
    await waitFor('guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 4_000);
    await sleep(300);
    await globalKey(ctx, { key: 'n', ctrlKey: true });
    const ready = await waitFor('composer enabled, footnote replaced by the hint', `
      var t=document.querySelector('${TA}');
      return {ok: !!t && t.disabled === false && !document.querySelector('[data-testid="composer-hint"]'), detail: 'enabled='+(t?!t.disabled:false)+' footnoteGone='+!document.querySelector('[data-testid="composer-hint"]')};`, 5_000);
    if (!ready[0]) return ready;
    const TEXT = '没有配置模型时这条消息不应该发出去';
    await ctx.typeInto(TA, TEXT);
    await sleep(200);
    const shown = await waitFor('hint geometry', `
      var a=document.querySelector('${ALERT}'), b=document.querySelector('${SETUP_BTN}'), c=document.querySelector('[data-testid="composer-card"]'), s=document.querySelector('[data-testid="composer-send"]');
      if(!a || !b || !c || !s) return {ok:false, detail:'alert='+!!a+' setupBtn='+!!b};
      var ar=a.getBoundingClientRect(), br=b.getBoundingClientRect(), cr=c.getBoundingClientRect(), bs=getComputedStyle(b), ic=a.querySelector('.hmh-icon');
      var e=document.elementFromPoint(br.left+br.width/2, br.top+br.height/2);
      var below = ar.top >= cr.bottom - 1 && ar.bottom <= window.innerHeight, hit = !!e && (e===b || b.contains(e));
      return { ok: /还没有配置模型服务/.test(a.textContent) && below && hit && !!ic && getComputedStyle(ic).color === window.__uvVar('--hmh-orange-text') && bs.fontSize === '12px' && s.disabled === false,
        detail: 'text='+a.textContent+' belowCard='+below+' setupHit='+hit+' icon='+!!ic+' sendEnabled='+(s.disabled===false)};`, 4_000);
    const before = await hostGet<HostStats>(ctx, '/api/fake/stats');
    await clickSend(ctx);
    await sleep(700);
    await keyOn(ctx, `document.querySelector('${TA}')`, { key: 'Enter' });
    await sleep(500);
    const after = await hostGet<HostStats>(ctx, '/api/fake/stats');
    const held = (await js(`(function(){
      var t=document.querySelector('${TA}');
      var users=[].slice.call(document.querySelectorAll('.turn.user')).filter(function(x){ return x.textContent.indexOf(${JSON.stringify(TEXT)}) >= 0; });
      return JSON.stringify({ draft: t ? t.value : null, runChip: !!document.querySelector('[data-testid="run-chip"]'), userTurns: users.length, errorCards: document.querySelectorAll('.turn.system').length });
    })()`)) as string;
    const h = JSON.parse(held) as { draft: string | null; runChip: boolean; userTurns: number; errorCards: number };
    const notSent = (before?.tasks ?? -1) === (after?.tasks ?? -2) && h.draft === TEXT && !h.runChip && h.userTurns === 0 && h.errorCards === 0;
    const evidence = await evidenceShot(ctx, 'wprov1-composer-no-model-hint.png');
    await js(`(function(){ var b=document.querySelector('${SETUP_BTN}'); if(b) b.click(); })()`);
    const settings = await waitFor('「去配置」opens settings › providers', SETTINGS_ON_PROVIDERS, 5_000);
    // KEY5:从「去配置」进来 —— 默认选中第一张免费卡片(智谱 GLM)、编号的三步摆出来、焦点在密钥框上
    const freeEntry = await waitFor('「去配置」: the first free card is picked, the three steps are shown, the key box has focus', `
      var f=document.querySelector('${SETUP}'); if(!f) return {ok:false, detail:'no form'};
      var on=[].slice.call(f.querySelectorAll('[role="radio"][aria-checked="true"]')).map(function(x){ return x.getAttribute('data-testid'); });
      var k=f.querySelector('[data-testid="provider-api-key"]'), st=f.querySelector('[data-testid="provider-steps"]');
      return {ok: on.length===1 && on[0]==='provider-free-zhipu' && !!st && !!k && document.activeElement===k, detail: 'checked='+on.join(',')+' steps='+!!st+' focus='+(document.activeElement ? (document.activeElement.getAttribute('data-testid')||String(document.activeElement.className).split(' ')[0]) : 'none')};`, 4_000);
    await esc(ctx);
    const settingsClosed = await closeSettings(ctx);
    return [shown[0] && notSent && settings[0] && freeEntry[0] && settingsClosed[0],
      `提示行: ${shown[1]}; 未发出: /api/task 计数 ${before?.tasks} → ${after?.tasks}、草稿保留=${h.draft === TEXT}、运行胶囊=${h.runChip}、用户轮=${h.userTurns}、错误卡=${h.errorCards}; 「去配置」: ${settings[1]}; 免费开始: ${freeEntry[1]}; ${settingsClosed[1]}; 证据图: ${evidence}`];
  });

  /* ========== 2. 错误卡:这类失败说人话 ========== */
  // WFB1 起错误卡统一成「符号 + 一句人话标题 + 查看详情(默认折叠)」:这一步的断言随之改到新形态(标题与说明文字、详情里的原文);
  // 其余失败不再把 code 当标签,标题是「任务失败」,原文同样收在详情里(归类全表见 uiverify-wfb1.ts 与 ui-failures.test.mjs)。
  await step('模型服务(错误卡):运行失败的原文是「地址无效 / 没配置模型」→ 人话标题 + 指路说明(设置 › 模型服务)+「去配置」;原始错误与 code 收在默认折叠的「查看详情」里、点开可见全文;其它失败标题为「任务失败」,原文同样收在详情里', async () => {
    const sid = await js(`(function(){ var r=document.querySelector('.session-row.active'); return r ? r.dataset.sessionId : ''; })()`) as string;
    if (sid === '') return [false, 'no active session'];
    const failWith = async (tag: string, message: string): Promise<boolean> => {
      const runId = `uv-wprov1-${tag}-${Date.now()}`;
      if (!await emit(ctx, sid, runId, 'run.started', { task: `失败验收:${tag}`, mode: 'auto' })) return false;
      return emit(ctx, sid, runId, 'run.failed', { error: { code: 'RUNTIME_CRASHED', message, retryable: true } });
    };
    if (!await failWith('setup', LIVE_ERROR)) return [false, 'fakeEmit 不可用(仅 fake 模式)'];
    const card = await waitFor('error card in plain words, raw error collapsed', `
      var c=${LAST_ERROR_CARD}; if(!c) return {ok:false, detail:'no error card'};
      var chip=c.querySelector('.status-chip'), p=c.querySelector('.err-hint'), d=c.querySelector('[data-testid="error-raw"]'), pre=d?d.querySelector('pre'):null, btn=c.querySelector('.err-setup');
      var plain = !!p && p.textContent.indexOf('设置')>=0 && p.textContent.indexOf('模型服务')>=0;
      // 折叠态的原始错误对用户不可见:渲染文本(innerText)里没有它,checkVisibility 为 false,屏幕上也点不到它
      // (Chromium 给未展开的 <details> 内容保留了布局尺寸,所以不能拿高度 == 0 当判据)
      var hit = false;
      if (pre) { pre.scrollIntoView({block:'center'}); var pr=pre.getBoundingClientRect(), pe=document.elementFromPoint(pr.left+pr.width/2, pr.top+Math.min(pr.height/2, 10)); hit = !!pe && (pe===pre || pre.contains(pe)); }
      var cv = pre ? pre.checkVisibility() : null;
      var titled = !!chip && chip.getAttribute('data-kind')==='invalid_url' && chip.textContent === '模型服务没有配置好,请到设置里检查';
      return { ok: titled && plain && !!d && d.open === false && !!pre && pre.textContent === ${JSON.stringify(`RUNTIME_CRASHED\n${LIVE_ERROR}`)}
          && c.innerText.indexOf('Invalid URL') < 0 && c.innerText.indexOf('RUNTIME_CRASHED') < 0 && cv === false && !hit && !!btn && btn.textContent === '去配置' && !!c.querySelector('.err-meta'),
        detail: 'chip='+(chip?chip.textContent:'none')+' kind='+(chip?chip.getAttribute('data-kind'):'none')+' plain='+plain+' rawOpen='+(d?String(d.open):'none')+' preH='+(pre?Math.round(pre.getBoundingClientRect().height):'none')+' checkVisibility='+cv+' rawHitTest='+hit+' visibleHasRaw='+(c.innerText.indexOf('Invalid URL')>=0)+' setupBtn='+(btn?btn.textContent:'none')};`, 6_000);
    if (!card[0]) return card;
    await shot('wprov1-error-card-collapsed');
    await js(`(function(){ var s=document.querySelector('.turn.system [data-testid="error-raw"] summary'); if(s) s.click(); })()`);
    const opened = await waitFor('raw error expanded on demand', `
      var c=${LAST_ERROR_CARD}, d=c.querySelector('[data-testid="error-raw"]'), pre=d.querySelector('pre');
      pre.scrollIntoView({block:'center'});
      var r=pre.getBoundingClientRect(), pe=document.elementFromPoint(r.left+r.width/2, r.top+Math.min(r.height/2, 10)), hit=!!pe && (pe===pre || pre.contains(pe));
      return { ok: d.open === true && r.height > 0 && hit && pre.checkVisibility() === true && c.innerText.indexOf('Invalid URL') >= 0 && c.innerText.indexOf('provider: failed after 6 attempts') >= 0 && c.innerText.indexOf('RUNTIME_CRASHED') >= 0,
        detail: 'open='+d.open+' preH='+Math.round(r.height)+' rawHitTest='+hit};`, 4_000);
    await shot('wprov1-error-card-expanded');
    await js(`(function(){ var b=document.querySelector('.turn.system .err-setup'); if(b) b.click(); })()`);
    const settings = await waitFor('error card「去配置」opens settings › providers', SETTINGS_ON_PROVIDERS, 5_000);
    await esc(ctx);
    const settingsClosed = await closeSettings(ctx);
    if (!await failWith('other', OTHER_ERROR)) return [false, 'fakeEmit 失败'];
    const other = await waitFor('other failures read as a failed task; raw text stays in the collapsed details', `
      var c=${LAST_ERROR_CARD}; if(!c) return {ok:false, detail:'no error card'};
      var chip=c.querySelector('.status-chip'), d=c.querySelector('[data-testid="error-raw"]'), pre=d?d.querySelector('pre'):null;
      var rawExact = !!pre && pre.textContent === ${JSON.stringify(`RUNTIME_CRASHED\n${OTHER_ERROR}`)};
      return { ok: !!chip && chip.getAttribute('data-kind')==='failed' && chip.textContent === '任务失败' && rawExact && d.open === false && c.innerText.indexOf('EACCES') < 0 && c.innerText.indexOf('RUNTIME_CRASHED') < 0 && !c.querySelector('.err-setup') && !c.querySelector('.err-hint'),
        detail: 'chip='+(chip?chip.textContent:'none')+' kind='+(chip?chip.getAttribute('data-kind'):'none')+' rawExact='+rawExact+' rawOpen='+(d?String(d.open):'none')+' visibleHasRaw='+(c.innerText.indexOf('EACCES')>=0)};`, 6_000);
    return [card[0] && opened[0] && settings[0] && settingsClosed[0] && other[0],
      `折叠态: ${card[1]}; 点开: ${opened[1]}; 「去配置」: ${settings[1]} / ${settingsClosed[1]}; 其它失败: ${other[1]}`];
  });

  /* ========== 3. 设置页保存:自动选用 / 不改已有选择 ========== */
  await step('模型服务(设置页):没有可用模型时保存第一个 Provider → 自动选用(提示「已保存并选用 …」、顶栏随即显示它、输入区提示消失、单个 Provider 的菜单可点且带勾);已有可用模型时再保存一个 → 当前模型不变、没有调 /api/model、提示写明「当前模型保持不变」', async () => {
    const HINT = `${SETTINGS} .settings-note[role="status"]`;
    const hintIs = (text: string): Promise<Pair> => ctx.waitFor('provider hint', `var h=document.querySelector('${HINT}'); return {ok: !!h && h.textContent === ${JSON.stringify(text)}, detail: h ? h.textContent : 'no hint'};`, 8_000);
    /** 打开设置 › 模型服务并填好表单(不提交)。已有服务商时表单收成「添加模型服务」按钮(KEY1),先点开;点开后表单必须是空的(上一次保存后已清空)。 */
    const fillForm = async (name: string, model: string): Promise<Pair> => {
      await globalKey(ctx, { key: ',', ctrlKey: true });
      const opened = await waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 4_000);
      if (!opened[0]) return opened;
      await ctx.clickTab(SETTINGS, 'providers');
      await js(`(function(){ var b=document.querySelector('${SETTINGS} [data-testid="provider-add"]'); if(b) b.click(); })()`);
      // KEY5:上一步从「去配置」进来时默认选中了第一张免费卡片(智谱 GLM),关掉设置不清这个选择 —— 选中的只许是它;密钥框必须是空的
      const fresh = await waitFor('form open and empty', `
        var f=document.querySelector('${SETUP}'); if(!f) return {ok:false, detail:'no form'};
        var k=f.querySelector('[data-testid="provider-api-key"]'), on=[].slice.call(f.querySelectorAll('[role="radio"][aria-checked="true"]')).map(function(x){ return x.getAttribute('data-testid'); });
        var pickedOk = on.length === 0 || (on.length === 1 && on[0] === 'provider-free-zhipu');
        return {ok: k !== null && k.value === '' && pickedOk, detail: 'keyEmpty='+(k ? k.value === '' : 'no key field')+' checked='+on.join(',')};`, 4_000);
      if (!fresh[0]) return fresh;
      await fillCustom(ctx, SETTINGS, name, BASE_URL, model);
      return waitFor('provider form filled', setupValues(SETUP, { name, baseUrl: BASE_URL, model }), 4_000);
    };
    /** 提交。保存成功后表单收起(新 Provider 出现在上面的列表里)。 */
    const submit = async (): Promise<Pair> => {
      await js(`(function(){ var b=document.querySelector('${SETTINGS} [data-testid="provider-save"]'); if(b) b.click(); })()`);
      return waitFor('form folded into the add button after save', `
        var s=document.querySelector('${SETTINGS}'), f=s?s.querySelector('${SETUP}'):null, b=s?s.querySelector('[data-testid="provider-add"]'):null;
        return {ok: !!b && !f, detail: b ? 'folded' : (f ? 'form still open' : 'neither')};`, 8_000);
    };
    const pickerShows = (model: string): Promise<Pair> => ctx.waitFor(`picker shows ${model}`, `
      var p=document.querySelector('${PICKER}'); if(!p) return {ok:false, detail:'no picker'};
      return {ok: p.disabled === false && p.textContent.indexOf(${JSON.stringify(model)}) >= 0, detail: 'disabled='+p.disabled+' text='+p.textContent};`, 6_000);
    const names = (s: HostState | null): string[] => (s?.providersDetail ?? []).map((p) => p.name).sort();

    // A. 全新环境(上两步之后仍然没有可用模型):保存第一个 Provider → 选用
    const filledA = await fillForm('zhipu-wprov1', 'wprov1-glm');
    if (!filledA[0]) return filledA;
    const savedA = await submit();
    const hintA = await hintIs('已保存并选用 zhipu-wprov1');
    const stA = await hostGet<HostState>(ctx, '/api/state');
    const statsA = await hostGet<HostStats>(ctx, '/api/fake/stats');
    const routedA = stA?.model === 'wprov1-glm' && stA.chatProvider === 'zhipu-wprov1' && names(stA).length === 1 && names(stA)[0] === 'zhipu-wprov1';
    const calledA = JSON.stringify(statsA?.modelCalls) === JSON.stringify(['zhipu-wprov1']);
    await esc(ctx);
    const closedA = await closeSettings(ctx);
    const uiA = await waitFor('hint gone, footnote back, picker shows the selected model', `
      var p=document.querySelector('${PICKER}');
      return {ok: !document.querySelector('${ALERT}') && !!document.querySelector('[data-testid="composer-hint"]') && !!p && p.disabled === false && p.textContent.indexOf('wprov1-glm') >= 0,
        detail: 'alert='+!!document.querySelector('${ALERT}')+' footnote='+!!document.querySelector('[data-testid="composer-hint"]')+' picker='+(p?p.textContent:'none')};`, 6_000);
    const menuA = uiA[0] ? await openPickerMenu(ctx, 1) : [false, 'skipped'] as Pair;
    if (uiA[0]) { await sleep(250); await shot('wprov1-picker-one-provider'); await esc(ctx); await waitFor('model menu closed', `return {ok: !document.querySelector('[data-testid="model-menu"]'), detail:'closed'};`, 3_000); }

    // B. 已有可用模型:再保存一个 → 只保存,不改当前模型
    const filledB = await fillForm('extra-wprov1', 'wprov1-extra');
    if (!filledB[0]) return filledB;
    const savedB = await submit();
    const hintB = await hintIs('已保存 extra-wprov1(密钥已写入 runtime,不回显) · 当前模型保持不变');
    const stB = await hostGet<HostState>(ctx, '/api/state');
    const statsB = await hostGet<HostStats>(ctx, '/api/fake/stats');
    const keptB = stB?.model === 'wprov1-glm' && stB.chatProvider === 'zhipu-wprov1' && names(stB).includes('extra-wprov1') && names(stB).length === 2 && (statsB?.modelCalls ?? []).includes('extra-wprov1') === false;
    await esc(ctx);
    const closedB = await closeSettings(ctx);
    const uiB = await pickerShows('wprov1-glm');
    return [savedA[0] && hintA[0] && routedA && calledA && closedA[0] && uiA[0] && menuA[0] && savedB[0] && hintB[0] && keptB && closedB[0] && uiB[0],
      `A 保存第一个: ${hintA[1]}; host: model=${JSON.stringify(stA?.model)} chatProvider=${JSON.stringify(stA?.chatProvider)} providers=${JSON.stringify(names(stA))} /api/model 调用=${JSON.stringify(statsA?.modelCalls)}; 界面: ${uiA[1]} / 菜单 ${menuA[1]}; `
      + `B 再保存一个: ${hintB[1]}; host: model=${JSON.stringify(stB?.model)} chatProvider=${JSON.stringify(stB?.chatProvider)} providers=${JSON.stringify(names(stB))} /api/model 调用=${JSON.stringify(statsB?.modelCalls)}; 界面: ${uiB[1]}`];
  });

  // 收尾:fake host 回到默认的两个 Provider(后面的步骤与下一次运行不受影响);界面到下次重读时跟上
  await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'default' });
}
