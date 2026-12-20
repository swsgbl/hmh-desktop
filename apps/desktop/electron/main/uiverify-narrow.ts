/**
 * UIVERIFY · 棒 NARROW1 步(设置面板在窄窗下收窄:窗口多宽,面板就多宽,里面的东西不被切掉)。
 *
 * 由 uiverify.ts 在 fake 模式下调用:完整验收的 KEY1 步之后。迭代时 HMH_DESKTOP_UIVERIFY_SECTION=narrow1 只跑这一段。
 * 窗口宽 ≥ 632 时面板宽 600、样子不变 —— 宽窗的几何由结构导出和 W2 的设置步守着,这里不量。比这窄时:
 *  - 面板宽 = min(600, 窗口宽 − 32),两侧各留 16;
 *  - 六个页签都没有横向滚动,主体里的控件都在窗口里;
 *  - 模型服务页(「自定义」+「高级」展开):三个输入框、名称行下的提示、状态行、chips、服务商列表三列、「保存」都在窗口里;
 *  - 「高级」与「保存」同一行放得下时照旧,名称框最窄 120;放不下时「保存」换到下面、右对齐。
 * 560 / 480 / 360 三个宽度(高都是 640)各一步、各截一张深色图,560 另截一张浅色;最后一步在 320 宽下验「保存」换行,并量出断点的数字。
 * 表单只用不发请求的两种状态:接口地址看不懂(ftp://x/v1)、不会把密钥发往的地址(http 局域网)—— 探测计划就地判定。
 * 证据图另存到 HMH_DESKTOP_UIVERIFY_EVIDENCE 指定的目录(没指定就不另存)。
 */
import { dismissGuide, dismissWizard, evidenceShot, reloadPage } from './uiverify-wfb1-util.ts';
import { esc, globalKey, type Pair, type StepContext } from './uiverify-util.ts';

/** 文案原样(i18n 的 setupBadUrl / setupUnsafe / setupNameRule):只用来认出状态,不改文案。 */
const BAD_URL_ZH = '接口地址看不懂(要像 https://api.example.com/v1 或 http://127.0.0.1:端口/v1 这样写)';
const UNSAFE_HOST = '192.168.1.5:8000';
const UNSAFE_ZH = `不会把密钥发到 ${UNSAFE_HOST}(只支持 https,或本机的 http 地址);模型请手填`;
const NAME_RULE_ZH = '名称里只能用字母、数字、下划线和连字符(-)';
/** 现场拼的样例密钥(不是任何一家的真实密钥);接口地址先填好,它一次都不会被探测。 */
const SAMPLE_KEY = 'demo-ok-' + 'n'.repeat(20);

const SETTINGS = '[data-testid="settings-panel"]';
const SETUP = `${SETTINGS} [data-testid="provider-setup"]`;
const KEY_INPUT = `${SETUP} [data-testid="provider-api-key"]`;
const BASE_INPUT = `${SETUP} [data-testid="provider-base-url"]`;
const NAME_INPUT = `${SETUP} [data-testid="provider-name"]`;
const ADVANCED = `${SETUP} [data-testid="provider-advanced"]`;
const TABS = ['general', 'appearance', 'kernel', 'approval', 'about', 'providers'] as const;
type Tab = (typeof TABS)[number];
const TAB_ZH: Record<Tab, string> = { general: '通用', appearance: '外观', kernel: '内核', approval: '审批', about: '关于', providers: '模型服务' };
/** 面板两侧的留边(.sheet-overlay 的内边距)与宽窗时的面板宽。 */
const MARGIN = 16;
const PANEL_WIDE = 600;
/** 名称框最窄多少(监督者说明 1.2);「高级」那一列最窄 = 标签列 64 + 间距 16 + 名称框 120。
 *  「保存」与「高级」同一行 ⟺ 表单内容宽放得下 高级区最窄 200 + 列间距 12(--hmh-space-md)+ 保存钮。 */
const NAME_MIN = 120;
const ADVANCED_MIN = 200;
const FOOT_GAP = 12;

type Box = [number, number, number, number];
interface Widget { what: string; box: Box; inside: boolean }
interface RowView { label: string; wrapped: boolean; fits: boolean; overflow: boolean }
interface PageView {
  ok: boolean; why: string; vw: number; vh: number; tab: string | null; panel: Box;
  bodyClientWidth: number; bodyScrollWidth: number; docScrollWidth: number; docFar: string; headScrollWidth: number; headClientWidth: number;
  closeInside: boolean; widgets: Widget[]; outside: Widget[]; rows: RowView[]; wrappedBad: RowView[];
  /** 内核页临时注入的一行「入口」(真实内核才有的长路径;假数据模式下没有这一行):量完即删。 */
  injected: { under: boolean; box: Box; inside: boolean; ellipsis: boolean; clipped: boolean; overflow: boolean; tooWide: boolean; hscroll: boolean } | null;
}
interface Lines { box: Box; text: Box; natural: number; textInside: boolean; lines: number }
interface Column { box: Box; inside: boolean; ellipsis: boolean; cut: boolean }
interface FormView {
  ok: boolean; why: string; vw: number; panel: Box; bodyClientWidth: number; bodyScrollWidth: number;
  nameInput: Box; nameInside: boolean; baseInput: Box; baseInside: boolean; keyInput: Box; keyInside: boolean; model: Box; modelInside: boolean;
  save: Box; saveInside: boolean; arrangement: 'row' | 'under' | 'other'; saveRightGap: number; footWidth: number;
  note: (Lines & { aligned: boolean }) | null; status: Lines;
  chips: { count: number; rows: number; outside: number }; providers: Array<{ name: Column; model: Column; key: Column }>;
}
interface WidthReport {
  width: number; resized: Pair; tabs: Array<{ tab: Tab; view: PageView }>;
  form: FormView | null; unsafeStatus: Lines | null; statusBad: Pair; statusUnsafe: Pair; problems: string[];
}

