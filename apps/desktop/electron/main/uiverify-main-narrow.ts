/**
 * UIVERIFY · 棒 NARROW2 步(主界面在窄窗下的布局:窗口拖窄,每一块都排得下、盖得满)。
 *
 * 由 uiverify.ts 在 fake 模式下调用:完整验收的 NARROW1 步之后。迭代时 HMH_DESKTOP_UIVERIFY_SECTION=main-narrow 只跑这一段。
 * 四步,窗口高都是 640,中文、英文各量一遍:① 没有会话(空状态)—— 560 / 700 / 820 / 1100,另记对照 1280(右栏检查器)与参考 360 / 480;
 * ② 打开会话 —— 同样四个宽度,量「运行中」(状态胶囊 + 停止钮;生产里把窗口拖到最小就碰得到)与跑完之后(消息流 + 输入卡);
 * ③ 560 宽:浅色图、浮层、抽屉侧栏(560 / 700 / 820)、最吃紧的一组状态(只记);④ 对照 1280 与参考 360 / 480 的会话态(360 / 480 只记不断言)。
 * 量到的数字(过了不过都写进步骤明细,简报的量测表照抄这里):工具栏从左到右每个元素的盒子、有没有伸出窗口 / 伸进窗口控制区、
 * 有没有两两重叠;底部检查器抽屉(窗口宽 ≤ 1100)占没占满窗口宽;窗口里有没有没被主界面盖到的取样点(elementsFromPoint);
 * 默认材质档下抽屉里的像素是否都不透明;消息流 / 输入卡 / 空状态完不完整;抽屉侧栏;560 宽下各浮层在不在窗口里。
 * 证据图另存到 HMH_DESKTOP_UIVERIFY_EVIDENCE 指定的目录(没指定就不另存):main-<宽度>-{empty,session}-dark.png、main-560-session-light.png。
 */
import { dismissGuide, dismissWizard, evidenceShot, reloadPage } from './uiverify-wfb1-util.ts';
import { esc, globalKey, type Pair, type StepContext } from './uiverify-util.ts';

type Box = [number, number, number, number];
type Locale = 'zh' | 'en';

/** 要求支持的四个宽度(监督者说明 1.1 / 1.3);高都是 640。 */
const WIDTHS = [560, 700, 820, 1100] as const;
/** 只记不断言的两档;右侧检查器的对照宽度。 */
const REF_WIDTHS = [360, 480] as const;
const CONTROL = 1280;
const HEIGHT = 640;
/** NARROW3:生产环境的最小高(窗口 560×600)。 */
const SHORT = 600;
/** 工具栏右侧留给原生窗口控制的宽度(.titlebar 的 padding-right)。 */
const CONTROLS = 150;
/** 右栏检查器换到底部 / 侧栏换成抽屉的断点(app.css)。 */
const DOCK_BREAK = 1100;
const SIDEBAR_BREAK = 820;

/** 起一个任务用的文字(用户气泡里显示;会话标题仍是「新会话」)。 */
const TASK: Record<Locale, string> = {
  zh: '把主界面在窄窗下的布局量一遍:560 / 700 / 820 / 1100 四个宽度,中英文各一遍,再修好放不下的地方',
  en: 'Measure the main layout at 560 / 700 / 820 / 1100 in both languages, then fix what does not fit',
};
const ANSWER: Record<Locale, string> = {
  zh: ['改动已完成,小结如下:', '', '- 新增 `parseBlocks` 解析器', '- 代码块带拷贝按钮'].join('\n'),
  en: ['Done. Summary of the change:', '', '- Added the `parseBlocks` parser', '- Code blocks get a copy button'].join('\n'),
};
/** i18n 的 topbar.noProvider 原文:真实内核下没有配置模型服务时工具栏标题旁的提示胶囊(假数据模式下不出现,量时临时注入)。 */
const NO_PROVIDER: Record<Locale, string> = { zh: '未配置模型 Provider — 点此添加', en: 'No model provider configured — click to add' };
/** 假内核的模型名都很短(fake-m / fake-m-vision):量「模型名最宽 120」时把这个长名字临时写进 DOM(量完还原)。 */
const LONG_MODEL = 'claude-sonnet-4-5-20250929-thinking-preview-vision';
const UPDATE_SILENT = { checking: false, currentVersion: '0.2.9', latest: null, notes: '', downloaded: false, error: '', channel: '', progress: null };
const UPDATE_DOWNLOADING = { ...UPDATE_SILENT, latest: 'v0.3.0', channel: 'atomgit(国内)', progress: { received: 47_000_000, total: 112_147_199, speedBps: 2_100_000 } };

/** overflow / display = 计算样式的 overflow-x 与 display:文字被裁时,盒子得真的把它裁住,容器还得是块容器省略号才画得出来。 */
interface Item { name: string; box: Box; inside: boolean; clear: boolean; top: boolean; cut: boolean; ellipsis: boolean; invisible: boolean; text: string; natural: number; overflow: string; display: string }
interface Part { box: Box; inside: boolean }
interface View {
  ok: boolean; why: string; vw: number; vh: number; theme: string; docScrollWidth: number; docFar: string;
  toolbar: Box; items: Item[]; overlaps: Array<{ a: string; b: string; w: number }>;
  modelName: { box: Box; cut: boolean; natural: number } | null;
  /** 标题组(标题 + ▾ + 徽标)自己的盒子;整个不显示时为 null。 */
  titleGroup: Box | null;
  /** 中栏(消息流 + 输入卡)的盒子:底部抽屉那一档,它的下沿应正好是抽屉的上沿。 */
  workspace: Box | null;
  dock: { box: Box; tabs: Box; bodyCW: number; bodySW: number; cells: Box[] } | null;
  bare: Array<[number, number]>; bareExtent: Box | null; bareAll: Array<[number, number]>; bareAllExtent: Box | null;
  stream: { box: Box; cw: number; sw: number; turns: number } | null;
  empty: { box: Box; icon: Part | null; title: Part | null; text: Part | null; btn: Part | null } | null;
  composer: { box: Box; card: Part | null; add: Part | null; send: Part | null; hint: Part | null; hscroll: boolean } | null;
  sidebar: { mode: string; box: Box | null; scrim: Box | null; workspaceLeft: number; limit: number; filter: Box | null; filterIn: boolean | null };
  /** NARROW3:工具栏自己报的状态 —— 已连接 / 未连接;更新胶囊、检查器钮有没有并进 ⋯ 菜单;⋯ 钮上的圆点。 */
  host: 'on' | 'off' | ''; lang: string; moreName: string;
  mergedUpdate: boolean; mergedInspector: boolean; moreDot: { box: Box; color: string; radius: string; refColor: string; refRadius: string; shown: boolean } | null;
}
/** 工具栏窄窗规则(app.css「窄窗:工具栏按优先级让位」)的断点,都是窗口宽(px);与样式里的数字一一对应。 */
const PILL_DOT = 800;
const TITLE_OFF = 710;
const MODEL_ICON = 710;
const MODEL_CAP = 900;
const RUNNING = 900;
/** 最挤的一组状态采样的宽度:900 是运行中标题区还显示的最紧的一档,往上每 30 一档。 */
const CROWDED_WIDTHS = [900, 930, 960, 990] as const;
/** 标题显示出来时至少这么宽;模型弹出按钮只留图标时这么宽(图标 16 + 间距 4 + 箭头 12 + 左右内边距 16);徽标只留圆点时这么宽。 */
const TITLE_MIN = 24;
const MODEL_ICON_W = 48;
const PILL_DOT_W = 22;
interface Alpha { material: string; sampled: number; translucent: number; from: number; to: number; corner: string; inside: string }
interface Overlay { name: string; box: Box; marginL: number; marginR: number; inside: boolean; closed: boolean }
interface Drawer { ok: boolean; why: string; sidebar: Box | null; scrim: Box | null; vw: number; same: boolean; diff: string; closed: Pair }

/** 当前窗口宽度下主界面各块的盒子。没被盖到的取样点 = elementsFromPoint 最上层是 html / body / #root / .app-root / .app-shell(它们都不画底色)。 */
const LAYOUT = `(function(){
  var vw=window.innerWidth, vh=window.innerHeight, tb=document.querySelector('.titlebar'); if(!tb) return {ok:false, why:'没有工具栏'};
  function box(r){ return [r.left, r.top, r.width, r.height].map(function(n){ return Math.round(n*10)/10; }); }
  function inWin(r){ return r.width>0 && r.height>0 && r.left>=-0.5 && r.right<=vw+0.5 && r.top>=-0.5 && r.bottom<=vh+0.5; }
  function tag(e){ var c=e && e.className, s=(c && c.baseVal!==undefined) ? c.baseVal : String(c||''); return e ? e.tagName.toLowerCase()+'.'+s.split(' ')[0] : 'none'; }
  function hitTop(el){ var r=el.getBoundingClientRect(), es=document.elementsFromPoint(r.left+r.width/2, r.top+r.height/2); return es.length>0 && (es[0]===el || el.contains(es[0])); }
  function part(e){ if(!e) return null; var r=e.getBoundingClientRect(); return { box:box(r), inside:inWin(r) }; }
  function nameOf(el){
    var t=el.getAttribute('data-testid')||'';
    if(t==='model-picker') return 'model'; if(t==='inspector-toggle') return 'inspector'; if(t==='settings-btn') return 'settings'; if(t==='more-menu-btn') return 'more';
    if(t==='update-banner') return 'update'; if(t==='run-chip') return 'run';
    if(el.classList.contains('new-session-group')) return 'new'; if(el.classList.contains('toolbar-title')) return 'title'; if(el.classList.contains('doc-menu-btn')) return 'doc';
    if(el.classList.contains('guide-pill')) return 'pill'; if(el.classList.contains('host-dot')) return 'dot'; if(el.classList.contains('host-label')) return 'host-label';
    if(el.classList.contains('stop-btn')) return 'stop'; if(el.classList.contains('approval-badge')) return 'auto'; if(el.classList.contains('icon-btn')) return 'toggle';
    return '';
  }
  var pills=0;
  var items=[].slice.call(document.querySelectorAll('.titlebar > .icon-btn, .titlebar .new-session-group, .toolbar-title-group > *, .toolbar-status > *, .toolbar-trailing > *')).map(function(e){ return { el:e, n:nameOf(e) }; }).filter(function(x){ return x.n!=='' && x.el.getBoundingClientRect().width>0; }).map(function(x){
    if(x.n==='pill'){ pills+=1; x.n='pill'+pills; }
    // 被截 = 内容比盒子宽(scrollWidth),或者 —— 只对里面只有文字的元素(标题、徽标、状态胶囊)—— 文字的实际边界(Range,不看 overflow 裁不裁)
    // 伸出了内边距以内的地方。带图标 / 子元素的按钮不看后一条:它们的省略号发生在里面的模型名上,那里另量。
    var el=x.el, r=el.getBoundingClientRect(), cs=getComputedStyle(el), textOnly=el.children.length===0, rg=document.createRange();
    if(textOnly) rg.selectNodeContents(el); var rr=rg.getBoundingClientRect(), natural=Math.max(el.scrollWidth, textOnly ? rr.width : 0);
    return { name:x.n, box:box(r), inside:inWin(r), clear: r.right<=vw-${CONTROLS}+0.5, top: r.width>0.5 ? hitTop(el) : true, cut: natural>el.clientWidth+1 || (textOnly && rr.width>0 && (rr.right>r.right-parseFloat(cs.paddingRight)+1 || rr.left<r.left+parseFloat(cs.paddingLeft)-1)), ellipsis: cs.textOverflow==='ellipsis', invisible: cs.color.indexOf(', 0)')>=0, text:(el.textContent||'').trim().slice(0,26), natural: natural, overflow: cs.overflowX, display: cs.display };
  });
  var overlaps=[];
  for(var i=0;i<items.length;i+=1){ for(var j=i+1;j<items.length;j+=1){ var a=items[i].box, b=items[j].box, w=Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]), h=Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]); if(w>0.5 && h>0.5) overlaps.push({ a:items[i].name, b:items[j].name, w:Math.round(w*10)/10 }); } }
  var mn=document.querySelector('.model-name'), modelName= mn ? { box:box(mn.getBoundingClientRect()), cut: mn.scrollWidth>mn.clientWidth+1, natural: mn.scrollWidth } : null;
  var tg=document.querySelector('.toolbar-title-group'), titleGroup= tg && getComputedStyle(tg).display!=='none' ? box(tg.getBoundingClientRect()) : null;
  var wk=document.querySelector('.workspace'), workspace= wk ? box(wk.getBoundingClientRect()) : null;
  var all=document.body.querySelectorAll('*'), far=null, farRight=-1e9;
  for(var k=0;k<all.length;k+=1){ var e=all[k]; if(e.closest('.menu, .popover, .cmdk-overlay, .sheet-overlay, .overlay-backdrop, .tooltip, .runtime-guide, .wizard-overlay')) continue; var er=e.getBoundingClientRect(); if(er.width>0 && er.right>farRight){ farRight=er.right; far=e; } }
  function bareAt(x,y){ var e=document.elementsFromPoint(x,y)[0]; return !e || e===document.documentElement || e===document.body || e.id==='root' || e.classList.contains('app-root') || e.classList.contains('app-shell'); }
  function extent(p){ if(p.length===0) return null; var xs=p.map(function(q){ return q[0]; }), ys=p.map(function(q){ return q[1]; }); return [Math.min.apply(null,xs), Math.min.apply(null,ys), Math.max.apply(null,xs), Math.max.apply(null,ys)]; }
  var dk=document.querySelector('.dock'), dock=null, bare=[];
  if(dk){
    var dr=dk.getBoundingClientRect(), db=dk.querySelector('.dock-body');
    dock={ box:box(dr), tabs:box(dk.querySelector('.dock-tabs').getBoundingClientRect()), bodyCW:db.clientWidth, bodySW:db.scrollWidth, cells:[].slice.call(dk.querySelectorAll('.dock-cell')).slice(0,3).map(function(c){ return box(c.getBoundingClientRect()); }) };
    for(var x=3;x<vw-2;x+=16){ for(var y=Math.round(dr.top+4); y<vh-1; y+=14){ if(bareAt(x,y)) bare.push([x,y]); } }
  }
  var bareAll=[];
  for(var x2=4;x2<vw-2;x2+=24){ for(var y2=60;y2<vh-1;y2+=24){ if(bareAt(x2,y2)) bareAll.push([x2,y2]); } }
  var st=document.querySelector('.stream'), stream=null;
  if(st){ var sr=st.getBoundingClientRect(); stream={ box:box(sr), cw:st.clientWidth, sw:st.scrollWidth, turns:st.querySelectorAll('.turn').length }; }
  var emp=document.querySelector('.stream-empty'), empty=null;
  if(emp){ empty={ box:box(emp.getBoundingClientRect()), icon:part(emp.querySelector('.stream-empty-icon')), title:part(emp.querySelector('.stream-empty-title')), text:part(emp.querySelector('.stream-empty-text')), btn:part(emp.querySelector('.btn.primary')) }; }
  var cp=document.querySelector('[data-testid="composer"]'), composer=null;
  if(cp){ composer={ box:box(cp.getBoundingClientRect()), card:part(cp.querySelector('.composer-card')), add:part(cp.querySelector('[data-testid="composer-add"]')), send:part(cp.querySelector('[data-testid="composer-send"]')), hint:part(cp.querySelector('.composer-hint, .composer-alert')), hscroll: cp.scrollWidth>cp.clientWidth+1 }; }
  // 侧栏:列模式下可见的右缘 = 它自己与中栏左缘里靠左的那个(伸出自己那一列的部分被中栏盖住);抽屉模式下 = 窗口右缘
  var sb=document.querySelector('.sidebar'), ws=document.querySelector('.workspace'), wsL= ws ? ws.getBoundingClientRect().left : vw, scrim=document.querySelector('.sidebar-scrim');
  var sidebar={ mode:'none', box:null, scrim:null, workspaceLeft:wsL, limit:vw, filter:null, filterIn:null };
  if(sb){ var sc=getComputedStyle(sb), sbr=sb.getBoundingClientRect(); if(sc.display!=='none'){ sidebar.box=box(sbr); sidebar.mode= sc.position==='fixed' ? (sbr.left>=-0.5 ? 'drawer-open' : 'drawer-closed') : 'column'; sidebar.limit= sc.position==='fixed' ? vw : Math.min(sbr.right, wsL); var f=sb.querySelector('.sidebar-head .pop-up'); if(f){ var fr=f.getBoundingClientRect(); sidebar.filter=box(fr); sidebar.filterIn= fr.width>0 && fr.right<=sidebar.limit+0.5 && fr.left>=sbr.left-0.5; } } if(scrim) sidebar.scrim=box(scrim.getBoundingClientRect()); }
  return { ok:true, why:'', vw:vw, vh:vh, theme:document.documentElement.dataset.theme||'', docScrollWidth:document.documentElement.scrollWidth, docFar: far ? tag(far)+'@'+Math.round(farRight*10)/10 : '',
    toolbar:box(tb.getBoundingClientRect()), items:items, overlaps:overlaps, modelName:modelName, titleGroup:titleGroup, workspace:workspace, dock:dock, bare:bare, bareExtent:extent(bare), bareAll:bareAll, bareAllExtent:extent(bareAll), stream:stream, empty:empty, composer:composer, sidebar:sidebar,
    host:tb.getAttribute('data-host')||'', mergedUpdate:tb.getAttribute('data-merged-update')==='true', mergedInspector:tb.getAttribute('data-merged-inspector')==='true',
    lang:document.documentElement.lang||'', moreName:(function(){ var b=document.querySelector('[data-testid="more-menu-btn"]'); return b ? (b.getAttribute('aria-label')||'') : ''; })(),
    moreDot:(function(){ var d=document.querySelector('[data-testid="more-dot"]'); if(!d) return null; var dr=d.getBoundingClientRect(), ns=document.querySelector('.new-session-group'); return { box:box(dr), color:getComputedStyle(d).backgroundColor, radius:getComputedStyle(d).borderRadius, refColor: ns ? getComputedStyle(ns).backgroundColor : '', refRadius: getComputedStyle(document.documentElement).getPropertyValue('--hmh-radius-full').trim(), shown: dr.width>0 }; })() };
})()`;

