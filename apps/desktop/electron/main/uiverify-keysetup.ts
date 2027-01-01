/**
 * UIVERIFY · 棒 KEY1 步(配置模型服务:选服务商 → 粘贴密钥 → 保存)。
 *
 * 由 uiverify.ts 在 fake 模式下调用:
 *  - runKeySetupWizardStep:向导构造(--wizard 变体)里、WPROV1 的向导步之后 —— 配置页上是同一个组件,能存;
 *  - runKeySetupSteps:完整验收的 WFB1 步之后(设置页)。
 * 迭代时 HMH_DESKTOP_UIVERIFY_SECTION=keysetup 只跑这一段(完整验收不带该变量,步数只增不减)。
 * 全程 fake host,不连任何真实服务商:探测走假主机模式的替身(demo-ok- / demo-auth- / demo-down- 开头的密钥);
 * 「自定义」那几步起一个只听 127.0.0.1 的本地替身服务器,让真实的探测代码(主进程 net.fetch + probeModels)有地方可打。
 * 密钥页外开与探测在主进程换成计数替身:链接不会真的打开浏览器,还能数出「不许的地址一次都没探测」。
 * 断言的权威是 fake host 的 GET /api/state 与主进程的计数器,界面文字是第二道印证。
 * KEY3 的第 5 步、KEY4 的第 6、7 步:表单按内核的规矩拦;接口地址少写协议时系统按主机补、不是 http / https 的拦下;名称提示行的浅色证据。
 * 窄窗下设置面板的收窄与那一页在窄窗里的断言在 uiverify-narrow.ts(NARROW1)。
 * 证据图另存到 HMH_DESKTOP_UIVERIFY_EVIDENCE 指定的目录(没指定就不另存)。
 */
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dismissGuide, dismissWizard, evidenceShot, reloadPage, settledAfterReload } from './uiverify-wfb1-util.ts';
import { esc, globalKey, type Pair, type StepContext } from './uiverify-util.ts';

/** 现场拼的样例密钥(不是任何一家的真实密钥)。 */
const DEMO_OK = 'demo-ok-' + 'k'.repeat(20);
const DEMO_ZHIPU = 'demo-ok-' + '0'.repeat(32) + '.' + 'A'.repeat(16);
/** 故意短于 16 位:输入它不该触发防抖探测,失焦才探测。 */
const DEMO_AUTH = 'demo-auth-' + 'a'.repeat(5);
const LOCAL_KEY = 'local-' + 'k'.repeat(20);
const CODING = 'https://open.bigmodel.cn/api/coding/paas/v4';
const STANDARD = 'https://open.bigmodel.cn/api/paas/v4';
const CODING_KEY_PAGE = 'https://bigmodel.cn/coding-plan/personal/overview';
const STANDARD_KEY_PAGE = 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys';
const CODING_LABEL = '智谱 GLM 编程套餐';
/** 预设写进内核的名字(表里的 name):内核只收字母、数字、下划线、连字符,所以是连字符,不是空格。 */
const CODING_NAME = 'Zhipu-GLM-Coding';
/** KEY3:名称不合内核规矩时名称行下面的引导、地址解析不出主机名时状态行的那句(文案原样,i18n 的 setupNameRule / setupBadUrl)。 */
const NAME_RULE_ZH = '名称里只能用字母、数字、下划线和连字符(-)';
const NAME_RULE_EN = 'Use only letters, numbers, underscores and hyphens in the name';
const BAD_URL_ZH = '接口地址看不懂(要像 https://api.example.com/v1 或 http://127.0.0.1:端口/v1 这样写)';
/** KEY4:同一句的英文(i18n 的 setupBadUrl)。 */
const BAD_URL_EN = 'Cannot read this address (write it like https://api.example.com/v1 or http://127.0.0.1:port/v1)';
const RECOGNIZED_CODING = `已识别:${CODING_LABEL} · 2 个模型`;
/** KEY5:免费卡片的顺序与文字(i18n 的 setupFreeBadge;卡片上的那一句来自预设表 freeNoteZh / freeNoteEn)。 */
const ZH_CARDS: ReadonlyArray<readonly [string, string, string]> = [
  ['智谱 GLM', '免费', 'GLM-4.7-Flash 等模型长期免费'], ['魔搭', '免费', '上百个模型免费调用,有每日额度'],
  ['硅基流动', '免费', '部分小模型免费'], ['OpenRouter', '免费', '带 :free 后缀的模型免费'],
];
const EN_CARDS: ReadonlyArray<readonly [string, string, string]> = [
  ['Zhipu GLM', 'Free', 'GLM-4.7-Flash and other models are free'], ['ModelScope', 'Free', 'Over a hundred models, free within a daily quota'],
  ['SiliconFlow', 'Free', 'Some small models are free'], ['OpenRouter', 'Free', 'Models with a :free suffix are free'],
];
const CARD_IDS = ['zhipu', 'modelscope', 'siliconflow', 'openrouter'];
/** KEY5:「其他服务商」里还剩的 chips(智谱 GLM 与 OpenRouter 去了免费卡片)。 */
const ZH_CHIPS = ['智谱 GLM 编程套餐', 'DeepSeek', 'Kimi', '通义千问', '豆包', 'OpenAI', '自定义'];
const EN_CHIPS = ['Zhipu GLM Coding Plan', 'DeepSeek', 'Kimi', 'Qwen', 'Doubao', 'OpenAI', 'Custom'];
/** KEY5 三步的文案(i18n 的 setupStep1 / setupStep2 / setupSave)。 */
const ZH_STEPS = { one: '去官网拿密钥', two: '回来把密钥粘贴到这里', three: '保存' };
const EN_STEPS = { one: 'Get a key on the website', two: 'Come back and paste the key here', three: 'Save' };
/** 向导里第 ③ 步只是一句指路(i18n 的 setupStep3Wizard):「保存并继续」在卡片底部的操作条上。 */
const ZH_STEP3_WIZARD = '点右下角的「保存并继续」';
const MODELSCOPE_BASE = 'https://api-inference.modelscope.cn/v1';
const MODELSCOPE_KEY_PAGE = 'https://www.modelscope.cn/my/myaccesstoken';
const SILICONFLOW_KEY_PAGE = 'https://cloud.siliconflow.cn/account/ak';
const MODELSCOPE_FREE_DEFAULT = 'Qwen/Qwen3.8-27B';
const RECOGNIZED_MODELSCOPE = `已识别:魔搭 · 2 个模型 · 默认 ${MODELSCOPE_FREE_DEFAULT}(免费)`;

const SETTINGS = '[data-testid="settings-panel"]';
const SETUP = `${SETTINGS} [data-testid="provider-setup"]`;
const KEY_INPUT = `${SETUP} [data-testid="provider-api-key"]`;
const WIZARD_SETUP = '.wizard-overlay [data-testid="provider-setup"]';

interface HostProvider { name: string; model: string; baseUrl: string; hasKey: boolean; keyTail?: string }
interface HostState { model?: string; chatProvider?: string; providersDetail?: HostProvider[] }
type Counters = { probes: string[]; opened: string[] };

const hostCall = (ctx: StepContext, method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<unknown> =>
  ctx.fakeRequest === undefined ? Promise.resolve(null) : ctx.fakeRequest(method, path, body);
const hostState = async (ctx: StepContext): Promise<HostState | null> => (await hostCall(ctx, 'GET', '/api/state')) as HostState | null;
const click = (ctx: StepContext, sel: string): Promise<unknown> => ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(sel)}); if(el) el.click(); return !!el; })()`);
/** 失焦:派发 focusout(React 的 onBlur 监听的就是它)。窗口不是系统焦点时浏览器不派发真实的 blur,所以不靠 focus()/blur()。 */
const blur = (ctx: StepContext, sel: string): Promise<unknown> => ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(sel)}); if(el) el.dispatchEvent(new FocusEvent('focusout', {bubbles:true})); return !!el; })()`);
const statusText = async (ctx: StepContext, scope: string): Promise<string | null> =>
  (await ctx.js(`(function(){ var s=document.querySelector(${JSON.stringify(`${scope} [data-testid="provider-setup-status"]`)}); return s ? s.textContent : null; })()`)) as string | null;

/** 页面里读一份配置表单的现状(KEY1 的 ProviderSetup),存进变量 st;表单不在时直接回失败。 */
const FORM_STATE = (scope: string): string => `
  var st = (function(){
    var f=document.querySelector(${JSON.stringify(`${scope} [data-testid="provider-setup"]`)}); if(!f) return null;
    function q(t){ return f.querySelector('[data-testid="'+t+'"]'); }
    var key=q('provider-api-key'), model=q('provider-model'), save=q('provider-save'), link=q('provider-key-page'), adv=q('provider-advanced'), status=q('provider-setup-status'), nameEl=q('provider-name'), note=q('provider-name-note');
    var checked=[].slice.call(f.querySelectorAll('[role="radio"]')).filter(function(x){return x.getAttribute('aria-checked')==='true';}).map(function(x){ return (x.getAttribute('data-testid')||'').replace('provider-chip-','').replace('provider-free-',''); });
    var other=[].slice.call(f.querySelectorAll('button')).filter(function(b){ var t=b.getAttribute('data-testid')||''; return b.getAttribute('role')!=='radio' && t.indexOf('provider-chip-')!==0 && t.indexOf('provider-free-')!==0 && t!=='provider-key-page' && t!=='provider-save'; }).length;
    var oth=q('provider-other'), steps=q('provider-steps');
    return {
      keyType: key ? key.type : 'none', keyLen: key ? key.value.length : -1, otherButtons: other, checked: checked,
      status: status ? status.textContent : null, statusRole: status ? status.getAttribute('role') : null,
      modelTag: model ? model.tagName : 'none', modelValue: model ? (model.tagName === 'BUTTON' ? model.textContent.trim() : model.value) : null, modelPlaceholder: model && model.tagName === 'INPUT' ? model.placeholder : null,
      saveDisabled: save ? save.disabled : null, saveText: save ? save.textContent.trim() : null,
      link: link ? link.textContent.trim() : null, linkTag: link ? link.tagName : null, linkHref: link ? link.getAttribute('href') : null, linkIcon: link ? !!link.querySelector('svg.hmh-icon') : null, linkDisabled: link ? link.disabled : null,
      advancedOpen: adv ? adv.open : null, name: q('provider-name') ? q('provider-name').value : null, baseUrl: q('provider-base-url') ? q('provider-base-url').value : null,
      nameNote: note ? note.textContent : null, nameInvalid: nameEl ? nameEl.getAttribute('aria-invalid') : null, nameDescribedBy: nameEl ? nameEl.getAttribute('aria-describedby') : null,
      // KEY5:「其他服务商」开没开、编号的三步在不在、密钥框在第几步里
      otherOpen: oth ? oth.open : null, steps: steps !== null, keyInStep: key ? (key.closest('[data-testid="provider-step-2"]') ? 2 : 0) : -1,
      // POL1 6b:密钥框拿着键盘焦点
      keyFocused: key ? document.activeElement === key : null,
      // 诊断:此刻谁拿着焦点、窗口是不是系统焦点(密钥框没拿到焦点时看是被谁拿走了)
      active: (function(){ var a=document.activeElement; return !a ? 'null' : a.tagName.toLowerCase()+(a.getAttribute('data-tab') ? '[data-tab='+a.getAttribute('data-tab')+']' : '')+(a.getAttribute('data-testid') ? '['+a.getAttribute('data-testid')+']' : '')+(typeof a.className==='string' && a.className ? '.'+a.className.split(' ')[0] : ''); })(),
      winFocused: document.hasFocus(),
    };
  })();
  if (!st) return {ok:false, detail:'no form'};`;
const formIs = (scope: string, cond: string, shown: string): string => `${FORM_STATE(scope)}\n  return {ok: (${cond}), detail: ${shown}};`;
const SHOW = `JSON.stringify({checked:st.checked, status:st.status, model:st.modelTag+':'+st.modelValue, save:st.saveDisabled, link:st.link, adv:st.advancedOpen})`;

const chipsAre = (scope: string, want: readonly string[]): string => `
  var f=document.querySelector(${JSON.stringify(`${scope} [data-testid="provider-setup"]`)}); if(!f) return {ok:false, detail:'no form'};
  var g=f.querySelector('[data-testid="provider-chips"]'); if(!g) return {ok:false, detail:'no chip group'};
  var names=[].slice.call(g.querySelectorAll('[role="radio"]')).map(function(x){return x.textContent.trim();}), want=${JSON.stringify(want)};
  var labelled = g.getAttribute('aria-labelledby') ? !!document.getElementById(g.getAttribute('aria-labelledby')) : !!g.getAttribute('aria-label');
  return {ok: g.getAttribute('role')==='radiogroup' && labelled && names.length === want.length && names.every(function(n,i){ return n === want[i]; }),
    detail: 'role='+g.getAttribute('role')+' labelled='+labelled+' chips='+names.join('|')};`;

/** KEY5:免费卡片的顺序与文字(radiogroup、有可访问名;每张 = 服务商名 + 「免费」徽标 + 一句说明;data-testid = provider-free-<id>)。 */
const cardsAre = (scope: string, want: ReadonlyArray<readonly [string, string, string]>): string => `
  var f=document.querySelector(${JSON.stringify(`${scope} [data-testid="provider-setup"]`)}); if(!f) return {ok:false, detail:'no form'};
  var g=f.querySelector('[data-testid="provider-free"]'); if(!g) return {ok:false, detail:'no card group'};
  var cs=[].slice.call(g.querySelectorAll('[role="radio"]'));
  var rows=cs.map(function(c){ var n=c.querySelector('.setup-free-name'), b=c.querySelector('.setup-free-badge'), t=c.querySelector('.setup-free-note'); return [n ? n.firstChild.textContent.trim() : '', b ? b.textContent.trim() : '', t ? t.textContent.trim() : '', c.getAttribute('data-testid')||'']; });
  var want=${JSON.stringify(want)}, ids=${JSON.stringify(CARD_IDS)};
  var labelled = g.getAttribute('aria-labelledby') ? !!document.getElementById(g.getAttribute('aria-labelledby')) : !!g.getAttribute('aria-label');
  var same = rows.length === want.length && rows.every(function(r,i){ return r[0]===want[i][0] && r[1]===want[i][1] && r[2]===want[i][2] && r[3]==='provider-free-'+ids[i]; });
  return {ok: g.getAttribute('role')==='radiogroup' && labelled && same, detail: 'role='+g.getAttribute('role')+' labelled='+labelled+' cards='+rows.map(function(r){ return r[3]+'='+r[0]+'['+r[1]+'] '+r[2]; }).join(' | ')};`;

/** 点开「其他服务商」(已经开着时是空操作):像用户那样点那一行。 */
const openOther = (ctx: StepContext, scope: string): Promise<unknown> =>
  ctx.js(`(function(){ var d=document.querySelector(${JSON.stringify(`${scope} [data-testid="provider-other"]`)}); if(!d) return 'none'; if(!d.open) d.querySelector('summary').click(); return d.open; })()`);

/** 粘贴:先派发 paste 事件(走组件的 onPaste),再像浏览器那样把文字放进输入框 —— 紧跟着的 input 事件是 InputEvent,inputType 为 insertFromPaste。合成事件不会自己插入文字。 */
const pasteInto = (ctx: StepContext, sel: string, text: string): Promise<unknown> => ctx.js(`(function(){
  var el=document.querySelector(${JSON.stringify(sel)}); if(!el) return 'NOEL';
  var dt=new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(text)});
  el.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData: dt}));
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(text)});
  el.dispatchEvent(new InputEvent('input', {bubbles:true, inputType:'insertFromPaste'}));
  return 'OK';
})()`);