const JS_BOX = `function box(r){ return [r.left, r.top, r.width, r.height].map(function(n){ return Math.round(n*10)/10; }); }`;
/** 整个落在窗口里,也在面板里(只看横向:面板主体自己上下滚动)。 */
const JS_INSIDE = `function inside(r){ var vw=window.innerWidth, p=document.querySelector('${SETTINGS}').getBoundingClientRect(); return r.width>0 && r.height>0 && r.left>=-0.5 && r.right<=vw+0.5 && r.left>=p.left-0.5 && r.right<=p.right+0.5; }`;
/** 一段文字:盒子、文字的范围、不折行时的自然宽、折成几行。 */
const JS_LINES = `function lines(el){ var r=el.getBoundingClientRect(), g=document.createRange(); g.selectNodeContents(el); var t=g.getBoundingClientRect(), c=el.cloneNode(true);
  c.style.cssText='position:fixed;visibility:hidden;white-space:nowrap;width:max-content;left:-9999px;top:0'; el.parentNode.appendChild(c); var n=c.getBoundingClientRect().width; c.parentNode.removeChild(c);
  return { box: box(r), text: box(t), natural: Math.round(n*10)/10, textInside: inside(t), lines: Math.round(r.height/parseFloat(getComputedStyle(el).lineHeight)) }; }`;

/** 当前页在当前窗口宽度下的样子:面板与主体的宽、有没有横向溢出、页头,主体里每个控件在不在窗口里,设置行里控件有没有换到标签下面。 */
const PAGE = `(function(){
  var s=document.querySelector('${SETTINGS}'); if(!s) return {ok:false, why:'没有设置面板'};
  var b=s.querySelector('[data-testid="settings-body"]'), head=s.querySelector('.sheet-head'), x=s.querySelector('[data-testid="settings-close"]');
  ${JS_BOX} ${JS_INSIDE}
  var active=s.querySelector('.sheet-tab.active');
  var widgets=[].slice.call(b.querySelectorAll('input, .pop-up, .toggle, .seg, .runtime-entry')).filter(function(e){ return e.getBoundingClientRect().width>0; }).map(function(e){ var r=e.getBoundingClientRect(); return { what: e.tagName.toLowerCase()+'.'+String(e.className).split(' ')[0], box: box(r), inside: inside(r) }; });
  var rows=[].slice.call(b.querySelectorAll('.settings-row')).map(function(row){
    var k=row.querySelector('.settings-k'), v=row.querySelector('.settings-v'); if(!k || !v) return null;
    var kr=k.getBoundingClientRect(), vr=v.getBoundingClientRect(), cs=getComputedStyle(row), cr=row.getBoundingClientRect();
    return { label: k.textContent.trim().slice(0,10), wrapped: vr.top>=kr.bottom-1, fits: kr.width+parseFloat(cs.columnGap)+vr.width <= cr.width-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight)+0.5, overflow: v.scrollWidth>v.clientWidth+1 }; }).filter(Boolean);
  // 文档横向溢出(遮罩后面的主界面,不是面板):右缘最远的那个元素是谁,只记不断言
  var all=document.body.querySelectorAll('*'), far=null, farRight=-1e9;
  for (var i=0;i<all.length;i+=1){ var e=all[i]; if(s.contains(e)) continue; var er=e.getBoundingClientRect(); if(er.width>0 && er.right>farRight){ farRight=er.right; far=e; } }
  // 内核页:照 SettingsPanel 的结构临时加一行「入口」(标签 + .settings-v + code.runtime-entry,Tip 不包元素),量完即删。
  // 假数据模式下没有这一行(只有真实内核才有),而「控件比行还宽时要能收」正是为它写的
  var injected=null;
  if(active && active.getAttribute('data-tab')==='kernel' && b.querySelector('.settings-cell')){
    var cell=b.querySelector('.settings-cell'), ik=document.createElement('span'), iv=document.createElement('div'), ic=document.createElement('code');
    var row=document.createElement('div'); row.className='settings-row'; ik.className='settings-k'; ik.textContent='入口'; iv.className='settings-v'; ic.className='runtime-entry'; ic.textContent='C:/demo/hmharness/packages/cli/src/main.ts';
    iv.appendChild(ic); row.appendChild(ik); row.appendChild(iv); cell.appendChild(row);
    var ikr=ik.getBoundingClientRect(), ivr=iv.getBoundingClientRect(), icr=ic.getBoundingClientRect(), ics=getComputedStyle(ic), rrs=getComputedStyle(row), rrr=row.getBoundingClientRect();
    injected={ under: ivr.top>=ikr.bottom-1, box: box(icr), inside: inside(icr), ellipsis: ics.textOverflow==='ellipsis', clipped: ic.scrollWidth>ic.clientWidth+1, overflow: iv.scrollWidth>iv.clientWidth+1, tooWide: ivr.width > rrr.width-parseFloat(rrs.paddingLeft)-parseFloat(rrs.paddingRight)+0.5, hscroll: b.scrollWidth>b.clientWidth+1 };
    cell.removeChild(row);
  }
  return { ok:true, why:'', vw:window.innerWidth, vh:window.innerHeight, tab: active ? active.getAttribute('data-tab') : null, panel: box(s.getBoundingClientRect()),
    bodyClientWidth: b.clientWidth, bodyScrollWidth: b.scrollWidth, docScrollWidth: document.documentElement.scrollWidth, docFar: far ? far.tagName.toLowerCase()+'.'+String(far.className).split(' ')[0]+'@'+Math.round(farRight) : '', headScrollWidth: head.scrollWidth, headClientWidth: head.clientWidth,
    closeInside: inside(x.getBoundingClientRect()), widgets: widgets, outside: widgets.filter(function(w){ return !w.inside; }), rows: rows, wrappedBad: rows.filter(function(r){ return r.wrapped && r.fits; }), injected: injected };
})()`;