/** 没有会话:空状态里带「新建会话」按钮,输入框不可用。 */
/* POL1 15:没有会话时输入框不再禁用(空状态下直接打字就能开始);「+」附件钮照旧禁用 */
const NO_SESSION = `var b=document.querySelector('.stream-empty .btn.primary'), ta=document.querySelector('.composer textarea'), add=document.querySelector('[data-testid="composer-add"]'); return {ok: !!b && !!ta && ta.disabled===false && !!add && add.disabled===true, detail: 'button='+(b ? b.textContent.trim() : 'none')+' composer='+(ta ? String(ta.disabled) : 'none')+' attachDisabled='+(add ? String(add.disabled) : 'none')};`;
/** 等页面重排并出一帧(窗口被盖住时 rAF 不触发,带超时兜底)。 */
const SETTLE = `new Promise(function(r){ setTimeout(r, 60); requestAnimationFrame(function(){ setTimeout(r, 0); }); })`;
const click = (ctx: StepContext, sel: string): Promise<unknown> => ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(sel)}); if(el) el.click(); return !!el; })()`);

/**
 * 轮询直到页面里的断言成立:与 uiverify.ts 的 waitFor 同一约定({ok, detail} / 超时返回最后的 detail),只是轮询间隔 40ms
 * (那里是 250ms)。本节要量的宽度 × 语言 × 状态多,每一次「等它出现」按 250ms 算会把完整一轮拖长半分钟。
 */
async function wait(ctx: StepContext, label: string, predicateCode: string, timeoutMs: number): Promise<Pair> {
  const started = Date.now();
  for (;;) {
    const raw = (await ctx.js(`(function(){ try { return JSON.stringify((function(){ ${predicateCode} })()); } catch(e){ return JSON.stringify({ok:false, detail:String(e).slice(0,120)}); } })()`)) as string;
    let parsed: { ok?: boolean; detail?: string };
    try { parsed = JSON.parse(raw) as { ok?: boolean; detail?: string }; } catch { parsed = { ok: false, detail: String(raw).slice(0, 120) }; }
    if (parsed.ok === true) return [true, String(parsed.detail ?? '')];
    if (Date.now() - started > timeoutMs) return [false, `${label}: ${String(parsed.detail ?? 'timeout')}`];
    await ctx.sleep(40);
  }
}

const right = (b: Box): number => Math.round((b[0] + b[2]) * 10) / 10;
const fmtBox = (b: Box): string => `${b[0]}–${right(b)}(宽 ${b[2]})`;
const span = (e: Box | null): string => (e === null ? '无' : `x ${e[0]}–${e[2]}、y ${e[1]}–${e[3]}`);
const ySpan = (b: Box | null): string => (b === null ? '无' : `y ${b[1]}–${Math.round((b[1] + b[3]) * 10) / 10}`);
const titleWidth = (v: View): string => {
  const t = v.items.find((it) => it.name === 'title');
  return t === undefined ? '收起' : `${t.box[2]} 宽${t.cut ? (t.ellipsis ? '省略号' : '截断') : ''}`;
};

/** 把窗口调到 w×h(默认高 640):先放宽最小尺寸(完整一轮里前面的步骤把它定成 560×600;UIVERIFY 下本来允许到 320)。容差 0.5px(NARROW1 简报 7.9 第 4 条)。
 *  跨过 820 断点时侧栏从一列变成滑出的抽屉(320ms 过渡),等它滑完再量。 */
async function narrowTo(ctx: StepContext, w: number, h: number = HEIGHT): Promise<Pair> {
  try { ctx.win.setMinimumSize(200, 360); ctx.win.setSize(w, h); } catch { /* 调不动就由下面的等待如实报红 */ }
  const size = await wait(ctx, `window ${w} wide`, `return {ok: Math.abs(window.innerWidth-${w})<=0.5 && Math.abs(window.innerHeight-${h})<=0.5, detail: 'innerWidth='+window.innerWidth+' innerHeight='+window.innerHeight};`, 5_000);
  if (!size[0]) return size;
  return wait(ctx, 'sidebar settled', `var s=document.querySelector('.sidebar'); if(!s) return {ok:true, detail:'no sidebar'}; var cs=getComputedStyle(s), r=s.getBoundingClientRect(); var moving= cs.position==='fixed' && r.right>0.5 && r.left<-0.5; return {ok: !moving, detail: 'position='+cs.position+' left='+r.left+' right='+r.right};`, 2_000);
}
async function look(ctx: StepContext): Promise<View> {
  await ctx.js(SETTLE);
  // 菜单关上时焦点回到触发钮、带出提示气泡:量之前先收掉(它是浮层,不在主界面里)
  await ctx.js(`(function(){ var a=document.activeElement; if(a instanceof HTMLElement && a!==document.body) a.blur(); return true; })()`);
  return (await ctx.js(LAYOUT)) as View;
}

/** 默认材质档(亚克力)下检查器抽屉主体里的像素是不是都不透明:没被主界面盖到的地方透出桌面,capturePage 在那里拿到透明像素
 *  (改前实测 alpha = 0)。底部抽屉那一档量整条窗口宽,右栏那一档只量检查器自己那 360。不透明档下整窗都不透明,这个检查没有意义 —— 跳过并如实记下。 */
async function dockAlpha(ctx: StepContext): Promise<Alpha> {
  const none: Alpha = { material: '', sampled: 0, translucent: 0, from: -1, to: -1, corner: '', inside: '' };
  none.material = (await ctx.js(`document.documentElement.dataset.material`)) as string;
  if (none.material !== 'acrylic') return none;
  const g = (await ctx.js(`(function(){ var d=document.querySelector('.dock'); if(!d) return null; var r=d.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, vw:window.innerWidth, vh:window.innerHeight }; })()`)) as { left: number; right: number; top: number; vw: number; vh: number } | null;
  if (g === null) return { ...none, material: 'acrylic(量像素时检查器不在)' };
  const img = await ctx.win.webContents.capturePage();
  const size = img.getSize();
  const buf = img.toBitmap();
  const k = size.width / g.vw;
  const px = (x: number, y: number): string => { const i = (Math.round(y * k) * size.width + Math.round(x * k)) * 4; return `${buf[i + 2]},${buf[i + 1]},${buf[i]}/A${buf[i + 3]}`; };
  const a: Alpha = { ...none, corner: px(g.vw - 6, g.vh - 6), inside: px(g.left + 40, g.vh - 6) };
  const xEnd = g.vw <= DOCK_BREAK ? g.vw - 2 : g.right - 2;
  for (let x = Math.max(2, Math.round(g.left + 2)); x < xEnd; x += 6) {
    for (let y = Math.round(g.top + 44); y < g.vh - 2; y += 12) {
      a.sampled += 1;
      const i = (Math.round(y * k) * size.width + Math.round(x * k)) * 4;
      if (buf[i + 3] !== 255) { a.translucent += 1; if (a.from < 0) a.from = x; a.to = x; }
    }
  }
  return a;
}

/** 新建会话(Ctrl+N)并发起一个任务:工具栏进入「运行中」(状态胶囊 + 停止钮)。 */
async function startSession(ctx: StepContext, locale: Locale): Promise<{ ok: boolean; why: string; sid: string; runId: string }> {
  const none = { ok: false, why: '', sid: '', runId: '' };
  await globalKey(ctx, { key: 'n', ctrlKey: true });
  const ready = await wait(ctx, 'fresh session', `var t=document.querySelector('.composer textarea'), id=(document.querySelector('.session-row.active')||{dataset:{}}).dataset.sessionId||''; return {ok: !!t && t.disabled===false && id!=='', detail: id !== '' ? id : 'no active session'};`, 6_000);
  if (!ready[0]) return { ...none, why: ready[1] };
  const runId = `narrow2-${Date.now()}`;
  const task = TASK[locale];
  if ((await ctx.fakeEmit?.(ready[1], runId, 'run.started', { task, mode: 'auto' })) !== true) return { ...none, why: 'fakeEmit 不可用' };
  const busy = await wait(ctx, 'run in progress', `var t=[].slice.call(document.querySelectorAll('.turn.user')).filter(function(x){ return x.textContent.indexOf(${JSON.stringify(task.slice(0, 10))})>=0; }), c=document.querySelector('[data-testid="run-chip"]'); return {ok: t.length===1 && !!c, detail: 'turns='+t.length+' chip='+(c ? c.textContent : 'none')};`, 5_000);
  return { ok: busy[0], why: busy[1], sid: ready[1], runId };
}
async function finishRun(ctx: StepContext, sid: string, runId: string, locale: Locale): Promise<Pair> {
  await ctx.fakeEmit?.(sid, runId, 'tool.started', { name: 'read_file', argsPreview: JSON.stringify({ path: 'README.md' }) });
  await ctx.fakeEmit?.(sid, runId, 'tool.completed', { name: 'read_file', isError: false, outputPreview: '# demo workspace' });
  await ctx.fakeEmit?.(sid, runId, 'run.completed', { text: ANSWER[locale], turns: 1, toolUses: 1 });
  return wait(ctx, 'run finished, stream seeded', `var a=[].slice.call(document.querySelectorAll('.turn.assistant')).filter(function(x){ return x.textContent.indexOf('parseBlocks')>=0; }); return {ok: a.length>=1 && !document.querySelector('[data-testid="run-chip"]'), detail: 'assistant='+a.length};`, 8_000);
}

/** 截证据图:先把可能带出的提示气泡收掉(失焦 + 指针挪到没有提示的地方),截完再核一次,带着气泡就重来。
 *  指针落点:抽屉那一档(≤ 820)侧栏不在页面上,(120, 66) 是消息流的空白;列那一档那里是搜索框,停 600ms 会带出气泡,改停消息流左上。 */
async function shoot(ctx: StepContext, file: string): Promise<string> {
  if (process.env.HMH_DESKTOP_UIVERIFY_EVIDENCE === undefined) return '未指定目录';
  const vw = (await ctx.js(`window.innerWidth`)) as number;
  const [x, y] = vw <= SIDEBAR_BREAK ? [120, 66] : [300, 100];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await ctx.js(SETTLE);
    await ctx.js(`(function(){ var a=document.activeElement; if(a instanceof HTMLElement && a!==document.body) a.blur(); return true; })()`);
    try { ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x, y }); } catch { /* 截图前的收拾,尽力而为 */ }
    await ctx.sleep(200);
    const saved = await evidenceShot(ctx, file);
    await ctx.sleep(650);
    const clean = (await ctx.js(`(function(){ var t=document.querySelector('.tooltip'); return !t || getComputedStyle(t).visibility==='hidden'; })()`)) as boolean;
    if (clean) return saved;
  }
  return `${file}(三次都带着提示气泡)`;
}

/** 560 宽下的浮层:命令面板 / 快捷键 / ⋯ 菜单 / 文档菜单 / 工作区菜单 / 模型菜单 / 提示条 —— 在不在窗口里、离左右窗口边多远(入场动画结束后量)。 */
async function overlayProbe(ctx: StepContext, withToast: boolean): Promise<Overlay[]> {
  const out: Overlay[] = [];
  const OVERLAY = (name: string, sel: string): string => `(function(){ var e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; var r=e.getBoundingClientRect(), vw=window.innerWidth; return { name:${JSON.stringify(name)}, box:[r.left, r.top, r.width, r.height].map(function(n){ return Math.round(n*10)/10; }), marginL: Math.round(r.left*10)/10, marginR: Math.round((vw-r.right)*10)/10, inside: r.left>=-0.5 && r.right<=vw+0.5, closed:false }; })()`;
  const closeWith = async (sel: string): Promise<boolean> => {
    await esc(ctx);
    return (await wait(ctx, 'overlay closed', `return {ok: !document.querySelector(${JSON.stringify(sel)}), detail:'closed'};`, 3_000))[0];
  };
  const openAndMeasure = async (name: string, sel: string, open: () => Promise<unknown>): Promise<void> => {
    await open();
    await ctx.sleep(240);
    const v = (await ctx.js(OVERLAY(name, sel))) as Overlay | null;
    const closed = await closeWith(sel);
    if (v !== null) out.push({ ...v, closed });
  };
  await openAndMeasure('命令面板', '.cmdk.spotlight', () => globalKey(ctx, { key: 'k', ctrlKey: true }));
  await openAndMeasure('快捷键', '.cmdk.shortcuts', () => globalKey(ctx, { key: '/', ctrlKey: true }));
  await openAndMeasure('⋯ 菜单', '[data-testid="more-menu"]', () => click(ctx, '[data-testid="more-menu-btn"]'));
  await openAndMeasure('文档菜单', '[data-testid="doc-menu"]', () => click(ctx, '[data-testid="doc-menu-btn"]'));
  await openAndMeasure('工作区菜单', '[data-testid="ws-menu"]', () => click(ctx, '[data-testid="ws-menu-btn"]'));
  await click(ctx, '[data-testid="model-picker"]');
  await ctx.sleep(240);
  const model = (await ctx.js(OVERLAY('模型菜单', '[data-testid="model-menu"]'))) as Overlay | null;
  // 选第一项 → 切换模型 → 提示条(Toast,4 秒后自己消失,不在这里等它)
  await ctx.js(`(function(){ var it=document.querySelector('[data-testid="model-menu"] [role="menuitem"]'); if(it) it.click(); return !!it; })()`);
  const modelClosed = (await wait(ctx, 'model menu closed', `return {ok: !document.querySelector('[data-testid="model-menu"]'), detail:'closed'};`, 3_000))[0];
  if (model !== null) out.push({ ...model, closed: modelClosed });
  if (!withToast) return out;
  const toast = await wait(ctx, 'toast shown', `var e=document.querySelector('[data-testid="toast"]'); if(!e) return {ok:false, detail:'none'}; var r=e.getBoundingClientRect(), vw=window.innerWidth; return {ok:true, detail: JSON.stringify({ name:'提示条', box:[r.left, r.top, r.width, r.height].map(function(n){ return Math.round(n*10)/10; }), marginL: Math.round(r.left*10)/10, marginR: Math.round((vw-r.right)*10)/10, inside: r.left>=-0.5 && r.right<=vw+0.5, closed:true })};`, 4_000);
  if (toast[0]) out.push(JSON.parse(toast[1]) as Overlay);
  return out;
}

/** 抽屉侧栏(窗口宽 ≤ 820):打开 → 量侧栏与遮罩 → 点遮罩关上 → 主界面与打开前逐项相同。 */
async function drawerProbe(ctx: StepContext, before: View): Promise<Drawer> {
  const none: Drawer = { ok: false, why: '', sidebar: null, scrim: null, vw: before.vw, same: false, diff: '', closed: [false, 'skipped'] };
  const ready = await wait(ctx, 'drawer toggle rendered', `var b=document.querySelector('.titlebar > .icon-btn'), l=(b ? (b.getAttribute('aria-label')||'') : '').toLowerCase(); return {ok: !!b && (l.indexOf('抽屉')>=0 || l.indexOf('drawer')>=0), detail: 'label='+l};`, 5_000);
  if (!ready[0]) return { ...none, why: ready[1] };
  await click(ctx, '.titlebar > .icon-btn');
  // 侧栏滑入 / 滑出是 320ms 的过渡;两个等待的条件都是过渡结束时的位置
  const open = await wait(ctx, 'drawer open', `var s=document.querySelector('.sidebar'), c=document.querySelector('.sidebar-scrim'); if(!s) return {ok:false, detail:'no sidebar'}; var r=s.getBoundingClientRect(); return {ok: r.left>=-0.5 && r.width>200 && !!c, detail: 'x='+r.left+' w='+r.width+' scrim='+(c?'yes':'no')};`, 5_000);
  if (!open[0]) return { ...none, why: open[1] };
  const view = await look(ctx);
  await click(ctx, '.sidebar-scrim');
  const closed = await wait(ctx, 'drawer closed by scrim', `var s=document.querySelector('.sidebar'), c=document.querySelector('.sidebar-scrim'); var r=s ? s.getBoundingClientRect() : null; return {ok: !!r && r.right<=0.5 && !c, detail: 'right='+(r ? r.right : 'none')+' scrim='+(c?'yes':'no')};`, 5_000);
  const after = await look(ctx);
  const diff = sameLayout(before, after);
  return { ok: open[0] && closed[0] && diff === '', why: '', sidebar: view.sidebar.box, scrim: view.sidebar.scrim, vw: view.vw, same: diff === '', diff, closed };
}
/** 两份量测里工具栏每个元素、检查器、页签条、消息流的盒子是否逐项相同(容差 0.5px)。 */
function sameLayout(a: View, b: View): string {
  if (!a.ok || !b.ok || a.items.length !== b.items.length) return '工具栏元素不一样多';
  for (let i = 0; i < a.items.length; i += 1) {
    const p = a.items[i];
    const q = b.items[i];
    if (p === undefined || q === undefined || p.name !== q.name || p.box.some((n, k) => Math.abs(n - (q.box[k] ?? 0)) > 0.5)) return `工具栏「${p?.name ?? q?.name ?? '?'}」${fmtBox(p?.box ?? [0, 0, 0, 0])} → ${fmtBox(q?.box ?? [0, 0, 0, 0])}`;
  }
  for (const [what, p, q] of [['检查器', a.dock?.box, b.dock?.box], ['页签条', a.dock?.tabs, b.dock?.tabs], ['消息流', a.stream?.box, b.stream?.box]] as const) {
    if (p === undefined || q === undefined) { if (p !== q) return `${what}一个有一个没有`; continue; }
    if (p.some((n, k) => Math.abs(n - (q[k] ?? 0)) > 0.5)) return `${what}${fmtBox(p)} → ${fmtBox(q)}`;
  }
  return a.sidebar.mode === b.sidebar.mode ? '' : `侧栏 ${a.sidebar.mode} → ${b.sidebar.mode}`;
}

/** 最吃紧的两组状态。noProvider(只记):真实内核下「未配置模型服务」的提示胶囊(假数据模式下没有,照 Toolbar 的结构临时注入,量完即删;
 *  那时没有模型弹出按钮,也不该有演示徽标)+ 自动批准徽标(注入)+ 更新胶囊(主进程直发状态)+ 运行中。
 *  crowded(断言):长模型名(临时写进 DOM)+ 自动批准徽标 + 更新胶囊 + 运行中,量在 900 宽 —— 三样能收的东西都得让位的那一档。 */
const INJECT_ON = (kind: 'noProvider' | 'crowded', text: string): string => `(function(){
  var st=document.querySelector('.toolbar-status'), tg=document.querySelector('.toolbar-title-group'), mp=document.querySelector('[data-testid="model-picker"]'), demo=tg.querySelector('.guide-pill'), mn=document.querySelector('.model-name');
  if(!st || !mn) return false;
  var b=document.createElement('button'); b.type='button'; b.className='icon-btn approval-badge'; b.setAttribute('aria-label','auto-approve'); b.setAttribute('data-uvinject','badge'); var ic=document.createElement('span'); ic.className='hmh-icon'; ic.style.background='currentColor'; b.appendChild(ic); st.appendChild(b);
  if(${JSON.stringify(kind)}==='crowded'){ mn.setAttribute('data-uvinject','name'); mn.setAttribute('data-uvtext', mn.textContent); mn.textContent=${JSON.stringify(text)}; return true; }
  if(demo){ demo.setAttribute('data-uvinject','demo'); demo.style.display='none'; }
  var p=document.createElement('button'); p.type='button'; p.className='guide-pill warn'; p.setAttribute('data-uvinject','pill'); p.textContent=${JSON.stringify(text)}; tg.appendChild(p);
  if(mp){ mp.setAttribute('data-uvinject','model'); mp.style.display='none'; }
  return true; })()`;
const INJECT_OFF = `(function(){ [].slice.call(document.querySelectorAll('[data-uvinject]')).forEach(function(e){ var k=e.getAttribute('data-uvinject'); if(k==='model' || k==='demo'){ e.style.display=''; } else if(k==='name'){ e.textContent=e.getAttribute('data-uvtext'); e.removeAttribute('data-uvtext'); } else { e.parentNode.removeChild(e); } e.removeAttribute('data-uvinject'); }); return true; })()`;
/** 「没有徽标」(真实内核下不是演示模式、模型服务也配好了的时候):把演示徽标从 DOM 里摘出来再原样放回。
 *  不能只 display: none —— 样式里的 :has(.guide-pill) / :not(:has(.guide-pill)) 看的是元素在不在。 */
const PILL_REMOVE = `(function(){ var d=document.querySelector('.toolbar-title-group > .guide-pill'); if(!d) return false; window.__uvPill={ el:d, next:d.nextSibling, parent:d.parentNode }; d.parentNode.removeChild(d); return true; })()`;
const PILL_PUT_BACK = `(function(){ var s=window.__uvPill; if(!s) return true; if(s.el.parentNode!==s.parent) s.parent.insertBefore(s.el, s.next && s.next.parentNode===s.parent ? s.next : null); window.__uvPill=null; return s.el.parentNode===s.parent; })()`;
/** 把底部抽屉与消息流都垫高:抽屉内容高过 40vh 的上限、消息流一屏放不下。只跑一节时会话少、抽屉内容不满,中栏那一行有富余,
 *  「中栏把抽屉顶出窗口」的毛病要这样才一定露出来(完整一轮里会话攒到十个时它自己就露出来了)。 */
const INJECT_FULL = `(function(){
  var body=document.querySelector('.dock-body'); if(!body) return false;
  var d=document.createElement('div'); d.setAttribute('data-uvinject','full'); d.style.height='600px'; body.appendChild(d);
  var col=document.querySelector('.stream-col'); if(col){ var s=document.createElement('div'); s.setAttribute('data-uvinject','full'); s.style.height='320px'; col.appendChild(s); }
  return true; })()`;
/** 把占位最多的一组状态摆上台:更新胶囊 + 注入件(crowded = 长模型名 + 自动批准徽标;noProvider = 「未配置模型服务」徽标)+ 运行中。 */
async function loadedOn(ctx: StepContext, sid: string, locale: Locale, kind: 'noProvider' | 'crowded'): Promise<{ runId: string; note: string }> {
  ctx.win.webContents.send('update:state', UPDATE_DOWNLOADING);
  const pill = await wait(ctx, 'update pill', `return {ok: !!document.querySelector('[data-testid="update-banner"]'), detail:'shown'};`, 4_000);
  const on = await ctx.js(INJECT_ON(kind, kind === 'crowded' ? LONG_MODEL : NO_PROVIDER[locale]));
  const runId = `narrow2-loaded-${Date.now()}`;
  await ctx.fakeEmit?.(sid, runId, 'run.started', { task: 'loaded', mode: 'auto' });
  const busy = await wait(ctx, 'run chip', `return {ok: !!document.querySelector('[data-testid="run-chip"]'), detail:'busy'};`, 4_000);
  return { runId, note: `注入=${on};更新胶囊=${pill[1]};运行中=${busy[1]}` };
}
async function loadedOff(ctx: StepContext, sid: string, runId: string): Promise<string> {
  await ctx.js(INJECT_OFF);
  await ctx.fakeEmit?.(sid, runId, 'run.completed', { text: '', turns: 1, toolUses: 0 });
  ctx.win.webContents.send('update:state', UPDATE_SILENT);
  const gone = await wait(ctx, 'update pill gone', `return {ok: !document.querySelector('[data-testid="update-banner"]'), detail:'gone'};`, 4_000);
  return `撤掉=${gone[1]}`;
}
async function loadedProbe(ctx: StepContext, sid: string, locale: Locale, kind: 'noProvider' | 'crowded'): Promise<{ view: View | null; note: string }> {
  const on = await loadedOn(ctx, sid, locale, kind);
  const view = await look(ctx);
  return { view, note: `${on.note};${await loadedOff(ctx, sid, on.runId)}` };
}

/** 断点的两头(没有会话):800 徽标是文字、799 是圆点;710 标题与 ▾ 在、模型名显示,709 都收起;820 宽写进一个长模型名,弹出按钮最宽 172。 */
async function breakPairs(ctx: StepContext, locale: Locale): Promise<{ text: string; problems: string[] }> {
  const out: string[] = [];
  const bad: string[] = [];
  const tag = (w: number): string => `${LANG[locale]} ${w} 宽 没有会话`;
  for (const w of [PILL_DOT, PILL_DOT - 1, TITLE_OFF, TITLE_OFF - 1]) {
    await narrowTo(ctx, w);
    const v = await look(ctx);
    bad.push(...problems(tag(w), v, null));
    if (v === null || !v.ok) continue;
    const title = v.items.find((it) => it.name === 'title');
    const doc = v.items.find((it) => it.name === 'doc');
    const pill = v.items.find((it) => it.name.startsWith('pill'));
    const name = v.modelName;
    if (w >= TITLE_OFF && (title === undefined || doc === undefined || name === null || name.box[2] <= 0.5)) bad.push(`${tag(w)}:窗口宽 ≥ ${TITLE_OFF},标题、▾ 与模型名都应显示(标题${title === undefined ? '不在' : ''}、▾ ${doc === undefined ? '不在' : ''}、模型名${name === null || name.box[2] <= 0.5 ? '不显示' : ''})`);
    out.push(`${w}:标题${title === undefined ? '收起' : `${title.box[2]} 宽`}、▾ ${doc === undefined ? '收起' : '在'}、徽标${pill === undefined ? '无' : `${pill.box[2]} 宽${pill.invisible ? '(圆点)' : '(文字)'}`}、模型名${name === null || name.box[2] <= 0.5 ? '不显示' : `${Math.round(name.box[2])} 宽`}`);
  }
  await narrowTo(ctx, 820);
  const on = await ctx.js(INJECT_ON('crowded', LONG_MODEL));
  const v = await look(ctx);
  await ctx.js(INJECT_OFF);
  if (on !== true || v === null || !v.ok) bad.push(`${LANG[locale]} 820 宽:长模型名没量到`);
  else {
    bad.push(...problems(`${LANG[locale]} 820 宽 没有会话 长模型名`, v, null));
    const model = v.items.find((it) => it.name === 'model');
    if (model === undefined || model.box[2] > 172.5 || v.modelName === null || !v.modelName.cut) bad.push(`${LANG[locale]} 820 宽:模型名最长 120(弹出按钮最宽 172、带省略号),现在 ${model === undefined ? '没有模型按钮' : fmtBox(model.box)}、模型名 ${v.modelName === null ? '无' : fmtBox(v.modelName.box)}`);
    out.push(`820 长模型名:弹出按钮 ${model === undefined ? '无' : fmtBox(model.box)}、模型名 ${v.modelName === null ? '无' : `${fmtBox(v.modelName.box)}(自然宽 ${v.modelName.natural})`}`);
  }
  // 560 宽、没有徽标(真实内核下的常态):标题区整个不显示,后面的一切照旧
  await narrowTo(ctx, 560);
  const removed = await ctx.js(PILL_REMOVE);
  const bare = await look(ctx);
  const back = await ctx.js(PILL_PUT_BACK);
  if (removed !== true || bare === null || !bare.ok) bad.push(`${LANG[locale]} 560 宽 没有会话 没有徽标:没量到`);
  else bad.push(...problems(`${LANG[locale]} 560 宽 没有会话 没有徽标`, bare, null));
  if (back !== true) bad.push(`${LANG[locale]} 560 宽:徽标没放回去`);
  out.push(`560 没有徽标:标题区${bare === null || bare.titleGroup === null ? '不显示' : fmtBox(bare.titleGroup)}`);
  return { text: out.join(' / '), problems: bad };
}

/** 运行中的两头(900 不让位、899 让位)与最挤的一组状态(长模型名 + 自动批准徽标 + 更新胶囊 + 运行中;900 / 930 / 960 / 990 各量一次:
 *  从「徽标收成圆点、标题收到 24」到「徽标完整」之间,被压着的文字都带省略号、谁也不压谁)。 */
async function runningEdges(ctx: StepContext, locale: Locale): Promise<{ text: string; problems: string[] }> {
  const bad: string[] = [];
  await narrowTo(ctx, RUNNING);
  const s = await startSession(ctx, locale);
  if (!s.ok) return { text: `会话没开起来:${s.why}`, problems: [`${LANG[locale]} ${RUNNING} 宽:会话没开起来:${s.why}`] };
  const tag = (w: number): string => `${LANG[locale]} ${w} 宽 运行中`;
  const top = await look(ctx);
  await narrowTo(ctx, RUNNING - 1);
  const below = await look(ctx);
  bad.push(...problems(tag(RUNNING), top, null), ...problems(tag(RUNNING - 1), below, null));
  await finishRun(ctx, s.sid, s.runId, locale);
  const on = await loadedOn(ctx, s.sid, locale, 'crowded');
  const samples: string[] = [];
  let detail = '';
  for (const w of CROWDED_WIDTHS) {
    const narrow = await narrowTo(ctx, w);
    const c = await look(ctx);
    const label = `${LANG[locale]} ${w} 宽 最挤的一组`;
    if (!narrow[0] || c === null || !c.ok) {
      bad.push(`${label}:没量到(${narrow[0] ? c === null ? '没量到' : c.why : narrow[1]})`);
      samples.push(`${w}:没量到`);
      continue;
    }
    bad.push(...problems(label, c, null, true));
    const pill = c.items.find((it) => it.name.startsWith('pill'));
    const pillText = pill === undefined ? '无' : `${pill.box[2]} 宽${pill.cut ? (pill.ellipsis ? '省略号' : '截断') : '完整'}`;
    samples.push(`${w}:标题${titleWidth(c)}、徽标${pillText}、模型名${c.modelName === null ? '无' : `${Math.round(c.modelName.box[2] * 10) / 10}${c.modelName.cut ? '(被截)' : ''}`}`);
    if (w === RUNNING) {
      // 让位的先后:最紧的那一档,模型名被截时徽标必须已经收到底(22 的圆点),标题不少于 24
      if (c.modelName !== null && c.modelName.cut && (pill === undefined || pill.box[2] > PILL_DOT_W + 0.5)) bad.push(`${label}:模型名已被截(${fmtBox(c.modelName.box)}),徽标却还没收成圆点(${pill === undefined ? '无' : fmtBox(pill.box)})`);
      if (process.env.HMH_DESKTOP_UIVERIFY_EVIDENCE !== undefined) samples.push(`图=${await shoot(ctx, `main-${RUNNING}-tight-dark-${locale}.png`)}`);
      detail = line('', c);
      // 同样最紧的一档、但没有徽标(真实内核下的常态):标题照旧不少于 24,标题组包得住自己的内容
      const removed = await ctx.js(PILL_REMOVE);
      const bare = await look(ctx);
      const back = await ctx.js(PILL_PUT_BACK);
      if (removed !== true || bare === null || !bare.ok) bad.push(`${label}(没有徽标):没量到`);
      else {
        bad.push(...problems(`${label}(没有徽标)`, bare, null, true));
        samples.push(`没有徽标时:标题${titleWidth(bare)}、模型名${bare.modelName === null ? '无' : `${Math.round(bare.modelName.box[2] * 10) / 10}${bare.modelName.cut ? '(被截)' : ''}`}`);
      }
      if (back !== true) bad.push(`${label}(没有徽标):徽标没放回去`);
    }
  }
  const off = await loadedOff(ctx, s.sid, on.runId);
  const one = (v: View | null): string => (v === null || !v.ok ? '没量到' : `标题${v.items.find((it) => it.name === 'title') === undefined ? '收起' : '在'}、徽标${v.items.find((it) => it.name.startsWith('pill')) === undefined ? '不显示' : '在'}、连接点${v.items.find((it) => it.name === 'dot') === undefined ? '不显示' : '在'}`);
  return { text: `运行中:${line(`${LANG[locale]} ${RUNNING} 宽 运行中`, top)};${line(`${LANG[locale]} ${RUNNING - 1} 宽 运行中`, below)}\n两头:${RUNNING}:${one(top)} / ${RUNNING - 1}:${one(below)};最挤的一组:${samples.join(' / ')}(${on.note};${off});${RUNNING} 宽的数字:${detail}`, problems: bad };
}

function toolbarLine(v: View): string {
  return v.items.map((it) => `${it.name} ${it.box[0]}–${right(it.box)}(${it.box[2]})${!it.inside ? '伸出窗口' : !it.clear ? '进控制区' : ''}${it.cut ? (it.ellipsis ? '省略号' : '截断') : ''}${!it.top ? '被盖' : ''}`).join(' · ');
}
/** 量到的数字(过了不过都写进步骤明细)。 */
function line(label: string, v: View | null, a?: Alpha): string {
  if (v === null) return `${label}:没量到`;
  if (!v.ok) return `${label}:${v.why}`;
  const title = v.items.find((it) => it.name === 'title');
  const parts = (p: Array<[string, Part | null]>): string => p.map(([what, x]) => `${what} ${x === null ? '无' : fmtBox(x.box) + (x.inside ? '' : ` 不在窗口里(y ${x.box[1]}–${Math.round((x.box[1] + x.box[3]) * 10) / 10},高 ${x.box[3]};窗口 ${v.vw}×${v.vh})`)}`).join('、');
  const c = v.composer;
  return `${label}:文档 ${v.docScrollWidth}/${v.vw}${v.docScrollWidth > v.vw + 1 ? `(最远 ${v.docFar})` : ''};工具栏 ${toolbarLine(v)}${title !== undefined && title.box[2] > 0 ? `(标题自然宽 ${title.natural})` : ''}${v.modelName !== null ? `;模型名 ${fmtBox(v.modelName.box)}(自然宽 ${v.modelName.natural})` : ''}${v.overlaps.length > 0 ? `;重叠 ${v.overlaps.map((o) => `${o.a}×${o.b} ${o.w}px`).join('、')}` : ''};${v.dock !== null ? `检查器 ${fmtBox(v.dock.box)}(${ySpan(v.dock.box)})、页签条 ${fmtBox(v.dock.tabs)}、主体 ${v.dock.bodyCW}/${v.dock.bodySW}、分组 ${v.dock.cells.map(fmtBox).join(' ')}` : '无检查器'};中栏 ${ySpan(v.workspace)};没盖到的取样点:检查器带 ${v.bare.length}(${span(v.bareExtent)})、全窗 ${v.bareAll.length}(${span(v.bareAllExtent)})${a !== undefined ? `、不透明像素 ${a.material === 'acrylic' ? `${a.sampled - a.translucent}/${a.sampled}${a.translucent > 0 ? `(x ${a.from}–${a.to};右下角 ${a.corner}、抽屉里 ${a.inside})` : ''}` : `未量(材质 ${a.material})`}` : ''};侧栏 ${v.sidebar.mode}${v.sidebar.box !== null ? ' ' + fmtBox(v.sidebar.box) : ''};消息流 ${v.stream !== null ? `${fmtBox(v.stream.box)} client/scroll ${v.stream.cw}/${v.stream.sw}、${v.stream.turns} 条` : '无'};空状态 ${v.empty !== null ? `${fmtBox(v.empty.box)}:` + parts([['图标', v.empty.icon], ['标题', v.empty.title], ['说明', v.empty.text], ['按钮', v.empty.btn]]) : '无'};输入卡 ${c !== null ? parts([['卡', c.card], ['+', c.add], ['发送', c.send], ['footnote', c.hint]]) : '无'}`;
}

/** 工具栏的窄窗规则(断点数字与 app.css 一一对应):窗口宽 < 900 且运行中 → 标题区(标题、▾、徽标)与连接状态点都不显示;
 *  < 800 徽标只留圆点;< 710 标题与 ▾ 一起收起、模型只留图标;< 900 模型弹出按钮最宽 172;标题显示出来时不少于 24;模型弹出按钮不小于 48;尾随区靠右(让位的那一档也一样)。
 *  tight = 最挤的一组状态(放不下的那几样都在):那时徽标允许从完整文字收到圆点。 */
function ruleProblems(label: string, v: View, tight = false): string[] {
  const out: string[] = [];
  const title = v.items.find((it) => it.name === 'title');
  const doc = v.items.find((it) => it.name === 'doc');
  const model = v.items.find((it) => it.name === 'model');
  const dot = v.items.find((it) => it.name === 'dot');
  const running = v.items.some((it) => it.name === 'run');
  const pills = v.items.filter((it) => it.name.startsWith('pill'));
  // 尾随区靠右:放得下的时候最右一个元素的右缘 = 窗口宽 − 150(中间的留白 / 自动外边距把余量都吃掉)。让位的那一档也一样要查:
  // 那时标题区与留白都不显示,靠的是尾随区自己的自动外边距
  const trailing = v.items.filter((it) => ['dot', 'host-label', 'run', 'stop', 'auto', 'model', 'inspector', 'settings', 'more', 'update'].includes(it.name));
  if (trailing.length > 0 && trailing.every((it) => it.clear)) {
    const far = Math.max(...trailing.map((it) => right(it.box)));
    if (Math.abs(far - (v.vw - CONTROLS)) > 0.5) out.push(`${label}:尾随区没有靠右(最右是「${trailing.find((it) => right(it.box) === far)?.name ?? '?'}」,右缘 ${far},应为 ${v.vw - CONTROLS})`);
  }
  if (model !== undefined && model.box[2] < MODEL_ICON_W - 0.5) out.push(`${label}:模型弹出按钮只显示 ${model.box[2]}px(不到 ${MODEL_ICON_W}:图标 16 + 间距 4 + 箭头 12 + 内边距 16 要保住)`);
  const yields = running && v.vw < RUNNING;
  if (yields) {
    if (title !== undefined || doc !== undefined || pills.length > 0) out.push(`${label}:运行中且窗口宽 < ${RUNNING},标题区(标题、▾、徽标)应整个不显示,现在 ${[title, doc, ...pills].filter((it) => it !== undefined).map((it) => `${it.name} ${fmtBox(it.box)}`).join('、')}`);
    if (dot !== undefined && v.host !== 'off') out.push(`${label}:运行中且窗口宽 < ${RUNNING},连接状态点应不显示(运行状态胶囊里已有圆点)`);
    return out;
  }
  if (title !== undefined && title.box[2] < TITLE_MIN - 0.5) out.push(`${label}:标题只显示 ${title.box[2]}px(不到 ${TITLE_MIN})`);
  if ((title !== undefined) !== (doc !== undefined)) out.push(`${label}:标题与它后面的 ▾ 应同进同退(标题${title !== undefined ? '在' : '不在'}、▾ ${doc !== undefined ? '在' : '不在'})`);
  if (v.vw < TITLE_OFF && title !== undefined) out.push(`${label}:窗口宽 < ${TITLE_OFF},标题与它后面的 ▾ 应一起收起,现在 ${fmtBox(title.box)}`);
  if (v.vw >= TITLE_OFF && title === undefined) out.push(`${label}:窗口宽 ≥ ${TITLE_OFF},标题应显示(现在不在)`);
  for (const p of pills) {
    if (p.box[2] < PILL_DOT_W - 0.5) out.push(`${label}:徽标只显示 ${p.box[2]}px(不到 ${PILL_DOT_W} 的圆点)`);
    if (v.vw < PILL_DOT) {
      if (Math.abs(p.box[2] - PILL_DOT_W) > 0.5 || !p.invisible) out.push(`${label}:窗口宽 < ${PILL_DOT},徽标应只留 ${PILL_DOT_W} 的圆点(文字不显示),现在 ${fmtBox(p.box)}${p.invisible ? '' : '、文字还显示着'}`);
    } else if (!tight && (p.cut || p.invisible)) out.push(`${label}:窗口宽 ≥ ${PILL_DOT},徽标文字应完整显示,现在 ${fmtBox(p.box)}${p.cut ? '(被截)' : ''}${p.invisible ? '(文字不显示)' : ''}`);
    else if (tight && p.cut && !p.ellipsis && p.box[2] > PILL_DOT_W + 0.5) out.push(`${label}:徽标被硬截(没有省略号、又不止圆点那么宽),现在 ${fmtBox(p.box)}`);
  }
  if (model !== undefined) {
    if (v.vw < MODEL_ICON) {
      if (Math.abs(model.box[2] - MODEL_ICON_W) > 0.5 || (v.modelName !== null && v.modelName.box[2] > 0.5)) out.push(`${label}:窗口宽 < ${MODEL_ICON},模型只应留图标(${MODEL_ICON_W} 宽),现在 ${fmtBox(model.box)}`);
    } else if (v.vw < MODEL_CAP && model.box[2] > 172 + 0.5) out.push(`${label}:窗口宽 < ${MODEL_CAP},模型弹出按钮最宽 172,现在 ${fmtBox(model.box)}`);
    if (v.modelName !== null && v.modelName.box[2] > 0.5 && v.modelName.box[2] < TITLE_MIN - 0.5) out.push(`${label}:模型名只显示 ${v.modelName.box[2]}px(不到 ${TITLE_MIN})`);
    if (v.modelName !== null && v.modelName.box[2] > 0.5 && right(v.modelName.box) > right(model.box) + 0.5) out.push(`${label}:模型名 ${fmtBox(v.modelName.box)} 溢出了模型弹出按钮 ${fmtBox(model.box)}`);
  }
  // 窗口宽 < 710:有徽标时标题组收成徽标那么宽(22 的圆点);没有徽标时(真实内核下不是演示模式)标题区整个不显示
  if (v.vw < TITLE_OFF && v.titleGroup !== null) {
    if (pills.length === 0) out.push(`${label}:窗口宽 < ${TITLE_OFF} 且没有徽标,标题区应整个不显示,现在 ${fmtBox(v.titleGroup)}`);
    else if (Math.abs(v.titleGroup[2] - PILL_DOT_W) > 0.5) out.push(`${label}:窗口宽 < ${TITLE_OFF},标题组应收成 ${PILL_DOT_W} 的圆点那么宽,现在 ${fmtBox(v.titleGroup)}`);
  }
  return out;
}

/** 按监督者说明 1.2 的各条挑出没做到的。 */
function problems(label: string, v: View | null, a: Alpha | null, tight = false): string[] {
  if (v === null) return [`${label}:没量到`];
  if (!v.ok) return [`${label}:${v.why}`];
  const out: string[] = [];
  if (v.docScrollWidth > v.vw + 1) out.push(`${label}:文档横向溢出(scroll ${v.docScrollWidth} > ${v.vw};最远的是 ${v.docFar})`);
  for (const it of v.items) {
    if (!it.inside) out.push(`${label}:工具栏「${it.name}」伸出窗口 ${fmtBox(it.box)}`);
    else if (!it.clear) out.push(`${label}:工具栏「${it.name}」伸进窗口控制区(右缘 ${right(it.box)} > ${v.vw - CONTROLS})`);
    if (!it.top) out.push(`${label}:工具栏「${it.name}」被别的元素盖住 ${fmtBox(it.box)}`);
    if (it.cut && !it.ellipsis) out.push(`${label}:工具栏「${it.name}」被截断`);
    // 看得见的文字放不下:计算样式说是省略号还不够 —— 盒子得真把它裁住(不然文字伸到盒子外面,压到右边的元素),
    // 容器还得是块容器(flex / grid 容器里的文字被包在不收缩的匿名项里,溢出的部分是硬截掉的,省略号画不出来)
    else if (it.cut && !it.invisible && it.overflow !== 'hidden' && it.overflow !== 'clip') out.push(`${label}:工具栏「${it.name}」的文字放不下,盒子却不裁剪(overflow-x ${it.overflow}):文字伸出了盒子 ${fmtBox(it.box)}(自然宽 ${it.natural})`);
    else if (it.cut && !it.invisible && /flex|grid/.test(it.display)) out.push(`${label}:工具栏「${it.name}」是 ${it.display} 容器,省略号画不出来(文字被硬截)${fmtBox(it.box)}`);
  }
  for (const o of v.overlaps) out.push(`${label}:工具栏「${o.a}」与「${o.b}」重叠 ${o.w}px`);
  // 标题组的盒子要包住它里面的(标题、▾、徽标):放不下时先是里面的按先后收,收到底了也不该有谁伸出这一组
  const kids = v.items.filter((it) => it.name === 'title' || it.name === 'doc' || it.name.startsWith('pill'));
  if (v.titleGroup !== null) {
    const outKids = kids.filter((it) => right(it.box) > right(v.titleGroup as Box) + 0.5 || it.box[0] < (v.titleGroup as Box)[0] - 0.5);
    if (outKids.length > 0) out.push(`${label}:标题组 ${fmtBox(v.titleGroup)} 没包住它里面的 ${outKids.map((it) => `「${it.name}」${fmtBox(it.box)}`).join('、')}`);
  }
  out.push(...ruleProblems(label, v, tight));
  if (v.sidebar.mode === 'column' && v.sidebar.box !== null && right(v.sidebar.box) > v.sidebar.workspaceLeft + 0.5) out.push(`${label}:侧栏 ${fmtBox(v.sidebar.box)} 比它那一列宽(中栏从 ${v.sidebar.workspaceLeft} 开始),右边被中栏盖住`);
  if (v.sidebar.filterIn === false) out.push(`${label}:侧栏的过滤按钮 ${v.sidebar.filter === null ? '' : fmtBox(v.sidebar.filter)} 伸出了侧栏可见的范围(到 ${v.sidebar.limit})`);
  if (v.vw <= DOCK_BREAK) {
    if (v.dock === null) out.push(`${label}:窗口宽 ≤ ${DOCK_BREAK},应有底部检查器抽屉`);
    else {
      if (Math.abs(v.dock.box[0]) > 0.5 || Math.abs(right(v.dock.box) - v.vw) > 0.5) out.push(`${label}:底部抽屉没占满窗口宽 ${fmtBox(v.dock.box)}(窗口宽 ${v.vw})`);
      // 纵向:抽屉贴着窗口下沿;中栏(列模式下还有侧栏)的下沿就是抽屉的上沿 —— 中栏的内容再高也只在它自己里面滚动,不把抽屉顶出窗口
      const top = v.dock.box[1];
      const bottom = Math.round((v.dock.box[1] + v.dock.box[3]) * 10) / 10;
      if (Math.abs(bottom - v.vh) > 0.5) out.push(`${label}:底部抽屉的下沿在 ${bottom},没有贴着窗口下沿 ${v.vh}`);
      if (v.dock.box[3] > v.vh * 0.4 + 0.5) out.push(`${label}:底部抽屉高 ${v.dock.box[3]},超过了 40vh(${Math.round(v.vh * 0.4)})`);
      if (v.workspace !== null && Math.abs(Math.round((v.workspace[1] + v.workspace[3]) * 10) / 10 - top) > 0.5) out.push(`${label}:中栏的下沿在 ${Math.round((v.workspace[1] + v.workspace[3]) * 10) / 10},抽屉的上沿在 ${top}`);
      if (v.sidebar.mode === 'column' && v.sidebar.box !== null && Math.abs(Math.round((v.sidebar.box[1] + v.sidebar.box[3]) * 10) / 10 - top) > 0.5) out.push(`${label}:侧栏的下沿在 ${Math.round((v.sidebar.box[1] + v.sidebar.box[3]) * 10) / 10},抽屉的上沿在 ${top}`);
      const card = v.composer?.card ?? null;
      if (card !== null && card.box[1] + card.box[3] > top + 0.5) out.push(`${label}:输入卡伸进了抽屉(卡的下沿 ${Math.round((card.box[1] + card.box[3]) * 10) / 10} > 抽屉上沿 ${top})`);
    }
  } else if (v.dock === null) out.push(`${label}:窗口宽 > ${DOCK_BREAK},应有右侧检查器`);
  else if (Math.abs(v.dock.box[2] - 360) > 0.5 || Math.abs(v.dock.box[1] - 52) > 0.5 || Math.abs(v.dock.box[3] - (v.vh - 52)) > 0.5) out.push(`${label}:右侧检查器应是 360 宽、从工具栏下沿到底,现在 ${fmtBox(v.dock.box)}`);
  if (v.dock !== null && v.dock.bodySW > v.dock.bodyCW + 1) out.push(`${label}:检查器主体横向滚动(scroll ${v.dock.bodySW} > client ${v.dock.bodyCW})`);
  if (v.bare.length > 0) out.push(`${label}:检查器那一带有 ${v.bare.length} 个取样点没被主界面盖到(${span(v.bareExtent)})`);
  if (v.bareAll.length > 0) out.push(`${label}:窗口里有 ${v.bareAll.length} 个取样点没被主界面盖到(${span(v.bareAllExtent)})`);
  if (a !== null && a.material === 'acrylic' && a.translucent > 0) out.push(`${label}:默认材质档下检查器抽屉里有 ${a.translucent}/${a.sampled} 个像素不是不透明的(x ${a.from}–${a.to})`);
  if (v.stream !== null && v.stream.sw > v.stream.cw + 1) out.push(`${label}:消息流横向滚动(scroll ${v.stream.sw} > client ${v.stream.cw})`);
  if (v.composer !== null) {
    for (const [what, p] of [['输入卡', v.composer.card], ['「+」', v.composer.add], ['发送', v.composer.send], ['footnote', v.composer.hint]] as const) if (p === null || !p.inside) out.push(`${label}:${what}不在窗口里`);
    if (v.composer.hscroll) out.push(`${label}:输入区横向滚动`);
  }
  if (v.empty !== null) {
    for (const [what, p] of [['图标', v.empty.icon], ['标题', v.empty.title], ['说明', v.empty.text]] as const) if (p === null || !p.inside) out.push(`${label}:空状态的${what}不在窗口里`);
  } else if (v.stream !== null && v.stream.turns === 0) out.push(`${label}:既没有空状态也没有消息`);
  return out;
}

interface Probe {
  width: number; locale: Locale; resized: Pair; empty: View | null; busy: View | null; session: View | null;
  alphaEmpty: Alpha; alphaSession: Alpha; started: string; seeded: Pair; shots: string[]; sid: string;
  /** 抽屉与消息流都垫高之后量的(底部抽屉那一档才有)。 */
  full: View | null;
  /** 窗口高(默认 640;生产环境最小高是 600,那一遍每一块都少 40px)。 */
  height: number;
  /** 「有新内容」胶囊与贴底(NARROW4;会话那一遍才有)。 */
  pill: { text: string; problems: string[] } | null;
}
const newProbe = (width: number, locale: Locale, height: number = HEIGHT): Probe => ({ width, locale, height, resized: [false, 'skipped'], empty: null, busy: null, session: null, alphaEmpty: { ...IDLE_ALPHA }, alphaSession: IDLE_ALPHA, started: '', seeded: [false, 'skipped'], shots: [], sid: '', pill: null, full: null });
/** 抽屉与消息流都垫高后量一次,量完撤掉。 */
async function fullProbe(ctx: StepContext): Promise<View | null> {
  if ((await ctx.js(INJECT_FULL)) !== true) return null;
  const view = await look(ctx);
  await ctx.js(INJECT_OFF);
  return view;
}
const IDLE_ALPHA: Alpha = { material: 'not measured', sampled: 0, translucent: 0, from: -1, to: -1, corner: '', inside: '' };
const LANG: Record<Locale, string> = { zh: '中文', en: '英文' };
const REQUIRED: readonly number[] = WIDTHS;

/** 没有会话:逐个宽度量空状态(当前语言);shots = 要求支持的四个宽度各截一张深色图。 */
async function emptyPass(ctx: StepContext, widths: readonly number[], locale: Locale, shots: boolean, height: number = HEIGHT): Promise<Probe[]> {
  const out: Probe[] = [];
  for (const width of widths) {
    const r = newProbe(width, locale, height);
    r.resized = await narrowTo(ctx, width, height);
    r.empty = await look(ctx);
    r.alphaEmpty = await dockAlpha(ctx);
    if (shots && REQUIRED.includes(width)) r.shots.push(await shoot(ctx, `main-${width}-empty-dark.png`));
    if (width <= DOCK_BREAK) r.full = await fullProbe(ctx);
    out.push(r);
  }
  return out;
}

/** 打开会话与运行中:逐个宽度新建一个会话 → 运行中 → 跑完(消息流 + 输入卡)。 */
async function sessionPass(ctx: StepContext, widths: readonly number[], locale: Locale, shots: boolean, height: number = HEIGHT): Promise<Probe[]> {
  const out: Probe[] = [];
  for (const width of widths) {
    const r = newProbe(width, locale, height);
    r.resized = await narrowTo(ctx, width, height);
    const s = await startSession(ctx, locale);
    r.started = s.ok ? 'ok' : s.why;
    r.sid = s.sid;
    if (s.ok) {
      r.busy = await look(ctx);
      r.seeded = await finishRun(ctx, s.sid, s.runId, locale);
      r.session = await look(ctx);
      r.alphaSession = await dockAlpha(ctx);
      if (shots && REQUIRED.includes(width)) r.shots.push(await shoot(ctx, `main-${width}-session-dark.png`));
      if (width <= DOCK_BREAK) r.full = await fullProbe(ctx);
      r.pill = await pillProbe(ctx, s.sid);
    }
    out.push(r);
  }
  return out;
}

/** 「有新内容」胶囊与贴底(蓝本 §5.11;NARROW4):跑完之后没有人滚过 → 贴底、不亮;用户上滚(离开底部超过阈值 40px)之后来了新内容才亮,点它回到底部并熄灭;
 *  内容不需要滚动(放得下)→ 不亮,新内容照常贴底。新内容由主进程直接推一个流块(与别处来的增量同一条路)。放在截图与其它量测之后(它会给消息流添内容)。 */
async function pillProbe(ctx: StepContext, sid: string): Promise<{ text: string; problems: string[] }> {
  const problems: string[] = [];
  const read = (): Promise<{ gap: number; over: number; pill: boolean }> => ctx.js(`(function(){ var el=document.querySelector('.stream'); if(!el) return { gap: -1, over: -1, pill: false }; return { gap: el.scrollHeight-el.scrollTop-el.clientHeight, over: el.scrollHeight-el.clientHeight, pill: !!document.querySelector('[data-testid="stream-unread"]') }; })()`);
  const note: string[] = [];
  const s0 = await read();
  if (s0.gap > 1) problems.push(`跑完之后没有人滚过,消息流应贴底(离底不超过 1px),现在离底 ${s0.gap}px`);
  if (s0.pill) problems.push('跑完之后没有人滚过,不该亮「有新内容」');
  note.push(`跑完:离底 ${s0.gap}、超出 ${s0.over}、胶囊 ${s0.pill ? '亮' : '灭'}`);
  // 视口变矮 80px(窗口缩放;没有人滚过):仍贴底、不亮;之后来了新内容也贴底、不亮。这一条不靠竞态,回退「贴底时跟着到底」必红
  const bounds = ctx.win.getBounds();
  const inner0 = (await ctx.js('window.innerHeight')) as number;
  try { ctx.win.setSize(bounds.width, bounds.height - 80); } catch { /* 调不动就由下面的等待如实报红 */ }
  const shrunk = await wait(ctx, 'window 80px shorter', `return {ok: Math.abs(window.innerHeight-${inner0 - 80})<=1, detail:'innerHeight='+window.innerHeight};`, 3_000);
  if (!shrunk[0]) problems.push(`窗口没能调矮 80px:${shrunk[1]}`);
  await ctx.js(SETTLE); // innerHeight 一变就量会早于那一帧的 ResizeObserver:等页面出一帧
  const s3 = await read();
  if (s3.gap > 1 || s3.pill) problems.push(`窗口变矮之后没有人滚过,消息流应仍贴底、不亮「有新内容」,现在离底 ${s3.gap}px、胶囊${s3.pill ? '亮' : '灭'}`);
  ctx.win.webContents.send('bridge:stream-chunk', { sessionId: sid, kind: 'text', chunk: `\n\n${'pill probe resize '.repeat(8)}` });
  await ctx.sleep(250);
  const s4 = await read();
  if (s4.gap > 1 || s4.pill) problems.push(`窗口变矮之后来了新内容,没有人滚过,应仍贴底、不亮「有新内容」,现在离底 ${s4.gap}px、胶囊${s4.pill ? '亮' : '灭'}`);
  note.push(`窗口矮 80:离底 ${s3.gap}、胶囊 ${s3.pill ? '亮' : '灭'};新内容后:离底 ${s4.gap}、胶囊 ${s4.pill ? '亮' : '灭'}`);
  try { ctx.win.setSize(bounds.width, bounds.height); } catch { /* 尽力还原 */ }
  await wait(ctx, 'window restored', `return {ok: Math.abs(window.innerHeight-${inner0})<=1, detail:'innerHeight='+window.innerHeight};`, 3_000);
  await ctx.js(`(function(){ var el=document.querySelector('.stream'); if(!el) return false; el.scrollTop=0; el.dispatchEvent(new Event('scroll')); return true; })()`);
  const s1 = await read();
  // 离底不到 40px(ChatStream 的 BOTTOM_SLACK)仍算贴底:内容放得下时无所谓「上滚」
  const away = s1.over >= 40;
  ctx.win.webContents.send('bridge:stream-chunk', { sessionId: sid, kind: 'text', chunk: `\n\n${'pill probe '.repeat(40)}` });
  const lit = await wait(ctx, 'pill', `return {ok: !!document.querySelector('[data-testid="stream-unread"]'), detail:'pill'};`, 1_200);
  const s2 = await read();
  if (away && !lit[0]) problems.push('用户上滚之后来了新内容,应亮「有新内容」');
  if (!away && s2.pill) problems.push(`内容放得下(超出 ${s1.over}px),没有人离开过底部,不该亮「有新内容」`);
  if (!away && s2.gap > 1) problems.push(`内容放得下时新内容来了应仍贴底,现在离底 ${s2.gap}px`);
  note.push(`上滚后:超出 ${s1.over}(${away ? '已离开底部' : '内容放得下'});新内容后:胶囊 ${s2.pill ? '亮' : '灭'}、离底 ${s2.gap}`);
  if (s2.pill) {
    await click(ctx, '[data-testid="stream-unread"]');
    const back = await wait(ctx, 'pill off, at bottom', `var el=document.querySelector('.stream'); return {ok: !!el && el.scrollHeight-el.scrollTop-el.clientHeight<=1 && !document.querySelector('[data-testid="stream-unread"]'), detail:'gap='+(el ? el.scrollHeight-el.scrollTop-el.clientHeight : -1)};`, 3_000);
    if (!back[0]) problems.push(`点了「有新内容」应回到底部并熄灭:${back[1]}`);
    note.push(`点胶囊后:${back[0] ? '回到底部、熄灭' : back[1]}`);
  }
  return { text: note.join(' → '), problems };
}

/** 一个宽度的没做到的(must = false 时只把明细拼出来,不断言)。 */
function probeProblems(r: Probe, must: boolean): string[] {
  const tag = `${LANG[r.locale]} ${r.width} 宽`;
  const out: string[] = [];
  if (!r.resized[0]) out.push(`${tag}:窗口没调到 ${r.width}×${r.height}:${r.resized[1]}`);
  if (r.started !== '' && !r.started.startsWith('ok')) out.push(`${tag}:会话没开起来:${r.started}`);
  if (r.started.startsWith('ok') && !r.seeded[0]) out.push(`${tag}:消息流没铺好:${r.seeded[1]}`);
  // 这一遍没量的状态(没有会话那一遍不建会话;会话那一遍不量空状态)不断言
  for (const [state, v, a] of [['没有会话', r.empty, r.alphaEmpty], ['运行中', r.busy, null], ['打开会话', r.session, r.alphaSession]] as const) if (v !== null) out.push(...problems(`${tag} ${state}`, v, a));
  if (r.started.startsWith('ok') && r.full === null && r.width <= DOCK_BREAK) out.push(`${tag}:抽屉与消息流垫高后没量到`);
  if (r.full !== null) out.push(...problems(`${tag} 抽屉与消息流垫高`, r.full, null));
  if (r.pill !== null) out.push(...r.pill.problems);
  return must ? out : [];
}
/** 垫高之后只记纵向的几个数:抽屉、中栏、输入卡各占 y 的哪一段。 */
function fullLine(v: View | null): string {
  if (v === null) return '抽屉与消息流垫高:没量到';
  if (!v.ok) return `抽屉与消息流垫高:${v.why}`;
  const c = v.composer;
  const py = (p: Part | null): string => ySpan(p === null ? null : p.box);
  return `抽屉与消息流垫高:抽屉 ${ySpan(v.dock === null ? null : v.dock.box)}(40vh = ${Math.round(v.vh * 0.4)})、中栏 ${ySpan(v.workspace)}、输入卡 ${c === null ? '无' : `卡 ${py(c.card)}、+ ${py(c.add)}、发送 ${py(c.send)}、footnote ${py(c.hint)}`}、消息流 client/scroll ${v.stream === null ? '无' : `${v.stream.cw}/${v.stream.sw}`}`;
}
function probeLine(r: Probe): string {
  const parts: string[] = [];
  if (r.empty !== null) parts.push(line(`${LANG[r.locale]} ${r.width} 没有会话`, r.empty, r.alphaEmpty));
  if (r.busy !== null) parts.push(line(`${LANG[r.locale]} ${r.width} 运行中`, r.busy));
  if (r.session !== null) parts.push(line(`${LANG[r.locale]} ${r.width} 打开会话`, r.session, r.alphaSession));
  if (r.full !== null) parts.push(`${LANG[r.locale]} ${r.width} ${fullLine(r.full)}`);
  if (r.pill !== null) parts.push(`${LANG[r.locale]} ${r.width} 胶囊:${r.pill.text}`);
  return parts.join(';');
}
const shotsOf = (probes: Probe[]): string => probes.flatMap((r) => r.shots).filter((s) => !s.startsWith('未指定目录')).join(' / ') || '未指定目录';

function overlayLine(o: Overlay[]): string {
  return o.map((x) => `${x.name} ${fmtBox(x.box)}(离左 ${x.marginL}、离右 ${x.marginR})${x.inside ? '' : ' 伸出窗口'}${x.closed ? '' : ' 没关上'}`).join(' · ');
}
const overlayProblems = (lang: string, o: Overlay[]): string[] => o.filter((x) => !x.inside || !x.closed).map((x) => `${lang} ${x.name} ${x.inside ? '' : '伸出窗口 '}${fmtBox(x.box)}${x.closed ? '' : ' 没关上'}`);
function drawerProblems(lang: string, width: number, d: Drawer): string[] {
  if (!d.ok) return [`${lang} ${width} 宽 抽屉侧栏:${d.why}`];
  if (d.sidebar === null || d.sidebar[2] < 200 || d.sidebar[0] + d.sidebar[2] > d.vw + 0.5) return [`${lang} ${width} 宽 抽屉侧栏 ${d.sidebar === null ? '' : fmtBox(d.sidebar)} 不在窗口里或太窄`];
  if (d.scrim === null || Math.abs(d.scrim[2] - d.vw) > 0.5 || Math.abs(d.scrim[1] - 52) > 0.5) return [`${lang} ${width} 宽 抽屉侧栏的遮罩 ${d.scrim === null ? '没有' : fmtBox(d.scrim)} 没有铺满工具栏以下`];
  return d.same ? [] : [`${lang} ${width} 宽 抽屉侧栏关上后主界面变了:${d.diff}`];
}
const drawerLine = (lang: string, width: number, d: Drawer): string => `${lang} ${width} 宽:` + (d.sidebar === null ? d.why : `侧栏 ${fmtBox(d.sidebar)}、遮罩 ${d.scrim === null ? '无' : fmtBox(d.scrim)}、关上后${d.same ? '主界面逐项相同' : '主界面变了:' + d.diff}`);
/* ===================== NARROW3:并进 ⋯ 菜单的断言 ===================== */
/** 与 Toolbar.tsx 的 MERGE_AT 同一组数(窗口宽 px)。0 = 最窄的 560 也放得下,并不进去。分档 = 尾随区里别的什么:运行中(状态胶囊 + 停止钮)、
 *  自动批准徽标;名字带 Off 的 = 未连接。两处必须一样 —— 断点的两头(breakpointPass)与各宽度的矩阵都在验这组数。 */
const MERGE_AT: Record<'update' | 'inspector', Record<string, number>> = {
  update: { neither: 0, run: 584, auto: 600, both: 624, neitherOff: 621, runOff: 600, autoOff: 742, bothOff: 640 },
  inspector: { neither: 0, run: 0, auto: 566, both: 594, neitherOff: 587, runOff: 570, autoOff: 627, bothOff: 610 },
};
/** 同 Toolbar.tsx 的 TEXT_AT:未连接时状态文字收起的断点(两项都并进 ⋯ 之后仍放不下;0 = 用不着)。 */
const TEXT_AT: Record<string, number> = { neither: 0, run: 0, auto: 0, both: 0, neitherOff: 0, runOff: 0, autoOff: 579, bothOff: 0 };
/** 已知的缺口(监督者 2026-12-19 定:收下,不加第三步):英文、560 宽、未连接 + 运行中 + 自动批准(+ 更新)—— 两项都并了、文字也收了,
 *  ⋯ 的右缘仍伸出 5.8px 进预留的 150px(中文放得下)。桌面级量过(UIA 的 WinCaptionButton 矩形 + 截图像素,缩放 100%):三个窗口控制钮共宽 137,
 *  第一个钮的左缘在窗口宽 − 137 = 423,离 ⋯ 的右缘(415.8)还有 7.2px,碰不到按钮。只许 ⋯ 一个元素伸出、不许超过这个数。 */
const KNOWN_GAP: Record<Locale, number> = { zh: 0, en: 6.5 };
const gapOf = (locale: Locale, level: string, width: number): number => (level === 'bothOff' && width === 560 ? KNOWN_GAP[locale] : 0);
/** 每一档:名字、运行中、自动批准徽标、未连接。 */
const LEVELS: ReadonlyArray<readonly [string, boolean, boolean, boolean]> = [
  ['neither', false, false, false], ['run', true, false, false], ['auto', false, true, false], ['both', true, true, false],
  ['neitherOff', false, false, true], ['runOff', true, false, true], ['autoOff', false, true, true], ['bothOff', true, true, true],
];
/** 按规则,这个窗口宽度下这两个入口该不该并进 ⋯ 菜单(先后:更新胶囊 → 检查器钮)。 */
const expectMerged = (vw: number, level: string, updateShown: boolean): { update: boolean; inspector: boolean } => ({ update: updateShown && vw < (MERGE_AT.update[level] ?? 0), inspector: vw < (MERGE_AT.inspector[level] ?? 0) });
/** ⋯ 菜单里并进去的那两项的词:i18n 原文,取自胶囊 / 钮上已有的词(没有新词);oldCheck / oldInstall = 原来那一项的两种文字。 */
const WORD: Record<Locale, { hide: string; show: string; downloading: string; ready: string; error: string; oldCheck: string; oldInstall: string }> = {
  zh: { hide: '收起上下文', show: '展开上下文', downloading: '下载更新', ready: '重启更新', error: '更新检查失败', oldCheck: '检查更新', oldInstall: '重启并安装更新' },
  en: { hide: 'Hide context', show: 'Show context', downloading: 'Downloading', ready: 'Restart & update', error: 'Update check failed', oldCheck: 'Check for Updates', oldInstall: 'Restart & Install Update' },
};
const PHASES: readonly Exclude<Phase, 'none'>[] = ['downloading', 'ready', 'error'];

/** 并进 ⋯ 菜单的规则在量到的这一份上成不成立:工具栏报的与规则一致、DOM 与它报的一致、先后对;⋯ 钮上的圆点只在更新并进去时有、6×6、在钮里;
 *  未连接时状态文字只在运行中那一档(放不下)收起,红点始终在。updateShown = 此刻有更新(胶囊或并进去的那一项总得在一处)。 */
function mergeProblems(label: string, v: View, exp: { update: boolean; inspector: boolean }, updateShown: boolean, level: string): string[] {
  const out: string[] = [];
  const off = level.endsWith('Off');
  const update = v.items.find((it) => it.name === 'update');
  const inspector = v.items.find((it) => it.name === 'inspector');
  const dot = v.items.find((it) => it.name === 'dot');
  const hostLabel = v.items.find((it) => it.name === 'host-label');
  const at = (entry: 'update' | 'inspector'): string => `${entry === 'update' ? '更新胶囊' : '检查器钮'}(窗口宽 ${v.vw})${exp[entry] ? '应并进 ⋯ 菜单' : '应在工具栏上'},现在${(entry === 'update' ? v.mergedUpdate : v.mergedInspector) ? '并了' : '没并'}`;
  if (exp.update !== v.mergedUpdate) out.push(`${label}:${at('update')}`);
  if (exp.inspector !== v.mergedInspector) out.push(`${label}:${at('inspector')}`);
  if (updateShown ? exp.update !== (update === undefined) : update !== undefined) out.push(`${label}:更新胶囊${updateShown ? (exp.update ? '并进了 ⋯ 菜单,工具栏上不该还有它' : '没并,工具栏上不该没有它') : '没有更新,工具栏上不该有它'}(${update === undefined ? '不在' : fmtBox(update.box)})`);
  if (exp.inspector === (inspector !== undefined)) out.push(`${label}:检查器钮${exp.inspector ? '并进了 ⋯ 菜单,工具栏上' : '没并,工具栏上'}不该${exp.inspector ? '还有' : '没有'}它(${inspector === undefined ? '不在' : fmtBox(inspector.box)})`);
  if (exp.inspector && !exp.update && updateShown) out.push(`${label}:检查器钮并进了 ⋯ 菜单,更新胶囊却还在工具栏上(先后是先更新胶囊、再检查器钮)`);
  const more = v.items.find((it) => it.name === 'more');
  if (exp.update) {
    if (v.moreDot === null || !v.moreDot.shown) out.push(`${label}:更新并进了 ⋯ 菜单,⋯ 钮上应有看得见的状态标记(小圆点)`);
    else {
      if (Math.abs(v.moreDot.box[2] - 6) > 0.5 || Math.abs(v.moreDot.box[3] - 6) > 0.5) out.push(`${label}:⋯ 钮上的圆点应是 6×6(同状态胶囊里的圆点),现在 ${fmtBox(v.moreDot.box)}`);
      if (more !== undefined && (v.moreDot.box[0] < more.box[0] || right(v.moreDot.box) > right(more.box) + 0.5 || v.moreDot.box[1] < more.box[1] || v.moreDot.box[1] + v.moreDot.box[3] > more.box[1] + more.box[3] + 0.5)) out.push(`${label}:⋯ 钮上的圆点 ${fmtBox(v.moreDot.box)} 不在 ⋯ 钮 ${fmtBox(more.box)} 里`);
      if (v.moreDot.color === '' || v.moreDot.color !== v.moreDot.refColor) out.push(`${label}:⋯ 钮上的圆点颜色应取强调色(与「新建」钮同一个颜色变量),现在 ${v.moreDot.color || '未知'},强调色是 ${v.moreDot.refColor || '未知'}`);
      if (v.moreDot.radius === '' || v.moreDot.radius !== v.moreDot.refRadius) out.push(`${label}:⋯ 钮上的圆点应是整圆(圆角取 full 那个变量),现在圆角 ${v.moreDot.radius || '未知'},应为 ${v.moreDot.refRadius || '未知'}`);
    }
  } else if (v.moreDot !== null) out.push(`${label}:更新没并进 ⋯ 菜单,⋯ 钮上不该有圆点(检查器钮并进去不加点)`);
  // NARROW4:圆点对读屏不可见 —— 可访问名字跟着变:更新并进去 = 「更多(有更新)」/ More (update available);没并进去(含检查器钮并进去)= 原来的名字
  const wantName = v.lang === 'zh-CN' ? (exp.update ? '更多(有更新)' : '更多') : (exp.update ? 'More (update available)' : 'More');
  if (v.moreName !== wantName) out.push(`${label}:⋯ 钮的可访问名字应是「${wantName}」${exp.update ? '(更新并进了 ⋯ 菜单)' : '(更新没并进 ⋯ 菜单,名字不改)'},现在是${v.moreName === '' ? '空' : `「${v.moreName}」`}`);
  if (updateShown && update === undefined && v.moreDot === null) out.push(`${label}:有更新,工具栏上既没有胶囊、⋯ 钮上也没有圆点`);
  if (off) {
    const labelExpected = (!v.items.some((it) => it.name === 'run') || v.vw >= RUNNING) && v.vw >= (TEXT_AT[level] ?? 0);
    if (level !== 'neitherOff' && level !== 'autoOff' && level !== 'runOff' && level !== 'bothOff') out.push(`${label}:分档名不对(${level})`);
    if (labelExpected !== (hostLabel !== undefined)) out.push(`${label}:未连接时状态文字${labelExpected ? '应显示' : `应收起(运行中且窗口宽 < ${RUNNING}:放不下,只留红点)`},现在${hostLabel === undefined ? '不在' : `${fmtBox(hostLabel.box)}「${hostLabel.text}」`}`);
    if (dot === undefined) out.push(`${label}:未连接时红点应始终在工具栏上`);
    else if (dot.box[2] > 0.5 && dot.top === false) out.push(`${label}:未连接时的红点被别的元素盖住`);
  }
  return out;
}

interface MenuView { items: string[]; box: Box; inside: boolean; closed: boolean }
const MENU_VIEW = `(function(){ var m=document.querySelector('[data-testid="more-menu"]'); if(!m) return null; var r=m.getBoundingClientRect(), vw=window.innerWidth, vh=window.innerHeight; return { items: [].slice.call(m.querySelectorAll('[role="menuitem"]')).map(function(x){ return (x.textContent||'').replace(/\\s+/g,' ').trim(); }), box:[r.left,r.top,r.width,r.height].map(function(n){ return Math.round(n*10)/10; }), inside: r.left>=-0.5 && r.right<=vw+0.5 && r.top>=-0.5 && r.bottom<=vh+0.5, closed:false }; })()`;
/** 打开 ⋯ 菜单并读它的项(入场动画结束后);不关。 */
async function openMore(ctx: StepContext): Promise<MenuView | null> {
  let view: MenuView | null = null;
  for (let attempt = 0; attempt < 3 && view === null; attempt += 1) {
    // 菜单开着时窗口一失焦就关;刚关掉设置面板时它归还焦点也会关掉紧接着打开的菜单 —— 所以先去焦点,没打开就再点
    await ctx.js(`(function(){ var a=document.activeElement; if(a instanceof HTMLElement && a!==document.body) a.blur(); return true; })()`);
    await ctx.sleep(120);
    await click(ctx, '[data-testid="more-menu-btn"]');
    if (!(await wait(ctx, 'more menu', `return {ok: !!document.querySelector('[data-testid="more-menu"] [role="menuitem"]'), detail:'open'};`, 1_500))[0]) continue;
    await ctx.sleep(240);
    view = (await ctx.js(MENU_VIEW)) as MenuView | null;
  }
  return view;
}
async function closeMore(ctx: StepContext): Promise<boolean> {
  await esc(ctx);
  return (await wait(ctx, 'more menu closed', `return {ok: !document.querySelector('[data-testid="more-menu"]'), detail:'closed'};`, 3_000))[0];
}
/** ⋯ 菜单打开着:读项 → 关上。 */
async function moreMenu(ctx: StepContext): Promise<MenuView | null> {
  const m = await openMore(ctx);
  if (m === null) return null;
  return { ...m, closed: await closeMore(ctx) };
}
/** 点 ⋯ 菜单里文字含 word 的项;恰好一项才点。返回这样的项有几项。 */
async function pickItem(ctx: StepContext, word: string): Promise<number> {
  return (await ctx.js(`(function(){ var it=[].slice.call(document.querySelectorAll('[data-testid="more-menu"] [role="menuitem"]')).filter(function(x){ return (x.textContent||'').indexOf(${JSON.stringify(word)})>=0; }); if(it.length===1) it[0].click(); return it.length; })()`)) as number;
}
/** ⋯ 菜单的内容:检查器钮那一项(「收起 / 展开上下文」)与更新那一项(带当前状态)只在并进去时有;并进去之后原来那一项更新不留在菜单里;菜单在窗口里、能关上。 */
function menuProblems(label: string, m: MenuView | null, locale: Locale, exp: { update: boolean; inspector: boolean }, dockOpen: boolean, phase: Phase): string[] {
  if (m === null) return [`${label}:⋯ 菜单没打开`];
  const w = WORD[locale];
  const out: string[] = [];
  if (!m.inside) out.push(`${label}:⋯ 菜单伸出窗口 ${fmtBox(m.box)}`);
  if (!m.closed) out.push(`${label}:⋯ 菜单没关上`);
  const count = (word: string): number => m.items.filter((t) => t.indexOf(word) >= 0).length;
  const hide = count(w.hide);
  const show = count(w.show);
  if (exp.inspector) { if (hide + show !== 1 || (dockOpen ? hide !== 1 : show !== 1)) out.push(`${label}:检查器钮并进了 ⋯ 菜单,菜单里应有一项「${dockOpen ? w.hide : w.show}」,现在:${m.items.join(' / ')}`); }
  else if (hide + show !== 0) out.push(`${label}:检查器钮在工具栏上,⋯ 菜单里不该再有「${w.hide} / ${w.show}」,现在:${m.items.join(' / ')}`);
  const phaseCount = phase === 'none' ? 0 : count(w[phase]);
  const phaseWord = phase === 'none' ? '' : w[phase];
  const oldCount = count(w.oldCheck) + count(w.oldInstall);
  if (exp.update) {
    if (phaseCount !== 1) out.push(`${label}:更新胶囊并进了 ⋯ 菜单,菜单里应恰有一项带当前状态「${phaseWord}」,现在:${m.items.join(' / ')}`);
    if (oldCount !== 0) out.push(`${label}:更新并进了 ⋯ 菜单后,原来那一项(「${w.oldCheck}」/「${w.oldInstall}」)不该再留着,现在:${m.items.join(' / ')}`);
  } else if (phase !== 'none') {
    if (phaseCount !== 0) out.push(`${label}:更新胶囊在工具栏上,⋯ 菜单里不该有「${phaseWord}」这一项,现在:${m.items.join(' / ')}`);
    if (oldCount !== 1) out.push(`${label}:更新胶囊在工具栏上时,⋯ 菜单里应有原来那一项更新(1 项),现在 ${oldCount} 项:${m.items.join(' / ')}`);
  }
  return out;
}

/** 逐档摆状态(换档时先把上一档撤干净):未连接、自动批准徽标、运行中、更新胶囊。返回没摆成的。 */
function levelStepper(ctx: StepContext, sid: string): { set: (level: string, update?: Phase) => Promise<string>; phase: (phase: Phase) => Promise<string>; done: () => Promise<string> } {
  let runId: string | null = null;
  let auto: boolean | null = null;
  let off = false;
  let phase: Phase = 'none';
  const turn = async (update: Phase): Promise<string> => {
    const notes: string[] = [];
    if (phase !== 'none' && !(await setUpdate(ctx, 'none'))) notes.push('更新胶囊没撤掉');
    phase = 'none';
    if (update !== 'none') { if (!(await setUpdate(ctx, update))) notes.push(`更新胶囊没置成 ${update}`); else phase = update; }
    return notes.join(';');
  };
  return {
    set: async (level, update = 'none') => {
      const spec = LEVELS.find((l) => l[0] === level) ?? LEVELS[0] as readonly [string, boolean, boolean, boolean];
      const [, run, wantAuto, wantOff] = spec;
      const notes: string[] = [];
      if ((await turn('none')) !== '') notes.push('上一档的更新胶囊没撤掉');
      if (runId !== null) { if (!(await runOff(ctx, sid, runId))) notes.push('运行状态没收掉'); runId = null; }
      // 先摆主机状态、再切自动批准:从未连接切回已连接时页面会向内核重读审批模式,假内核答的是 ask,会把刚切过去的冲掉;所以末尾再核一遍
      const reconnected = off && !wantOff;
      const h = await setHost(ctx, wantOff);
      if (!h[0]) notes.push(`主机状态没切过去:${h[1]}`);
      off = wantOff;
      // 自动批准按页面上的徽标核对(不凭上一次的结果):切回已连接后页面会向内核重读审批模式,假内核答的是 ask,而且晚几拍才落回来
      for (let tries = 0; tries < 3; tries += 1) {
        if (tries === 0 ? reconnected : true) await ctx.sleep(tries === 0 ? 250 : 150);
        const has = (await ctx.js(`!!document.querySelector('.toolbar-status .approval-badge')`)) === true;
        if (has === wantAuto) { auto = wantAuto; break; }
        const r = await setApproval(ctx, wantAuto ? 'auto' : 'ask');
        if (tries === 2 && !r[0]) notes.push(`自动批准没切过去:${r[1]}`);
      }
      if (auto !== wantAuto) notes.push(`自动批准没切过去(要 ${wantAuto ? '开' : '关'})`);
      if (run) { runId = await runOn(ctx, sid, level); if (runId === null) notes.push('运行状态没出现'); }
      if (update !== 'none') notes.push(await turn(update));
      return notes.filter(Boolean).join(';');
    },
    phase: turn,
    done: async () => { const notes: string[] = []; notes.push(await turn('none')); if (runId !== null) { if (!(await runOff(ctx, sid, runId))) notes.push('运行状态没收掉'); runId = null; } if (auto !== false) { const a = await setApproval(ctx, 'ask'); if (!a[0]) notes.push(`自动批准没切回来:${a[1]}`); auto = false; } if (off || true) { if (!(await setHost(ctx, false))[0]) notes.push('主机状态没切回来'); off = false; } return notes.filter(Boolean).join(';'); },
  };
}

/** 更新详情浮层(并进 ⋯ 之后挂在 ⋯ 钮下):在窗口里、里面是对应那一态的内容。 */
const POPOVER = (phase: 'downloading' | 'ready' | 'error', locale: Locale): string => `var p=document.querySelector('[data-testid="update-popover"]'); if(!p) return {ok:false, detail:'no popover'};
  var r=p.getBoundingClientRect(), vw=window.innerWidth, vh=window.innerHeight, inside=r.left>=-0.5 && r.right<=vw+0.5 && r.top>=-0.5 && r.bottom<=vh+0.5, t=(p.textContent||'').replace(/\\s+/g,' ');
  var has=${phase === 'downloading' ? `!!p.querySelector('.update-bar-fill') && !!p.querySelector('.update-progress-text') && t.indexOf('MB')>=0` : phase === 'ready' ? `!!p.querySelector('.update-restart') && t.indexOf('v0.3.0')>=0` : `!!p.querySelector('.update-retry') && t.indexOf(${JSON.stringify(WORD[locale].error)})>=0`};
  return {ok: inside && has, detail: 'box='+[r.left,r.top,r.width,r.height].map(function(n){ return Math.round(n*10)/10; }).join(',')+' inside='+inside+' text='+t.slice(0,80)};`;
/** 并进 ⋯ 的那两项点得到、动作对(560 宽、运行中 + 自动批准 + 更新):检查器钮那一项收起、再展开检查器;更新那一项点开的是胶囊那个浮层
 *  (挂在 ⋯ 钮下、在窗口里),里面是对应那一态的内容 —— 下载中有进度条;就绪有「重启更新」钮,点了触发安装(假环境里是空操作:浮层关上、更新还在);
 *  失败有错误明细与「重试」钮(只核到钮在、不点:点了会真的发起一次更新检查,主进程随后推来的状态会盖掉这一节后面的格子)。 */
async function mergeActions(ctx: StepContext, locale: Locale): Promise<{ text: string; problems: string[] }> {
  const w = WORD[locale];
  const bad: string[] = [];
  const out: string[] = [];
  const tag = `${LANG[locale]} 560 宽 并进 ⋯ 的入口`;
  const POP_GONE = (extra: string): string => `return {ok: !document.querySelector('[data-testid="update-popover"]')${extra}, detail: 'popover='+(document.querySelector('[data-testid="update-popover"]')?'open':'closed')};`;
  out.push(`起点:${String(await ctx.js(`(function(){ var tb=document.querySelector('.titlebar'); return 'innerWidth='+window.innerWidth+' merged='+tb.getAttribute('data-merged-update')+'/'+tb.getAttribute('data-merged-inspector')+' host='+tb.getAttribute('data-host'); })()`))}`);
  for (let round = 0; round < 2; round += 1) {
    const dockOpen = (await ctx.js(`!!document.querySelector('.dock')`)) as boolean;
    const word = dockOpen ? w.hide : w.show;
    const opened = await openMore(ctx);
    if (opened === null) { bad.push(`${tag}:⋯ 菜单没打开(量检查器那一项时)`); break; }
    const n = await pickItem(ctx, word);
    const toggled = await wait(ctx, 'dock toggled', `return {ok: ${dockOpen ? '!' : ''}!!document.querySelector('.dock'), detail: 'dock='+(document.querySelector('.dock') ? 'shown' : 'hidden')};`, 4_000);
    if (n !== 1 || !toggled[0]) bad.push(`${tag}:⋯ 菜单里点「${word}」应${dockOpen ? '收起' : '展开'}检查器(这样的项 ${n} 个;${toggled[1]};菜单:${opened.items.join(' / ')})`);
    out.push(`检查器那一项:点「${word}」→ ${dockOpen ? '收起' : '展开'}=${toggled[0]}`);
  }
  for (const phase of PHASES) {
    if (!(await setUpdate(ctx, phase))) bad.push(`${tag}:更新胶囊没置成 ${phase}`);
    const label = `${tag} 更新(${phase})`;
    const opened = await openMore(ctx);
    if (opened === null) { bad.push(`${label}:⋯ 菜单没打开`); continue; }
    const n = await pickItem(ctx, w[phase]);
    const pop = await wait(ctx, 'update popover', POPOVER(phase, locale), 4_000);
    if (n !== 1) bad.push(`${label}:⋯ 菜单里应恰有一项「${w[phase]}」(这样的项 ${n} 个):${opened.items.join(' / ')}`);
    if (!pop[0]) bad.push(`${label}:点那一项应打开更新详情浮层(在窗口里、含${phase === 'downloading' ? '进度' : phase === 'ready' ? '重启更新按钮与版本号' : '错误明细与重试'}):${pop[1]}`);
    out.push(`更新(${phase}):项 ${n} 个;浮层 ${pop[1]}`);
    if (!pop[0]) { await closeMore(ctx); continue; }
    if (phase === 'ready') {
      await ctx.js(`(function(){ var b=document.querySelector('[data-testid="update-popover"] .update-restart'); if(b) b.click(); return !!b; })()`);
      const after = await wait(ctx, 'after restart', `${POP_GONE(` && !!document.querySelector('.composer textarea') && document.querySelector('.titlebar').getAttribute('data-merged-update')==='true'`)}`, 6_000);
      if (!after[0]) bad.push(`${label}:点浮层里的「重启更新」后应关掉浮层、触发安装(更新还在、应用存活),现在 ${after[1]}`);
      out.push(`点「重启更新」后:${after[1]}`);
    } else {
      await esc(ctx);
      const closed = await wait(ctx, 'popover closed', POP_GONE(''), 3_000);
      if (!closed[0]) bad.push(`${label}:Esc 应关掉浮层,现在 ${closed[1]}`);
    }
  }
  await esc(ctx);
  return { text: out.join(' / '), problems: bad };
}

/** 监督者点名的矩阵:运行中 + 自动批准徽标 + 更新胶囊三态,在 560 / 700 / 820 / 900。 */
const MATRIX_WIDTHS: readonly number[] = [560, 700, 820, 900];
/** 量哪些格子:每一档 × 哪些宽度 × 更新胶囊哪几态(空数组 = 不带更新:检查器钮自己并进去的时候,⋯ 钭上不该有圆点)。 */
const PLAN: ReadonlyArray<readonly [string, readonly number[], readonly Phase[]]> = [
  ['both', MATRIX_WIDTHS, PHASES],
  ['auto', [560], PHASES],
  ['autoOff', [560, 700, 900], ['downloading']],
  ['bothOff', MATRIX_WIDTHS, ['downloading']],
  ['both', [560], []],
  ['auto', [560], []],
  ['bothOff', [560], []],
  ['neither', [560], PHASES],
  ['run', [560], PHASES],
  ['neitherOff', [560, 900], ['downloading']],
  ['runOff', [560, 900], ['downloading']],
];
/** 哪些格子要打开 ⋯ 菜单核对内容(并进去的两项在不在、原来那一项重不重复):560 宽,以及「运行中 + 自动批准」在每个宽度。 */
const readMenuAt = (level: string, width: number, phase: Phase): boolean => (level === 'both' && (phase === 'downloading' || width === 560)) || (width === 560 && (level === 'autoOff' || level === 'bothOff'));

/** 一遍(一种语言):矩阵 → 并进去的两项点得到、动作对(560 宽)→ 每个断点的两头。 */
async function mergePass(ctx: StepContext, locale: Locale): Promise<{ text: string; problems: string[] }> {
  const bad: string[] = [];
  const out: string[] = [];
  const s = await startSession(ctx, locale);
  if (!s.ok) return { text: '会话没开起来', problems: [`${LANG[locale]} 并进 ⋯ 菜单:会话没开起来:${s.why}`] };
  await finishRun(ctx, s.sid, s.runId, locale);
  const stepper = levelStepper(ctx, s.sid);
  const evidence = process.env.HMH_DESKTOP_UIVERIFY_EVIDENCE !== undefined;
  const dockOpen = (await ctx.js(`!!document.querySelector('.dock')`)) as boolean;
  const measure = async (tag: string, level: string, width: number, phase: Phase, menu: boolean): Promise<string[]> => {
    const v = await look(ctx);
    if (v === null || !v.ok) return [`${tag}:没量到(${v === null ? '没量到' : v.why})`];
    const exp = expectMerged(width, level, phase !== 'none');
    let p = problems(tag, v, null, true);
    const gap = gapOf(locale, level, width);
    if (gap > 0) {
      const more = v.items.find((it) => it.name === 'more');
      const over = more === undefined ? 0 : Math.round((right(more.box) - (v.vw - CONTROLS)) * 10) / 10;
      p = p.filter((x) => !x.includes('工具栏「more」伸进窗口控制区'));
      if (over > gap) p.push(`${tag}:⋯ 的右缘伸出 ${over}px 进窗口控制区(这个格子已知的缺口只到 6.5px;桌面级量过,⋯ 离第一个窗口控制钮的左缘还有 7.2px)`);
      out.push(`${tag}:已知缺口 —— ⋯ 的右缘伸出 ${over}px`);
    }
    p.push(...mergeProblems(tag, v, exp, phase !== 'none', level));
    out.push(`${tag}:${toolbarLine(v)}${v.moreDot !== null ? ` · 圆点 ${fmtBox(v.moreDot.box)}` : ''}`);
    if (menu) {
      const m = await moreMenu(ctx);
      p.push(...menuProblems(`${tag} ⋯ 菜单`, m, locale, exp, dockOpen, phase));
      if (m !== null) out.push(`${tag} ⋯ 菜单:${m.items.join(' / ')}`);
    }
    return p;
  };
  // 一个格子:量。UIVERIFY 下主进程不再自己做启动 30 秒的更新检查(index.ts),驱动摆的胶囊不会被盖掉,所以不重摆:更新不见了就直接报红
  const cell = async (tag: string, level: string, width: number, phase: Phase, menu: boolean): Promise<void> => {
    bad.push(...await measure(tag, level, width, phase, menu));
  };
  // HMH_DESKTOP_UIVERIFY_NARROW3_ONLY=bp:只量断点的两头(突变对照改断点数字时的快靶心),矩阵与动作不跑
  const quick = process.env.HMH_DESKTOP_UIVERIFY_NARROW3_ONLY === 'bp';
  for (const [level, widths, phases] of quick ? [] : PLAN) {
    const note = await stepper.set(level);
    for (const width of widths) {
      await narrowTo(ctx, width);
      for (const phase of phases.length === 0 ? ['none'] as const : phases) {
        const turned = await stepper.phase(phase);
        const tag = `${LANG[locale]} ${width} 宽 ${level}+更新(${phase})`;
        if (note !== '' || turned !== '') { bad.push(`${tag}:状态没摆全:${[note, turned].filter(Boolean).join(';')}`); continue; }
        await cell(tag, level, width, phase, readMenuAt(level, width, phase));
        if (evidence && level === 'both' && width === 560) out.push(`图=${await shoot(ctx, `main-560-running-auto-update-${phase}-dark-${locale}.png`)}`);
        if (evidence && locale === 'zh' && level === 'both' && width === 560 && phase === 'downloading' && await openMore(ctx) !== null) {
          await ctx.sleep(200);
          out.push(`图=${await evidenceShot(ctx, 'main-560-more-menu-merged-dark-zh.png')}`);
          await closeMore(ctx);
        }
      }
    }
  }
  let actions: { text: string; problems: string[] } = { text: quick ? '只量断点的两头,没量' : '没量', problems: [] as string[] };
  if (!quick) {
    const noteA = await stepper.set('both', 'downloading');
    await narrowTo(ctx, 560);
    actions = noteA === '' ? await mergeActions(ctx, locale) : { text: '没量', problems: [`${LANG[locale]} 560 宽 并进 ⋯ 的入口:状态没摆全:${noteA}`] };
    bad.push(...actions.problems);
    out.push(`${LANG[locale]} 560 宽 并进 ⋯ 的两项点得到、动作对:${actions.text}`);
  }
  const edges: string[] = [];
  for (const [level] of LEVELS) {
    let note = '';
    for (const entry of ['update', 'inspector', 'text'] as const) {
      const at = entry === 'text' ? TEXT_AT[level] ?? 0 : MERGE_AT[entry][level] ?? 0;
      if (at <= 0) continue;
      if (note === '') note = await stepper.set(level, 'downloading');
      if (note !== '') { bad.push(`${LANG[locale]} ${level}:状态没摆全:${note}`); break; }
      for (const w of [at, at - 1]) {
        await narrowTo(ctx, w);
        const tag = `${LANG[locale]} ${level} ${w} 宽(${entry === 'update' ? '更新胶囊' : entry === 'inspector' ? '检查器钮' : '连接状态文字'}的断点 ${at} 的${w === at ? '上' : '下'}一头)`;
        await cell(tag, level, w, 'downloading', false);
      }
    }
    edges.push(`${level}:更新 ${MERGE_AT.update[level] ?? 0} / 检查器 ${MERGE_AT.inspector[level] ?? 0} / 状态文字 ${TEXT_AT[level] ?? 0}`);
  }
  const rest = await stepper.done();
  if (rest !== '') bad.push(`${LANG[locale]} 并进 ⋯ 菜单:最后一档没撤干净:${rest}`);
  return { text: `${out.join('\n')}\n${LANG[locale]} 断点(窗口宽;窄于它就并 / 收):${edges.join(';')}`, problems: bad };
}

/* ===================== NARROW3:尾随区放不下时并进 ⋯ 菜单 ===================== */
type Phase = 'none' | 'downloading' | 'ready' | 'error';
const UPDATE_READY: Record<string, unknown> = { ...UPDATE_SILENT, latest: 'v0.3.0', downloaded: true, notes: '修复若干问题', channel: 'atomgit(国内)' };
const UPDATE_ERROR: Record<string, unknown> = { ...UPDATE_SILENT, error: '全部检查通道失败(直连:超时(8s); atomgit(国内):HTTP 502; gh-proxy:超时(10s))' };
const UPDATE_STATE: Record<Phase, Record<string, unknown>> = { none: UPDATE_SILENT, downloading: UPDATE_DOWNLOADING, ready: UPDATE_READY, error: UPDATE_ERROR };
/** 把更新胶囊置成某一态(主进程直发 update:state)。并进 ⋯ 菜单之后胶囊不在工具栏上,所以等的是「工具栏报已并进去」,或「胶囊在、是这一态」。 */
async function setUpdate(ctx: StepContext, phase: Phase): Promise<boolean> {
  ctx.win.webContents.send('update:state', UPDATE_STATE[phase]);
  const shown = phase !== 'none';
  return (await wait(ctx, `update ${phase}`, `var b=document.querySelector('[data-testid="update-banner"]'), tb=document.querySelector('.titlebar'), merged= !!tb && tb.getAttribute('data-merged-update')==='true'; return {ok: ${shown ? `merged || (!!b && b.classList.contains(${JSON.stringify(phase)}))` : `!b && !merged`}, detail: 'pill='+(b ? b.className : 'none')+' merged='+merged};`, shown ? 4_000 : 1_500))[0];
}
/** 自动批准徽标(真实内核下审批模式是 auto 时工具栏上有;假数据模式没有,照 Toolbar 的结构临时注入,撤掉用 INJECT_OFF)。 */
const BADGE_ON = `(function(){ var st=document.querySelector('.toolbar-status'); if(!st || st.querySelector('.approval-badge')) return false; var b=document.createElement('button'); b.type='button'; b.className='icon-btn approval-badge'; b.setAttribute('aria-label','auto-approve'); b.setAttribute('data-uvinject','badge'); var ic=document.createElement('span'); ic.className='hmh-icon'; ic.style.background='currentColor'; b.appendChild(ic); st.appendChild(b); return true; })()`;
/** 同一个会话上开一个任务 / 收掉:工具栏进出「运行中」。 */
async function runOn(ctx: StepContext, sid: string, tag: string): Promise<string | null> {
  const runId = `narrow3-${tag}-${Date.now()}`;
  if ((await ctx.fakeEmit?.(sid, runId, 'run.started', { task: tag, mode: 'auto' })) !== true) return null;
  return (await wait(ctx, 'run chip', `return {ok: !!document.querySelector('[data-testid="run-chip"]'), detail:'busy'};`, 4_000))[0] ? runId : null;
}
async function runOff(ctx: StepContext, sid: string, runId: string): Promise<boolean> {
  await ctx.fakeEmit?.(sid, runId, 'run.completed', { text: '', turns: 1, toolUses: 0 });
  return (await wait(ctx, 'run chip gone', `return {ok: !document.querySelector('[data-testid="run-chip"]'), detail:'idle'};`, 5_000))[0];
}
/** 自动批准开 / 关 —— 与用户同一条路:打开设置 › 审批,点分段控件里那一项(页面随即切换;假内核不收这份设置,但和真实操作一样不挡界面切换)。
 *  徽标由组件自己渲染 —— 并进 ⋯ 的断点按「尾随区里有没有自动批准徽标」分档,组件得知道,所以不能往 DOM 里注入。 */
async function setApproval(ctx: StepContext, mode: 'ask' | 'auto'): Promise<Pair> {
  if ((await ctx.js(`!!document.querySelector('.toolbar-status .approval-badge')`)) === (mode === 'auto')) return [true, 'already'];
  await globalKey(ctx, { key: ',', ctrlKey: true });
  const opened = await wait(ctx, 'settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 5_000);
  if (!opened[0]) return opened;
  await ctx.clickTab(SETTINGS, 'approval');
  const hit = String(await ctx.js(`(function(){ var seg=document.querySelector('${SETTINGS} [data-testid="set-approval"]'); if(!seg) return '没有审批模式的分段控件'; var b=seg.querySelectorAll('button')[${mode === 'auto' ? 1 : 0}]; if(!b) return '没有那一项'; b.click(); return 'clicked'; })()`));
  await esc(ctx);
  await wait(ctx, 'settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
  const shown = await wait(ctx, `approval ${mode}`, `var b=document.querySelector('.toolbar-status .approval-badge'); return {ok: ${mode === 'auto' ? '!!b' : '!b'}, detail: 'badge='+(b ? 'shown' : 'none')};`, 5_000);
  return shown[0] ? shown : [false, `${shown[1]}(${hit})`];
}
/** 未连接 / 已连接:假内核总是已连接,所以由主进程经既有的 bridge:host-state 推一个状态给页面(只在 UIVERIFY 里用;
 *  取 restarting —— 内核子进程退出后主进程真的会推这一个,状态文字「重启中」/「Restarting」;lastError 进提示气泡)。 */
async function setHost(ctx: StepContext, off: boolean): Promise<Pair> {
  ctx.win.webContents.send('bridge:host-state', off ? 'restarting' : 'ready', off ? { restartCount: 1, lastError: 'child exited with code 1' } : { restartCount: 0 });
  return wait(ctx, `host ${off ? 'off' : 'on'}`, `var tb=document.querySelector('.titlebar'), l=document.querySelector('.host-label'), d=document.querySelector('.host-dot'); return {ok: !!tb && tb.getAttribute('data-host')==='${off ? 'off' : 'on'}', detail: 'host='+(tb ? tb.getAttribute('data-host') : '?')+' label='+(l ? l.textContent : 'none')+' dot='+(d ? d.className : 'none')};`, 4_000);
}

/** 量断点用(只在 HMH_DESKTOP_UIVERIFY_NARROW3_SCAN=1 时跑,只记不断言)。三种摆法:不并 / 并了更新胶囊 / 更新胶囊与检查器钮都并了。
 *  「并了」用临时样式表把那两个入口藏起来模拟(量完撤掉),所以断点填进去前后量出来是同一组数;
 *  未连接 + 运行中那一档按最终规则摆:状态文字收起、红点留下。 */
const STAGES = ['不并', '并更新胶囊', '并更新胶囊与检查器钮'] as const;
const STAGE_CSS = (stage: number): string => `(function(){ var id='uv-n3-stage', s=document.getElementById(id); if(!s){ s=document.createElement('style'); s.id=id; document.head.appendChild(s); }
  s.textContent='@media (max-width: 899px){ .titlebar:has([data-testid="run-chip"]) .host-label{display:none !important} .titlebar:has([data-testid="run-chip"])[data-host="off"] .toolbar-status .host-dot{display:block !important} }' + ${stage >= 1 ? `'[data-testid="update-banner"]{display:none !important}'` : `''`} + ${stage >= 2 ? `'[data-testid="inspector-toggle"]{display:none !important}'` : `''`};
  return true; })()`;
/** 左边的占用只在这四段里各自不变(560–709 标题不显示;710–799 标题 + 圆点徽标;800–899 标题 + 文字徽标;900–1100),放不放得下在每一段里才随宽度单调,所以逐段二分。 */
const REGIMES: ReadonlyArray<readonly [number, number]> = [[560, 709], [710, 799], [800, 899], [900, 1100]];
async function fitsAt(ctx: StepContext, label: string, w: number): Promise<boolean> {
  if (!(await narrowTo(ctx, w))[0]) return false;
  const v = await look(ctx);
  return v !== null && v.ok && problems(`${label} @${w}`, v, null, true).length === 0;
}
/** 这一段里最小放得下的宽度;整段都放不下 = null。 */
async function regimeFit(ctx: StepContext, label: string, lo: number, hi: number): Promise<number | null> {
  if (!(await fitsAt(ctx, label, hi))) return null;
  if (await fitsAt(ctx, label, lo)) return lo;
  let a = lo;
  let b = hi;
  while (b - a > 1) {
    const m = Math.floor((a + b) / 2);
    if (await fitsAt(ctx, label, m)) b = m; else a = m;
  }
  return b;
}
/** 每一组状态(运行中 × 自动批准徽标 × 未连接,带不带更新胶囊)在三种摆法下各段的数;「窄于 N 要并」= 各段里最大的放不下的宽度 + 1。 */
async function overflowScan(ctx: StepContext, sid: string, locale: Locale): Promise<string> {
  const out: string[] = [];
  for (const run of [false, true]) for (const auto of [false, true]) for (const off of [false, true]) {
    const name = `${run ? '运行中' : '空闲'}+${auto ? '自动批准' : '无徽标'}+${off ? '未连接' : '已连接'}`;
    const host = await setHost(ctx, off);
    if (auto) await ctx.js(BADGE_ON);
    const runId = run ? await runOn(ctx, sid, 'scan') : null;
    for (const withUpdate of [false, true]) {
      await setUpdate(ctx, withUpdate ? 'downloading' : 'none');
      const cells: string[] = [];
      for (const stage of withUpdate ? [0, 1, 2] : [0, 2]) {
        await ctx.js(STAGE_CSS(stage));
        const per: string[] = [];
        for (const [lo, hi] of REGIMES) {
          const m = await regimeFit(ctx, `${LANG[locale]} ${name}${withUpdate ? '+更新' : ''} ${STAGES[stage]}`, lo, hi);
          per.push(`${lo}–${hi}: ${m === null ? '放不下' : m}`);
        }
        cells.push(`${STAGES[stage]}[${per.join('、')}]`);
      }
      await ctx.js(STAGE_CSS(0));
      // 改前的样子:560 宽、什么都不并时工具栏从左到右的盒子(过了不过都记)
      await narrowTo(ctx, 560);
      const bare = await look(ctx);
      out.push(`${LANG[locale]} ${name}${withUpdate ? '+更新' : ''}:${cells.join(';')};560 宽不并:${bare === null || !bare.ok ? '没量到' : toolbarLine(bare)}${withUpdate ? '' : '(更新那一项不适用)'}`);
    }
    if (runId !== null) await runOff(ctx, sid, runId);
    if (auto) await ctx.js(INJECT_OFF);
    if (!host[0]) out.push(`${LANG[locale]} ${name}:主机状态没切过去:${host[1]}`);
  }
  await setHost(ctx, false);
  return out.join('\n');
}

/** 语言:经 ⋯ 菜单的「语言」子菜单切换(与用户路径一致)。菜单开着时窗口一失焦就关(别的窗口叠上来就会这样),所以最多试三次。 */
async function setLocale(ctx: StepContext, label: string, expect: string): Promise<Pair> {
  let last: Pair = [false, 'skipped'];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) {
      await esc(ctx);
      await wait(ctx, 'menus closed', `return {ok: !document.querySelector('[role="menu"]'), detail:'closed'};`, 3_000);
    }
    last = await setLocaleOnce(ctx, label, expect);
    if (last[0]) return last;
  }
  return last;
}
async function setLocaleOnce(ctx: StepContext, label: string, expect: string): Promise<Pair> {
  await click(ctx, '[data-testid="more-menu-btn"]');
  const more = await wait(ctx, 'more menu', `return {ok: !!document.querySelector('[data-testid="more-menu"] [role="menuitem"][aria-haspopup="menu"]'), detail:'open'};`, 3_000);
  if (!more[0]) return more;
  await ctx.js(`(function(){ var it=document.querySelector('[data-testid="more-menu"] [role="menuitem"][aria-haspopup="menu"]'); if(it) it.click(); return !!it; })()`);
  const pick = `(function(){ var ms=[].slice.call(document.querySelectorAll('[role="menu"]')), sub=ms[ms.length-1]; return sub ? [].slice.call(sub.querySelectorAll('[role="menuitem"]')).find(function(x){ return x.textContent.trim()===${JSON.stringify(label)}; }) : null; })()`;
  const sub = await wait(ctx, 'language submenu', `var it=${pick}; return {ok: !!it, detail:'items='+(it ? it.textContent : 'none')};`, 3_000);
  if (!sub[0]) return sub;
  await ctx.js(`(function(){ var it=${pick}; if(it) it.click(); return !!it; })()`);
  return wait(ctx, `locale ${label}`, `var b=document.querySelector('.titlebar .new-session-group .new-session'); return {ok: !!b && b.textContent===${JSON.stringify(expect)}, detail: 'btn='+(b ? b.textContent : 'none')};`, 5_000);
}
const SETTINGS = '[data-testid="settings-panel"]';
/** 主题:设置 › 外观 里点一个选项(浅色 / 深色 / 跟随系统)。 */
async function setTheme(ctx: StepContext, zh: string, en: string, want: string): Promise<Pair> {
  await globalKey(ctx, { key: ',', ctrlKey: true });
  const opened = await wait(ctx, 'settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 5_000);
  if (!opened[0]) return opened;
  await ctx.clickTab(SETTINGS, 'appearance');
  const hit = await ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('${SETTINGS} [data-testid="set-theme"] button')).find(function(x){ var t=x.textContent.trim(); return t===${JSON.stringify(zh)}||t===${JSON.stringify(en)}; }); if(b) b.click(); return !!b; })()`);
  await esc(ctx);
  await wait(ctx, 'settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
  return hit === true ? wait(ctx, `theme ${want}`, `return {ok: document.documentElement.dataset.theme===${JSON.stringify(want)}, detail: 'theme='+document.documentElement.dataset.theme};`, 5_000) : [false, `没有「${zh} / ${en}」这个主题选项`];
}
/** 把主题偏好还原成开工时的样子(浅色 / 深色 / 跟随系统)。 */
function restoreTheme(ctx: StepContext, pref0: string | null, theme0: string): Promise<Pair> {
  const [zh, en, want] = pref0 === 'light' ? ['浅色', 'Light', 'light'] : pref0 === 'dark' ? ['深色', 'Dark', 'dark'] : ['跟随系统', 'System', theme0];
  return setTheme(ctx, zh, en, want);
}