/** 截证据图前把界面收拾干净:焦点落到一个输入框上(页签的程序化焦点会带出提示气泡),指针挪到侧栏的空白处(真实鼠标恰好停在按钮上时悬停提示会盖住画面)。 */
async function settleForShot(ctx: StepContext, focusSel: string): Promise<void> {
  await ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(focusSel)}); if(el) el.focus(); return true; })()`);
  try { ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: 300, y: 640 }); } catch { /* 截图前的收拾,尽力而为 */ }
  await ctx.sleep(350);
}

/** 截图前确认提示气泡不在画面上:页签的程序化焦点会带出它,而且来得可能很晚;页签还握着焦点就让它失焦,它一失焦气泡就收。 */
const tooltipGone = (ctx: StepContext): Promise<Pair> => ctx.waitFor('no tooltip on screen', `
  var t=document.querySelector('.tooltip'), a=document.activeElement, hidden=!t || getComputedStyle(t).visibility==='hidden';
  if(!hidden && a instanceof HTMLElement && a.classList.contains('sheet-tab')) a.blur();
  return {ok: hidden, detail: 'tooltip='+(t ? getComputedStyle(t).visibility+'/'+t.textContent : 'none')+' active='+(a ? (a.getAttribute('data-tab')||a.getAttribute('data-testid')||a.tagName) : 'none')};`, 3_000);

/** 在 ms 内等到 pred 成真(主进程这边轮询计数器 / 页面状态用)。 */
async function within(ctx: StepContext, ms: number, pred: () => boolean | Promise<boolean>): Promise<boolean> {
  const started = Date.now();
  for (;;) {
    if (await pred()) return true;
    if (Date.now() - started >= ms) return false;
    await ctx.sleep(15);
  }
}

/** 起点归一:重载(表单的展开 / 折叠回到默认)、收掉向导与演示引导、等内核绿点。 */
async function freshPage(ctx: StepContext): Promise<Pair> {
  await reloadPage(ctx);
  await dismissWizard(ctx);
  const dot = await ctx.waitFor('host dot on', `var d=document.querySelector('.host-dot'); return {ok: !!d && d.classList.contains('on'), detail: d ? d.className : 'no dot'};`, 20_000);
  if (!dot[0]) return dot;
  await dismissGuide(ctx);
  return ctx.waitFor('guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 5_000);
}
async function openProviders(ctx: StepContext): Promise<Pair> {
  await globalKey(ctx, { key: ',', ctrlKey: true });
  const opened = await ctx.waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 5_000);
  if (!opened[0]) return opened;
  await ctx.clickTab(SETTINGS, 'providers');
  return ctx.waitFor('providers tab', `var t=document.querySelector('${SETTINGS} .sheet-tab[data-tab="providers"]'); return {ok: !!t && t.getAttribute('aria-selected')==='true', detail:'selected'};`, 5_000);
}
/** 点开「添加模型服务」(已经展开时是空操作)。 */
async function openForm(ctx: StepContext): Promise<Pair> {
  await click(ctx, `${SETTINGS} [data-testid="provider-add"]`);
  return ctx.waitFor('setup form open', `return {ok: !!document.querySelector('${SETUP}'), detail:'open'};`, 5_000);
}

/**
 * 本地替身模型服务:只听 127.0.0.1,不校验密钥 —— 每个请求的路径与 Authorization 头原样记进 hits,由步骤断言。
 * GET /v1/models 回一小份列表(含一个非对话模型);GET /hang/v1/models 永不回应(验收超时);其它 404。
 */
interface StandIn { port: number; hits: Array<{ url: string; auth: string | undefined }>; hangHits: number; close(): Promise<void> }
async function startStandIn(): Promise<StandIn> {
  const hits: Array<{ url: string; auth: string | undefined }> = [];
  const hanging: ServerResponse[] = [];
  const server: Server = createServer((req, res) => {
    const url = req.url ?? '';
    hits.push({ url, auth: req.headers.authorization });
    if (url === '/hang/v1/models') { hanging.push(res); return; }
    if (url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'local-chat' }, { id: 'local-embedding' }, { id: 'local-vl' }] }));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"error":{"message":"no route"}}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const address = server.address() as AddressInfo;
  if (address.address !== '127.0.0.1') throw new Error(`stand-in must listen on 127.0.0.1, got ${address.address}`);
  return {
    port: address.port, hits, get hangHits() { return hanging.length; },
    close: async () => { for (const r of hanging) r.destroy(); server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); },
  };
}

const wizardButton = (text: string): string =>
  `(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()===${JSON.stringify(text)};}); if(b) b.click(); return !!b; })()`;

/* ========== 向导构造里的一步 ========== */
export async function runKeySetupWizardStep(ctx: StepContext): Promise<void> {
  const { js, step, waitFor } = ctx;
  await step('向导(配置模型服务):全新环境 → 配置页上是同一个组件(紧凑布局),默认选中第一张免费卡片「智谱 GLM」(四张卡片顺序固定;编号的三步已经摆出来;「其他服务商」收着,点开是 7 个 chips)→ 选 DeepSeek、粘贴 demo-ok- 密钥 → 「已识别」、模型下拉默认选好 → 「保存并继续」可点 → 完成页写明「已保存并选用 DeepSeek」,假主机里是预设的名字与地址 → 关掉向导后设置里的表单是空的(密钥没有留在表单状态里)', async () => {
    if (await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'none' }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
    await js(wizardButton('开始配置'));
    const install = await waitFor('wizard auto install page', `var c=document.querySelector('.wizard-card'); return {ok: !!c && c.classList.contains('wizard-page-install'), detail: c ? c.className : 'no wizard'};`, 12_000);
    if (!install[0]) return install;
    await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-page-install .wizard-alt-link')).find(function(x){return x.textContent.indexOf('改用内置精简内核')>=0;}); if(b) b.click(); })()`);
    // 假主机里一个 Provider 都没有:配置页不会自动跳过
    const form = await waitFor('config page shows the same component', `
      var f=document.querySelector('${WIZARD_SETUP}'), save=document.querySelector('[data-testid="wizard-save-provider"]');
      if(!f) return {ok:false, detail:'no form; card='+(document.querySelector('.wizard-card')||{className:'none'}).className};
      var saveHit=(function(){ if(!save) return false; save.scrollIntoView({block:'nearest'}); var r=save.getBoundingClientRect(), e=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return !!e && (e===save || save.contains(e)); })();
      return {ok: save !== null && save.disabled === true && saveHit && !f.querySelector('[data-testid="provider-save"]') && f.className.indexOf('compact') >= 0, detail: 'saveDisabled='+(save?String(save.disabled):'no button')+' saveHit='+saveHit+' ownSave='+!!f.querySelector('[data-testid="provider-save"]')+' class='+f.className};`, 12_000);
    // KEY5:默认选中第一张免费卡片 → 三步摆出来;第 3 步在向导里只是一句指路(「保存并继续」在卡片底部的操作条上)
    const cards = await waitFor('four free cards in order', cardsAre('.wizard-overlay', ZH_CARDS), 4_000);
    const freeDefault = await waitFor('the first free card is picked by default; the three steps are shown', formIs('.wizard-overlay', `st.checked.join()==='zhipu' && st.steps===true && st.link===${JSON.stringify(ZH_STEPS.one)} && st.linkTag==='BUTTON' && st.linkIcon===true && st.linkDisabled===false && st.keyInStep===2 && st.otherOpen===false && st.advancedOpen===false && st.modelTag==='none' && st.saveDisabled===null`, `JSON.stringify({checked:st.checked, steps:st.steps, link:st.link, tag:st.linkTag, icon:st.linkIcon, disabled:st.linkDisabled, keyInStep:st.keyInStep, other:st.otherOpen, adv:st.advancedOpen, model:st.modelTag, save:st.saveDisabled})`), 4_000);
    const stepText = (await js(`(function(){ var f=document.querySelector('${WIZARD_SETUP}'); if(!f) return '{}'; var t=function(s){ var e=f.querySelector(s); return e ? e.textContent.replace(/\\s+/g,' ').trim() : 'none'; }; return JSON.stringify({one:t('[data-testid="provider-step-1"]'), two:t('[data-testid="provider-step-2"]'), three:t('[data-testid="provider-step-3"]')}); })()`)) as string;
    const steps = JSON.parse(stepText) as { one: string; two: string; three: string };
    // 三步量的都是整块文字,以编号开头(「1 去官网拿密钥」「2 回来把密钥粘贴到这里」「3 点右下角的「保存并继续」」)
    const stepsOk = steps.one === `1${ZH_STEPS.one}` && steps.two === `2${ZH_STEPS.two}` && steps.three === `3${ZH_STEP3_WIZARD}`;
    const stepsWant = `1${ZH_STEPS.one} / 2${ZH_STEPS.two} / 3${ZH_STEP3_WIZARD}`;
    await settleForShot(ctx, '.wizard-overlay [data-testid="provider-api-key"]');
    const freeEvidence = await evidenceShot(ctx, 'keysetup-wizard-free.png');
    await openOther(ctx, '.wizard-overlay');
    const chips = await waitFor('seven chips under other providers', chipsAre('.wizard-overlay', ZH_CHIPS), 4_000);
    if (!form[0] || !cards[0] || !freeDefault[0] || !stepsOk || !chips[0]) return [false, `${form[1]}; cards: ${cards[1]}; 默认选中: ${freeDefault[1]}; 三步的文字: ${stepText}(应为 ${stepsWant}); chips: ${chips[1]}; 证据图: ${freeEvidence}`];
    await click(ctx, '.wizard-overlay [data-testid="provider-chip-deepseek"]');
    const link = await waitFor('key page link', formIs('.wizard-overlay', `st.checked.join()==='deepseek' && st.link==='还没有密钥?去 DeepSeek 创建' && st.linkIcon===true`, `String(st.link)`), 4_000);
    await pasteInto(ctx, '.wizard-overlay [data-testid="provider-api-key"]', DEMO_OK);
    const recognized = await waitFor('recognized in the wizard', formIs('.wizard-overlay', `st.status==='已识别:DeepSeek · 2 个模型' && st.modelTag==='BUTTON' && st.modelValue==='demo-deepseek-1'`, SHOW), 8_000);
    const enabled = await waitFor('save button enabled', `var b=document.querySelector('[data-testid="wizard-save-provider"]'); return {ok: !!b && b.disabled === false && b.textContent.trim()==='保存并继续', detail: 'disabled='+(b?String(b.disabled):'no button')+' text='+(b?b.textContent:'none')};`, 4_000);
    await settleForShot(ctx, '.wizard-overlay [data-testid="provider-api-key"]');
    const evidence = await evidenceShot(ctx, 'keysetup-wizard-config.png');
    await js(wizardButton('保存并继续'));
    const done = await waitFor('done page states the saved provider', `
      var d=document.querySelector('.wizard-card.wizard-page-done'), n=document.querySelector('[data-testid="wizard-saved-provider"]');
      var why=[].slice.call(document.querySelectorAll('.wizard-card [role="status"]')).map(function(x){return x.textContent;}).join('|');
      return {ok: !!d && !!n && n.textContent === '已保存并选用 DeepSeek', detail: n ? n.textContent : (d ? 'done page without the note' : 'not on done page; hint=' + why)};`, 8_000);
    const state = await hostState(ctx);
    const row = state?.providersDetail?.[0];
    const hostOk = row !== undefined && row.name === 'DeepSeek' && row.model === 'demo-deepseek-1' && row.baseUrl === 'https://api.deepseek.com/v1' && row.hasKey === true
      && state?.providersDetail?.length === 1 && state.model === 'demo-deepseek-1' && state.chatProvider === 'DeepSeek';
    const leak = (await js(`document.body.innerText.indexOf(${JSON.stringify(DEMO_OK)}) >= 0`)) as boolean;
    await js(wizardButton('开始使用'));
    const closed = await waitFor('wizard closed', `return {ok: !document.querySelector('.wizard-overlay'), detail:'closed'};`, 6_000);
    // 保存后表单已清空(与设置页一致):向导关掉后打开设置 › 添加模型服务,密钥框是空的;POL1 6b 起点开后是第一张免费卡片默认选中(不是「没有选中项」)
    await globalKey(ctx, { key: ',', ctrlKey: true });
    const settings = await waitFor('settings open after the wizard', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 5_000);
    if (settings[0]) await ctx.clickTab(SETTINGS, 'providers');
    await openForm(ctx);
    const emptied = await waitFor('form emptied by the save (no key left in the form state)', formIs(SETTINGS, `st.keyLen===0 && st.checked.join()==='zhipu' && st.modelTag==='none' && st.status==='' && st.otherOpen===false`, `JSON.stringify({keyLen:st.keyLen, checked:st.checked, model:st.modelTag+':'+st.modelValue, status:st.status, other:st.otherOpen})`), 5_000);
    await esc(ctx);
    await waitFor('settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
    // 恢复:fake host 回到默认的两个 Provider;重载页面让界面重读(向导随挂载重新弹回欢迎页,后面的向导步接着用)
    await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'default' });
    const loaded = new Promise<void>((r) => ctx.win.webContents.once('did-finish-load', () => r()));
    ctx.win.webContents.reload();
    await loaded;
    const back = await waitFor('wizard back on the welcome page; default providers restored', `
      var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始配置';});
      var p=document.querySelector('[data-testid="model-picker"]');
      return {ok: !!b && !!p && p.textContent.indexOf('fake-m') >= 0 && !!document.querySelector('.host-dot.on'), detail: 'welcomeBtn='+!!b+' picker='+(p?p.textContent:'none')+' hostDot='+!!document.querySelector('.host-dot.on')};`, 20_000);
    return [link[0] && recognized[0] && enabled[0] && done[0] && hostOk && !leak && closed[0] && emptied[0] && back[0],
      `组件: ${form[1]}; chips: ${chips[1]}; 链接: ${link[1]}; 识别: ${recognized[1]}; 按钮: ${enabled[1]}; 完成页: ${done[1]}; host: name=${JSON.stringify(row?.name)} model=${JSON.stringify(row?.model)} baseUrl=${JSON.stringify(row?.baseUrl)} hasKey=${row?.hasKey} providers=${state?.providersDetail?.length} model=${JSON.stringify(state?.model)} chatProvider=${JSON.stringify(state?.chatProvider)} 密钥全文出现在页面上=${leak}; 关闭向导=${closed[1]}; 保存后表单: ${emptied[1]}; 证据图: ${evidence}; 恢复: ${back[1]}`];
  });
}