/** 模型服务页的表单(「自定义」+「高级」展开):输入框、「保存」与「高级」的排法、名称行下的提示、状态行、chips、服务商列表三列。 */
const FORM = `(function(){
  var s=document.querySelector('${SETTINGS}'), f=document.querySelector('${SETUP}'); if(!s || !f) return {ok:false, why:'没有表单'};
  var b=s.querySelector('[data-testid="settings-body"]');
  ${JS_BOX} ${JS_INSIDE} ${JS_LINES}
  function q(t){ return f.querySelector('[data-testid="'+t+'"]'); }
  function column(el){ var r=el.getBoundingClientRect(), cs=getComputedStyle(el); return { box: box(r), inside: inside(r), ellipsis: cs.textOverflow==='ellipsis' && cs.overflow==='hidden' && cs.whiteSpace==='nowrap', cut: el.scrollWidth>el.clientWidth+1 }; }
  var name=q('provider-name'), base=q('provider-base-url'), key=q('provider-api-key'), model=q('provider-model'), save=q('provider-save'), note=q('provider-name-note'), status=q('provider-setup-status'), adv=q('provider-advanced'), foot=f.querySelector('.setup-foot');
  var nr=name.getBoundingClientRect(), sr=save.getBoundingClientRect(), ar=adv.getBoundingClientRect(), fr=foot.getBoundingClientRect(), chips=[].slice.call(f.querySelectorAll('[role="radio"]')), tops={};
  chips.forEach(function(c){ tops[Math.round(c.getBoundingClientRect().top)]=1; });
  var nv = note ? lines(note) : null; if(nv) nv.aligned = Math.abs(nv.text[0]-nr.left)<=1;
  return { ok:true, why:'', vw:window.innerWidth, panel: box(s.getBoundingClientRect()), bodyClientWidth: b.clientWidth, bodyScrollWidth: b.scrollWidth,
    nameInput: box(nr), nameInside: inside(nr), baseInput: box(base.getBoundingClientRect()), baseInside: inside(base.getBoundingClientRect()), keyInput: box(key.getBoundingClientRect()), keyInside: inside(key.getBoundingClientRect()), model: box(model.getBoundingClientRect()), modelInside: inside(model.getBoundingClientRect()),
    save: box(sr), saveInside: inside(sr), arrangement: sr.left>=ar.right-0.5 && sr.top<ar.bottom ? 'row' : (sr.top>=ar.bottom-1 ? 'under' : 'other'), saveRightGap: Math.round((fr.right-sr.right)*10)/10, footWidth: Math.round(fr.width*10)/10,
    note: nv, status: Object.assign(lines(status), { words: status.textContent }),
    chips: { count: chips.length, rows: Object.keys(tops).length, outside: chips.filter(function(c){ return !inside(c.getBoundingClientRect()); }).length },
    providers: [].slice.call(s.querySelectorAll('.provider-row')).map(function(r){ return { name: column(r.querySelector('.provider-name')), model: column(r.querySelector('.provider-model')), key: column(r.querySelector('.provider-key')) }; }) };
})()`;

const click = (ctx: StepContext, sel: string): Promise<unknown> => ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(sel)}); if(el) el.click(); return !!el; })()`);
const formView = (ctx: StepContext): Promise<FormView> => ctx.js(FORM) as Promise<FormView>;
const fmtBox = (b: Box): string => `${b[0]}–${Math.round((b[0] + b[2]) * 10) / 10}(宽 ${b[2]})`;

/** 把窗口调到 w×640:先放宽最小尺寸(完整一轮里前面的窄窗抽屉步把它定成 560×600;UIVERIFY 下本来允许到 320)。
 *  容差 0.5px:显示缩放下窗口宽度带小数,但不会差到 1px —— 容差放到 1 会在「调宽 1px」时读到旧宽度就返回,量在上一档上。记下的原值由调用方末尾还原。 */
async function narrowTo(ctx: StepContext, w: number): Promise<Pair> {
  try { ctx.win.setMinimumSize(200, 360); ctx.win.setSize(w, 640); } catch { /* 调不动就由下面的等待如实报红 */ }
  return ctx.waitFor(`window ${w} wide`, `return {ok: Math.abs(window.innerWidth-${w})<=0.5, detail: 'innerWidth='+window.innerWidth+' innerHeight='+window.innerHeight};`, 5_000);
}
async function showTab(ctx: StepContext, tab: Tab): Promise<void> {
  await ctx.clickTab(SETTINGS, tab);
  await ctx.waitFor(`tab ${tab}`, `var b=document.querySelector('${SETTINGS} .sheet-tab[data-tab="${tab}"]'); return {ok: !!b && b.getAttribute('aria-selected')==='true', detail:'selected'};`, 3_000);
}
const statusIs = (text: string): string => `var t=document.querySelector('${SETUP} [data-testid="provider-setup-status"]'); return {ok: !!t && t.textContent===${JSON.stringify(text)}, detail: t ? t.textContent : 'no status line'};`;

/** 截图前确认提示气泡不在画面上:页签还握着焦点就让它失焦(它一失焦气泡就收)。 */
const tooltipGone = (ctx: StepContext): Promise<Pair> => ctx.waitFor('no tooltip on screen', `
  var t=document.querySelector('.tooltip'), a=document.activeElement, hidden=!t || getComputedStyle(t).visibility==='hidden';
  if(!hidden && a instanceof HTMLElement && a.classList.contains('sheet-tab')) a.blur();
  return {ok: hidden, detail: 'tooltip='+(t ? getComputedStyle(t).visibility+'/'+t.textContent : 'none')};`, 3_000);

/** 等页面连出两帧(窗口被盖住时 rAF 不触发,带超时兜底):切页签后把焦点落到新页签上的那个回调就是一帧之后才跑的,先让它跑完。 */
const TWO_FRAMES = `new Promise(function(r){ var done=false; function fin(){ if(!done){ done=true; r(true); } } setTimeout(fin, 400); requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(fin, 0); }); }); })`;

/** 截证据图。先把界面收拾干净 —— 等两帧(切页签后有一帧回调把焦点落到新页签上、带出提示气泡),再把焦点挪到名称框上、指针挪开、等气泡收掉;
 *  截之前再核一次(焦点还在名称框上、气泡不在),不对就重来。最后把「高级」整块滚到视口中间(名称行、提示行、保存钮同框),top = true 时滚到顶(服务商列表与 chips)。 */
async function shoot(ctx: StepContext, file: string, top = false): Promise<{ file: string; clean: Pair }> {
  let clean: Pair = [false, 'skipped'];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await ctx.js(TWO_FRAMES);
    await ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(NAME_INPUT)}); if(el) el.focus(); return !!el; })()`);
    try { ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: 120, y: 620 }); } catch { /* 截图前的收拾,尽力而为 */ }
    await ctx.js(`(function(){ var b=document.querySelector('${SETTINGS} [data-testid="settings-body"]'); if(b) b.scrollTop=0; var a=document.querySelector(${JSON.stringify(ADVANCED)}); if(a && ${!top}) a.scrollIntoView({block:'center'}); return true; })()`);
    await ctx.sleep(200);
    clean = await tooltipGone(ctx);
    const focused = (await ctx.js(`(function(){ var a=document.activeElement, n=document.querySelector(${JSON.stringify(NAME_INPUT)}); return !!n && a===n; })()`)) as boolean;
    if (clean[0] && focused) break;
    clean = [false, `${clean[1]} 焦点在名称框上=${focused}(第 ${attempt + 1} 次)`];
  }
  return { file: await evidenceShot(ctx, file), clean };
}