export async function runMainNarrowSteps(ctx: StepContext): Promise<void> {
  const { step, js } = ctx;
  const [w0, h0] = ctx.win.getSize();
  const [mw0, mh0] = ctx.win.getMinimumSize();
  const vw0 = (await js(`window.innerWidth`)) as number;
  const pref0 = (await js(`localStorage.getItem('hmh.theme')`)) as string | null;
  const theme0 = (await js(`document.documentElement.dataset.theme`)) as string;
  const sidebarPref0 = (await js(`localStorage.getItem('hmh.sidebarCollapsed')`)) as string | null;
  const locale0 = (await js(`localStorage.getItem('hmh.locale')`)) as string | null;
  let dockOpen0 = true;
  try {
    // 起点归一:重载 → 收掉向导与演示指引;检查器开着(关着的原样记下,末尾恢复);重载后没有会话
    await reloadPage(ctx);
    await dismissWizard(ctx);
    await wait(ctx, 'host dot on', `var d=document.querySelector('.host-dot'); return {ok: !!d && d.classList.contains('on'), detail: d ? d.className : 'no dot'};`, 20_000);
    await dismissGuide(ctx);
    await wait(ctx, 'guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 5_000);
    dockOpen0 = await js(`!!document.querySelector('.dock')`);
    if (!dockOpen0) await click(ctx, '[data-testid="inspector-toggle"]');
    if (sidebarPref0 === '1') await click(ctx, '.titlebar > .icon-btn');
    const begin = await wait(ctx, 'main ready, no session', NO_SESSION, 8_000);
    if (!begin[0]) {
      await step('主界面(窄窗):起点 —— 重载后是没有会话的空状态', async () => begin);
      return;
    }
    if (process.env.HMH_DESKTOP_UIVERIFY_NARROW3_SCAN === '1') {
      // 只量断点(HMH_DESKTOP_UIVERIFY_NARROW3_SCAN=1):量完就回,下面四步不跑
      const s = await startSession(ctx, 'zh');
      const text: string[] = [];
      if (s.ok) {
        await finishRun(ctx, s.sid, s.runId, 'zh');
        text.push(await overflowScan(ctx, s.sid, 'zh'));
        const toEn = await setLocale(ctx, 'English', 'New session');
        if (toEn[0]) {
          text.push(await overflowScan(ctx, s.sid, 'en'));
          const back = await setLocale(ctx, '中文', '新建会话');
          if (!back[0]) text.push(`切回中文:${back[1]}`);
        } else text.push(`切到 English:${toEn[1]}`);
      }
      await narrowTo(ctx, 1100);
      await step('主界面(窄窗 · 量断点;只在 HMH_DESKTOP_UIVERIFY_NARROW3_SCAN=1 时跑,只记不断言):尾随区每一组状态 × 三种摆法,窗口宽 560–1100 分四段各二分出最小放得下的宽度', async () => [s.ok, s.ok ? text.join('\n') : `会话没开起来:${s.why}`]);
      return;
    }
    if (process.env.HMH_DESKTOP_UIVERIFY_NARROW3_ONLY === 'merge') {
      // 只跑「并进 ⋯ 菜单」那一遍的一种语言(HMH_DESKTOP_UIVERIFY_NARROW3_ONLY=merge;=bp 只量断点的两头):给突变对照当靶心
      const r = await mergePass(ctx, 'zh');
      await narrowTo(ctx, 1100);
      await step('主界面(窄窗 · 只跑并进 ⋯ 菜单那一遍,中文;HMH_DESKTOP_UIVERIFY_NARROW3_ONLY=merge 时)', async () => [r.problems.length === 0, `${r.text}\n没做到的:${r.problems.join(';') || '无'}`]);
      return;
    }

    await step('主界面(窄窗 · 没有会话):窗口 560 / 700 / 820 / 1100 × 640 → 没有会话时底部检查器抽屉(窗口宽 ≤ 1100;页签条 + 分组)占满窗口宽、窗口里没有一块没被主界面盖到(默认材质档下抽屉里的像素全不透明);工具栏每个元素都在窗口里、不进窗口控制区、尾随区靠右、两两不重叠、文档不横向溢出,窄窗规则成立(窗口宽 < 800 徽标只留圆点;< 710 标题与 ▾ 收起、模型只留图标;< 900 模型弹出按钮最宽 172);侧栏(821–1100)不伸出自己那一列;空状态与输入卡完整、不出横向滚动;断点的两头各量一次(800 / 799、710 / 709)与一个长模型名(820 宽);中文、英文各量一遍,深色各截一张;另记:对照 1280(右栏检查器)与参考 360 / 480', async () => {
      const zh = await emptyPass(ctx, [...WIDTHS, CONTROL, ...REF_WIDTHS], 'zh', true);
      const pairsZh = await breakPairs(ctx, 'zh');
      await narrowTo(ctx, 560);
      const toEn = await setLocale(ctx, 'English', 'New session');
      const en = toEn[0] ? await emptyPass(ctx, [...WIDTHS, CONTROL, ...REF_WIDTHS], 'en', false) : [];
      const pairsEn = toEn[0] ? await breakPairs(ctx, 'en') : { text: '没量', problems: [] };
      const toZh = await setLocale(ctx, '中文', '新建会话');
      const must = [...zh.filter((r) => r.width !== 480 && r.width !== 360).flatMap((r) => probeProblems(r, true)), ...en.filter((r) => r.width !== 480 && r.width !== 360).flatMap((r) => probeProblems(r, true)), ...pairsZh.problems, ...pairsEn.problems, ...(toEn[0] ? [] : [`切到 English:${toEn[1]}`]), ...(toZh[0] ? [] : [`切回中文:${toZh[1]}`])];
      const refs = [...zh, ...en].filter((r) => r.width === 480 || r.width === 360);
      return [must.length === 0, `${zh.map(probeLine).join('\n')}\n${en.map(probeLine).join('\n')}\n断点的两头(没有会话):中文 ${pairsZh.text};英文 ${pairsEn.text}\n参考(只记不断言):${refs.map((r) => line(`${LANG[r.locale]} ${r.width} 没有会话`, r.empty)).join(';')};参考档里没做到的(只记):${refs.flatMap((r) => probeProblems(r, false)).join(';') || '无'};证据图:${shotsOf(zh)};没做到的:${must.join(';') || '无'}`];
    });

    await step('主界面(窄窗 · 空状态副标题):窗口宽 ≤ 820 时侧栏已收成抽屉 → 中文「新建一个会话,或打开会话列表」/ 英文 Start a new session, or open the session list;1100 宽原文一字不变', async () => {
      const read = async (): Promise<string> => String(await ctx.js(`(function(){ var e=document.querySelector('.stream-empty-text'); return e ? e.textContent : ''; })()`));
      const WANT = { zh: { narrow: '新建一个会话,或打开会话列表', wide: '新建一个会话,或从左侧选择' }, en: { narrow: 'Start a new session, or open the session list', wide: 'Create a session, or pick one from the left' } };
      const out: string[] = [];
      let bad = 0;
      let switched = true;
      for (const locale of ['zh', 'en'] as const) {
        if (locale === 'en') { const sw = await setLocale(ctx, 'English', 'New session'); if (!sw[0]) { out.push(`切到 English:${sw[1]}`); bad += 1; switched = false; break; } }
        for (const w of WIDTHS) {
          await narrowTo(ctx, w);
          const want = w <= SIDEBAR_BREAK ? WANT[locale].narrow : WANT[locale].wide;
          // 刚跨过 820 断点时页面还在按新的窗口宽度重排(窄 → 宽 / 宽 → 窄各有一拍),等文案落定再判
          const got = await wait(ctx, `副标题 ${locale} ${w}`, `var e=document.querySelector('.stream-empty-text'); var t=e ? e.textContent : ''; return {ok: t===${JSON.stringify(want)}, detail: t};`, 3_000);
          const text = got[0] ? want : await read();
          if (text !== want) bad += 1;
          out.push(`${locale} ${w}:${text === want ? 'OK' : `应为「${want}」,现在是「${text}」`}`);
        }
      }
      const back = switched ? await setLocale(ctx, '中文', '新建会话') : null;
      if (back !== null && !back[0]) { bad += 1; out.push(`切回中文:${back[1]}`); }
      return [bad === 0, `${out.join(';')}`];
    });

    await step('主界面(窄窗 · 打开会话与运行中):同样四个宽度 → 运行中(状态胶囊 + 停止钮)与跑完之后(消息流 + 输入卡):工具栏每个元素都在窗口里、不进窗口控制区、尾随区靠右、两两不重叠、文档不横向溢出;窗口宽 < 900 且运行中 → 标题区(标题、▾、徽标)与连接状态点让给运行状态;检查器抽屉占满窗口宽、窗口里没有一块没被主界面盖到;消息流 / 输入卡完整、不出横向滚动;运行中的两头(900 不让位 / 899 让位)与最挤的一组状态(900 宽:长模型名 + 自动批准徽标 + 更新胶囊 + 运行中)各量一次;中文、英文各量一遍,深色各截一张', async () => {
      const zh = await sessionPass(ctx, WIDTHS, 'zh', true);
      const edgesZh = await runningEdges(ctx, 'zh');
      await narrowTo(ctx, 560);
      const toEn = await setLocale(ctx, 'English', 'New session');
      const en = toEn[0] ? await sessionPass(ctx, WIDTHS, 'en', false) : [];
      const edgesEn = toEn[0] ? await runningEdges(ctx, 'en') : { text: '没量', problems: [] };
      const toZh = await setLocale(ctx, '中文', '新建会话');
      const must = [...zh.flatMap((r) => probeProblems(r, true)), ...en.flatMap((r) => probeProblems(r, true)), ...edgesZh.problems, ...edgesEn.problems, ...(toEn[0] ? [] : [`切到 English:${toEn[1]}`]), ...(toZh[0] ? [] : [`切回中文:${toZh[1]}`])];
      return [must.length === 0, `${zh.map(probeLine).join('\n')}\n${en.map(probeLine).join('\n')}\n运行中的两头与最挤的一组:中文 ${edgesZh.text};英文 ${edgesEn.text}\n证据图:${shotsOf(zh)};没做到的:${must.join(';') || '无'}`];
    });

    await step('主界面(窄窗 560 · 浅色、浮层、抽屉侧栏、最吃紧的一组状态):560 宽浅色截一张;浮层(命令面板 / 快捷键 / ⋯ / 文档 / 工作区 / 模型菜单 / 提示条)不出窗口、能关上;抽屉侧栏(560 / 700 / 820)打开后带遮罩、在窗口里,关上后主界面与打开前逐项相同;另记(只记不断言):未配置模型服务的提示胶囊 + 自动批准徽标 + 更新胶囊 + 运行中(尾随区最满的那一组改到下一步断言)', async () => {
      await narrowTo(ctx, 560);
      const toLight = await setTheme(ctx, '浅色', 'Light', 'light');
      let light = `没切到浅色:${toLight[1]}`;
      let sid = '';
      if (toLight[0]) {
        const s = await startSession(ctx, 'zh');
        if (s.ok) {
          await finishRun(ctx, s.sid, s.runId, 'zh');
          light = await shoot(ctx, 'main-560-session-light.png');
          sid = s.sid;
        } else light = `会话没开起来:${s.why}`;
        const back = await restoreTheme(ctx, pref0, theme0);
        light += back[0] ? '' : `;主题没还原:${back[1]}`;
      }
      const overlaysZh = await overlayProbe(ctx, true);
      const drawers: Array<{ width: number; d: Drawer }> = [];
      for (const width of [560, 700, 820]) {
        await narrowTo(ctx, width);
        drawers.push({ width, d: await drawerProbe(ctx, await look(ctx)) });
      }
      await narrowTo(ctx, 560);
      const loadedZh = sid === '' ? null : await loadedProbe(ctx, sid, 'zh', 'noProvider');
      const toEn = await setLocale(ctx, 'English', 'New session');
      const overlaysEn = toEn[0] ? await overlayProbe(ctx, false) : [];
      const loadedEn = toEn[0] && sid === '' ? null : toEn[0] ? await loadedProbe(ctx, sid, 'en', 'noProvider') : null;
      const toZh = await setLocale(ctx, '中文', '新建会话');
      const must = [...overlayProblems('中文', overlaysZh), ...overlayProblems('英文', overlaysEn), ...drawers.flatMap(({ width, d }) => drawerProblems('中文', width, d)), ...(toLight[0] ? [] : [`浅色:${toLight[1]}`]), ...(toEn[0] ? [] : [`切到 English:${toEn[1]}`]), ...(toZh[0] ? [] : [`切回中文:${toZh[1]}`])];
      const loaded = (r: { view: View | null; note: string } | null): string => (r === null ? '没量' : line('', r.view) + `(${r.note})`);
      return [must.length === 0, `浮层(560 宽):中文 ${overlayLine(overlaysZh) || '没量'};英文 ${overlayLine(overlaysEn) || '没量'};抽屉侧栏:${drawers.map(({ width, d }) => drawerLine('中文', width, d)).join(' / ')}
        最吃紧的一组状态(只记不断言):中文${loaded(loadedZh)} / 英文${loaded(loadedEn)};浅色图:${light};没做到的:${must.join(';') || '无'}`];
    });

    await step('主界面(窄窗 · 尾随区放不下时并进 ⋯ 菜单):窗口 560 / 700 / 820 / 900 × 运行中 + 自动批准徽标 + 更新胶囊(下载中 / 就绪 / 失败),另 560 宽的其余各档、未连接各档(560 / 700 / 820 / 900)→ 工具栏每个元素都在窗口里、不进窗口控制区、两两不重叠,模型弹出按钮不小于 48;并进 ⋯ 的先后与断点成立(先更新胶囊、再检查器钮;⋯ 钮上只在更新并进去时有一个 6×6 的强调色圆点;未连接时状态文字放不下就收起、红点始终在);⋯ 菜单里并进去的两项在 / 不在、原来那一项更新不重复、菜单不出窗口;断点的两头各量一次;并进去的两项点得到、动作对(560 宽);中文、英文各量一遍,深色各截证据图', async () => {
      const zh = await mergePass(ctx, 'zh');
      await narrowTo(ctx, 560);
      const toEn = await setLocale(ctx, 'English', 'New session');
      const en = toEn[0] ? await mergePass(ctx, 'en') : null;
      const toZh = await setLocale(ctx, '中文', '新建会话');
      const must = [...zh.problems, ...(en === null ? [`切到 English:${toEn[1]}`] : en.problems), ...(toZh[0] ? [] : [`切回中文:${toZh[1]}`])];
      return [must.length === 0, `${zh.text}\n${en === null ? '英文:没量' : en.text}\n没做到的:${must.join(';') || '无'}`];
    });

    await step('主界面(窗口高 600 · 560×600 与 820×600;生产环境的最小高):没有会话与打开会话各量一遍 → 底部检查器抽屉贴着窗口下沿、高不超过 40vh(240);中栏的下沿就是抽屉的上沿(消息流再高也只在自己里面滚动,抽屉与消息流都垫高后也一样);输入卡、发送钮、footnote 完整、在抽屉上方;文档不横向溢出;中文、英文各量一遍,打开会话的深色各截一张', async () => {
      const low: Probe[] = [];
      const switched: string[] = [];
      for (const locale of ['zh', 'en'] as const) {
        await narrowTo(ctx, 560, SHORT);
        const to = locale === 'zh' ? [true, ''] : await setLocale(ctx, 'English', 'New session');
        if (!to[0]) { switched.push(`切到 English:${to[1]}`); break; }
        low.push(...await emptyPass(ctx, [560, 820], locale, false, SHORT));
        for (const width of [560, 820]) {
          low.push(...await sessionPass(ctx, [width], locale, false, SHORT));
          if (process.env.HMH_DESKTOP_UIVERIFY_EVIDENCE !== undefined) low[low.length - 1]?.shots.push(await shoot(ctx, `main-${width}x600-session-dark-${locale}.png`));
        }
      }
      const back = (await js(`localStorage.getItem('hmh.locale')`)) === 'en' ? await setLocale(ctx, '中文', '新建会话') : [true, ''] as Pair;
      const must = [...low.flatMap((r) => probeProblems(r, true)), ...switched, ...(back[0] ? [] : [`切回中文:${back[1]}`])];
      return [must.length === 0, `${low.map(probeLine).join('\n')}\n证据图:${shotsOf(low)};没做到的:${must.join(';') || '无'}`];
    });

    await step('主界面(窗口宽 1101 / 1180 / 1279 抽查;底部抽屉已换回右栏、工具栏仍是窄窗规则):打开会话与运行中 → 没有元素伸出窗口(文档不横向溢出;工具栏每个元素在窗口里、不进窗口控制区、不重叠;右侧检查器 360 宽、从工具栏下沿到底);运行中 + 自动批准 + 更新胶囊在这一段不并进 ⋯ 菜单、放得下;中文、英文各量一遍', async () => {
      const wide: Probe[] = [];
      const tops: string[] = [];
      const bad: string[] = [];
      for (const locale of ['zh', 'en'] as const) {
        const to = locale === 'zh' ? [true, ''] : await setLocale(ctx, 'English', 'New session');
        if (!to[0]) { bad.push(`切到 English:${to[1]}`); break; }
        wide.push(...await sessionPass(ctx, [1101, 1180, 1279], locale, false));
        const s = await startSession(ctx, locale);
        if (!s.ok) { bad.push(`${LANG[locale]} 1101–1279:会话没开起来:${s.why}`); continue; }
        await finishRun(ctx, s.sid, s.runId, locale);
        const stepper = levelStepper(ctx, s.sid);
        const note = await stepper.set('both', 'downloading');
        for (const width of [1101, 1279]) {
          await narrowTo(ctx, width);
          const tag = `${LANG[locale]} ${width} 宽 运行中+自动批准+更新`;
          const v = await look(ctx);
          if (v === null || !v.ok) { bad.push(`${tag}:没量到`); continue; }
          bad.push(...problems(tag, v, null, true), ...mergeProblems(tag, v, { update: false, inspector: false }, true, 'both'), ...(note === '' ? [] : [`${tag}:状态没摆全:${note}`]));
          tops.push(`${tag}:${toolbarLine(v)}`);
        }
        const rest = await stepper.done();
        if (rest !== '') bad.push(`${LANG[locale]} 1101–1279:最后一档没撤干净:${rest}`);
      }
      const back = (await js(`localStorage.getItem('hmh.locale')`)) === 'en' ? await setLocale(ctx, '中文', '新建会话') : [true, ''] as Pair;
      const must = [...wide.flatMap((r) => probeProblems(r, true)), ...bad, ...(back[0] ? [] : [`切回中文:${back[1]}`])];
      return [must.length === 0, `${wide.map(probeLine).join('\n')}\n${tops.join('\n')}\n没做到的:${must.join(';') || '无'}`];
    });

    await step('主界面(对照 1280 与参考 360 / 480):窗口 1280×640 右侧检查器宽 360、从工具栏下沿到底,工具栏每个元素完整(运行中也是);360 / 480 两档(只有验收驱动到得了)只记数字不断言', async () => {
      const wide = (await sessionPass(ctx, [CONTROL], 'zh', false))[0];
      const refs = await sessionPass(ctx, REF_WIDTHS, 'zh', false);
      const must = wide === undefined ? ['1280 宽没量到'] : probeProblems(wide, true);
      return [must.length === 0, `${wide === undefined ? '1280 宽没量到' : probeLine(wide)}\n${refs.map(probeLine).join('\n')}\n参考档里没做到的(只记):${refs.flatMap((r) => probeProblems(r, false)).join(';') || '无'};没做到的(1280):${must.join(';') || '无'}`];
    });
  } finally {
    // 还原(上面成没成都跑):窗口大小与最小尺寸、更新胶囊、关掉浮层、侧栏偏好、检查器开关、语言与主题偏好
    ctx.win.setMinimumSize(mw0 ?? 320, mh0 ?? 360);
    try { ctx.win.setSize(w0 ?? 1440, h0 ?? 900); } catch { /* best effort */ }
    try {
      ctx.win.webContents.send('update:state', UPDATE_SILENT);
      await esc(ctx);
      await wait(ctx, 'wide layout again', `return {ok: !window.matchMedia('(max-width: ${SIDEBAR_BREAK}px)').matches, detail: 'innerWidth='+window.innerWidth};`, 5_000);
      if (sidebarPref0 === '1' && (await js(`localStorage.getItem('hmh.sidebarCollapsed')`)) !== '1') await click(ctx, '.titlebar > .icon-btn');
      if (!dockOpen0 && (await js(`!!document.querySelector('.dock')`))) await click(ctx, '[data-testid="inspector-toggle"]');
      const localeNow = (await js(`localStorage.getItem('hmh.locale')`)) as string | null;
      if (localeNow === 'en' && locale0 !== 'en') await setLocale(ctx, '中文', '新建会话');
      if (locale0 === null && localeNow !== null) await js(`localStorage.removeItem('hmh.locale'); true;`);
      if (locale0 === 'en' && localeNow !== 'en') await setLocale(ctx, 'English', 'New session');
      const pref = (await js(`localStorage.getItem('hmh.theme')`)) as string | null;
      if (pref !== pref0) await restoreTheme(ctx, pref0, theme0);
      await wait(ctx, 'window size restored', `return {ok: window.innerWidth===${vw0}, detail: 'innerWidth='+window.innerWidth};`, 5_000);
    } catch { /* 还原失败不影响已经记下的结论 */ }
  }
}