/* ========== 设置页上的几步 ========== */
export async function runKeySetupSteps(ctx: StepContext): Promise<void> {
  const { js, step, waitFor } = ctx;
  if (ctx.keySetupStubs === undefined) {
    await step('模型服务(配置):主进程提供计数替身', async () => [false, 'keySetupStubs 不可用(这一节只能跑在 UIVERIFY 的 fake 模式下)']);
    return;
  }
  const counts: Counters = ctx.keySetupStubs();
  let standIn: StandIn | null = null;
  try {
    /* ========== 1. 选服务商 → 输入密钥 → 保存 ========== */
    const pre = await freshPage(ctx);
    await step('模型服务(配置):设置 › 模型服务 —— 已有服务商时「添加模型服务」默认收成一个按钮;点开:四张免费卡片(顺序固定)、第一张「智谱 GLM」默认选中(POL1 6b:不再先摆一个不知道给谁填的密钥框)、编号三步出现、密钥框在第 2 步里且拿着键盘焦点、模型行还没出现、「其他服务商」默认收起(里面 7 个 chips)、「高级」默认收起、密码框旁没有任何别的按钮、保存不可点;点开「其他服务商」、点「智谱 GLM 编程套餐」→ 取密钥的链接出现且文字对、「高级」默认收起;输入 demo-ok- 密钥 → 600ms 内不探测(防抖)→ 只探测那一家一次 → 「已识别」、模型变成下拉、默认选第一个(下拉里是过滤后的列表);再触发一次也不重复探测;保存 → 假主机里有这个 Provider、模型是过滤后的第一个、密钥只以末四位出现、表单收起', async () => {
      if (!pre[0]) return pre;
      const open = await openProviders(ctx);
      if (!open[0]) return open;
      const folded = await waitFor('folded into a button by default (providers exist)', `var s=document.querySelector('${SETTINGS}'); var b=s?s.querySelector('[data-testid="provider-add"]'):null;
        return {ok: !!b && b.textContent.trim()==='添加模型服务' && !s.querySelector('${SETUP}'), detail: b ? ('button='+b.textContent.trim()) : 'no add button'};`, 5_000);
      if (!folded[0]) return [false, `${open[1]}; 默认折叠: ${folded[1]}`];
      await openForm(ctx);
      const cards = await waitFor('four free cards in order', cardsAre(SETTINGS, ZH_CARDS), 5_000);
      const chips = await waitFor('seven chips in a labelled radiogroup, fixed order (folded under other providers by default)', chipsAre(SETTINGS, ZH_CHIPS), 5_000);
      const blank = await waitFor('first free card picked by default, focus in the key box', formIs(SETTINGS, `st.keyType==='password' && st.keyLen===0 && st.otherButtons===0 && st.checked.join()==='zhipu' && st.modelTag==='none' && st.saveDisabled===true && st.saveText==='保存' && st.link==='去官网拿密钥' && st.advancedOpen===false && st.otherOpen===false && st.steps===true && st.keyInStep===2 && st.keyFocused===true && st.status==='' && st.statusRole==='status'`, `JSON.stringify({keyType:st.keyType, keyLen:st.keyLen, otherButtons:st.otherButtons, checked:st.checked, model:st.modelTag, save:st.saveDisabled+'/'+st.saveText, link:st.link, adv:st.advancedOpen, other:st.otherOpen, steps:st.steps, keyInStep:st.keyInStep, keyFocused:st.keyFocused, active:st.active, winFocused:st.winFocused, status:st.status, role:st.statusRole})`), 5_000);
      // 「其他服务商」收着:里面的 chips 在结构里、但画不出来(收起的 <details> 里的内容没有盒子)
      const chipsHidden = (await js(`(function(){ var g=document.querySelector(${JSON.stringify(`${SETUP} [data-testid="provider-chips"]`)}); return !!g && g.checkVisibility() === false; })()`)) as boolean;
      if (!cards[0] || !chips[0] || !blank[0] || !chipsHidden) return [false, `${cards[1]}; ${chips[1]}; ${blank[1]}; chips 收着没画出来=${chipsHidden}`];
      // 像用户那样先点开「其他服务商」,再点「智谱 GLM 编程套餐」
      await openOther(ctx, SETTINGS);
      const opened = await waitFor('other providers opened', `var d=document.querySelector(${JSON.stringify(`${SETUP} [data-testid="provider-other"]`)}); var g=d ? d.querySelector('[data-testid="provider-chips"]') : null; return {ok: !!d && d.open===true && !!g && g.checkVisibility()===true, detail: 'open='+(d?String(d.open):'none')};`, 4_000);
      if (!opened[0]) return [false, `${cards[1]}; ${chips[1]}; ${blank[1]}; 点开「其他服务商」: ${opened[1]}`];
      await click(ctx, `${SETUP} [data-testid="provider-chip-zhipu-coding"]`);
      const picked = await waitFor('coding plan chip picked', formIs(SETTINGS, `st.checked.join()==='zhipu-coding' && st.link==='还没有密钥?去 ${CODING_LABEL} 创建' && st.linkTag==='BUTTON' && st.linkHref===null && st.linkIcon===true && st.advancedOpen===false && st.saveDisabled===true`, `JSON.stringify({checked:st.checked, link:st.link, tag:st.linkTag, href:st.linkHref, icon:st.linkIcon, adv:st.advancedOpen, save:st.saveDisabled})`), 5_000);
      if (!picked[0]) return [false, `${chips[1]}; ${blank[1]}; 选中芯片: ${picked[1]}`];
      const n0 = counts.probes.length;
      await ctx.typeInto(KEY_INPUT, DEMO_OK);
      await ctx.sleep(400);
      const notYet = counts.probes.length === n0;
      const recognized = await waitFor('recognized', formIs(SETTINGS, `st.status===${JSON.stringify(RECOGNIZED_CODING)} && st.modelTag==='BUTTON' && st.modelValue==='demo-glm-1' && st.saveDisabled===false`, SHOW), 8_000);
      const probed = counts.probes.slice(n0);
      let menu: Pair = [false, 'skipped'];
      let menuClosed: Pair = [false, 'skipped'];
      let once = false;
      let evidence = '未截';
      if (recognized[0]) {
        await click(ctx, `${SETUP} [data-testid="provider-model"]`);
        menu = await waitFor('model menu lists the filtered fake list', `var m=document.querySelector('[data-testid="provider-model-menu"]'); if(!m) return {ok:false, detail:'no menu'};
          var items=[].slice.call(m.querySelectorAll('[role="menuitem"]')).map(function(x){return x.textContent.trim();}), cur=m.querySelectorAll('.menu-check svg').length;
          return {ok: items.length===2 && items[0]==='demo-glm-1' && items[1]==='demo-glm-2' && cur===1, detail: 'items='+items.join('|')+' checked='+cur};`, 4_000);
        await esc(ctx);
        menuClosed = await waitFor('model menu closed, settings still open', `return {ok: !document.querySelector('[data-testid="provider-model-menu"]') && !!document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
        // 失焦会再请求一次探测:同一组(接口地址, 密钥)只探测一次 → 用缓存,主进程的计数不变
        const n1 = counts.probes.length;
        await blur(ctx, KEY_INPUT);
        once = (await within(ctx, 3_000, async () => (await statusText(ctx, SETTINGS)) === RECOGNIZED_CODING)) && counts.probes.length === n1;
        await settleForShot(ctx, KEY_INPUT);
        evidence = await evidenceShot(ctx, 'keysetup-settings-zh.png');
      }
      const before = await hostState(ctx);
      const nBefore = before?.providersDetail?.length ?? -1;
      await click(ctx, `${SETUP} [data-testid="provider-save"]`);
      const saved = await waitFor('form folded, provider listed, hint shown', `
        var s=document.querySelector('${SETTINGS}'); if(!s) return {ok:false, detail:'settings closed'};
        var row=[].slice.call(s.querySelectorAll('.provider-row')).find(function(r){return (r.querySelector('.provider-name')||{textContent:''}).textContent==='${CODING_NAME}';});
        var hint=s.querySelector('.settings-note[role="status"]'), folded=!!s.querySelector('[data-testid="provider-add"]') && !s.querySelector('${SETUP}');
        return {ok: !!row && folded && !!hint && hint.textContent.indexOf('已保存 ${CODING_NAME}')===0, detail: 'row='+(row?row.textContent.replace(/\\s+/g,' ').trim():'none')+' folded='+folded+' hint='+(hint?hint.textContent:'none')};`, 8_000);
      const after = await hostState(ctx);
      const row = after?.providersDetail?.find((p) => p.name === CODING_NAME);
      const hostOk = row !== undefined && row.model === 'demo-glm-1' && row.baseUrl === CODING && row.hasKey === true && row.keyTail === DEMO_OK.slice(-4) && (after?.providersDetail?.length ?? -1) === nBefore + 1;
      const leak = (await js(`(function(){ var t=document.body.innerText; return t.indexOf(${JSON.stringify(DEMO_OK)}) >= 0 || t.indexOf(${JSON.stringify(DEMO_OK.slice(0, 12))}) >= 0; })()`)) as boolean;
      const probesOk = probed.length === 1 && probed[0] === CODING;
      return [recognized[0] && notYet && probesOk && menu[0] && menuClosed[0] && once && saved[0] && hostOk && !leak,
        `cards: ${cards[1]}; chips: ${chips[1]}; 点开后: ${blank[1]}; 点开「其他服务商」: ${opened[1]}; 选中: ${picked[1]}; 防抖(输入后 400ms 内未探测)=${notYet}; 探测: ${JSON.stringify(probed)}(只那一家、只一次=${probesOk}); 识别: ${recognized[1]}; 下拉: ${menu[1]} / ${menuClosed[1]}; 重复触发不重复探测=${once}; 保存: ${saved[1]}; host: ${JSON.stringify(row)} 数量 ${nBefore}→${after?.providersDetail?.length}; 密钥回显=${leak}; 证据图: ${evidence}`];
    });

    /* ========== 2. 没指明服务商(「自定义」、接口地址留空),粘贴智谱形状的密钥 ========== */
    // POL1 6b 之后「什么都不选」的表单不再出密钥框(用户不知道钥匙给谁填),「按密钥形状识别」这条路从「自定义」+ 地址留空走。
    await step('模型服务(自动识别):再点开「添加模型服务」→ 上一次保存的提示已收掉、又是第一张「智谱 GLM」默认选中;点开「其他服务商」、点「自定义」(接口地址留空 = 没指明哪一家)→ 粘贴智谱形状的 demo-ok- 密钥 → 粘贴即探测(不等防抖)、两家智谱的接口地址都探测(并行)→ 按识别顺序选中「智谱 GLM 编程套餐」、标准那家不选;「高级」里名称与接口地址取自预设', async () => {
      await openForm(ctx);
      const blank = await waitFor('fresh form: first free card picked again, key empty', formIs(SETTINGS, `st.checked.join()==='zhipu' && st.keyLen===0`, `JSON.stringify({checked:st.checked, keyLen:st.keyLen})`), 5_000);
      // 再点开 = 新的一份:上一次保存的提示要收掉(不然挂在表单下面,像这一份已经存过)
      const stale = (await js(`(function(){ var h=document.querySelector(${JSON.stringify(`${SETTINGS} .settings-note[role="status"]`)}); return h ? h.textContent : ''; })()`)) as string;
      if (!blank[0]) return blank;
      await openOther(ctx, SETTINGS);
      await click(ctx, `${SETUP} [data-testid="provider-chip-custom"]`);
      const custom = await waitFor('custom picked, address still empty', formIs(SETTINGS, `st.checked.join()==='custom' && st.baseUrl==='' && st.keyLen===0`, `JSON.stringify({checked:st.checked, baseUrl:st.baseUrl, keyLen:st.keyLen})`), 5_000);
      if (!custom[0]) return custom;
      const n0 = counts.probes.length;
      await pasteInto(ctx, KEY_INPUT, DEMO_ZHIPU);
      const quick = await within(ctx, 500, () => counts.probes.length >= n0 + 2);
      const recognized = await waitFor('coding plan auto-selected', formIs(SETTINGS, `st.checked.join()==='zhipu-coding' && st.status===${JSON.stringify(RECOGNIZED_CODING)} && st.modelTag==='BUTTON' && st.modelValue==='demo-glm-1' && st.name==='${CODING_NAME}' && st.baseUrl==='${CODING}' && st.link==='还没有密钥?去 ${CODING_LABEL} 创建'`, `JSON.stringify({checked:st.checked, status:st.status, model:st.modelTag+':'+st.modelValue, name:st.name, baseUrl:st.baseUrl, link:st.link})`), 8_000);
      const probed = counts.probes.slice(n0);
      const both = probed.length === 2 && [CODING, STANDARD].every((u) => probed.includes(u));
      return [quick && both && recognized[0] && stale === '', `粘贴后 500ms 内已探测=${quick}; 探测的地址: ${JSON.stringify(probed)}(两家都探测=${both}); ${recognized[1]}; 再点开后上一次保存的提示=${stale === '' ? '已收掉' : '还挂着:' + stale}`];
    });

    /* ========== 3. 密钥被拒 ========== */
    await step('模型服务(密钥被拒):输入一个不足 16 位的 demo-auth- 密钥 → 先不探测(太短);失焦 → 立刻探测 → 状态「密钥没有被 智谱 GLM 编程套餐 接受」、模型变回可手填的文本框并预填兜底 glm-5.4、保存仍可点;不弹窗、不弹 Toast、设置面板还在', async () => {
      await click(ctx, `${SETUP} [data-testid="provider-chip-zhipu-coding"]`);
      const n0 = counts.probes.length;
      await ctx.typeInto(KEY_INPUT, DEMO_AUTH);
      await ctx.sleep(700);
      const notYet = counts.probes.length === n0;
      await blur(ctx, KEY_INPUT);
      const quick = await within(ctx, 500, () => counts.probes.length === n0 + 1);
      const rejected = await waitFor('key rejected', formIs(SETTINGS, `st.status==='密钥没有被 ${CODING_LABEL} 接受' && st.modelTag==='INPUT' && st.modelValue==='glm-5.4' && st.modelPlaceholder==='填模型 ID' && st.saveDisabled===false`, `JSON.stringify({status:st.status, model:st.modelTag+':'+st.modelValue+'/'+st.modelPlaceholder, save:st.saveDisabled})`), 8_000);
      const quiet = (await js(`JSON.stringify({settings: !!document.querySelector('${SETTINGS}'), toast: !!document.querySelector('[data-testid="toast"]'), dialogs: document.querySelectorAll('[role="dialog"]').length})`)) as string;
      const q = JSON.parse(quiet) as { settings: boolean; toast: boolean; dialogs: number };
      return [notYet && quick && rejected[0] && q.settings && !q.toast && q.dialogs === 1, `不足 16 位:输入后 700ms 内未探测=${notYet}; 失焦后 500ms 内探测=${quick}; ${rejected[1]}; 不弹窗: ${quiet}`];
    });

    /* ========== 4. 自定义 + 本地替身服务器(走真实的探测代码) ========== */
    standIn = await startStandIn();
    const port = standIn.port;
    const BASE = `http://127.0.0.1:${port}`;
    const standInRef = standIn;
    await step('模型服务(自定义):点「自定义」→「高级」默认展开、没有取密钥的链接、名称与接口地址为空、保存不可点;填 http://127.0.0.1:<端口>/v1 → 名称自动取主机名的转写 127-0-0-1-<端口>(内核只认字母、数字、下划线、连字符);粘贴本地密钥 → 主进程用真实探测代码打到本地替身服务器(请求头 Authorization: Bearer <密钥>、路径 /v1/models)→ 模型列表出现、非对话模型被滤掉;保存 → 假主机里有它', async () => {
      await click(ctx, `${SETUP} [data-testid="provider-chip-custom"]`);
      await ctx.typeInto(KEY_INPUT, '');
      const custom = await waitFor('custom chip', formIs(SETTINGS, `st.checked.join()==='custom' && st.advancedOpen===true && st.link===null && st.name==='' && st.baseUrl==='' && st.keyLen===0 && st.saveDisabled===true`, `JSON.stringify({checked:st.checked, adv:st.advancedOpen, link:st.link, name:st.name, baseUrl:st.baseUrl, keyLen:st.keyLen, save:st.saveDisabled})`), 5_000);
      if (!custom[0]) return custom;
      await ctx.typeInto(`${SETUP} [data-testid="provider-base-url"]`, `${BASE}/v1/`);
      const named = await waitFor('name derived from the host', formIs(SETTINGS, `st.baseUrl==='${BASE}/v1/' && st.name==='127-0-0-1-${port}'`, `JSON.stringify({baseUrl:st.baseUrl, name:st.name})`), 4_000);
      const n0 = counts.probes.length;
      const h0 = standInRef.hits.length;
      await pasteInto(ctx, KEY_INPUT, LOCAL_KEY);
      const recognized = await waitFor('recognized through the real probe', formIs(SETTINGS, `st.status==='已识别:127.0.0.1:${port} · 2 个模型' && st.modelTag==='BUTTON' && st.modelValue==='local-chat' && st.saveDisabled===false && st.advancedOpen===true`, SHOW), 8_000);
      const hits = standInRef.hits.slice(h0);
      const hitOk = hits.length === 1 && hits[0]?.url === '/v1/models' && hits[0]?.auth === `Bearer ${LOCAL_KEY}`;
      const probed = counts.probes.slice(n0);
      await settleForShot(ctx, `${SETUP} [data-testid="provider-base-url"]`);
      const evidence = await evidenceShot(ctx, 'keysetup-settings-custom-expanded.png');
      await click(ctx, `${SETUP} [data-testid="provider-save"]`);
      const saved = await waitFor('custom provider saved', `return {ok: !!document.querySelector('${SETTINGS} [data-testid="provider-add"]'), detail:'folded'};`, 8_000);
      const state = await hostState(ctx);
      const row = state?.providersDetail?.find((p) => p.name === `127-0-0-1-${port}`);
      const hostOk = row !== undefined && row.model === 'local-chat' && row.baseUrl === `${BASE}/v1` && row.hasKey === true;
      return [named[0] && recognized[0] && hitOk && saved[0] && hostOk, `自定义: ${custom[1]}; 名称: ${named[1]}; 识别: ${recognized[1]}; 替身服务器收到的请求: ${JSON.stringify(hits)}; 主进程探测的地址: ${JSON.stringify(probed)}; 保存: ${saved[1]}; host: ${JSON.stringify(row)}; 证据图: ${evidence}`];
    });

    /* ========== 5. 表单自己按内核的规矩拦(名称、接口地址) ========== */
    const nameInput = `${SETUP} [data-testid="provider-name"]`;
    const baseInput = `${SETUP} [data-testid="provider-base-url"]`;
    /** 名称行下面那行提示,一次看完:文字、输入框的 aria-invalid / aria-describedby、保存不可点。 */
    const nameNoteIs = (name: string, rule: string): string =>
      formIs(SETTINGS, `st.name===${JSON.stringify(name)} && st.nameNote===${JSON.stringify(rule)} && st.nameInvalid==='true' && st.nameDescribedBy==='provider-name-note' && st.saveDisabled===true`,
        `JSON.stringify({name:st.name, note:st.nameNote, ariaInvalid:st.nameInvalid, describedBy:st.nameDescribedBy, save:st.saveDisabled})`);
    /** 提示行长什么样:文字的起点(盒子左缘 + 内边距)与输入框的左缘对齐(标签列 64 + 间距 16),字号 / 行高 / 颜色与状态行(.setup-status)同一套,没有图标 —— 引导,不是报错。 */
    const noteLook = (): Promise<string> => js(`(function(){
      var f=document.querySelector(${JSON.stringify(`${SETTINGS} [data-testid="provider-setup"]`)}); if(!f) return JSON.stringify({ok:false, why:'no form'});
      var n=f.querySelector('[data-testid="provider-name-note"]'), i=f.querySelector('[data-testid="provider-name"]'), s=f.querySelector('[data-testid="provider-setup-status"]');
      if(!n || !i || !s) return JSON.stringify({ok:false, why:'no note / name box / status line'});
      var cn=getComputedStyle(n), cs=getComputedStyle(s), nl=n.getBoundingClientRect().left, il=i.getBoundingClientRect().left, icon=n.querySelector('svg'), textLeft=nl+parseFloat(cn.paddingLeft);
      return JSON.stringify({ok: cn.paddingLeft==='80px' && Math.abs(textLeft-il)<=1 && cn.fontSize===cs.fontSize && cn.lineHeight===cs.lineHeight && cn.color===cs.color && icon===null,
        paddingLeft:cn.paddingLeft, noteBoxLeft:Math.round(nl*10)/10, noteTextLeft:Math.round(textLeft*10)/10, inputLeft:Math.round(il*10)/10, font:cn.fontSize+'/'+cn.lineHeight, color:cn.color, statusFont:cs.fontSize+'/'+cs.lineHeight, statusColor:cs.color, icon:!!icon});
    })()`) as Promise<string>;
    const formNote = `JSON.stringify({checked:st.checked, name:st.name, note:st.nameNote, ariaInvalid:st.nameInvalid, describedBy:st.nameDescribedBy, status:st.status, model:st.modelTag+':'+st.modelValue, save:st.saveDisabled})`;
    await step('模型服务(表单按内核的规矩拦):接口地址填 not a url → 名称框是空的、状态行「接口地址看不懂(…)」、保存不可点;只剩协议的 http:// 也一样;改成 http://127.0.0.1:<端口>/v1 → 认出模型(替身服务器)、保存可点;名称手填 my local → 名称行下面出提示行「名称里只能用字母、数字、下划线和连字符(-)」、输入框 aria-invalid="true"、保存不可点;my.local 同上;my_local-1 → 提示行没了、保存可点;全程不弹窗', async () => {
      await openForm(ctx);
      await click(ctx, `${SETUP} [data-testid="provider-chip-custom"]`);
      await pasteInto(ctx, KEY_INPUT, LOCAL_KEY);
      const unreadableIs = (address: string): string => formIs(SETTINGS, `st.checked.join()==='custom' && st.advancedOpen===true && st.baseUrl===${JSON.stringify(address)} && st.name==='' && st.nameNote===null && st.nameInvalid==='false' && st.status===${JSON.stringify(BAD_URL_ZH)} && st.saveDisabled===true`, formNote);
      await ctx.typeInto(baseInput, 'not a url');
      const unreadable = await waitFor('an address that cannot be read: no name, the status line says so, not savable', unreadableIs('not a url'), 5_000);
      if (!unreadable[0]) return [false, `看不懂的地址(not a url): ${unreadable[1]}`];
      await ctx.typeInto(baseInput, 'http://');
      const bare = await waitFor('a bare scheme: the same three things', unreadableIs('http://'), 5_000);
      if (!bare[0]) return [false, `看不懂的地址(not a url): ${unreadable[1]}; 只剩协议(http://): ${bare[1]}`];
      await ctx.typeInto(baseInput, `${BASE}/v1`);
      const read = await waitFor('the address can be read again: models recognized, savable', formIs(SETTINGS, `st.baseUrl==='${BASE}/v1' && st.name==='127-0-0-1-${port}' && st.nameNote===null && st.nameInvalid==='false' && st.nameDescribedBy===null && st.status==='已识别:127.0.0.1:${port} · 2 个模型' && st.modelTag==='BUTTON' && st.modelValue==='local-chat' && st.saveDisabled===false`, formNote), 8_000);
      await ctx.typeInto(nameInput, 'my local');
      const space = await waitFor('note under the name: a space in the name', nameNoteIs('my local', NAME_RULE_ZH), 4_000);
      const look = space[0] ? await noteLook() : '{"ok":false,"why":"skipped: the note did not appear"}';
      await settleForShot(ctx, nameInput);
      const evidence = await evidenceShot(ctx, 'keysetup-settings-name-note.png');
      await ctx.typeInto(nameInput, 'my.local');
      const dot = await waitFor('note under the name: a dot in the name', nameNoteIs('my.local', NAME_RULE_ZH), 4_000);
      await ctx.typeInto(nameInput, 'my_local-1');
      const clean = await waitFor('a name the kernel accepts: note gone, savable again', formIs(SETTINGS, `st.name==='my_local-1' && st.nameNote===null && st.nameInvalid==='false' && st.nameDescribedBy===null && st.saveDisabled===false && st.status==='已识别:127.0.0.1:${port} · 2 个模型'`, formNote), 4_000);
      // 名称清空(用户改过的标记一并去掉):后面的步骤从「名称跟着地址走」的干净状态开始
      await ctx.typeInto(nameInput, '');
      const quiet = (await js(`JSON.stringify({settings: !!document.querySelector('${SETTINGS}'), toast: !!document.querySelector('[data-testid="toast"]'), dialogs: document.querySelectorAll('[role="dialog"]').length})`)) as string;
      const q = JSON.parse(quiet) as { settings: boolean; toast: boolean; dialogs: number };
      return [unreadable[0] && bare[0] && read[0] && space[0] && dot[0] && clean[0] && (JSON.parse(look) as { ok: boolean }).ok === true && q.settings && !q.toast && q.dialogs === 1,
        `看不懂的地址(not a url): ${unreadable[1]}; 只剩协议(http://): ${bare[1]}; 改对之后: ${read[1]}; 名称 my local: ${space[1]}; 提示行的样子: ${look}; 名称 my.local: ${dot[1]}; 名称 my_local-1: ${clean[1]}; 不弹窗: ${quiet}; 证据图: ${evidence}`];
    });

    /* ========== 6. 接口地址:少写协议也能认;不是 http / https 的拦下(KEY4) ========== */
    /** 这一步换一把密钥:探测的缓存按(接口地址, 密钥)记,换了密钥才看得出「补过协议的地址」这一次是真的被主进程探测了。 */
    const KEY4_KEY = `${LOCAL_KEY}-k4`;
    /** 少写协议的本机地址:名称框是主机名的转写、状态行「已识别」、模型下拉、保存可点。 */
    const bareRecognizedIs = (address: string, host: string, name: string): string =>
      formIs(SETTINGS, `st.checked.join()==='custom' && st.advancedOpen===true && st.baseUrl===${JSON.stringify(address)} && st.name===${JSON.stringify(name)} && st.nameNote===null && st.nameInvalid==='false' && st.status===${JSON.stringify(`已识别:${host} · 2 个模型`)} && st.modelTag==='BUTTON' && st.modelValue==='local-chat' && st.saveDisabled===false`, formNote);
    /** 不弹窗、不弹 Toast、设置面板还在。 */
    const quietUi = async (): Promise<{ settings: boolean; toast: boolean; dialogs: number; raw: string }> => {
      const raw = (await js(`JSON.stringify({settings: !!document.querySelector('${SETTINGS}'), toast: !!document.querySelector('[data-testid="toast"]'), dialogs: document.querySelectorAll('[role="dialog"]').length})`)) as string;
      return { ...(JSON.parse(raw) as { settings: boolean; toast: boolean; dialogs: number }), raw };
    };
    await step('模型服务(接口地址:少写协议也能认;不是 http / https 的拦下):接口地址填 127.0.0.1:<端口>/v1(不写协议)→ 系统按主机补 http://、主进程探测的正是补过的地址、认出模型(替身服务器)、名称框是 127-0-0-1-<端口>、保存可点;改成 localhost:<端口>/v1 → 同样认出、名称框是 localhost-<端口>;改成 ftp://x/v1 → 名称框是空的、状态行「接口地址看不懂(…)」、保存不可点、密钥一次都没往外发;全程不弹窗', async () => {
      // 地址先填、密钥后粘贴(粘贴即探测):补过协议的地址这一次是真的发出去探测的,不是沿用上一步的探测缓存
      await ctx.typeInto(KEY_INPUT, '');
      await ctx.typeInto(baseInput, `127.0.0.1:${port}/v1`);
      const n0 = counts.probes.length;
      const h0 = standInRef.hits.length;
      await pasteInto(ctx, KEY_INPUT, KEY4_KEY);
      const ip = await waitFor('bare 127.0.0.1:port/v1: completed to http, models recognized, savable', bareRecognizedIs(`127.0.0.1:${port}/v1`, `127.0.0.1:${port}`, `127-0-0-1-${port}`), 8_000);
      if (!ip[0]) return [false, `少写协议(127.0.0.1:<端口>/v1): ${ip[1]}; 主进程探测的地址: ${JSON.stringify(counts.probes.slice(n0))}; 替身服务器收到的请求: ${JSON.stringify(standInRef.hits.slice(h0).map((h) => h.url))}`];
      const ipProbed = counts.probes.slice(n0);
      const ipHits = standInRef.hits.slice(h0);
      const ipOk = ipProbed.length === 1 && ipProbed[0] === `${BASE}/v1` && ipHits.length === 1 && ipHits[0]?.url === '/v1/models' && ipHits[0]?.auth === `Bearer ${KEY4_KEY}`;
      await settleForShot(ctx, baseInput);
      const ipEvidence = await evidenceShot(ctx, 'keysetup-settings-bare-loopback.png');
      const n1 = counts.probes.length;
      const h1 = standInRef.hits.length;
      await ctx.typeInto(baseInput, `localhost:${port}/v1`);
      const local = await waitFor('bare localhost:port/v1: completed to http, models recognized, savable', bareRecognizedIs(`localhost:${port}/v1`, `localhost:${port}`, `localhost-${port}`), 8_000);
      const localProbed = counts.probes.slice(n1);
      const localHits = standInRef.hits.slice(h1).map((h) => h.url);
      const localOk = localProbed.length === 1 && localProbed[0] === `http://localhost:${port}/v1`;
      if (!local[0]) return [false, `少写协议(127.0.0.1:<端口>/v1): ${ip[1]}; 主进程探测的地址: ${JSON.stringify(ipProbed)}; 证据图: ${ipEvidence}; 少写协议(localhost:<端口>/v1): ${local[1]}; 主进程探测的地址: ${JSON.stringify(localProbed)}; 替身服务器收到的请求: ${JSON.stringify(localHits)}`];
      const n2 = counts.probes.length;
      const h2 = standInRef.hits.length;
      await ctx.typeInto(baseInput, 'ftp://x/v1');
      const ftp = await waitFor('ftp://x/v1: no name, the status line says the address cannot be read, not savable', formIs(SETTINGS, `st.checked.join()==='custom' && st.advancedOpen===true && st.baseUrl==='ftp://x/v1' && st.name==='' && st.nameNote===null && st.nameInvalid==='false' && st.status===${JSON.stringify(BAD_URL_ZH)} && st.saveDisabled===true`, formNote), 5_000);
      // 探测有 600ms 防抖:状态行出来时防抖早过了,这时的计数就是最终计数 —— 密钥一次都没发
      const notSent = counts.probes.length === n2 && standInRef.hits.length === h2;
      await settleForShot(ctx, baseInput);
      const ftpEvidence = await evidenceShot(ctx, 'keysetup-settings-ftp.png');
      const q = await quietUi();
      return [ipOk && local[0] && localOk && ftp[0] && notSent && q.settings && !q.toast && q.dialogs === 1,
        `少写协议(127.0.0.1:<端口>/v1): ${ip[1]}; 主进程探测的地址: ${JSON.stringify(ipProbed)}(恰好一次、是补过协议的地址=${ipOk}); 替身服务器收到的请求: ${JSON.stringify(ipHits)}; 证据图: ${ipEvidence}; 少写协议(localhost:<端口>/v1): ${local[1]}; 主进程探测的地址: ${JSON.stringify(localProbed)}(恰好一次、是补过协议的地址=${localOk}); 替身服务器收到的请求: ${JSON.stringify(localHits)}; ftp://x/v1: ${ftp[1]}; ftp 期间密钥外发=${notSent ? '0 次' : '有'}; 证据图: ${ftpEvidence}; 不弹窗: ${q.raw}`];
    });

    /* ========== 7. 名称提示行的补充证据:浅色主题(KEY4;窄窗那张图与窄窗下的断言在 NARROW1 的 uiverify-narrow.ts) ========== */
    await step('模型服务(名称提示行:浅色主题):主题切到浅色 → 名称手填 my local → 提示行还在、样子与深色下相同(缩进与输入框左缘对齐、字号 / 颜色与状态行相等、无图标)、在画面内 → 截图;末尾主题偏好还原', async () => {
      const pickTheme = (zh: string, en: string): Promise<unknown> =>
        js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="set-theme"] button')).find(function(x){var t=x.textContent.trim(); return t===${JSON.stringify(zh)}||t===${JSON.stringify(en)};}); if(b) b.click(); return !!b; })()`);
      const themeIs = (want: string): string => `return {ok: document.documentElement.dataset.theme===${JSON.stringify(want)}, detail: 'theme='+document.documentElement.dataset.theme};`;
      /** 提示行在窗口里的情况:文字与盒子的位置尺寸,名称输入框、保存钮的位置,面板主体的滚动宽度;ok = 提示行的文字完整落在窗口里。 */
      const noteInView = (): string => `
        var f=document.querySelector(${JSON.stringify(`${SETTINGS} [data-testid="provider-setup"]`)}); if(!f) return {ok:false, detail:'no form'};
        var n=f.querySelector('[data-testid="provider-name-note"]'), i=f.querySelector('[data-testid="provider-name"]'), s=f.querySelector('[data-testid="provider-save"]'), body=f.closest('.sheet-body');
        if(!n || !i || !s || !body) return {ok:false, detail:'note='+(!!n)+' input='+(!!i)+' save='+(!!s)+' body='+(!!body)};
        function box(r){ return {left:Math.round(r.left), top:Math.round(r.top), right:Math.round(r.right), width:Math.round(r.width), height:Math.round(r.height)}; }
        function inside(r){ return r.width>0 && r.height>0 && r.left>=0 && r.top>=0 && r.right<=window.innerWidth && r.bottom<=window.innerHeight; }
        var text=document.createRange(); text.selectNodeContents(n);
        var t=text.getBoundingClientRect(), nb=n.getBoundingClientRect(), ib=i.getBoundingClientRect(), sb=s.getBoundingClientRect(), cs=getComputedStyle(n);
        return {ok: inside(t),
          detail: JSON.stringify({vw:window.innerWidth, vh:window.innerHeight, noteText:box(t), noteBox:box(nb), lines:Math.round(nb.height/parseFloat(cs.lineHeight)), nameInput:box(ib), save:box(sb), saveInside:inside(sb), bodyClientWidth:body.clientWidth, bodyScrollWidth:body.scrollWidth})};`;
      /** 当前焦点元素是谁(页签 → data-tab,别的 → data-testid / 标签名)。 */
      const activeIs = `(function(){ var a=document.activeElement; return a ? (a.getAttribute('data-tab')||a.getAttribute('data-testid')||a.tagName) : 'none'; })()`;
      /** 页签切换后有一帧回调把焦点落到新页签上,程序化焦点会带出提示气泡:等它发生,后面把焦点挪到输入框时才会把气泡收掉(超时不算失败,记进明细)。 */
      const tabTookFocus = (): Promise<Pair> => waitFor('the new tab has taken focus', `var a=document.activeElement; return {ok: !!a && a.classList.contains('sheet-tab') && a.getAttribute('data-tab')==='providers', detail: 'active='+${activeIs}};`, 2_000);
      /** 截图前确认提示气泡不在画面上:页签还握着焦点就让它失焦(它一失焦气泡就收)。 */
      const tooltipGone = (): Promise<Pair> => waitFor('no tooltip on screen', `
        var t=document.querySelector('.tooltip'), a=document.activeElement, hidden=!t || getComputedStyle(t).visibility==='hidden';
        if(!hidden && a instanceof HTMLElement && a.classList.contains('sheet-tab')) a.blur();
        return {ok: hidden, detail: 'tooltip='+(t ? getComputedStyle(t).visibility+'/'+t.textContent : 'none')+' active='+${activeIs}};`, 3_000);
      const pref0 = (await js(`localStorage.getItem('hmh.theme')`)) as string | null;
      const theme0 = (await js(`document.documentElement.dataset.theme`)) as string;
      let light: Pair = [false, 'skipped'];
      let noteLight: Pair = [false, 'skipped'];
      let inLight: Pair = [false, 'skipped'];
      let lookLight = '{"ok":false,"why":"skipped"}';
      let lightEvidence = '未截';
      let tabFocus: Pair = [false, 'skipped'];
      let cleanLight: Pair = [false, 'skipped'];
      let restored: Pair = [false, 'skipped'];
      try {
        await ctx.clickTab(SETTINGS, 'appearance');
        const toLight = await pickTheme('浅色', 'Light');
        light = toLight === true ? await waitFor('light theme', themeIs('light'), 5_000) : [false, 'no theme button for 浅色 / Light'];
        // 回到「模型服务」,把表单摆成「自定义 + 本机地址 + 密钥 + 名称 my local」:名称行下面有提示行
        await ctx.clickTab(SETTINGS, 'providers');
        tabFocus = await tabTookFocus();
        await openForm(ctx);
        await click(ctx, `${SETUP} [data-testid="provider-chip-custom"]`);
        await pasteInto(ctx, KEY_INPUT, LOCAL_KEY);
        await ctx.typeInto(baseInput, `${BASE}/v1`);
        await ctx.typeInto(nameInput, 'my local');
        noteLight = await waitFor('note under the name (light theme)', nameNoteIs('my local', NAME_RULE_ZH), 8_000);
        if (noteLight[0]) {
          inLight = await waitFor('the note is inside the window (light theme)', noteInView(), 4_000);
          if (inLight[0]) lookLight = await noteLook();
          await settleForShot(ctx, nameInput);
          cleanLight = await tooltipGone();
          lightEvidence = await evidenceShot(ctx, 'keysetup-settings-name-note-light.png');
        }
      } finally {
        // 还原(上面成没成都跑):主题偏好(开始前是浅色 / 深色就点回去,原本无偏好 → 跟随系统)、名称清空
        await ctx.clickTab(SETTINGS, 'appearance').catch(() => undefined);
        const back = pref0 === 'light' ? await pickTheme('浅色', 'Light') : pref0 === 'dark' ? await pickTheme('深色', 'Dark') : await pickTheme('跟随系统', 'System');
        restored = back === true ? await waitFor('theme restored', themeIs(theme0), 5_000) : [false, 'theme buttons not found'];
        await ctx.clickTab(SETTINGS, 'providers').catch(() => undefined);
        await ctx.typeInto(nameInput, '').catch(() => undefined);
      }
      return [light[0] && noteLight[0] && inLight[0] && (JSON.parse(lookLight) as { ok: boolean }).ok === true && cleanLight[0] && restored[0],
        `浅色: ${light[1]}; 页签接过焦点(截图前要把它的提示气泡收掉)=${tabFocus[0]}(${tabFocus[1]}); 名称提示行(浅色): ${noteLight[1]}; 提示行在画面内: ${inLight[1]}; 提示行的样子: ${lookLight}; 截图前画面: ${cleanLight[1]}; 证据图: ${lightEvidence}; 还原: ${restored[1]}`];
    });

    /* ========== 8. 本机地址不回应 → 超时 ========== */
    await step('模型服务(超时):自定义地址指向一个永不回应的本机端口 → 约 8 秒后状态「没连上 …,可以先手填模型」(真实的超时路径),模型文本框为空(自定义没有兜底)、保存不可点', async () => {
      await openForm(ctx);
      await click(ctx, `${SETUP} [data-testid="provider-chip-custom"]`);
      await ctx.typeInto(`${SETUP} [data-testid="provider-base-url"]`, `${BASE}/hang/v1`);
      await ctx.typeInto(KEY_INPUT, `${LOCAL_KEY}-b`);
      const started = Date.now();
      const timedOut = await waitFor('timeout reported', formIs(SETTINGS, `st.status==='没连上 127.0.0.1:${port},可以先手填模型' && st.modelTag==='INPUT' && st.modelValue==='' && st.saveDisabled===true`, SHOW), 14_000);
      const elapsed = Date.now() - started;
      return [timedOut[0] && elapsed >= 7_000, `${timedOut[1]}; 用时 ${elapsed}ms; 替身服务器挂起的请求数=${standInRef.hangHits}`];
    });

    /* ========== 9. 链接不许真的打开浏览器 ========== */
    await step('模型服务(密钥页链接):providerKeyPage 只认预设 id —— 表里有的回 ok 并恰好外开那一页的地址(计数替身,不开浏览器);../../x、「自定义」、URL、空串、带路径的 id、大小写不对的 id 一律回错误、一次都不外开;界面上的链接按钮走的是同一条', async () => {
      const call = (id: string): Promise<string> => js(`window.hmh.providerKeyPage(${JSON.stringify(id)}).then(function(r){ return JSON.stringify(r); }).catch(function(e){ return 'ERR:'+e; })`) as Promise<string>;
      const n0 = counts.opened.length;
      const good = JSON.parse(await call('zhipu-coding')) as { ok?: boolean };
      const goodOpened = counts.opened.slice(n0);
      const bad: string[] = [];
      for (const id of ['../../x', 'custom', 'https://evil.example/keys', '', 'zhipu-coding/../..', 'ZHIPU-CODING', 'zhipu ', 'ModelScope', 'siliconflow/..']) {
        const r = JSON.parse(await call(id)) as { ok?: boolean; code?: string; error?: string };
        const refused = r.ok === false && r.code === 'BAD_REQUEST' && typeof r.error === 'string';
        if (!refused || counts.opened.length !== n0 + 1) bad.push(`${JSON.stringify(id)}→${JSON.stringify(r)}`);
      }
      // KEY5:表里新加的两家(魔搭、硅基流动)也认,各外开自己那一页
      const nMs = counts.opened.length;
      const ms = JSON.parse(await call('modelscope')) as { ok?: boolean };
      const msOpened = counts.opened.slice(nMs);
      const nSf = counts.opened.length;
      const sf = JSON.parse(await call('siliconflow')) as { ok?: boolean };
      const sfOpened = counts.opened.slice(nSf);
      const newOk = ms.ok === true && msOpened.length === 1 && msOpened[0] === MODELSCOPE_KEY_PAGE && sf.ok === true && sfOpened.length === 1 && sfOpened[0] === SILICONFLOW_KEY_PAGE;
      // 界面:点免费卡片「智谱 GLM」→ 第 1 步那个按钮 → 点它 → 外开的正是标准密钥页
      await ctx.typeInto(KEY_INPUT, '');
      await click(ctx, `${SETUP} [data-testid="provider-free-zhipu"]`);
      const link = await waitFor('standard zhipu link', formIs(SETTINGS, `st.checked.join()==='zhipu' && st.steps===true && st.link===${JSON.stringify(ZH_STEPS.one)} && st.linkTag==='BUTTON' && st.linkIcon===true`, `String(st.link)`), 5_000);
      const nUi = counts.opened.length;
      await click(ctx, `${SETUP} [data-testid="provider-key-page"]`);
      const uiOpened = await within(ctx, 3_000, () => counts.opened.length === nUi + 1 && counts.opened[nUi] === STANDARD_KEY_PAGE);
      return [good.ok === true && goodOpened.length === 1 && goodOpened[0] === CODING_KEY_PAGE && bad.length === 0 && newOk && link[0] && uiOpened,
        `表里的 id(zhipu-coding)→ ${JSON.stringify(good)} 外开=${JSON.stringify(goodOpened)}; 被拒的 id: ${bad.length === 0 ? '9 个全部回 BAD_REQUEST 且没有外开' : '未按预期: ' + bad.join('; ')}; 新加的两家: modelscope→ ${JSON.stringify(ms)} 外开=${JSON.stringify(msOpened)}, siliconflow→ ${JSON.stringify(sf)} 外开=${JSON.stringify(sfOpened)}; 界面(免费卡片智谱 GLM): ${link[1]} 点击后外开=${uiOpened}(累计 ${JSON.stringify(counts.opened)})`];
    });

    /* ========== 10. 不许的地址一次都不探测 ========== */
    await step('模型服务(地址守卫):providerProbe 对 http 外网地址、局域网地址、file:、javascript:、ftp:、空串、不是地址的串、形似 localhost 的外网域名,以及 KEY4 之前两个运行时结论不一样的几种(主机不是主机名的 http://{ 与 http://a..b、带用户名密码的、缩写的 IPv4 http://127.1、ws:)一律回错误(address not allowed),主进程一次探测都没有发出;密钥为空也回错误;回执里不含密钥;对照:本机回环地址照常探测;少写协议的本机地址(127.0.0.1:<端口>/v1)补成 http:// 之后照常探测、探测的正是补过的地址', async () => {
      const probe = (baseUrl: string, apiKey: string): Promise<string> => js(`window.hmh.providerProbe({ baseUrl: ${JSON.stringify(baseUrl)}, apiKey: ${JSON.stringify(apiKey)} }).then(function(r){ return JSON.stringify(r); }).catch(function(e){ return 'ERR:'+e; })`) as Promise<string>;
      const n0 = counts.probes.length;
      const bad: string[] = [];
      const REFUSED = ['http://example.invalid/v1', 'http://192.168.1.5:8000/v1', 'file:///C:/Windows/win.ini', 'javascript:alert(1)', 'ftp://127.0.0.1/', '', 'not a url', 'http://localhost.example.com/v1',
        'http://{/v1', 'http://a..b/v1', 'https://user:pass@host/v1', 'http://127.1/v1', 'ws://x/v1'];
      for (const url of REFUSED) {
        const raw = await probe(url, DEMO_OK);
        const r = JSON.parse(raw) as { ok?: boolean; code?: string; error?: string };
        if (!(r.ok === false && r.code === 'BAD_REQUEST' && r.error === 'address not allowed') || raw.includes(DEMO_OK)) bad.push(`${url}→${raw}`);
      }
      const noKey = JSON.parse(await probe('https://api.deepseek.com/v1', '  ')) as { ok?: boolean; code?: string; error?: string };
      const refusedAll = counts.probes.length === n0 && noKey.ok === false && noKey.code === 'BAD_REQUEST';
      const allowed = JSON.parse(await probe(`${BASE}/v1`, LOCAL_KEY)) as { ok?: boolean; models?: string[] };
      const allowedOk = allowed.ok === true && JSON.stringify(allowed.models) === JSON.stringify(['local-chat', 'local-embedding', 'local-vl']) && counts.probes.length === n0 + 1;
      // KEY4:少写协议的本机地址,主进程这道守卫先补 http:// 再放行 —— 探测的正是补过的地址
      const bare = JSON.parse(await probe(`127.0.0.1:${port}/v1`, LOCAL_KEY)) as { ok?: boolean; models?: string[] };
      const bareProbed = counts.probes.slice(n0 + 1);
      const bareOk = bare.ok === true && JSON.stringify(bare.models) === JSON.stringify(['local-chat', 'local-embedding', 'local-vl']) && bareProbed.length === 1 && bareProbed[0] === `${BASE}/v1`;
      return [bad.length === 0 && refusedAll && allowedOk && bareOk, `被拒的地址: ${bad.length === 0 ? `${REFUSED.length} 个全部回 BAD_REQUEST / address not allowed,回执不含密钥` : '未按预期: ' + bad.join('; ')}; 空密钥→ ${JSON.stringify(noKey)}; 守卫期间主进程探测次数 ${n0}→${counts.probes.length}(应为 0)=${refusedAll}; 对照(回环地址)→ ok=${String(allowed.ok)} 探测次数 +1=${allowedOk}; 少写协议(127.0.0.1:<端口>/v1)→ ok=${String(bare.ok)} models=${JSON.stringify(bare.models)} 主进程探测的地址=${JSON.stringify(bareProbed)}(恰好一次、是补过协议的地址=${bareOk})`];
    });

    /* ========== 11. 英文界面 + 证据图 ========== */
    await step('模型服务(英文):语言切到 English → 免费卡片顺序 Zhipu GLM / ModelScope / SiliconFlow / OpenRouter(各带 Free 徽标)、「其他服务商」里 chips 顺序 Zhipu GLM Coding Plan / DeepSeek / Kimi / Qwen / Doubao / OpenAI / Custom → 选 DeepSeek → 链接 "No key yet? Create one at DeepSeek" → 状态 "Detected: DeepSeek · 2 models";「高级」里名称手填 my local → 提示行 "Use only letters, numbers, underscores and hyphens in the name";换成「Custom」、接口地址填 ftp://x/v1 → 状态行 "Cannot read this address (…)"、保存不可点;结束后切回中文', async () => {
      await click(ctx, `${SETTINGS} .sheet-tab[data-tab="general"]`);
      const pick = (label: string): Promise<unknown> => js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="set-language"] button')).find(function(x){return x.textContent.trim()===${JSON.stringify(label)};}); if(b) b.click(); return !!b; })()`);
      const toEn = await pick('English');
      const en = await waitFor('english shown', `var b=document.querySelector('.titlebar .new-session-group .new-session'); return {ok: !!b && b.textContent === 'New session', detail: 'btn='+(b?b.textContent:'none')};`, 5_000);
      if (!en[0]) return en;
      await ctx.clickTab(SETTINGS, 'providers');
      await openForm(ctx);
      const enCards = await waitFor('english free cards in order', cardsAre(SETTINGS, EN_CARDS), 5_000);
      const chips = await waitFor('english chips in order', chipsAre(SETTINGS, EN_CHIPS), 5_000);
      await click(ctx, `${SETUP} [data-testid="provider-chip-deepseek"]`);
      const link = await waitFor('english key page link', formIs(SETTINGS, `st.checked.join()==='deepseek' && st.link==='No key yet? Create one at DeepSeek'`, `String(st.link)`), 5_000);
      await ctx.typeInto(KEY_INPUT, DEMO_OK);
      const recognized = await waitFor('recognized (english)', formIs(SETTINGS, `st.status==='Detected: DeepSeek · 2 models' && st.modelTag==='BUTTON' && st.modelValue==='demo-deepseek-1' && st.saveText==='Save'`, SHOW), 8_000);
      await settleForShot(ctx, KEY_INPUT);
      const evidence = await evidenceShot(ctx, 'keysetup-settings-en.png');
      // 名称规矩的提示行(英文):预设下「高级」默认收起,先点开,再手填一个带空格的名称
      await click(ctx, `${SETUP} [data-testid="provider-advanced"] summary`);
      const advanced = await waitFor('advanced opened', formIs(SETTINGS, `st.advancedOpen===true`, `String(st.advancedOpen)`), 4_000);
      await ctx.typeInto(nameInput, 'my local');
      const note = await waitFor('english note under the name', nameNoteIs('my local', NAME_RULE_EN), 4_000);
      await settleForShot(ctx, nameInput);
      const noteEvidence = await evidenceShot(ctx, 'keysetup-settings-name-note-en.png');
      // KEY4:英文下地址拆不开时状态行的那句 —— 换成「Custom」(密钥留着),接口地址填 ftp://x/v1
      await click(ctx, `${SETUP} [data-testid="provider-chip-custom"]`);
      await ctx.typeInto(baseInput, 'ftp://x/v1');
      const badUrl = await waitFor('english status line for an address that cannot be read', formIs(SETTINGS, `st.checked.join()==='custom' && st.advancedOpen===true && st.baseUrl==='ftp://x/v1' && st.name==='' && st.status===${JSON.stringify(BAD_URL_EN)} && st.saveDisabled===true`, formNote), 5_000);
      await settleForShot(ctx, baseInput);
      const badUrlEvidence = await evidenceShot(ctx, 'keysetup-settings-ftp-en.png');
      await ctx.clickTab(SETTINGS, 'general');
      const toZh = await pick('中文');
      const zh = await waitFor('chinese back', `var b=document.querySelector('.titlebar .new-session-group .new-session'); return {ok: !!b && b.textContent === '新建会话', detail: 'btn='+(b?b.textContent:'none')};`, 5_000);
      return [toEn !== false && enCards[0] && chips[0] && link[0] && recognized[0] && advanced[0] && note[0] && badUrl[0] && toZh !== false && zh[0], `cards: ${enCards[1]}; chips: ${chips[1]}; 链接: ${link[1]}; 识别: ${recognized[1]}; 高级: ${advanced[1]}; 名称提示行: ${note[1]}; 接口地址 ftp://x/v1: ${badUrl[1]}; 恢复中文: ${zh[1]}; 证据图: ${evidence} / ${noteEvidence} / ${badUrlEvidence}`];
    });
    /* ========== 12. 免费开始(KEY5):卡片 → 三步;英文;窄窗 ========== */
    /** 表单在三步状态下的样子(给窄窗量):卡片几列、卡片在不在窗口里、三步的三个东西(按钮 / 密钥框 / 保存)滚到视口中间后在不在窗口里、点不点得到、有没有被裁切。 */
    const FREE_VIEW = (scope: string): string => `(function(){
      var f=document.querySelector(${JSON.stringify(`${scope} [data-testid="provider-setup"]`)}); if(!f) return JSON.stringify({ok:false, why:'no form'});
      var vw=window.innerWidth, vh=window.innerHeight;
      function inside(r){ return r.width>0 && r.height>0 && r.left>=-0.5 && r.top>=-0.5 && r.right<=vw+0.5 && r.bottom<=vh+0.5; }
      function hit(el){ var r=el.getBoundingClientRect(), e=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return !!e && (e===el || el.contains(e)); }
      var cards=[].slice.call(f.querySelectorAll('[data-testid="provider-free"] [role="radio"]'));
      var lefts={}; cards.forEach(function(c){ lefts[Math.round(c.getBoundingClientRect().left)]=1; }); var cols=Object.keys(lefts).length;
      var body=f.closest('.sheet-body') || f.closest('.wizard-card');
      var out={ok:true, vw:vw, vh:vh, cols:cols, cards:cards.length,
        cardsIn:cards.every(function(c){ var r=c.getBoundingClientRect(); return r.width>0 && r.left>=-0.5 && r.right<=vw+0.5; }),
        cardsClipped:cards.filter(function(c){ return c.scrollWidth > c.clientWidth+1; }).length,
        cardTextCut:cards.filter(function(c){ var n=c.querySelector('.setup-free-note'), r=c.getBoundingClientRect(); return !n || n.scrollWidth > n.clientWidth+1 || r.height < n.getBoundingClientRect().bottom - r.top; }).length,
        steps:[].slice.call(f.querySelectorAll('[data-testid="provider-step-1"], [data-testid="provider-step-2"], [data-testid="provider-step-3"]')).map(function(s){ var r=s.getBoundingClientRect(); return {left:Math.round(r.left), right:Math.round(r.right), insideX:r.left>=-0.5 && r.right<=vw+0.5}; }),
        controls:{}};
      [['one','[data-testid="provider-step-1"] [data-testid="provider-key-page"]'],['key','[data-testid="provider-api-key"]'],['three','[data-testid="provider-step-3"] [data-testid="provider-save"], [data-testid="wizard-save-provider"]'],['other','[data-testid="provider-other"] > summary'],['advanced','[data-testid="provider-advanced"] > summary']].forEach(function(pair){
        var el=f.querySelector(pair[1]) || (pair[0]==='three' ? document.querySelector('[data-testid="wizard-save-provider"]') : null); if(!el){ out.controls[pair[0]]={missing:true}; return; }
        el.scrollIntoView({block:'center'}); var r=el.getBoundingClientRect();
        out.controls[pair[0]]={inside:inside(r), hit:hit(el), clipped:el.scrollWidth > el.clientWidth+1, w:Math.round(r.width), h:Math.round(r.height), textW:(function(){ var t=el.querySelector('span'); return t && el.classList.contains('setup-step')===false ? (t.scrollWidth > t.clientWidth+1) : false; })()};
      });
      out.hScroll = body ? body.scrollWidth > body.clientWidth+1 : null;
      out.docHScroll = document.documentElement.scrollWidth > vw+1;
      return JSON.stringify(out);
    })()`;
    /** 表单里拿 Tab 焦点的单选项(data-testid,文档顺序)。两个单选组各有一处:选中的那一个;这一组没选时是组里第一个。 */
    const tabStops = async (): Promise<string> => (await js(`(function(){ var f=document.querySelector(${JSON.stringify(SETUP)}); return f ? [].slice.call(f.querySelectorAll('[role="radio"]')).filter(function(x){ return x.tabIndex === 0; }).map(function(x){ return x.getAttribute('data-testid'); }).join(',') : 'no form'; })()`)) as string;
    const STOPS_BLANK = 'provider-free-zhipu,provider-chip-zhipu-coding';
    const STOPS_MODELSCOPE = 'provider-free-modelscope,provider-chip-zhipu-coding';
    await step('模型服务(免费开始):全新的一张表单 —— 最上面「免费开始」:四张卡片 智谱 GLM / 魔搭 / 硅基流动 / OpenRouter(各带「免费」徽标与一句说明,顺序固定、都没有选中)、「其他服务商」默认收起;点「魔搭」→ 卡片下面出现编号的三步(1 去官网拿密钥 / 2 回来把密钥粘贴到这里 + 密码框 / 3 保存),「高级」照旧收着;键盘:两个单选组各有一处拿 Tab 焦点(空表单各是第一个;选了魔搭 → 魔搭 + chips 的第一个);点第 1 步 → 外开的正是魔搭的密钥页(计数替身);密钥框拿到焦点时第 1 步的按钮不变灰;粘贴 demo-ok- 密钥 → 只探测魔搭一次 → 状态行「已识别:魔搭 · 2 个模型 · 默认 Qwen/Qwen3.8-27B(免费)」、模型下拉选的是免费的、保存可点;保存 → 假主机里是 ModelScope / 免费的那个模型;英文:四张卡片与三步的文字;560×600 的窗口:卡片两列换行、三步都在窗口里、点得到', async () => {
      const [w0, h0] = ctx.win.getSize();
      const [mw0, mh0] = ctx.win.getMinimumSize();
      let narrowNote = '没量';
      let narrowOk = false;
      let enNote = '没跑';
      let enOk = false;
      let narrowEvidence = '未截';
      try {
        // POL1 6b 之后,点「添加模型服务」进来会默认选中第一张免费卡片;这一步要的「什么都没选」只在一个服务商都没有时才有(表单直接摊开,不走那个按钮)
        await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'none' });
        const pre = await freshPage(ctx);
        if (!pre[0]) return pre;
        const opened = await openProviders(ctx);
        if (!opened[0]) return opened;
        await openForm(ctx);
        const cards = await waitFor('four free cards in order', cardsAre(SETTINGS, ZH_CARDS), 5_000);
        const blank = await waitFor('blank form: nothing picked, other providers folded', formIs(SETTINGS, `st.checked.length===0 && st.steps===false && st.keyType==='none' && st.modelTag==='none' && st.otherOpen===false && st.advancedOpen===false && st.saveDisabled===true`, SHOW), 5_000);
        const blankStops = await tabStops();
        // 卡片里那句说明的行高(POL1 6):不小于蓝本正文的 1.45,两行说明不贴在一起
        const noteLhRaw = (await js(`(function(){ var lh=[].slice.call(document.querySelectorAll(${JSON.stringify(`${SETUP} [data-testid="provider-free"] .setup-free-note`)})).map(function(n){ var cs=getComputedStyle(n); return cs.lineHeight==='normal' ? 0 : Math.round(parseFloat(cs.lineHeight)/parseFloat(cs.fontSize)*100)/100; }); return JSON.stringify({lh:lh, ok:lh.length===4 && lh.every(function(x){ return x>=1.45; })}); })()`)) as string;
        const noteLhOk = (JSON.parse(noteLhRaw) as { lh: number[]; ok: boolean }).ok === true;
        if (!cards[0] || !blank[0] || !noteLhOk) return [false, `${cards[1]}; ${blank[1]}; 说明文字行高: ${noteLhRaw}; 窄窗: ${narrowNote}; 英文: ${enNote}`];
        const columns = (await js(`(function(){ var g=document.querySelector(${JSON.stringify(`${SETUP} [data-testid="provider-free"]`)}); if(!g) return 0; var lefts={}; [].slice.call(g.querySelectorAll('[role="radio"]')).forEach(function(c){ lefts[Math.round(c.getBoundingClientRect().left)]=1; }); return Object.keys(lefts).length; })()`)) as number;
        await click(ctx, `${SETUP} [data-testid="provider-free-modelscope"]`);
        const steps = await waitFor('the three steps appear under the cards', formIs(SETTINGS, `st.checked.join()==='modelscope' && st.steps===true && st.keyInStep===2 && st.keyType==='password' && st.link===${JSON.stringify(ZH_STEPS.one)} && st.linkTag==='BUTTON' && st.linkIcon===true && st.linkHref===null && st.linkDisabled===false && st.advancedOpen===false && st.otherOpen===false && st.modelTag==='none' && st.status==='' && st.saveDisabled===true && st.saveText==='保存'`, SHOW), 5_000);
        const stepText = (await js(`(function(){ var f=document.querySelector(${JSON.stringify(SETUP)}); if(!f) return '{}'; var t=function(s){ var e=f.querySelector(s); return e ? e.textContent.replace(/\\s+/g,' ').trim() : 'none'; }; return JSON.stringify({one:t('[data-testid="provider-step-1"]'), two:t('[data-testid="provider-step-2"] .setup-step-text'), three:t('[data-testid="provider-step-3"]')}); })()`)) as string;
        const words = JSON.parse(stepText) as { one: string; two: string; three: string };
        // 第 1、3 步的整块文字以编号开头(「1 去官网拿密钥」「3 保存」):编号后面就是文案
        const wordsOk = words.one === `1${ZH_STEPS.one}` && words.two === ZH_STEPS.two && words.three === `3${ZH_STEPS.three}`;
        const pickedStops = await tabStops();
        if (!steps[0] || !wordsOk) return [false, `${cards[1]}; ${blank[1]}; 三步: ${steps[1]}; 文字: ${stepText}(应为 ${JSON.stringify(ZH_STEPS)}); 窄窗: ${narrowNote}; 英文: ${enNote}`];
        const n0 = counts.opened.length;
        await click(ctx, `${SETUP} [data-testid="provider-key-page"]`);
        const keyPageOpened = await within(ctx, 3_000, () => counts.opened.length === n0 + 1 && counts.opened[n0] === MODELSCOPE_KEY_PAGE);
        // 密钥框拿到焦点:第 1 步的按钮不变灰、还在(用户可能先点去官网、再回来)
        const focusOk = (await js(`(function(){ var f=document.querySelector(${JSON.stringify(SETUP)}); var k=f.querySelector('[data-testid="provider-api-key"]'), b=f.querySelector('[data-testid="provider-key-page"]'); k.focus(); return document.activeElement===k && !!b && b.disabled===false && b.checkVisibility()===true; })()`)) as boolean;
        const n1 = counts.probes.length;
        await pasteInto(ctx, KEY_INPUT, DEMO_OK);
        const recognized = await waitFor('recognized, free default', formIs(SETTINGS, `st.status===${JSON.stringify(RECOGNIZED_MODELSCOPE)} && st.modelTag==='BUTTON' && st.modelValue===${JSON.stringify(MODELSCOPE_FREE_DEFAULT)} && st.saveDisabled===false && st.keyType==='password' && st.checked.join()==='modelscope' && st.steps===true && st.advancedOpen===false`, SHOW), 8_000);
        const probed = counts.probes.slice(n1);
        const probesOk = probed.length === 1 && probed[0] === MODELSCOPE_BASE;
        await settleForShot(ctx, KEY_INPUT);
        const zhClean = await tooltipGone(ctx);
        const evidence = await evidenceShot(ctx, 'keysetup-free-settings-zh.png');
        const before = await hostState(ctx);
        const nBefore = before?.providersDetail?.length ?? -1;
        await click(ctx, `${SETUP} [data-testid="provider-save"]`);
        const saved = await waitFor('saved: the form folds and ModelScope is listed', `
          var s=document.querySelector('${SETTINGS}'); if(!s) return {ok:false, detail:'settings closed'};
          var row=[].slice.call(s.querySelectorAll('.provider-row')).find(function(r){return (r.querySelector('.provider-name')||{textContent:''}).textContent==='ModelScope';});
          return {ok: !!row && !!s.querySelector('[data-testid="provider-add"]') && !s.querySelector('${SETUP}'), detail: 'row='+(row?row.textContent.replace(/\\s+/g,' ').trim():'none')};`, 8_000);
        const after = await hostState(ctx);
        const row = after?.providersDetail?.find((p) => p.name === 'ModelScope');
        const hostOk = row !== undefined && row.model === MODELSCOPE_FREE_DEFAULT && row.baseUrl === MODELSCOPE_BASE && row.hasKey === true && row.keyTail === DEMO_OK.slice(-4) && (after?.providersDetail?.length ?? -1) === nBefore + 1;
        const leak = (await js(`document.body.innerText.indexOf(${JSON.stringify(DEMO_OK)}) >= 0`)) as boolean;
        const quiet = (await js(`JSON.stringify({settings: !!document.querySelector('${SETTINGS}'), toast: !!document.querySelector('[data-testid="toast"]'), dialogs: document.querySelectorAll('[role="dialog"]').length})`)) as string;
        const q = JSON.parse(quiet) as { settings: boolean; toast: boolean; dialogs: number };
        if (!recognized[0] || !saved[0]) return [false, `${cards[1]}; 三步: ${steps[1]}; 第 1 步外开密钥页=${keyPageOpened}; 密钥框聚焦时第 1 步不变灰=${focusOk}; 识别: ${recognized[1]}; 保存: ${saved[1]}; 窄窗: ${narrowNote}; 英文: ${enNote}`];
        // 英文:四张卡片与三步的文字
        const pickLocale = (label: string): Promise<unknown> => js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="set-language"] button')).find(function(x){return x.textContent.trim()===${JSON.stringify(label)};}); if(b) b.click(); return !!b; })()`);
        const localeIs = (text: string): string => `var b=document.querySelector('.titlebar .new-session-group .new-session'); return {ok: !!b && b.textContent === ${JSON.stringify(text)}, detail: 'btn='+(b?b.textContent:'none')};`;
        await ctx.clickTab(SETTINGS, 'general');
        await pickLocale('English');
        const toEn = await waitFor('english shown', localeIs('New session'), 5_000);
        await ctx.clickTab(SETTINGS, 'providers');
        await openForm(ctx);
        const enCards = await waitFor('english free cards in order', cardsAre(SETTINGS, EN_CARDS), 5_000);
        await click(ctx, `${SETUP} [data-testid="provider-free-modelscope"]`);
        const enSteps = await waitFor('english three steps', formIs(SETTINGS, `st.checked.join()==='modelscope' && st.steps===true && st.link===${JSON.stringify(EN_STEPS.one)} && st.saveText===${JSON.stringify(EN_STEPS.three)}`, SHOW), 5_000);
        const enStepText = (await js(`(function(){ var f=document.querySelector(${JSON.stringify(SETUP)}); if(!f) return '{}'; var e=f.querySelector('[data-testid="provider-step-2"] .setup-step-text'); return JSON.stringify({two: e ? e.textContent.trim() : 'none'}); })()`)) as string;
        const enTwo = (JSON.parse(enStepText) as { two: string }).two;
        await settleForShot(ctx, KEY_INPUT);
        const enClean = await tooltipGone(ctx);
        const enShot = await evidenceShot(ctx, 'keysetup-free-settings-en.png');
        enOk = toEn[0] && enCards[0] && enSteps[0] && enTwo === EN_STEPS.two && enClean[0];
        enNote = `${toEn[1]}; cards: ${enCards[1]}; steps: ${enSteps[1]}; 第 2 步: ${enTwo}; 截图前画面: ${enClean[1]}`;
        await ctx.clickTab(SETTINGS, 'general');
        await pickLocale('中文');
        const toZh = await waitFor('chinese back', localeIs('新建会话'), 5_000);
        // 窄窗 560×600:卡片两列换行;三步都在窗口里、点得到(先放宽最小尺寸,末尾还原)
        await ctx.clickTab(SETTINGS, 'providers');
        await openForm(ctx);
        await click(ctx, `${SETUP} [data-testid="provider-free-modelscope"]`);
        const again = await waitFor('three steps again (before narrowing)', formIs(SETTINGS, `st.checked.join()==='modelscope' && st.steps===true`, SHOW), 5_000);
        try { ctx.win.setMinimumSize(200, 360); ctx.win.setSize(560, 640); } catch { /* 调不动就由下面的等待如实报红 */ }
        const narrowed = await waitFor('window 560 wide', `return {ok: Math.abs(window.innerWidth-560)<=0.5, detail: 'innerWidth='+window.innerWidth+' innerHeight='+window.innerHeight};`, 5_000);
        await ctx.sleep(400);
        const view = JSON.parse((await js(FREE_VIEW(SETTINGS))) as string) as { ok: boolean; cols: number; cards: number; cardsIn: boolean; cardsClipped: number; cardTextCut: number; steps: Array<{ insideX: boolean }>; controls: Record<string, { inside?: boolean; hit?: boolean; clipped?: boolean; missing?: boolean }>; hScroll: boolean | null; docHScroll: boolean; vw: number; vh: number };
        const c = view.controls;
        narrowOk = narrowed[0] && view.ok && view.cols === 2 && view.cards === 4 && view.cardsIn && view.cardsClipped === 0 && view.cardTextCut === 0 && view.steps.length === 3 && view.steps.every((s) => s.insideX)
          && c.one?.inside === true && c.one.hit === true && c.key?.inside === true && c.key.hit === true && c.three?.inside === true && c.three.hit === true && c.three.clipped !== true && c.key.clipped !== true && view.hScroll === false && view.docHScroll === false;
        narrowNote = `${narrowed[1]}; ${JSON.stringify(view)}`;
        await ctx.js(`(function(){ var b=document.querySelector(${JSON.stringify(`${SETTINGS} [data-testid="settings-body"]`)}); if(b) b.scrollTop=0; return true; })()`);
        await settleForShot(ctx, KEY_INPUT);
        const narrowClean = await tooltipGone(ctx);
        if (!narrowClean[0]) { narrowOk = false; narrowNote += `; 截图前画面: ${narrowClean[1]}`; }
        narrowEvidence = await evidenceShot(ctx, 'keysetup-free-settings-narrow.png');
        return [zhClean[0] && blankStops === STOPS_BLANK && pickedStops === STOPS_MODELSCOPE && keyPageOpened && focusOk && probesOk && recognized[0] && saved[0] && hostOk && !leak && q.settings && !q.toast && q.dialogs === 1 && toZh[0] && again[0] && enOk && narrowOk && columns === 4,
          `cards: ${cards[1]}; 空表单: ${blank[1]}; 说明文字行高: ${noteLhRaw}(每张卡片 ≥ 1.45); 宽窗下卡片 ${columns} 列; Tab 焦点: 空表单 ${blankStops} / 选了魔搭 ${pickedStops}(应为 ${STOPS_BLANK} / ${STOPS_MODELSCOPE}); 三步: ${steps[1]}; 文字: ${stepText}; 第 1 步外开魔搭密钥页=${keyPageOpened}; 密钥框聚焦时第 1 步不变灰=${focusOk}; 粘贴后探测: ${JSON.stringify(probed)}(只魔搭一次=${probesOk}); 识别: ${recognized[1]}; 保存: ${saved[1]}; host: ${JSON.stringify(row)} 数量 ${nBefore}→${after?.providersDetail?.length}; 密钥回显=${leak}; 不弹窗: ${quiet}; 英文: ${enNote}(切回中文 ${toZh[1]}) 证据图: ${enShot}; 窄窗 560×600: ${narrowNote}; 证据图: ${evidence} / ${narrowEvidence}; 截图前画面(中文): ${zhClean[1]}`];
      } finally {
        // 还原(上面成没成都跑):窗口大小与最小尺寸
        ctx.win.setMinimumSize(mw0 ?? 320, mh0 ?? 360);
        ctx.win.setSize(w0 ?? 1440, h0 ?? 900);
      }
    });

    /* ========== 添加模型服务:默认选中 + 滚进视野(POL1 6b / 6c) ========== */
    /** 量「添加模型服务」这一组离滚动区顶多远(at)。内容超出滚动区时它应当是 16;内容装得下时滚不动,如实量出来(want > 16)。 */
    const GROUP_OFFSET = `(function(){ var s=document.querySelector(${JSON.stringify(SETTINGS)}); if(!s) return JSON.stringify({ok:false, why:'no settings'});
      var b=s.querySelector('[data-testid="settings-body"]'), g=s.querySelector('.provider-add-group');
      if(!b || !g) return JSON.stringify({ok:false, why:'body='+!!b+' group='+!!g});
      var bt=b.getBoundingClientRect(), gt=g.getBoundingClientRect(), max=b.scrollHeight-b.clientHeight, at=gt.top-bt.top, want=Math.max(16, at+b.scrollTop-16-max);
      return JSON.stringify({ok:true, at:Math.round(at*10)/10, want:Math.round(want*10)/10, scrollTop:Math.round(b.scrollTop), max:Math.round(max), overflow:max>1, reached16:want<=16.5,
        keyFocused:document.activeElement===s.querySelector(${JSON.stringify(`${SETUP} [data-testid="provider-api-key"]`)})}); })()`;
    // 入场动效(缩放 + 位移)会让量的数不准:点「添加模型服务」之前先等面板的动画走完
    const SHEET_STILL = `var s=document.querySelector(${JSON.stringify(SETTINGS)}); return {ok: !!s && s.getAnimations().length===0 && (s.parentElement ? s.parentElement.getAnimations().length===0 : true), detail:'animations='+(s ? s.getAnimations().length+(s.parentElement ? s.parentElement.getAnimations().length : 0) : -1)};`;
    await step('模型服务(添加模型服务):宽窗点「添加模型服务」→ 表单展开就是「智谱 GLM」默认选中、密钥框在第 2 步里且拿着键盘焦点、模型行还没出现;560×600 的窗口里内容超出滚动区,再点开 → 「添加模型服务」这一组滚进视野(组顶 = 滚动区顶 + 16)、密钥框仍拿着焦点;用户自己往上滚 40 之后再往密钥框里打字(表单重画),滚动位置不被抢回去', async () => {
      const [w0, h0] = ctx.win.getSize();
      const [mw0, mh0] = ctx.win.getMinimumSize();
      let wideEvidence = '未截';
      let narrowEvidence = '未截';
      try {
        const pre = await freshPage(ctx);
        if (!pre[0]) return pre;
        const open = await openProviders(ctx);
        if (!open[0]) return open;
        await waitFor('settings panel animation done', SHEET_STILL, 3_000);
        const folded = await waitFor('folded before the click', `var s=document.querySelector('${SETTINGS}'); return {ok: !!s && !s.querySelector('${SETUP}') && !!s.querySelector('[data-testid="provider-add"]'), detail: s ? 'form='+!!s.querySelector('${SETUP}') : 'no settings'};`, 5_000);
        await openForm(ctx);
        const wide = await waitFor('opened in a wide window: first free card picked, focus in the key box', formIs(SETTINGS, `st.checked.join()==='zhipu' && st.steps===true && st.keyInStep===2 && st.keyFocused===true && st.modelTag==='none' && st.keyLen===0`, `JSON.stringify({checked:st.checked, steps:st.steps, keyInStep:st.keyInStep, keyFocused:st.keyFocused, model:st.modelTag, keyLen:st.keyLen})`), 5_000);
        await settleForShot(ctx, KEY_INPUT);
        const clean = await tooltipGone(ctx);
        wideEvidence = await evidenceShot(ctx, 'keysetup-add-provider-default.png');
        // 窄窗 560×600:内容超出滚动区(先放宽最小尺寸,末尾还原)
        try { ctx.win.setMinimumSize(200, 360); ctx.win.setSize(560, 600); } catch { /* 调不动就由下面的等待如实报红 */ }
        const narrowed = await waitFor('window 560x600', `return {ok: Math.abs(window.innerWidth-560)<=0.5 && Math.abs(window.innerHeight-600)<=0.5, detail: 'innerWidth='+window.innerWidth+' innerHeight='+window.innerHeight};`, 5_000);
        const pre2 = await freshPage(ctx);
        if (!pre2[0]) return pre2;
        const open2 = await openProviders(ctx);
        if (!open2[0]) return open2;
        await waitFor('settings panel animation done (narrow)', SHEET_STILL, 3_000);
        await openForm(ctx);
        const scrolled = await waitFor('the add group scrolled into view (top = scroll area top + 16)', `var r=JSON.parse(${GROUP_OFFSET}); return {ok: r.ok===true && r.overflow===true && r.reached16===true && r.keyFocused===true && Math.abs(r.at-16)<=1, detail: JSON.stringify(r)};`, 5_000);
        await settleForShot(ctx, KEY_INPUT);
        const cleanNarrow = await tooltipGone(ctx);
        narrowEvidence = await evidenceShot(ctx, 'keysetup-add-provider-narrow.png');
        // 用户自己往上滚 40,再往密钥框里打字(表单重画):滚动位置不被抢回去(只在展开那一次滚)
        const moved = (await js(`(function(){ var b=document.querySelector(${JSON.stringify(`${SETTINGS} [data-testid="settings-body"]`)}); if(!b) return -1; b.scrollTop=b.scrollTop-40; return b.scrollTop; })()`)) as number;
        await ctx.typeInto(KEY_INPUT, 'demo-ok-');
        await ctx.sleep(400);
        const kept = (await js(`(function(){ var b=document.querySelector(${JSON.stringify(`${SETTINGS} [data-testid="settings-body"]`)}); return JSON.stringify({now:b ? b.scrollTop : -1, keyLen:(document.querySelector(${JSON.stringify(KEY_INPUT)})||{value:''}).value.length}); })()`)) as string;
        const k = JSON.parse(kept) as { now: number; keyLen: number };
        const userScrollKept = moved > 0 && Math.abs(k.now - moved) <= 1 && k.keyLen === 8;
        await ctx.typeInto(KEY_INPUT, '');
        return [folded[0] && wide[0] && clean[0] && narrowed[0] && scrolled[0] && cleanNarrow[0] && userScrollKept,
          `点开前折叠: ${folded[1]}; 宽窗点开后: ${wide[1]}; 截图前画面: ${clean[1]}; 证据图: ${wideEvidence}; 窄窗: ${narrowed[1]}; 滚进视野: ${scrolled[1]}; 截图前画面: ${cleanNarrow[1]}; 证据图: ${narrowEvidence}; 用户自己滚动后打字: 滚到 ${moved}(能往上滚=${moved > 0}) → ${kept}(不被抢回=${userScrollKept})`];
      } finally {
        // 还原(上面成没成都跑):窗口大小与最小尺寸
        ctx.win.setMinimumSize(mw0 ?? 320, mh0 ?? 360);
        ctx.win.setSize(w0 ?? 1440, h0 ?? 900);
      }
    });

    /* ========== 版式小修(POL1 第二组:7 侧栏行 / 8 文件页路径 / 9 + 10 设置面板 / 10b 禁用的主按钮) ========== */
    /** 设置面板的高度与透明度:内容装得下时底边 = 末尾元素底边 + 主体的下内边距 14,否则 = 窗口高 − 64;入场动效走完后 opacity 为 1、底色不带 alpha。 */
    const PANEL_STATE = (scope: string): string => `(function(){ var s=document.querySelector(${JSON.stringify(scope)}); if(!s) return JSON.stringify({found:false});
      var r=s.getBoundingClientRect(), b=s.querySelector('[data-testid="settings-body"]'), last=b ? b.lastElementChild : null, cs=getComputedStyle(s), maxH=window.innerHeight-64;
      var fits=!!b && b.scrollHeight<=b.clientHeight+1, gap=last ? r.bottom-last.getBoundingClientRect().bottom : -1;
      return JSON.stringify({found:true, height:Math.round(r.height*10)/10, maxH:maxH, fits:fits, gap:Math.round(gap*10)/10, opacity:cs.opacity, bg:cs.backgroundColor,
        heightOk: Math.abs(r.height-maxH)<=1 || (fits && gap>=13 && gap<=15 && r.height<maxH-1), opaqueOk: cs.opacity==='1' && cs.backgroundColor.indexOf('rgba')<0 && !/\\s\\/\\s/.test(cs.backgroundColor)}); })()`;
    await step('版式(POL1):侧栏会话行的时间离高亮块右缘不小于 8(含选中行);检查器「文件」组的路径在行的左端、与文件行同一左缘,「上级」在行的右端;设置面板入场动效走完之后不透明(opacity 1、底色不带 alpha),高度随内容(装得下时底边只留主体的下内边距 14);表单里禁用的「保存」(主按钮)不再是强调色底,与禁用的 bordered 按钮同一个底色', async () => {
      const pre = await settledAfterReload(ctx);
      // 7:侧栏行。分节运行时假主机一个会话都没有 —— 先新建一个,才有选中行可量。指针恰好停在行上时那一行的时间是隐藏的(hover 时让位给操作图标),不量它
      await globalKey(ctx, { key: 'n', ctrlKey: true });
      const rowReady = await waitFor('an active session row with its time shown', `var r=document.querySelector('.session-row.active'), t=r ? r.querySelector('.session-time') : null; return {ok: !!t && getComputedStyle(t).display!=='none', detail: 'row='+!!r+' time='+(t ? getComputedStyle(t).display : 'none')};`, 5_000);
      if (!rowReady[0]) return [false, `侧栏: ${rowReady[1]}`];
      const gapRaw = (await js(`(function(){ var out=[]; [].slice.call(document.querySelectorAll('.session-row')).forEach(function(r){ var i=r.querySelector('.session-item'), t=r.querySelector('.session-time'); if(!i||!t||getComputedStyle(t).display==='none') return; out.push({active:r.classList.contains('active'), gap:Math.round((i.getBoundingClientRect().right-t.getBoundingClientRect().right)*10)/10}); }); return JSON.stringify(out); })()`)) as string;
      const gaps = JSON.parse(gapRaw) as Array<{ active: boolean; gap: number }>;
      const gapOk = gaps.length > 0 && gaps.some((g) => g.active) && gaps.every((g) => g.gap >= 7.5);
      const gapNote = `侧栏行(高亮块右缘 − 时间右缘)=${gapRaw}(至少一行、含选中行、每行 ≥ 7.5=${gapOk})`;
      // 8:检查器「文件」组
      if (!(await js(`!!document.querySelector('[data-testid="inspector"]')`))) await click(ctx, '[data-testid="inspector-toggle"]');
      await ctx.clickTab('[data-testid="inspector"]', 'files');
      await waitFor('files listed', `var n=document.querySelectorAll('.dock-group.fs-browser .fs-row').length; return {ok: n>0, detail:'rows='+n};`, 5_000);
      const path = await waitFor('files tab: the path at the left edge of the cell, the first file row on the same edge, the up button at the right end', `
        var cell=document.querySelector('.dock-group.fs-browser .dock-cell'); if(!cell) return {ok:false, detail:'no files group'};
        var path=cell.querySelector('.fs-path'), up=cell.querySelector('.fs-up'), row=cell.querySelector('.fs-row'), cr=cell.getBoundingClientRect();
        if(!path) return {ok:false, detail:'no path'};
        var p=path.getBoundingClientRect(), u=up ? up.getBoundingClientRect() : null;
        // 文件行的盒子从单元格边上开始,缩进 12 的是它的第一格(图标)—— 与路径比的是这一格的左缘
        var r=row ? (row.firstElementChild || row).getBoundingClientRect() : null;
        var left=Math.round((p.left-cr.left)*10)/10, upRight=u ? Math.round((cr.right-u.right)*10)/10 : null;
        return {ok: left>=11.5 && left<=12.5 && (r===null || Math.abs(r.left-p.left)<=1) && u!==null && u.left>p.right && upRight>=9.5 && upRight<=10.5,
          detail: 'pathLeft='+left+' firstIconLeft='+(r?Math.round((r.left-cr.left)*10)/10:'none')+' upRightGap='+upRight+' path='+path.textContent};`, 5_000);
      const filesEvidence = await evidenceShot(ctx, 'keysetup-pol1-files-path.png');
      await ctx.clickTab('[data-testid="inspector"]', 'overview');
      // 9 + 10 + 10b:设置面板
      const open = await openProviders(ctx);
      const openNote = `${gapNote}; 文件页路径: ${path[1]}; 证据图: ${filesEvidence}; 打开设置: ${open[1]}`;
      if (!open[0]) return [false, openNote];
      const still = await waitFor('settings panel animation done', SHEET_STILL, 3_000);
      const panelRaw = (await js(PANEL_STATE(SETTINGS))) as string;
      const panel = JSON.parse(panelRaw) as { found: boolean; height: number; maxH: number; fits: boolean; gap: number; opacity: string; bg: string; heightOk: boolean; opaqueOk: boolean };
      await openForm(ctx);
      const saveRaw = (await js(`(function(){ var b=document.querySelector(${JSON.stringify(`${SETUP} [data-testid="provider-save"]`)}); if(!b) return JSON.stringify({found:false});
        function col(v){ var d=document.createElement('div'); d.style.cssText='position:fixed;visibility:hidden;pointer-events:none;background:var('+v+')'; document.body.appendChild(d); var c=getComputedStyle(d).backgroundColor; d.remove(); return c; }
        var cs=getComputedStyle(b), bg=cs.backgroundColor, accent=col('--hmh-accent'), elevated=col('--hmh-bg-elevated');
        // 键盘:focus() 落不到禁用的按钮上(禁用的按钮不在 Tab 序列里,拿不到焦点)
        b.focus(); var focusStays=document.activeElement!==b; b.blur();
        return JSON.stringify({found:true, disabled:b.disabled, bg:bg, accent:accent, elevated:elevated, opacity:cs.opacity, focusStays:focusStays, disabledOk: b.disabled===true && bg!==accent && bg===elevated && focusStays}); })()`)) as string;
      const save = JSON.parse(saveRaw) as { found: boolean; disabled: boolean; bg: string; accent: string; elevated: string; opacity: string; focusStays: boolean; disabledOk: boolean };
      await ctx.clickTab(SETTINGS, 'general');
      const generalRaw = (await js(PANEL_STATE(SETTINGS))) as string;
      const general = JSON.parse(generalRaw) as { height: number; maxH: number; fits: boolean; gap: number; heightOk: boolean; opaqueOk: boolean };
      await settleForShot(ctx, `${SETTINGS} [data-testid="set-language"] button`);
      const clean = await tooltipGone(ctx);
      const generalEvidence = await evidenceShot(ctx, 'keysetup-pol1-settings-general.png');
      await esc(ctx);
      return [gapOk && path[0] && still[0] && panel.heightOk && panel.opaqueOk && general.heightOk && general.opaqueOk && save.disabledOk,
        `${openNote}; 动效走完: ${still[1]}; 模型服务页的面板: ${panelRaw}; 禁用的「保存」: ${saveRaw}(底色不是强调色、是单元格底、焦点落不上去=${save.disabledOk}); 通用页的面板: ${generalRaw}; 截图前画面: ${clean[1]}; 证据图: ${generalEvidence}`];
    });

    /* ========== 11. 提示条随锚点卸载而消失 ========== */
    await step('提示条(POL1):设置面板打开后,拿着焦点的页签带出提示条;这时用面板上的关闭钮关掉面板(页签被卸载,不会再有移出 / 失焦)→ 提示条 1.5 秒内跟着消失', async () => {
      const pre = await freshPage(ctx);
      if (!pre[0]) return pre;
      await globalKey(ctx, { key: ',', ctrlKey: true });
      const opened = await waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 5_000);
      if (!opened[0]) return opened;
      const tipState = `(function(){ var t=document.querySelector('.tooltip'); return (!t || getComputedStyle(t).visibility==='hidden' || (t.textContent||'').length===0) ? 'hidden' : 'shown:'+t.textContent; })()`;
      const tipShown = `${tipState}.indexOf('shown')===0`;
      const shownAt = async (label: string, ms: number): Promise<Pair> => waitFor(label, `return {ok: ${tipShown}, detail: ${tipState}};`, ms);
      // 焦点这条路:面板打开时把自己的焦点落到页签上,键盘聚焦带出提示条(之前有过真实鼠标动作时程序化焦点不算键盘聚焦)
      await waitFor('settings panel animation done', SHEET_STILL, 3_000);
      let how = '焦点';
      let shown = await shownAt('tooltip shown on the focused tab', 2_500);
      if (!shown[0]) {
        // 悬停这条路:像用户那样把指针移到页签上(600ms 后出现)
        const c = JSON.parse((await js(`(function(){ var t=document.querySelector('${SETTINGS} .sheet-tab.active') || document.querySelector('${SETTINGS} .sheet-tab'); if(!t) return '{}'; var r=t.getBoundingClientRect(); return JSON.stringify({x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2)}); })()`)) as string) as { x?: number; y?: number };
        if (c.x === undefined || c.y === undefined) { await esc(ctx); return [false, `面板: ${opened[1]}; 找不到页签`]; }
        how = '悬停';
        try { ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: c.x, y: c.y }); } catch { /* 调不动就由下面的等待如实报红 */ }
        shown = await shownAt('tooltip shown on the hovered tab', 3_000);
      }
      if (!shown[0]) { await esc(ctx); return [false, `面板: ${opened[1]}; 提示条出现(${how}): ${shown[1]}`]; }
      // 关闭钮走脚本点击(没有 mousedown / keydown —— 那两条本来就会收起提示条,测不到卸载这一条)
      await click(ctx, `${SETTINGS} [data-testid="settings-close"]`);
      const gone = await within(ctx, 1_500, async () => (await js(`(function(){ return !document.querySelector('${SETTINGS}') && ${tipShown} === false; })()`)) as boolean);
      const left = (await js(tipState)) as string;
      return [gone, `提示条出现(${how}): ${shown[1]}; 点关闭钮之后 1.5 秒内面板关掉、提示条消失=${gone}(结束时: ${left})`];
    });

    /* ========== 3. 「没有找到运行时」指引:新标题与正文;仓库里的路径只在折叠的「详情」里 ========== */
    const GUIDE_TITLE_ZH = '没有找到 hmharness 运行时';
    const GUIDE_TEXT_ZH = 'HMH Desktop 需要 hmharness 运行时才能连接模型。装过 hmharness(CLI)的电脑通常会自动识别;没识别到时可以手动指定,或者先用演示模式看看界面。';
    const GUIDE_STATE = `(function(){ var g=document.querySelector('.runtime-guide'); if(!g) return JSON.stringify({found:false});
      var card=g.querySelector('.runtime-guide-card'), d=g.querySelector('details.runtime-guide-details'), s=d ? d.querySelector('summary') : null, p=d ? d.querySelector('p') : null;
      var cr=card.getBoundingClientRect(), pr=p ? p.getBoundingClientRect() : null;
      return JSON.stringify({found:true, role:g.getAttribute('role'), title:(g.querySelector('.runtime-guide-title')||{}).textContent||'', text:(g.querySelector('.runtime-guide-text')||{}).textContent||'',
        summary:s ? s.textContent : null, open:d ? d.open : null,
        // 收起的 <details> 在这版 Chromium 上靠 content-visibility: hidden 藏内容:那一段仍有布局尺寸(textH 不是 0),只是不画出来 —— 画没画出来问 checkVisibility()
        vis:p ? p.checkVisibility() : null, textH:pr ? Math.round(pr.height) : null, textW:pr ? Math.round(pr.width) : null, cardH:Math.round(cr.height*10)/10, detailText:p ? p.textContent : null,
        inWindow: cr.top>=0 && cr.left>=0 && cr.right<=window.innerWidth+0.5 && cr.bottom<=window.innerHeight+0.5, bottom:Math.round(cr.bottom), vh:window.innerHeight}); })()`;
    await step('运行时指引(POL1):重载后弹出的指引,标题是「没有找到 hmharness 运行时」,正文是面向用户的三句、不带仓库里的路径;仓库里的路径只在默认收起的「详情」里 —— 点开才看得见(那一段收起时 checkVisibility 为 false、点开为 true;收起的卡片比点开后矮至少那一段的高度;卡片仍在窗口内),再点收起', async () => {
      await reloadPage(ctx);
      await dismissWizard(ctx);
      const dot = await waitFor('host dot on', `var d=document.querySelector('.host-dot'); return {ok: !!d && d.classList.contains('on'), detail: d ? d.className : 'no dot'};`, 20_000);
      if (!dot[0]) return [false, `内核绿点: ${dot[1]}`];
      const shown = await waitFor('runtime guide shown', `var g=document.querySelector('.runtime-guide'); return {ok: !!g && !!g.querySelector('details.runtime-guide-details'), detail: g ? 'open' : 'none'};`, 5_000);
      if (!shown[0]) return [false, `指引弹出: ${shown[1]}`];
      // 内容看 textContent —— 收起时 innerText 的取值浏览器之间不一致,不拿它当证据
      type Guide = { found: boolean; role: string | null; title: string; text: string; summary: string | null; open: boolean | null; vis: boolean | null; textH: number | null; textW: number | null; cardH: number; detailText: string | null; inWindow: boolean; bottom: number; vh: number };
      const read = async (): Promise<Guide> => JSON.parse((await js(GUIDE_STATE))) as Guide;
      const closed = await read();
      const foldedShot = await evidenceShot(ctx, 'keysetup-pol1-runtime-guide-folded.png');
      const repoPath = /packages\/|\.ts\b/;
      const titleOk = closed.role === 'dialog' && closed.title === GUIDE_TITLE_ZH;
      const textOk = closed.text === GUIDE_TEXT_ZH && repoPath.test(closed.text) === false;
      const folded = closed.summary === '详情' && closed.open === false && closed.inWindow;
      await click(ctx, '.runtime-guide-details summary');
      const opened = await read();
      const unfolded = opened.open === true && (opened.textH ?? 0) > 0 && (opened.textW ?? 0) > 0 && (opened.detailText ?? '').indexOf('packages/web/src/desktop-host.ts') >= 0 && repoPath.test(opened.text) === false && opened.inWindow;
      const shot = await evidenceShot(ctx, 'keysetup-pol1-runtime-guide.png');
      await click(ctx, '.runtime-guide-details summary');
      const refolded = await read();
      await dismissGuide(ctx);
      const gone = await waitFor('guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 5_000);
      // 主证据:那一段收起时 checkVisibility() 为 false、点开为 true、再点收起又为 false。
      // 旁证:收起时卡片比点开后至少矮那一段的高度 —— 卡片垂直居中,点开后上下各长一半、底边只挪一半,所以比的是高度不是底边
      const visOk = closed.vis === false && opened.vis === true && refolded.vis === false;
      const shorterBy = Math.round((opened.cardH - closed.cardH) * 10) / 10;
      const shorter = shorterBy >= (opened.textH ?? 0) - 0.5;
      const refoldedOk = refolded.open === false && Math.abs(refolded.cardH - closed.cardH) <= 1;
      return [titleOk && textOk && folded && unfolded && visOk && shorter && refoldedOk && gone[0],
        `收起时: ${JSON.stringify(closed)}(标题=${titleOk} 正文=${textOk} 默认收起且卡片在窗口内=${folded}; 证据图: ${foldedShot}); 点开「详情」: ${JSON.stringify(opened)}(看得见=${unfolded}); 证据图: ${shot}; 可见性 checkVisibility(): 收起 ${closed.vis} → 点开 ${opened.vis} → 再收起 ${refolded.vis}=${visOk}; 卡片高度: 收起 ${closed.cardH} → 点开 ${opened.cardH}(高出 ${shorterBy},不小于那一段的高 ${opened.textH}=${shorter}); 再点: open=${refolded.open} 卡片高=${refolded.cardH}(与第一次收起时相同=${refoldedOk}); 关掉指引: ${gone[1]}`];
    });
  } finally {
    // 收尾:关掉本地替身服务器;fake host 回到默认的两个 Provider(后面的步骤与下一次运行不受影响);设置面板关掉
    await standIn?.close();
    await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'default' });
    await esc(ctx).catch(() => undefined);
    await waitFor('settings closed after the section', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000).catch(() => undefined);
  }
}