/** 起点归一,打开设置 › 模型服务,把表单摆成「自定义 + 接口地址 ftp://x/v1 + 样例密钥 + 名称 my local」:名称行下有提示行,状态行是「接口地址看不懂」。 */
async function prepare(ctx: StepContext): Promise<Pair> {
  await reloadPage(ctx);
  await dismissWizard(ctx);
  const dot = await ctx.waitFor('host dot on', `var d=document.querySelector('.host-dot'); return {ok: !!d && d.classList.contains('on'), detail: d ? d.className : 'no dot'};`, 20_000);
  if (!dot[0]) return dot;
  await dismissGuide(ctx);
  await ctx.waitFor('guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 5_000);
  if (ctx.fakeRequest !== undefined) await ctx.fakeRequest('POST', '/api/fake/reset', { providers: 'default' });
  await globalKey(ctx, { key: ',', ctrlKey: true });
  const opened = await ctx.waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 5_000);
  if (!opened[0]) return opened;
  await showTab(ctx, 'providers');
  await click(ctx, `${SETTINGS} [data-testid="provider-add"]`);
  const form = await ctx.waitFor('setup form open', `return {ok: !!document.querySelector('${SETUP}'), detail:'open'};`, 5_000);
  if (!form[0]) return form;
  await click(ctx, `${SETUP} [data-testid="provider-chip-custom"]`);
  await ctx.typeInto(BASE_INPUT, 'ftp://x/v1');
  await ctx.typeInto(KEY_INPUT, SAMPLE_KEY);
  await ctx.typeInto(NAME_INPUT, 'my local');
  return ctx.waitFor('note under the name, status line says the address cannot be read', `
    var n=document.querySelector('${NAME_INPUT}') ? document.querySelector('${SETUP} [data-testid="provider-name-note"]') : null;
    return {ok: !!n && n.textContent===${JSON.stringify(NAME_RULE_ZH)} && document.querySelector('${SETUP} [data-testid="provider-setup-status"]').textContent===${JSON.stringify(BAD_URL_ZH)}, detail: 'note='+(n ? n.textContent : 'none')};`, 6_000);
}

function pageProblems(tab: Tab, v: PageView): string[] {
  if (!v.ok) return [`${TAB_ZH[tab]}页:${v.why}`];
  const out: string[] = [];
  const want = Math.min(PANEL_WIDE, v.vw - 2 * MARGIN);
  if (Math.abs(v.panel[2] - want) > 1 || Math.abs(v.panel[0] - (v.vw - v.panel[2]) / 2) > 1) out.push(`${TAB_ZH[tab]}页:面板 ${fmtBox(v.panel)},应为宽 ${want}、居中`);
  if (v.bodyScrollWidth > v.bodyClientWidth + 1) out.push(`${TAB_ZH[tab]}页:主体横向滚动(scroll ${v.bodyScrollWidth} > client ${v.bodyClientWidth})`);
  if (v.headScrollWidth > v.headClientWidth + 1) out.push(`${TAB_ZH[tab]}页:页签条溢出`);
  if (!v.closeInside) out.push(`${TAB_ZH[tab]}页:关闭钮不在窗口里`);
  for (const w of v.outside) out.push(`${TAB_ZH[tab]}页:${w.what} 伸出窗口 ${fmtBox(w.box)}`);
  for (const row of v.rows) if (row.overflow) out.push(`${TAB_ZH[tab]}页:「${row.label}」的控件在自己的盒子里溢出(盒子被压得比控件窄)`);
  for (const row of v.wrappedBad) out.push(`${TAB_ZH[tab]}页:「${row.label}」的控件换行了,可它放得下`);
  if (tab === 'kernel') {
    const j = v.injected;
    if (j === null) out.push('内核页:注入的「入口」行没量到');
    else {
      if (j.hscroll) out.push(`内核页:加了「入口」行之后主体横向滚动`);
      if (j.overflow || j.tooWide) out.push('内核页:「入口」的控件盒子比它所在的行宽(没能跟着行收)');
      if (!j.inside) out.push(`内核页:「入口」伸出窗口 ${fmtBox(j.box)}`);
      if (j.clipped && !j.ellipsis) out.push('内核页:「入口」被截断了,却没有省略号');
    }
  }
  return out;
}

function textProblems(what: string, t: Lines | null, extra: string): string[] {
  if (t === null) return [`${what}没量到`];
  const out: string[] = [];
  if (!t.textInside) out.push(`${what}的文字伸出窗口 ${fmtBox(t.text)}`);
  if ((t.natural <= t.box[2] + 0.5 ? t.lines !== 1 : t.lines < 2)) out.push(`${what}没有按盒子宽度折行(自然宽 ${t.natural}、盒子宽 ${t.box[2]}、${t.lines} 行)`);
  return out.length === 0 && extra !== '' ? [extra] : out;
}

function formProblems(r: WidthReport, saveUnder: boolean): string[] {
  const f = r.form;
  if (f === null) return ['表单没量到'];
  if (!f.ok) return [`表单:${f.why}`];
  const out: string[] = [];
  for (const [what, inside, b] of [['名称框', f.nameInside, f.nameInput], ['接口地址框', f.baseInside, f.baseInput], ['API Key 框', f.keyInside, f.keyInput], ['模型', f.modelInside, f.model]] as const) {
    if (!inside) out.push(`${what}伸出窗口 ${fmtBox(b)}`);
  }
  if (f.nameInput[2] < NAME_MIN - 0.5) out.push(`名称框宽 ${f.nameInput[2]} < ${NAME_MIN}`);
  if (!f.saveInside) out.push(`「保存」伸出窗口 ${fmtBox(f.save)}`);
  if (saveUnder ? f.arrangement !== 'under' || Math.abs(f.saveRightGap) > 1 : f.arrangement !== 'row') out.push(`「保存」${saveUnder ? '应换到下面、右对齐' : '应与「高级」同一行'},现在是 ${f.arrangement}`);
  if (f.bodyScrollWidth > f.bodyClientWidth + 1) out.push(`模型服务页:主体横向滚动(scroll ${f.bodyScrollWidth} > client ${f.bodyClientWidth})`);
  out.push(...textProblems('名称行下的提示', f.note, f.note !== null && !f.note.aligned ? '名称行下的提示没有与名称框左缘对齐' : ''));
  out.push(...textProblems('状态行(接口地址看不懂)', f.status, ''));
  out.push(...textProblems('状态行(不会把密钥发往)', r.unsafeStatus, ''));
  if (f.chips.outside > 0) out.push(`chips 有 ${f.chips.outside} 个伸出窗口`);
  if (f.chips.rows < 2) out.push(`chips 没有折行(${f.chips.rows} 行)`);
  if (f.providers.length === 0) out.push('服务商列表是空的');
  for (const row of f.providers) {
    for (const [what, c] of [['名称', row.name], ['模型', row.model], ['密钥', row.key]] as const) {
      if (!c.inside) out.push(`服务商列表的${what}列伸出窗口 ${fmtBox(c.box)}`);
      if (what !== '密钥' && !c.ellipsis) out.push(`服务商列表的${what}列没有省略号`);
      if (what === '密钥' && c.cut) out.push('服务商列表的密钥列被截断');
    }
  }
  return out;
}

/** 在当前窗口宽度下把六个页签与表单各量一遍,再按监督者说明 1.2 的各条挑出没做到的(saveUnder:这一档「保存」应当换到下面)。 */
async function lookWidth(ctx: StepContext, width: number, saveUnder = false): Promise<WidthReport> {
  const resized = await narrowTo(ctx, width);
  const report: WidthReport = { width, resized, tabs: [], form: null, unsafeStatus: null, statusBad: [false, 'skipped'], statusUnsafe: [false, 'skipped'], problems: [] };
  for (const tab of TABS) {
    await showTab(ctx, tab);
    report.tabs.push({ tab, view: (await ctx.js(PAGE)) as PageView });
  }
  // 两种状态都不发请求:先「不会把密钥发往」(上一步留下的是 ftp://x/v1,这里改了地址),再改回「接口地址看不懂」—— 截图用后一种
  await ctx.typeInto(BASE_INPUT, `http://${UNSAFE_HOST}/v1`);
  report.statusUnsafe = await ctx.waitFor('status line: the key is not sent', statusIs(UNSAFE_ZH), 5_000);
  report.unsafeStatus = (await formView(ctx))?.status ?? null;
  await ctx.typeInto(BASE_INPUT, 'ftp://x/v1');
  report.statusBad = await ctx.waitFor('status line: address cannot be read', statusIs(BAD_URL_ZH), 5_000);
  report.form = await formView(ctx);
  if (!resized[0]) report.problems.push(`窗口没调到 ${width} 宽:${resized[1]}`);
  for (const { tab, view } of report.tabs) report.problems.push(...pageProblems(tab, view));
  if (!report.statusBad[0]) report.problems.push(`状态行不是「接口地址看不懂」:${report.statusBad[1]}`);
  if (!report.statusUnsafe[0]) report.problems.push(`状态行不是「不会把密钥发往」:${report.statusUnsafe[1]}`);
  report.problems.push(...formProblems(report, saveUnder));
  return report;
}

/** 量到的数字(过了不过都写进步骤明细,简报的量测表照抄这里)。 */
function summary(r: WidthReport): string {
  const first = r.tabs[0]?.view;
  const tabs = r.tabs.map(({ tab, view }) => `${TAB_ZH[tab]} ${view.ok ? `${view.bodyClientWidth}/${view.bodyScrollWidth}` : view.why}`).join(' · ');
  const wrapped = r.tabs.flatMap(({ tab, view }) => view.rows.filter((x) => x.wrapped).map((x) => `${TAB_ZH[tab]}「${x.label}」`)).join(' ');
  const entry = r.tabs.find(({ tab }) => tab === 'kernel')?.view.injected;
  const entryText = entry === undefined || entry === null ? '?' : `${entry.under ? '在标签下面' : '与标签同一行'}、${fmtBox(entry.box)}${entry.clipped ? '(被截,省略号)' : '(完整)'}`;
  const head = `${r.width} 宽:${r.resized[1]};文档 scroll ${first?.ok ? `${first.docScrollWidth}${first.docScrollWidth > first.vw + 1 ? `(主界面溢出,最远的是 ${first.docFar})` : ''}` : '?'};主体 client/scroll:${tabs};换到标签下面的行:${wrapped || '无'}`;
  const f = r.form;
  if (f === null || !f.ok) return `${head};表单:${f === null ? '没量到' : f.why}`;
  const list = f.providers.map((p) => `[${p.name.box[2]}|${p.model.box[2]}|${p.key.box[2]}${p.key.cut ? ' 切' : ''}]`).join(' ');
  return `${head};面板 ${fmtBox(f.panel)};模型服务:名称框 ${fmtBox(f.nameInput)}、接口地址框 ${fmtBox(f.baseInput)}、API Key 框 ${fmtBox(f.keyInput)}、模型 ${fmtBox(f.model)}、「保存」${fmtBox(f.save)}(${f.arrangement}${f.saveInside ? '' : ',在窗口外'});
    名称行下的提示 ${f.note ? `${f.note.lines} 行、盒子宽 ${f.note.box[2]}、自然宽 ${f.note.natural}` : '没有'};状态行(看不懂)${f.status.lines} 行、宽 ${f.status.box[2]}、自然宽 ${f.status.natural};状态行(不发密钥)${r.unsafeStatus ? `${r.unsafeStatus.lines} 行、自然宽 ${r.unsafeStatus.natural}` : '?'};
    chips ${f.chips.count} 个 ${f.chips.rows} 行、伸出 ${f.chips.outside} 个;服务商列表 ${f.providers.length} 行、三列宽[名称|模型|密钥] ${list};内核页注入的「入口」行:${entryText}`;
}

/** 二分:lo 处不成立、hi 处成立时,找出成立的最小窗口宽(窄了就不成立,所以可以二分)。 */
async function smallestWidth(ctx: StepContext, lo: number, hi: number, holds: () => Promise<boolean>): Promise<number> {
  let low = lo;
  let high = hi;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    await narrowTo(ctx, mid);
    if (await holds()) high = mid;
    else low = mid;
  }
  return high;
}

/**
 * 从宽往窄一格格收(每格 1px)时,第一次出现换行的窗口宽 + 1 —— 标签与控件同一行放得下的最小窗口宽。
 * 行一换行,内容就变高、出竖向滚动条,再放宽一点也回不去(有 7px 的滞回),所以不能只靠二分:先二分出上界,再从上界一格格往下走。
 * 返回 null = 窄到 lo 都不换行。
 */
async function lastWidthOnOneLine(ctx: StepContext, lo: number, hi: number, wrapped: () => Promise<boolean>): Promise<number | null> {
  const upper = await smallestWidth(ctx, lo, hi, async () => !(await wrapped()));
  await narrowTo(ctx, hi);
  await narrowTo(ctx, upper);
  let w = upper;
  while (w > lo && !(await wrapped())) {
    w -= 1;
    await narrowTo(ctx, w);
  }
  return (await wrapped()) ? w + 1 : null;
}

export async function runNarrowSteps(ctx: StepContext): Promise<void> {
  const { step, waitFor, js } = ctx;
  const counts = ctx.keySetupStubs?.();
  const probes0 = counts?.probes.length ?? 0;
  const [w0, h0] = ctx.win.getSize();
  const [mw0, mh0] = ctx.win.getMinimumSize();
  const vw0 = (await js(`window.innerWidth`)) as number | null;
  const pref0 = (await js(`localStorage.getItem('hmh.theme')`)) as string | null;
  const theme0 = (await js(`document.documentElement.dataset.theme`)) as string;
  const locale0 = (await js(`localStorage.getItem('hmh.locale')`)) as string | null;
  const pickTheme = (zh: string, en: string): Promise<unknown> =>
    js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="set-theme"] button')).find(function(x){var t=x.textContent.trim(); return t===${JSON.stringify(zh)}||t===${JSON.stringify(en)};}); if(b) b.click(); return !!b; })()`);
  const pickLocale = (label: string): Promise<unknown> =>
    js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="set-language"] button')).find(function(x){return x.textContent.trim()===${JSON.stringify(label)};}); if(b) b.click(); return !!b; })()`);
  const themeIs = (want: string): string => `return {ok: document.documentElement.dataset.theme===${JSON.stringify(want)}, detail: 'theme='+document.documentElement.dataset.theme};`;
  const newSessionIs = (text: string): string => `var b=document.querySelector('.titlebar .new-session-group .new-session'); return {ok: !!b && b.textContent===${JSON.stringify(text)}, detail: 'btn='+(b?b.textContent:'none')};`;
  /** 主题偏好还原(开始前是浅色 / 深色就点回去,原本无偏好 → 跟随系统);回到「模型服务」。 */
  const restoreTheme = async (): Promise<Pair> => {
    await showTab(ctx, 'appearance');
    const back = pref0 === 'light' ? await pickTheme('浅色', 'Light') : pref0 === 'dark' ? await pickTheme('深色', 'Dark') : await pickTheme('跟随系统', 'System');
    const restored = back === true ? await waitFor('theme restored', themeIs(theme0), 5_000) : [false, 'theme buttons not found'] as Pair;
    await showTab(ctx, 'providers');
    return restored;
  };
  const shotsOk = (shots: Array<{ clean: Pair }>): boolean => shots.every((s) => s.clean[0]);
  const shotsText = (shots: Array<{ file: string; clean: Pair }>): string => shots.map((s) => `${s.file}(截图前画面:${s.clean[1]})`).join(' / ');
  try {
    await step('设置(窄窗 560):窗口 560×640 → 面板 528 宽、两侧各留 16;六个页签都没有横向滚动、控件都在窗口里;模型服务(「自定义」+「高级」展开):名称框、接口地址框、API Key 框、模型、「保存」都在窗口里且「保存」与「高级」同一行;名称行下的提示一行放得下;状态行两句(接口地址看不懂 / 不会把密钥发往)完整;chips 折行不切;服务商列表三列都在窗口里、名称与模型两列带省略号;深色、浅色各截一张图', async () => {
      const set = await prepare(ctx);
      if (!set[0]) return set;
      const r = await lookWidth(ctx, 560);
      const dark = await shoot(ctx, 'keysetup-settings-name-note-560.png');
      await showTab(ctx, 'appearance');
      const toLight = await pickTheme('浅色', 'Light');
      const light: Pair = toLight === true ? await waitFor('light theme', themeIs('light'), 5_000) : [false, 'no theme button for 浅色 / Light'];
      await showTab(ctx, 'providers');
      const lightShot = light[0] ? await shoot(ctx, 'keysetup-settings-name-note-560-light.png') : { file: '未截', clean: [false, 'skipped'] as Pair };
      const back = light[0] ? await restoreTheme() : [false, 'skipped'] as Pair;
      return [r.problems.length === 0 && light[0] && back[0] && shotsOk([dark, lightShot]), `${summary(r)};没做到的:${r.problems.join(';') || '无'};浅色:${light[1]};还原:${back[1]};证据图:${shotsText([dark, lightShot])}`];
    });

    await step('设置(窄窗 480):窗口 480×640 → 面板 448 宽;同上各条(名称行下的提示与状态行按盒子宽度折行)', async () => {
      const r = await lookWidth(ctx, 480);
      const dark = await shoot(ctx, 'keysetup-settings-name-note-480.png');
      return [r.problems.length === 0 && shotsOk([dark]), `${summary(r)};没做到的:${r.problems.join(';') || '无'};证据图:${shotsText([dark])}`];
    });

    await step('设置(窄窗 360):窗口 360×640 → 面板 328 宽;同上各条 —— 以前这里面板还是 600 宽、右半边被窗口切掉(KEY4 简报 7.3)', async () => {
      const r = await lookWidth(ctx, 360);
      const top = await shoot(ctx, 'keysetup-settings-narrow-360-top.png', true);
      const dark = await shoot(ctx, 'keysetup-settings-name-note-narrow.png');
      return [r.problems.length === 0 && shotsOk([top, dark]), `${summary(r)};没做到的:${r.problems.join(';') || '无'};证据图:${shotsText([top, dark])}`];
    });

    await step('设置(更窄与断点):窗口 320×640 → 面板 288 宽,「保存」换到下面、右对齐,名称框仍不窄于 120,模型服务页没有横向滚动;量出断点 ——「保存」与「高级」同一行放得下的最小窗口宽(= 两侧 16×2 + 主体 14×2 + 竖向滚动条 7 + 表单 12×2 + 列间距 12 + 保存钮宽 + 高级区最窄 200),逐个宽度验规则;通用 / 外观 / 内核 / 审批四页「标签与控件同一行放得下」的最小窗口宽(从宽往窄一格格收),中文、英文各量一遍;英文下 480 / 360 宽六个页签:面板宽、无横向滚动、控件都在窗口里;数字记在明细里', async () => {
      /** 规则本身:同一行 ⟺ 表单内容宽放得下「高级区最窄 + 列间距 + 保存钮」;同一行时名称框不窄于 120;换到下面时右对齐。两头都在窗口里。 */
      const saveRuleHolds = (v: FormView): boolean => {
        const need = ADVANCED_MIN + FOOT_GAP + v.save[2];
        if (!v.saveInside) return false;
        if (v.arrangement === 'row') return v.footWidth >= need - 0.5 && v.nameInput[2] >= NAME_MIN - 0.5;
        return v.arrangement === 'under' && v.footWidth < need + 0.5 && Math.abs(v.saveRightGap) <= 1;
      };
      const saveRule = async (): Promise<{ ok: boolean; text: string }> => {
        const v = await formView(ctx);
        return { ok: v.ok && saveRuleHolds(v), text: v.ok ? `窗口 ${v.vw}:表单内容宽 ${v.footWidth}、「保存」${v.arrangement}、名称框宽 ${v.nameInput[2]}` : v.why };
      };
      const saveOnRow = async (): Promise<boolean> => (await formView(ctx)).arrangement === 'row';
      const someWrapped = async (): Promise<string> => ((await ctx.js(PAGE)) as PageView).rows.filter((x) => x.wrapped).map((x) => x.label).join('、');
      const noneWrapped = async (): Promise<boolean> => (await someWrapped()) === '';
      await showTab(ctx, 'providers');
      // 接口地址不在这里先填:切页签会让表单卸载、清掉防抖探测的定时器,状态行就停在空了。交给 lookWidth(与前三步同一时序)
      const narrow = await lookWidth(ctx, 320, true);
      const under = narrow.form !== null && narrow.form.ok && narrow.form.arrangement === 'under';
      const others = narrow.tabs.filter(({ tab }) => tab !== 'providers').map(({ tab, view }) => `${TAB_ZH[tab]} ${view.ok ? `${view.bodyClientWidth}/${view.bodyScrollWidth}` : view.why}`).join(' · ');
      // 断点在整数边界上,窗口实际宽度带小数(显示缩放):同一个宽度两次量的排法可能不同,所以逐个宽度验规则,不拿排法判;断点数字只记
      let saveBreak = -1;
      const saveChecks: Array<{ ok: boolean; text: string }> = [];
      if (under && narrow.form !== null && narrow.form.ok) {
        saveBreak = await smallestWidth(ctx, 320, 360, saveOnRow);
        for (const w of [320, saveBreak - 1, saveBreak, saveBreak + 1, 360]) {
          await narrowTo(ctx, w);
          saveChecks.push(await saveRule());
        }
      }
      const saveBreakOk = saveChecks.length === 5 && saveChecks.every((c) => c.ok);
      const saveBreakNote = saveBreak > 0 && narrow.form !== null && narrow.form.ok
        ? `${saveBreak}(算式 ${2 * MARGIN} + 28 + 7(竖向滚动条) + 24 + ${FOOT_GAP} + ${narrow.form.save[2]}(保存钮) + ${ADVANCED_MIN}(高级区最窄) = ${2 * MARGIN + 28 + 7 + 24 + FOOT_GAP + narrow.form.save[2] + ADVANCED_MIN});
          逐个宽度验规则:${saveChecks.map((c) => `${c.text}=${c.ok ? '成立' : '不成立'}`).join(';')}`
        : '没量到';
      const rowBreaks: string[] = [];
      const enProblems: string[] = [];
      for (const locale of ['zh', 'en'] as const) {
        if (locale === 'en') {
          await showTab(ctx, 'general');
          await pickLocale('English');
          await waitFor('english shown', newSessionIs('New session'), 5_000);
          // 英文文案更长:480 / 360 两个宽度把六个页签再量一遍(面板宽、横向滚动、控件在不在窗口里)
          for (const w of [480, 360]) {
            await narrowTo(ctx, w);
            for (const tab of TABS) {
              await showTab(ctx, tab);
              enProblems.push(...pageProblems(tab, (await ctx.js(PAGE)) as PageView).map((p) => `${w} 宽:${p}`));
            }
          }
        }
        for (const tab of ['general', 'appearance', 'kernel', 'approval'] as const) {
          await showTab(ctx, tab);
          await narrowTo(ctx, 200);
          if (await noneWrapped()) { rowBreaks.push(`${locale === 'zh' ? '' : '英'}${TAB_ZH[tab]}页 ≤ 200(窄到 200 都不换行)`); continue; }
          const t = await lastWidthOnOneLine(ctx, 200, 560, async () => (await someWrapped()) !== '');
          rowBreaks.push(`${locale === 'zh' ? '' : '英'}${TAB_ZH[tab]}页 ${t}(更窄 1px 换行的是「${await someWrapped()}」)`);
        }
      }
      if ((await js(`localStorage.getItem('hmh.locale')`)) !== locale0) {
        await showTab(ctx, 'general');
        if (locale0 === 'en') await pickLocale('English');
        else if (locale0 === 'zh') await pickLocale('中文');
        else await js(`localStorage.removeItem('hmh.locale')`);
        if (locale0 === null || locale0 === 'zh') await waitFor('chinese back', newSessionIs('新建会话'), 5_000);
      }
      const probes = counts === undefined ? 'n/a' : String(counts.probes.length - probes0);
      // 320 宽不是要求支持的宽度:只断言模型服务这一页与窗口调到位;其余五页的控件在不在窗口里只记不断言(上面 others 一行)
      const must = narrow.problems.filter((p) => !/^(通用|外观|内核|审批|关于)页/.test(p));
      return [under && must.length === 0 && saveBreakOk && enProblems.length === 0,
        `320 宽:${summary(narrow)};「保存」换到下面、右对齐=${under};其余五页主体 client/scroll(只记不断言):${others};
        断点(「保存」与「高级」同一行放得下的最小窗口宽):${saveBreakNote}(两头验过=${saveBreakOk});
        标签与控件同一行放得下的最小窗口宽(从宽往窄收,第一次换行的宽度 + 1):${rowBreaks.join(';')};英文下 480 / 360 宽六个页签:${enProblems.length === 0 ? '面板宽、无横向滚动、控件都在窗口里' : enProblems.join(';')};
        全程探测请求 ${probes} 次(应为 0);没做到的(模型服务页与窗口):${must.join(';') || '无'};其余五页在 320 宽下(只记不断言):${narrow.problems.filter((p) => /^(通用|外观|内核|审批|关于)页/.test(p)).join(';') || '无'}`];
    });
  } finally {
    // 还原(上面成没成都跑):窗口大小与最小尺寸、主题与语言偏好、服务商列表、关掉设置
    ctx.win.setMinimumSize(mw0 ?? 320, mh0 ?? 360);
    ctx.win.setSize(w0 ?? 1440, h0 ?? 900);
    try {
      if (await js(`!!document.querySelector('${SETTINGS}')`)) await restoreTheme();
      if (ctx.fakeRequest !== undefined) await ctx.fakeRequest('POST', '/api/fake/reset', { providers: 'default' });
      await esc(ctx);
      await waitFor('settings closed after the section', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
      await waitFor('window size restored', `return {ok: window.innerWidth===${vw0 ?? 1440}, detail: 'innerWidth='+window.innerWidth};`, 5_000);
    } catch { /* 还原失败不影响已经记下的结论 */ }
  }
}
