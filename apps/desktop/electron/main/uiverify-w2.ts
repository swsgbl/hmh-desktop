/**
 * UIVERIFY · 棒 W2 步(组件与交互;蓝本 §5.6–§5.13、§8)。
 *
 * 由 uiverify.ts 在 fake 模式的「字体与图标」步之后调用;迭代时可用
 * HMH_DESKTOP_UIVERIFY_SECTION=w2 只跑这一段(完整验收不带该变量,步数只增不减)。
 * 覆盖:自绘菜单键盘(↓ 打开 / Home End / 子菜单 ← → / Enter / Esc / 焦点回归 / 点外部)、
 * 会话行 ↑↓ Enter、右键菜单(键盘呼出 / 光标锚点 / 视口内翻转)、重命名持久化、
 * Toast(审批快捷动作 / 自动消失)、检查器图标页签、快捷键与 Esc 层级、设置面板
 * (滚动到底 + 多种窗口尺寸可达 + 减少透明度 / 减弱动效开关)、弹出按钮、Tooltip、
 * 命令面板、更新浮层、反模式断言。
 *
 * 键盘事件一律派发在目标元素上并冒泡:与真实按键同路径(window 捕获 = Esc 层级 → 目标 →
 * window 冒泡 = 全局快捷键)。直接派发到 window 会让捕获 / 冒泡两个监听都跑,Esc 层级失真。
 */
import { clickSend, esc, globalKey, keyOn, outsideClick, realClick, resize, DOWN, FOCUS_LOG, KEY, AE, type Pair, type StepContext } from './uiverify-util.ts';

const ROW = '.session-row[data-session-id]';
const MORE_BTN = '[data-testid="more-menu-btn"]';
const MORE_MENU = '[data-testid="more-menu"]';
const SESSION_MENU = '[data-testid="session-menu"]';
const SETTINGS = '[data-testid="settings-panel"]';
const SET_BODY = '[data-testid="settings-body"]';

/** 在新会话里发一个任务并批准,跑到回合汇总出现(fake 脚本:read_file → 审批 → write_file → 交付物 → 汇总)。 */
export async function runTaskToCompletion(ctx: StepContext, text: string): Promise<Pair> {
  const before = (await ctx.js(`document.querySelectorAll('.turn-sum').length`)) as number;
  await globalKey(ctx, { key: 'n', ctrlKey: true });
  await ctx.sleep(400);
  await ctx.typeInto('.composer textarea', text);
  const clicked = await clickSend(ctx);
  if (clicked !== true) return [false, '未找到「发送」按钮'];
  return ctx.waitFor('task completed', `
    var ap=document.querySelector('.approval-card .btn.primary');
    if (ap && !ap.disabled && !window.__uvApproved) { window.__uvApproved=true; ap.click(); }
    var n=document.querySelectorAll('.turn-sum').length;
    return {ok: n > ${before}, detail: 'sums='+n+' (before ${before}) approved='+!!window.__uvApproved};`, 15_000);
}

/** runtime 里已有的第一个会话行(本地新建、未发首条消息的会话 rename 会 404);没有就先跑一个任务。 */
async function ensureRuntimeSession(ctx: StepContext): Promise<Pair> {
  const find = (): Promise<string> => ctx.js(`window.hmh.sessions().then(function(r){ var ids=(r.sessions||[]).map(function(s){ return s.id; });
    var row=[].slice.call(document.querySelectorAll('${ROW}')).find(function(x){ return ids.indexOf(x.dataset.sessionId)>=0; });
    return row ? row.dataset.sessionId : ''; })`) as Promise<string>;
  const id = await find();
  if (id !== '') return [true, id];
  const ran = await runTaskToCompletion(ctx, '重命名验收前置任务');
  if (!ran[0]) return ran;
  const after = await find();
  return after !== '' ? [true, after] : [false, 'task ran but no runtime-known session row'];
}

/** 读当前会话标题(runtime 权威)。 */
const runtimeTitle = (ctx: StepContext, id: string): Promise<string> =>
  ctx.js(`window.hmh.sessions().then(function(r){ var s=(r.sessions||[]).filter(function(x){ return x.id===${JSON.stringify(id)}; })[0]; return s ? s.title : '(missing)'; })`) as Promise<string>;

export async function runW2Steps(ctx: StepContext): Promise<void> {
  const { js, step, waitFor, shot, win, sleep } = ctx;

  // 自洽起步:收掉 fake 引导层;会话行不足 3 行时本地新建(列表导航步需要跨行)
  await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.runtime-guide button')).find(function(x){ return x.textContent.indexOf('演示') >= 0; }); if (b) b.click(); })()`);
  await waitFor('workspaces loaded', `var b=document.querySelector('[data-testid="ws-menu-btn"]'); return {ok: !!b && b.disabled === false, detail: 'ws-btn=' + (b ? String(b.disabled) : 'none')};`, 10_000);
  for (let i = 0; i < 3 && (await js(`document.querySelectorAll('.session-item').length`) as number) < 3; i++) {
    await globalKey(ctx, { key: 'n', ctrlKey: true });
    await sleep(250);
  }

  /* ========== 1. 自绘菜单:键盘全流程 ========== */
  await step('自绘菜单:⋯ 用 ↓ 键盘打开并高亮首项;Home / End / ↓ 移动;→ 进子菜单、← 回上级;Esc 关闭且焦点回触发按钮;点外部关闭;Enter 执行高亮项', async () => {
    await js(`(function(){ var b=document.querySelector('${MORE_BTN}'); if(!b) return; b.focus(); b.dispatchEvent(${KEY}key:'ArrowDown'})); })()`);
    const opened = await waitFor('⋯ menu opened by ArrowDown', `
      var m=document.querySelector('${MORE_MENU}'), b=document.querySelector('${MORE_BTN}');
      if(!m) return {ok:false, detail:'menu not open'};
      var it=m.querySelectorAll('.menu-item'), act=m.querySelectorAll('.menu-item.is-active'), f=document.activeElement, r=m.getBoundingClientRect();
      return { ok: b.getAttribute('aria-expanded')==='true' && it.length>=8 && act.length===1 && f===it[0] && m.getAttribute('role')==='menu'
          && r.left>=0 && r.top>=0 && r.right<=window.innerWidth && r.bottom<=window.innerHeight,
        detail: 'items='+it.length+' active='+act.length+' firstFocused='+(f===it[0])+' menuRect=['+[r.left,r.top,r.right,r.bottom].map(Math.round).join(',')+']' };`, 4_000);
    if (!opened[0]) return opened;
    const ACTIVE = `document.querySelector('${MORE_MENU} .menu-item.is-active')`;
    const activeIs = (want: number): Promise<Pair> => waitFor(`menu item #${want} active`, `
      var m=document.querySelector('${MORE_MENU}'), it=m.querySelectorAll('.menu-item'), act=m.querySelectorAll('.menu-item.is-active'), f=document.activeElement;
      return {ok: act.length===1 && f===it[${want}] && it[${want}].classList.contains('is-active'), detail: 'focused='+(f?f.textContent:'none')};`, 2_000);
    await keyOn(ctx, ACTIVE, { key: 'End' });
    const end = await activeIs(7);
    await keyOn(ctx, ACTIVE, { key: 'Home' });
    const home = await activeIs(0);
    // ↓ ×4:新建会话 → 设置 → 快捷键 → 手机远程 → 语言(唯一带子菜单的项)
    for (let k = 0; k < 4; k++) await keyOn(ctx, ACTIVE, { key: DOWN });
    const lang = await waitFor('language item active', `
      var m=document.querySelector('${MORE_MENU}'), it=m.querySelectorAll('.menu-item'), act=m.querySelectorAll('.menu-item.is-active');
      return {ok: act.length===1 && act[0]===it[4] && it[4].getAttribute('aria-haspopup')==='menu', detail: 'focused='+(act[0]?act[0].textContent:'none')+' haspopup='+(it[4]?it[4].getAttribute('aria-haspopup'):'none')};`, 2_000);
    await keyOn(ctx, ACTIVE, { key: 'ArrowRight' });
    const sub = await waitFor('submenu focused', `
      var ms=document.querySelectorAll('[role="menu"]'), last=ms[ms.length-1], f=document.activeElement;
      if (ms.length<2) return {ok:false, detail:'menus='+ms.length};
      var it=last.querySelectorAll('.menu-item');
      return {ok: it.length>=2 && f===it[0], detail: 'menus='+ms.length+' subItems='+it.length+' subFirstFocused='+(f===it[0])};`, 3_000);
    await keyOn(ctx, 'document.activeElement', { key: 'ArrowLeft' });
    const back = await waitFor('back to parent item', `
      var ms=document.querySelectorAll('[role="menu"]'), m=document.querySelector('${MORE_MENU}'), it=m?m.querySelectorAll('.menu-item'):[], f=document.activeElement;
      return {ok: ms.length===1 && it.length>=8 && f===it[4], detail: 'menus='+ms.length+' focusOnLang='+(it.length>=5 && f===it[4])};`, 3_000);
    await esc(ctx);
    const escClosed = await waitFor('menu closed by Esc + focus returned', `
      var b=document.querySelector('${MORE_BTN}');
      return {ok: !document.querySelector('${MORE_MENU}') && !!b && document.activeElement===b, detail: 'menu='+(document.querySelector('${MORE_MENU}')?'open':'closed')+' focusOnTrigger='+(!!b && document.activeElement===b)};`, 3_000);
    await shot('more-menu');
    await realClick(ctx, MORE_BTN);
    const reopened = await waitFor('menu reopened', `return {ok: !!document.querySelector('${MORE_MENU}'), detail: 'open'};`, 3_000);
    if (reopened[0]) await outsideClick(ctx);
    const outside = await waitFor('menu closed by outside pointerdown', `return {ok: !document.querySelector('${MORE_MENU}') && !document.querySelector('.overlay-backdrop'), detail: document.querySelector('${MORE_MENU}')?'still open':'closed'};`, 3_000);
    // Enter 执行高亮项:↓ 到第 2 项(设置…)→ Enter → 设置面板打开、菜单收起
    await realClick(ctx, MORE_BTN);
    await waitFor('menu reopened for Enter', `return {ok: !!document.querySelector('${MORE_MENU}'), detail: 'open'};`, 3_000);
    await keyOn(ctx, ACTIVE, { key: DOWN });
    const second = await activeIs(1);
    await keyOn(ctx, ACTIVE, { key: 'Enter' });
    const ran = await waitFor('Enter ran 设置…', `
      return {ok: !!document.querySelector('${SETTINGS}') && !document.querySelector('${MORE_MENU}'), detail: 'settings='+(document.querySelector('${SETTINGS}')?'open':'closed')+' menu='+(document.querySelector('${MORE_MENU}')?'open':'closed')};`, 4_000);
    await esc(ctx);
    const settingsClosed = await waitFor('settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
    const ok = end[0] && home[0] && lang[0] && sub[0] && back[0] && escClosed[0] && outside[0] && second[0] && ran[0] && settingsClosed[0];
    return [ok, `open: ${opened[1]}; End: ${end[1]}; Home: ${home[1]}; ↓×4: ${lang[1]}; →子菜单: ${sub[1]}; ←: ${back[1]}; Esc: ${escClosed[1]}; 点外部: ${outside[1]}; ↓: ${second[1]}; Enter: ${ran[1]}; 关设置: ${settingsClosed[1]}`];
  });

  /* ========== 2. 会话列表:↑ ↓ Enter ========== */
  await step('会话列表:↑ ↓ 在行间移动并打开(工具栏标题随会话切换,首行 ↑ 绕到末行);Enter 打开焦点所在行;搜索框 ↓ 进入列表第一行', async () => {
    const n = (await js(`document.querySelectorAll('.session-item').length`)) as number;
    if (n < 3) return [false, `需要 ≥3 行会话,当前 ${n}`];
    await js(FOCUS_LOG);
    await keyOn(ctx, `document.querySelectorAll('.session-item')[0]`, { key: DOWN });
    const down = await waitFor('ArrowDown moves + opens', `
      var it=document.querySelectorAll('.session-item'), f=document.activeElement;
      var ae=${AE};
      if (!(it.length>=3 && f===it[1])) return {ok:false, detail:'focus not on 2nd row; ae='+ae+' rows='+[].slice.call(it).map(function(x){ return x.closest('.session-row').dataset.sessionId.slice(0,14)+(x.closest('.session-row').classList.contains('active')?'*':''); }).join(',')+' focusLog='+(window.__uvFocus||[]).join('>')};
      var row=it[1].closest('.session-row'), other=it[0].closest('.session-row'), title=document.querySelector('.toolbar-title');
      var t=(it[1].querySelector('.session-title')||{}).textContent||'';
      return {ok: row.classList.contains('active') && !other.classList.contains('active') && title.textContent===t, detail: 'row2active='+row.classList.contains('active')+' row1active='+other.classList.contains('active')+' title='+title.textContent};`, 4_000);
    await keyOn(ctx, 'document.activeElement', { key: 'ArrowUp' });
    const up = await waitFor('ArrowUp moves back', `
      var it=document.querySelectorAll('.session-item'), f=document.activeElement;
      return {ok: f===it[0] && it[0].closest('.session-row').classList.contains('active') && !it[1].closest('.session-row').classList.contains('active'), detail: 'row1active='+it[0].closest('.session-row').classList.contains('active')};`, 4_000);
    await keyOn(ctx, 'document.activeElement', { key: 'ArrowUp' });
    const wrap = await waitFor('ArrowUp wraps to last', `
      var it=document.querySelectorAll('.session-item'), f=document.activeElement, last=it[it.length-1];
      return {ok: f===last && last.closest('.session-row').classList.contains('active'), detail: 'lastFocused='+(f===last)};`, 4_000);
    await js(`(function(){ document.querySelectorAll('.session-item')[2].focus(); })()`);
    await keyOn(ctx, 'document.activeElement', { key: 'Enter' });
    const enter = await waitFor('Enter opens focused row', `
      var it=document.querySelectorAll('.session-item'), row=it[2].closest('.session-row');
      return {ok: document.activeElement===it[2] && row.classList.contains('active'), detail: 'row3active='+row.classList.contains('active')};`, 4_000);
    await js(`(function(){ document.querySelector('.session-search').focus(); })()`);
    await keyOn(ctx, 'document.activeElement', { key: DOWN });
    const fromSearch = await waitFor('↓ in search enters list', `
      var it=document.querySelectorAll('.session-item');
      return {ok: it.length>=3 && document.activeElement===it[0], detail: 'focusFirst='+(document.activeElement===it[0])};`, 4_000);
    return [down[0] && up[0] && wrap[0] && enter[0] && fromSearch[0], `↓: ${down[1]}; ↑: ${up[1]}; ↑绕回: ${wrap[1]}; Enter: ${enter[1]}; 搜索框↓: ${fromSearch[1]}`];
  });

  /* ========== 3. 右键菜单:键盘呼出 / 鼠标光标锚点 ========== */
  await step('右键菜单:菜单键 / Shift+F10 呼出(首项高亮、锚在该行);5 项含分隔与红字破坏项;Esc 关闭且焦点回该行;鼠标右键(光标锚点,无高亮)→ 点外部关闭', async () => {
    const rows = await waitFor('session row present', `var r=document.querySelectorAll('${ROW}'); return {ok: r.length>=1, detail: 'rows='+r.length};`, 3_000);
    if (!rows[0]) return rows;
    const FIRST = `document.querySelector('${ROW} .session-item')`;
    await keyOn(ctx, FIRST, { key: 'ContextMenu' });
    const kb = await waitFor('ctx menu by keyboard', `
      var m=document.querySelector('${SESSION_MENU}'); if(!m) return {ok:false, detail:'not open'};
      var it=m.querySelectorAll('.menu-item'), act=m.querySelector('.menu-item.is-active'), f=document.activeElement;
      var row=document.querySelector('${ROW}'), rr=row.getBoundingClientRect(), mr=m.getBoundingClientRect();
      var roles=[].slice.call(it).every(function(x){ return x.getAttribute('role')==='menuitem'; });
      var anchored = Math.abs(mr.left-(rr.left+48))<=1 && (Math.abs(mr.top-(rr.top+8))<=1 || mr.bottom<=rr.top+8);
      return { ok: it.length===5 && m.querySelectorAll('.menu-sep').length===1 && it[4].classList.contains('danger') && act===it[0] && f===it[0] && roles
          && m.getAttribute('role')==='menu' && anchored,
        detail: 'items='+it.length+' dangerLast='+it[4].classList.contains('danger')+' firstActive='+(act===it[0])+' roles='+roles+' anchored='+anchored};`, 4_000);
    await shot('ctx-menu-keyboard');
    await esc(ctx);
    const escClosed = await waitFor('ctx closed by Esc + focus returned', `
      var b=${FIRST};
      return {ok: !document.querySelector('${SESSION_MENU}') && !!b && document.activeElement===b, detail: 'menu='+(document.querySelector('${SESSION_MENU}')?'open':'closed')+' focusOnRow='+(!!b && document.activeElement===b)};`, 3_000);
    // 鼠标右键:菜单左上角落在光标处,无键盘高亮
    const pt = (await js(`(function(){ var row=document.querySelector('${ROW}'), r=row.getBoundingClientRect();
      var x=Math.round(r.left+30), y=Math.round(r.top+14);
      row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:x,clientY:y}));
      return JSON.stringify({x:x, y:y}); })()`)) as string;
    const p = JSON.parse(pt) as { x: number; y: number };
    const mouse = await waitFor('ctx menu by mouse', `
      var m=document.querySelector('${SESSION_MENU}'); if(!m) return {ok:false, detail:'not open'};
      var r=m.getBoundingClientRect();
      return {ok: m.querySelectorAll('.menu-item.is-active').length===0 && Math.abs(r.left-${p.x})<=1 && Math.abs(r.top-${p.y})<=1, detail: 'rect=['+[r.left,r.top].map(Math.round).join(',')+'] at=${p.x},${p.y} active='+m.querySelectorAll('.menu-item.is-active').length};`, 4_000);
    await shot('ctx-menu');
    await outsideClick(ctx);
    const outside = await waitFor('ctx closed by outside pointerdown', `return {ok: !document.querySelector('${SESSION_MENU}'), detail: document.querySelector('${SESSION_MENU}')?'still open':'closed'};`, 3_000);
    return [kb[0] && escClosed[0] && mouse[0] && outside[0], `键盘呼出: ${kb[1]}; Esc: ${escClosed[1]}; 鼠标右键: ${mouse[1]}; 点外部: ${outside[1]}`];
  });

  /* ========== 4. 右键菜单:视口内翻转 ========== */
  await step('右键菜单:贴近视口边缘自动翻转(右下角右键 → 向上、向左展开,整体留在视口内)', async () => {
    await js(`(function(){ var r=document.querySelector('${ROW}');
      r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:window.innerWidth-6,clientY:window.innerHeight-6})); })()`);
    const raw = (await js(`(function(){ var m=document.querySelector('${SESSION_MENU}'); if(!m) return JSON.stringify({ok:false, detail:'not open'});
      var b=m.getBoundingClientRect(), vw=window.innerWidth, vh=window.innerHeight, x=vw-6, y=vh-6;
      // 下方放不下 → 翻到光标上方;右侧放不下 → 左移;整体留在视口内
      return JSON.stringify({ ok: b.left>=0 && b.top>=0 && b.right<=vw && b.bottom<=vh && b.bottom<=y && b.right<=x && b.top < y - 60,
        detail: 'menu=['+[b.left,b.top,b.right,b.bottom].map(Math.round).join(',')+'] at='+x+','+y+' vp='+vw+'x'+vh+' flippedUp='+(b.bottom<=y)+' shiftedLeft='+(b.right<=x) }); })()`)) as string;
    await shot('ctx-menu-flip');
    await esc(ctx);
    const closed = await waitFor('ctx closed', `return {ok: !document.querySelector('${SESSION_MENU}'), detail:'closed'};`, 3_000);
    const p = JSON.parse(raw) as { ok: boolean; detail: string };
    return [p.ok && closed[0], `${p.detail}; esc: ${closed[1]}`];
  });

  /* ========== 5. 会话重命名 ========== */
  await step('会话重命名:右键 → 重命名… → 行内输入(预填 / 全选 / 聚焦)→ Enter 提交 → 侧栏标题更新且 runtime 持久化(POST rename 回读);Esc 取消不改', async () => {
    const known = await ensureRuntimeSession(ctx);
    if (!known[0]) return [false, `前置(运行时会话): ${known[1]}`];
    const id = known[1];
    const rowOf = `[].slice.call(document.querySelectorAll('${ROW}')).find(function(x){ return x.dataset.sessionId===${JSON.stringify(id)}; })`;
    const itemOf = `(${rowOf}).querySelector('.session-item')`;
    const titleNow = async (): Promise<string> => (await js(`(function(){ var row=${rowOf}; return row ? ((row.querySelector('.session-title')||{}).textContent||'') : ''; })()`)) as string;
    const openRename = async (): Promise<Pair> => {
      await keyOn(ctx, itemOf, { key: 'ContextMenu' });
      const m = await waitFor('ctx menu', `return {ok: !!document.querySelector('${SESSION_MENU} .menu-item.is-active'), detail: 'open'};`, 3_000);
      if (!m[0]) return m;
      await keyOn(ctx, `document.querySelector('${SESSION_MENU} .menu-item.is-active')`, { key: 'Enter' });
      return waitFor('rename input', `
        var row=${rowOf}, inp=row?row.querySelector('.session-rename'):null;
        return {ok: !!inp && document.activeElement===inp && inp.value.length>0 && inp.selectionEnd-inp.selectionStart===inp.value.length, detail: inp ? ('focused='+(document.activeElement===inp)+' selected='+(inp.selectionEnd-inp.selectionStart)+'/'+inp.value.length) : 'no input'};`, 3_000);
    };
    const before = await titleNow();
    const input = await openRename();
    if (!input[0]) { await esc(ctx); return [false, `重命名输入框: ${input[1]}`]; }
    const next = `验收重命名-${Date.now().toString(36)}`;
    await ctx.typeInto('.session-rename', next);
    await keyOn(ctx, `document.querySelector('.session-rename')`, { key: 'Enter' });
    const committed = await waitFor('title updated in sidebar', `
      var row=${rowOf};
      return {ok: !!row && !row.querySelector('.session-rename') && ((row.querySelector('.session-title')||{}).textContent||'')===${JSON.stringify(next)}, detail: 'title='+((row&&row.querySelector('.session-title')||{}).textContent||'none')};`, 5_000);
    const runtime = await runtimeTitle(ctx, id);
    const toast = (await js(`(function(){ var t=document.querySelector('[data-testid="toast"]'); return t ? t.getAttribute('role')+'|'+t.textContent : 'none'; })()`)) as string;
    const toolbar = (await js(`(document.querySelector('.toolbar-title')||{}).textContent||''`)) as string;
    // Esc 取消:改了输入但按 Esc → 不提交
    const reopened = await openRename();
    if (reopened[0]) {
      await ctx.typeInto('.session-rename', '这段不该被保存');
      await keyOn(ctx, `document.querySelector('.session-rename')`, { key: 'Escape' });
    }
    const cancelled = await waitFor('rename cancelled', `
      var row=${rowOf};
      return {ok: !!row && !row.querySelector('.session-rename') && ((row.querySelector('.session-title')||{}).textContent||'')===${JSON.stringify(next)}, detail: 'input='+(row&&row.querySelector('.session-rename')?'still':'gone')+' title='+((row&&row.querySelector('.session-title')||{}).textContent||'none').slice(0,16)};`, 4_000);
    const runtimeAfter = await runtimeTitle(ctx, id);
    const ok = committed[0] && runtime === next && toast.includes(next) && reopened[0] && cancelled[0] && runtimeAfter === next;
    return [ok, `原=「${before.slice(0, 20)}」; 输入框: ${input[1]}; 提交: ${committed[1]}; runtime 回读=${runtime === next ? '一致' : `「${runtime.slice(0, 20)}」`}; toast=${toast.slice(0, 36)}; Esc 取消: ${cancelled[1]} / runtime=${runtimeAfter === next ? '未改' : '被改'}; 工具栏标题=「${toolbar.slice(0, 16)}」`];
  });

  /* ========== 6. Toast:审批到达别的会话 ========== */
  await step('Toast:别的会话等待审批 → 顶部 Toast(role=status)带「查看」动作,当前会话流不被污染 → 点击跳到该会话并显示审批卡 → Toast 收起', async () => {
    // 新建会话 A 发任务,并在审批事件回流前切到另一会话 B。
    // Ctrl+N 是原生监听器里的 setState,要到微任务才提交——必须先等一拍再读 DOM(否则拿到旧的活动行)。
    await globalKey(ctx, { key: 'n', ctrlKey: true });
    await sleep(200);
    const raw = (await js(`(function(){
      var a=document.querySelector('.session-row.active'), aid=a?a.dataset.sessionId:'';
      var b=[].slice.call(document.querySelectorAll('${ROW}')).find(function(x){ return x.dataset.sessionId!==aid; });
      if(!aid || !b) return JSON.stringify({ok:false, detail:'need another session row'});
      var ta=document.querySelector('.composer textarea'); if(!ta || ta.disabled) return JSON.stringify({ok:false, detail:'composer disabled'});
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(ta,'跨会话审批验收');
      ta.dispatchEvent(new Event('input',{bubbles:true}));
      var sb=[].slice.call(document.querySelectorAll('.composer button')).find(function(x){ return x.textContent.trim()==='发送'||x.getAttribute('aria-label')==='发送'; });
      if(sb) sb.click();
      b.querySelector('.session-item').click();
      return JSON.stringify({ok: !!sb, aid:aid, bid:b.dataset.sessionId, tools:document.querySelectorAll('.tool-card').length});
    })()`)) as string;
    const p = JSON.parse(raw) as { ok: boolean; detail: string; aid: string; bid: string; tools: number };
    if (!p.ok) return [false, `前置: ${p.detail}`];
    const toast = await waitFor('approval toast for other session', `
      var t=document.querySelector('[data-testid="toast"]'), act=t?t.querySelector('.toast-action'):null, cur=document.querySelector('.session-row.active');
      var polluted = document.querySelector('.approval-card') !== null || document.querySelectorAll('.tool-card').length !== ${p.tools};
      return { ok: !!t && t.getAttribute('role')==='status' && !!act && !!cur && cur.dataset.sessionId===${JSON.stringify(p.bid)} && !polluted,
        detail: 'toast='+(t?('role='+t.getAttribute('role')+' action='+(act?act.textContent:'none')):'none')+' stillInB='+(!!(cur && cur.dataset.sessionId===${JSON.stringify(p.bid)}))+' polluted='+polluted};`, 10_000);
    await shot('toast-approval');
    await js(`(function(){ var a=document.querySelector('[data-testid="toast"] .toast-action'); if(a) a.click(); })()`);
    const jumped = await waitFor('jumped to session + approval card', `
      var cur=document.querySelector('.session-row.active'), card=document.querySelector('.approval-card');
      var rows=[].slice.call(document.querySelectorAll('${ROW}')).map(function(r){ return r.dataset.sessionId.slice(0,14)+(r.classList.contains('active')?'*':'')+(r.closest('.ws-group')?(r.closest('.ws-group').querySelector('.ws-group-name')||{}).textContent:''); }).join(',');
      return { ok: !!cur && cur.dataset.sessionId===${JSON.stringify(p.aid)} && !!card && !document.querySelector('[data-testid="toast"]'),
        detail: 'activeIsA='+(!!(cur && cur.dataset.sessionId===${JSON.stringify(p.aid)}))+' cur='+(cur?cur.dataset.sessionId.slice(0,14):'none')+' wantA=${p.aid.slice(0, 14)} card='+(card?card.textContent.replace(/\\s+/g,' ').slice(0,30):'none')+' toastGone='+(document.querySelector('[data-testid="toast"]')===null)+' title='+(document.querySelector('.toolbar-title')||{}).textContent+' rows='+rows};`, 6_000);
    await shot('toast-jump-approval-card');
    await js(`(function(){ window.__uvApproved=false; })()`);
    const done = await waitFor('approved run finished', `
      var ap=document.querySelector('.approval-card .btn.primary');
      if (ap && !ap.disabled && !window.__uvApproved) { window.__uvApproved=true; ap.click(); }
      var busy=document.querySelector('[data-testid="run-chip"]');
      var sums=document.querySelectorAll('.turn-sum').length;
      return {ok: sums>=1 && !busy, detail: 'sums='+sums+' chip='+(busy?busy.textContent:'none')};`, 15_000);
    return [toast[0] && jumped[0] && done[0], `B 中: ${toast[1]}; 点「查看」: ${jumped[1]}; 批准后: ${done[1]}`];
  });

  /* ========== 7. Toast:自动消失 ========== */
  await step('Toast:出现(role=status,位于工具栏下方居中)并在 4s 内自动消失', async () => {
    await js(`(function(){ var b=document.querySelector('[data-testid="model-picker"]'); if(b) b.click(); })()`);
    const menu = await waitFor('model menu', `var m=document.querySelector('[data-testid="model-menu"]'); return {ok: !!m && m.querySelectorAll('.menu-item').length>=2, detail: 'items='+(m?m.querySelectorAll('.menu-item').length:0)};`, 4_000);
    if (!menu[0]) return menu;
    await js(`(function(){ var its=document.querySelectorAll('[data-testid="model-menu"] .menu-item'), target=null;
      for (var i=0;i<its.length;i++){ if(!its[i].querySelector('.menu-check svg')) target=its[i]; } (target||its[0]).click(); })()`);
    const t0 = Date.now();
    const shown = await waitFor('toast shown', `
      var t=document.querySelector('[data-testid="toast"]'); if(!t) return {ok:false, detail:'no toast'};
      var b=t.getBoundingClientRect(), tb=document.querySelector('.titlebar').getBoundingClientRect(), cs=getComputedStyle(t);
      return { ok: t.getAttribute('role')==='status' && t.textContent.length>0 && Math.abs(b.top-(tb.bottom+8))<=1 && b.left>=0 && b.right<=window.innerWidth && Math.abs((b.left+b.width/2)-window.innerWidth/2)<=40 && cs.borderTopLeftRadius==='999px',
        detail: 'role='+t.getAttribute('role')+' text='+t.textContent.slice(0,30)+' top='+Math.round(b.top)+' radius='+cs.borderTopLeftRadius};`, 4_000);
    await shot('toast');
    const gone = await waitFor('toast auto-dismissed', `return {ok: !document.querySelector('[data-testid="toast"]'), detail: document.querySelector('[data-testid="toast"]')?'still visible':'gone'};`, 5_500);
    return [shown[0] && gone[0], `${shown[1]}; ${((Date.now() - t0) / 1000).toFixed(1)}s 后: ${gone[1]}`];
  });

  /* ========== 8. 检查器:图标页签条 ========== */
  await step('检查器:图标页签条(7 个 role=tab,aria-label 齐全且互不相同,仅图标无文字);aria-selected 单选;逐个点击与 ← → 键盘切换都生效', async () => {
    if (!(await js(`!!document.querySelector('.dock')`)) as boolean) await globalKey(ctx, { key: 'i', ctrlKey: true, altKey: true });
    const shape = await waitFor('dock tabs', `
      var tabs=[].slice.call(document.querySelectorAll('.dock-tab')), sel=tabs.filter(function(t){ return t.getAttribute('aria-selected')==='true'; });
      var names=tabs.map(function(t){ return t.getAttribute('aria-label')||''; });
      window.__uvPaneOf={'overview':'.dock-row','files':'.fs-browser','diff':'.diff-pane','evidence':'.evidence-pane','logs':'.logs-pane','remote':'.remote-actions','repos':'[data-testid="forge-pane"]'};
      return { ok: tabs.length===7 && sel.length===1 && new Set(names).size===7 && names.every(Boolean) && tabs.every(function(t){ return t.getAttribute('role')==='tab' && t.getAttribute('data-tab') && t.textContent.trim()===''; })
          && tabs[0].parentElement.getAttribute('role')==='tablist',
        detail: 'tabs='+tabs.length+' selected='+sel.length+' labels='+names.join('/')};`, 5_000);
    if (!shape[0]) return shape;
    const report: string[] = [];
    let allOk = true;
    for (let i = 0; i < 7; i++) {
      await js(`(function(){ document.querySelectorAll('.dock-tab')[${i}].click(); })()`);
      const one = await waitFor(`tab #${i} selected`, `
        var tabs=[].slice.call(document.querySelectorAll('.dock-tab')), cur=tabs[${i}], key=cur.getAttribute('data-tab');
        var sel=tabs.filter(function(t){ return t.getAttribute('aria-selected')==='true'; });
        var body=document.querySelector('[data-testid="dock-body"]');
        var pane=body.querySelector(window.__uvPaneOf[key]);
        var b=cur.getBoundingClientRect();
        return { ok: sel.length===1 && sel[0]===cur && !!pane && b.width>=28 && b.height>=24 && b.width<=40 && b.height<=40,
          detail: key+'='+(sel.length===1 && sel[0]===cur)+'/' + (pane?'pane':'nopane') + '/' + Math.round(b.width)+'x'+Math.round(b.height)};`, 4_000);
      allOk = allOk && one[0];
      report.push(one[1]);
    }
    await shot('inspector-tabs');
    await js(`(function(){ document.querySelector('.dock-tab[aria-selected="true"]').focus(); })()`);
    await keyOn(ctx, 'document.activeElement', { key: 'ArrowLeft' });
    const left = await waitFor('ArrowLeft switches tab', `
      var tabs=[].slice.call(document.querySelectorAll('.dock-tab')), sel=tabs.filter(function(t){ return t.getAttribute('aria-selected')==='true'; }), f=document.activeElement;
      return {ok: sel.length===1 && sel[0]===tabs[5] && f===tabs[5], detail: 'selected='+(sel[0]?sel[0].getAttribute('data-tab'):'none')+' focused='+(f===tabs[5])};`, 3_000);
    await keyOn(ctx, 'document.activeElement', { key: 'ArrowRight' });
    const right = await waitFor('ArrowRight switches tab', `
      var tabs=[].slice.call(document.querySelectorAll('.dock-tab')), sel=tabs.filter(function(t){ return t.getAttribute('aria-selected')==='true'; }), f=document.activeElement;
      return {ok: sel.length===1 && sel[0]===tabs[6] && f===tabs[6], detail: 'selected='+(sel[0]?sel[0].getAttribute('data-tab'):'none')+' focused='+(f===tabs[6])};`, 3_000);
    await ctx.clickTab('.dock', 'overview');
    return [allOk && left[0] && right[0], `${shape[1]}; 点击: ${report.join(' ')}; ←: ${left[1]}; →: ${right[1]}`];
  });

  /* ========== 9. 快捷键 + Esc 层级 ========== */
  await step('快捷键:Ctrl+B 侧栏收展 / Ctrl+Alt+I 检查器收展 / Ctrl+F 聚焦搜索;Esc 层级——有浮层先关浮层(搜索内容保留),无浮层才清空搜索', async () => {
    const wide = await waitFor('wide window', `return {ok: window.innerWidth>1100, detail: 'inner='+window.innerWidth};`, 2_000);
    if (!wide[0]) return wide;
    await globalKey(ctx, { key: 'b', ctrlKey: true });
    const hidden = await waitFor('sidebar hidden by Ctrl+B', `
      var sb=document.querySelector('.sidebar'), r=sb?sb.getBoundingClientRect():null;
      return {ok: !!r && r.width===0, detail: 'sidebarW='+(r?Math.round(r.width):'none')};`, 3_000);
    await globalKey(ctx, { key: 'b', ctrlKey: true });
    const shown = await waitFor('sidebar shown by Ctrl+B', `
      var sb=document.querySelector('.sidebar'), r=sb?sb.getBoundingClientRect():null;
      return {ok: !!r && r.width>=250, detail: 'sidebarW='+(r?Math.round(r.width):'none')};`, 3_000);
    await globalKey(ctx, { key: 'i', ctrlKey: true, altKey: true });
    const dockOff = await waitFor('inspector hidden by Ctrl+Alt+I', `return {ok: !document.querySelector('.dock'), detail: 'dock='+(document.querySelector('.dock')?'present':'hidden')};`, 3_000);
    await globalKey(ctx, { key: 'i', ctrlKey: true, altKey: true });
    const dockOn = await waitFor('inspector shown by Ctrl+Alt+I', `return {ok: !!document.querySelector('.dock'), detail: 'dock='+(document.querySelector('.dock')?'present':'hidden')};`, 3_000);
    await globalKey(ctx, { key: 'f', ctrlKey: true });
    const focus = await waitFor('Ctrl+F focuses search', `
      var s=document.querySelector('.session-search');
      return {ok: !!s && document.activeElement===s, detail: 'focused='+(document.activeElement===s)};`, 3_000);
    const rowsAll = (await js(`document.querySelectorAll('.session-item').length`)) as number;
    // Esc 层级 a:无浮层、焦点在搜索框 → 清空
    await ctx.typeInto('.session-search', 'zzj-不存在的会话');
    const filtered = await waitFor('list filtered to empty', `return {ok: document.querySelectorAll('.session-item').length===0, detail: 'rows=0'};`, 3_000);
    await js(`(function(){ document.querySelector('.session-search').focus(); })()`);
    await esc(ctx);
    const clearA = await waitFor('Esc clears search (no layers)', `
      var s=document.querySelector('.session-search');
      return {ok: !!s && s.value==='' && document.querySelectorAll('.session-item').length===${rowsAll}, detail: 'value="'+(s?s.value:'')+'" rows='+document.querySelectorAll('.session-item').length+'/'+${rowsAll}};`, 3_000);
    // Esc 层级 b:右键菜单开着 + 搜索框有内容 → 第一次 Esc 只关菜单,第二次才清空
    await js(`(function(){ var r=document.querySelector('${ROW}'), b=r.getBoundingClientRect();
      r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:b.left+40,clientY:b.top+14})); })()`);
    const menuOpen = await waitFor('ctx open', `return {ok: !!document.querySelector('${SESSION_MENU}'), detail:'open'};`, 3_000);
    await js(`(function(){ document.querySelector('.session-search').focus(); })()`);
    await ctx.typeInto('.session-search', 'zzj-不存在的会话');
    await esc(ctx);
    const layer1 = await waitFor('Esc #1 closes menu only', `
      var s=document.querySelector('.session-search');
      return {ok: !document.querySelector('${SESSION_MENU}') && s.value==='zzj-不存在的会话', detail: 'menu='+(document.querySelector('${SESSION_MENU}')?'open':'closed')+' search保留='+(s.value==='zzj-不存在的会话')};`, 3_000);
    await esc(ctx);
    const layer2 = await waitFor('Esc #2 clears search', `
      var s=document.querySelector('.session-search');
      return {ok: s.value==='' && document.querySelectorAll('.session-item').length===${rowsAll}, detail: 'search="'+(s?s.value:'')+'" rows='+document.querySelectorAll('.session-item').length};`, 3_000);
    const ok = hidden[0] && shown[0] && dockOff[0] && dockOn[0] && focus[0] && filtered[0] && clearA[0] && menuOpen[0] && layer1[0] && layer2[0];
    return [ok, `Ctrl+B: ${hidden[1]} / ${shown[1]}; Ctrl+Alt+I: ${dockOff[1]} / ${dockOn[1]}; Ctrl+F: ${focus[1]}; 过滤: ${filtered[1]}; Esc 无浮层: ${clearA[1]}; Esc 层级: ${layer1[1]} → ${layer2[1]}`];
  });

  /* ========== 10. 设置面板:滚动到底 + 多种尺寸可达 ========== */
  await step('设置面板(Ctrl+,):窗内浮层(宽 600 / 高度随内容、最高 = 窗口高 − 64 / 圆角 14)+ 6 个图标页签;全部分区主体可滚到底,末尾元素在 1440×900 与 1024×700 均可见可命中(关于 / 许可);Esc 关闭', async () => {
    const size0 = win.getSize();
    const w0 = size0[0] ?? 1280;
    const h0 = size0[1] ?? 800;
    try {
      await globalKey(ctx, { key: ',', ctrlKey: true });
      const opened = await waitFor('settings opened by Ctrl+,', `
        var s=document.querySelector('${SETTINGS}'); if(!s) return {ok:false, detail:'not open'};
        var tabs=s.querySelectorAll('[role="tab"]'), r=s.getBoundingClientRect(), cr=s.querySelector('[data-testid="settings-close"]').getBoundingClientRect();
        var labels=[].slice.call(tabs).map(function(t){ return t.getAttribute('aria-label')||''; });
        // 高度随内容(POL1 9):内容装得下时面板底边 = 末尾元素底边 + 主体的下内边距 14;装不下时 = 窗口高 − 64,主体里滚
        var body=s.querySelector('${SET_BODY}'), last=body ? body.lastElementChild : null, maxH=window.innerHeight-64;
        var fits=!!body && body.scrollHeight<=body.clientHeight+1, gap=last ? r.bottom-last.getBoundingClientRect().bottom : -1;
        var heightOk = Math.abs(r.height-maxH)<=1 || (fits && gap>=13 && gap<=15 && r.height<maxH-1);
        return { ok: s.getAttribute('role')==='dialog' && s.getAttribute('aria-modal')==='true' && tabs.length===6 && new Set(labels).size===6 && s.contains(document.activeElement)
            && Math.round(r.width)===600 && heightOk && getComputedStyle(s).borderTopLeftRadius==='14px'
            && r.top>=0 && r.bottom<=window.innerHeight+0.5 && cr.left>=r.left && cr.right<=r.right && cr.top>=r.top && cr.bottom<=r.bottom,
          detail: 'tabs='+tabs.length+' panel='+Math.round(r.width)+'x'+Math.round(r.height)+'@'+Math.round(r.top)+' vh='+window.innerHeight+' (max '+maxH+' fits='+fits+' gap='+Math.round(gap)+' heightOk='+heightOk+')'+' radius='+getComputedStyle(s).borderTopLeftRadius+' focusedIn='+s.contains(document.activeElement)};`, 5_000);
      if (!opened[0]) { await esc(ctx); return opened; }
      /** 切到某页签、滚到底,返回末尾元素是否在可见区内且可命中。 */
      const probe = async (tab: string): Promise<{ ok: boolean; scrolled: boolean; how: string; height: string; detail: string }> => {
        await ctx.clickTab(SETTINGS, tab);
        await sleep(160);
        const raw = (await js(`(function(){
          function atEnd(b){ return b.scrollTop+b.clientHeight >= b.scrollHeight-1; }
          var body=document.querySelector('${SET_BODY}'), panel=document.querySelector('${SETTINGS}');
          if(!body || !panel) return JSON.stringify({ok:false, scrolled:false, detail:'no body'});
          body.scrollTop=body.scrollHeight;
          var last=body.lastElementChild; if(!last) return JSON.stringify({ok:false, scrolled:false, detail:'empty body'});
          // 末尾元素 = 最后一个画出来的控件。收起的 <details>(「高级」)里的控件在结构里但没有盒子:量不到、点不着,不算末尾元素
          var all=[].slice.call(last.querySelectorAll('button, input, summary, a')), els=all.filter(function(x){ return x.checkVisibility(); }), el=els.length?els[els.length-1]:last;
          var foldedAway=all.length-els.length;
          var br=body.getBoundingClientRect(), r=el.getBoundingClientRect(), pr=panel.getBoundingClientRect();
          var cx=Math.min(Math.max(r.left+r.width/2, br.left+1), br.right-1), cy=Math.min(Math.max(r.top+r.height/2, br.top+1), br.bottom-1);
          var hit=document.elementFromPoint(cx,cy);
          var scrolled=body.scrollHeight>body.clientHeight+1;
          var visible = r.top>=br.top-1 && r.bottom<=br.bottom+1 && r.right<=pr.right && atEnd(body);
          var elName=el.tagName.toLowerCase()+(el.getAttribute('data-testid')?'['+el.getAttribute('data-testid')+']':'')+(typeof el.className==='string'&&el.className?'.'+el.className.split(' ')[0]:'');
          // 面板高度(POL1 9):主体溢出时 = 窗口高 − 64(封顶);装得下时底边只留主体的下内边距 14(随内容)。滚动位置归零再量
          body.scrollTop=0;
          var maxH=window.innerHeight-64, lastEl=body.lastElementChild, fits=body.scrollHeight<=body.clientHeight+1, gap=lastEl ? pr.bottom-lastEl.getBoundingClientRect().bottom : -1;
          var how = Math.abs(pr.height-maxH)<=1 ? 'capped' : (fits && gap>=13 && gap<=15 && pr.height<maxH-1 ? 'content' : 'bad');
          return JSON.stringify({ ok: visible && !!hit && (hit===el || el.contains(hit)), scrolled: scrolled, how: how,
            height: '面板高 '+Math.round(pr.height*10)/10+'/'+maxH+' gap='+Math.round(gap*10)/10+' → '+how,
            detail: '${tab}:'+elName+' bottom='+Math.round(r.bottom)+'/body'+Math.round(br.bottom)+(scrolled?' [滚动'+(body.scrollHeight-body.clientHeight)+'px]':'')+(foldedAway?' [收起的折叠里 '+foldedAway+' 个控件没画出来,不算]':'') });
        })()`)) as string;
        return JSON.parse(raw) as { ok: boolean; scrolled: boolean; how: string; height: string; detail: string };
      };
      const tabs = ['general', 'appearance', 'kernel', 'approval', 'providers', 'about'];
      const sizes = ([[w0, h0], [1440, 900], [1024, 700]] as Array<[number, number]>).filter(([w, h], i, all) => all.findIndex(([x, y]) => x === w && y === h) === i);
      const report: string[] = [];
      let allOk = true;
      let scrolledSomewhere = false;
      // 面板高度量到的两种形态各出现过没有:封顶(主体溢出)与随内容(装得下)—— 只出现一种,说明另一种这一步没测到
      const howSeen = { capped: 0, content: 0, bad: 0 };
      const toggleLicenses = (expand: boolean): Promise<unknown> => js(`(function(){ [].slice.call(document.querySelectorAll('${SETTINGS} details.license')).filter(function(d){ return d.open !== ${expand}; }).forEach(function(d){ d.querySelector('summary').click(); }); })()`);
      for (const [w, h] of sizes) {
        const sized = await resize(ctx, w, h);
        if (!sized[0]) { allOk = false; report.push(`窗口 ${w}x${h} 失败: ${sized[1]}`); continue; }
        for (const tab of tabs) {
          const r = await probe(tab);
          allOk = allOk && r.ok && r.how !== 'bad';
          scrolledSomewhere = scrolledSomewhere || r.scrolled;
          howSeen[r.how as keyof typeof howSeen] += 1;
          report.push(`${w}x${h}/${r.detail}${r.ok ? '' : ' ✗'}${r.how === 'bad' ? ` 高度 ✗ ${r.height}` : ''}`);
          if (tab === 'about') {
            // 展开两份开源许可全文 → 主体溢出:必须真的能滚到底,末尾说明仍可见
            await toggleLicenses(true);
            const x = await probe('about');
            allOk = allOk && x.ok && x.how !== 'bad';
            scrolledSomewhere = scrolledSomewhere || x.scrolled;
            howSeen[x.how as keyof typeof howSeen] += 1;
            report.push(`${w}x${h}/about(许可展开)${x.scrolled ? ' 滚动到底后' : ' 未溢出'}:${x.detail.split(':')[1]}${x.ok ? '' : ' ✗'}${x.how === 'bad' ? ` 高度 ✗ ${x.height}` : ''}`);
            if (w !== w0) await shot(`settings-about-${w}x${h}`);
            await toggleLicenses(false);
          }
        }
      }
      await resize(ctx, w0, h0);
      await esc(ctx);
      const closed = await waitFor('settings closed by Esc', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
      return [allOk && scrolledSomewhere && howSeen.capped > 0 && howSeen.content > 0 && closed[0], `${opened[1]}; ${report.join('; ')}; 面板高度: 封顶 ${howSeen.capped} 处 / 随内容 ${howSeen.content} 处 / 不对 ${howSeen.bad} 处(两种都该出现); Esc: ${closed[1]}`];
    } finally {
      try { win.setSize(w0, h0); } catch { /* best effort */ }
    }
  });

  /* ========== 11. 设置开关:减少透明度 / 减弱动效 ========== */
  await step('设置开关:「减少透明度」→ 不透明档(data-material=off)并持久化,关掉恢复;「减弱动效」→ data-reduce-motion(动效时长归零)', async () => {
    const read = async (): Promise<{ tier: string; reduced: boolean; supported: boolean }> => {
      const raw = (await js(`window.hmh.getState().then(function(s){ return JSON.stringify({ tier: s.material.tier, reduced: s.material.reduceTransparency, supported: s.material.supported }); })`)) as string;
      return JSON.parse(raw) as { tier: string; reduced: boolean; supported: boolean };
    };
    const raw0 = await read();
    // 前置归一:偏好是跨次运行持久化的,上一轮被时限切断(或取证脚本)可能把「减少透明度」留在开。
    // 本步从「关」起测:经 bridge 归一(不经过被测的开关),并等 DOM 跟上主进程再开始。
    let normalized = 'not needed';
    if (raw0.reduced) {
      await js(`window.hmh.setReduceTransparency(false).then(function(){ return true; })`);
      normalized = 'done';
    }
    const st0 = await read();
    const synced = await waitFor('dom follows main before start', `
      return {ok: (document.documentElement.dataset.material||'off')===${JSON.stringify(st0.tier)}, detail:'dom='+(document.documentElement.dataset.material||'off')+' tier=${st0.tier}'};`, 5_000);
    if (!synced[0]) return [false, `归一后 DOM 与主进程不一致: ${synced[1]}`];
    const dom0 = (await js(`document.documentElement.dataset.material || 'off'`)) as string;
    await globalKey(ctx, { key: ',', ctrlKey: true });
    const opened = await waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 4_000);
    if (!opened[0]) return opened;
    await ctx.clickTab(SETTINGS, 'general');
    await sleep(150);
    const swT = `[data-testid="set-reduce-transparency"] [role="switch"]`;
    const swM = `[data-testid="set-reduce-motion"] [role="switch"]`;
    // 减少透明度:平台不支持 / 系统已关透明效果 → 开关禁用并给出说明(如实断言,不硬测)
    const s0 = JSON.parse((await js(`(function(){ var s=document.querySelector('${swT}'); if(!s) return JSON.stringify({present:false});
      return JSON.stringify({ present:true, disabled:s.disabled, note:[].slice.call(document.querySelectorAll('${SETTINGS} .settings-note')).map(function(n){ return n.textContent; }).join('|').slice(0,40) }); })()`)) as string) as { present: boolean; disabled: boolean; note: string };
    if (!s0.present) { await esc(ctx); return [false, '未找到「减少透明度」开关']; }
    let toggleOk = true;
    let toggleDetail = `n/a(开关禁用;说明=「${s0.note}」)`;
    if (s0.disabled !== true) {
      await js(`(function(){ document.querySelector('${swT}').click(); })()`);
      const off = await waitFor('reduce transparency → off', `
        var s=document.querySelector('${swT}'), html=document.documentElement, bg=getComputedStyle(html).backgroundColor;
        return {ok: s.getAttribute('aria-checked')==='true' && html.dataset.material==='off' && !/^rgba\\(\\d+, \\d+, \\d+, 0\\)$/.test(bg), detail: 'checked='+s.getAttribute('aria-checked')+' material='+html.dataset.material+' htmlBg='+bg};`, 6_000);
      const st1 = await read();
      await js(`(function(){ document.querySelector('${swT}').click(); })()`);
      const back = await waitFor('reduce transparency → back', `
        var s=document.querySelector('${swT}');
        return {ok: s.getAttribute('aria-checked')===${JSON.stringify(String(st0.reduced))} && (document.documentElement.dataset.material||'off')===${JSON.stringify(dom0)}, detail: 'checked='+s.getAttribute('aria-checked')+' material='+(document.documentElement.dataset.material||'off')};`, 6_000);
      const st2 = await read();
      toggleOk = off[0] && st1.tier === 'off' && st1.reduced === true && back[0] && st2.tier === st0.tier && st2.reduced === st0.reduced;
      toggleDetail = `开 → ${off[1]} / state=${st1.tier},reduced=${st1.reduced}; 关 → ${back[1]} / state=${st2.tier},reduced=${st2.reduced}`;
    } else {
      toggleOk = s0.note.length > 0 && dom0 === 'off';
    }
    // 减弱动效:html[data-reduce-motion] + 计算样式时长归零
    const m0 = (await js(`(function(){ var s=document.querySelector('${swM}'); return s ? s.getAttribute('aria-checked') : 'missing'; })()`)) as string;
    if (m0 === 'missing') { await esc(ctx); return [false, '未找到「减弱动效」开关']; }
    await js(`(function(){ document.querySelector('${swM}').click(); })()`);
    const motion = await waitFor('reduce motion on', `
      var s=document.querySelector('${swM}'), thumb=document.querySelector('${SETTINGS} .seg-thumb') || document.querySelector('${SETTINGS} .toggle');
      var d=getComputedStyle(thumb).transitionDuration.split(',').map(parseFloat).every(function(x){ return x<=0.05; });
      return {ok: s.getAttribute('aria-checked')==='true' && document.documentElement.dataset.reduceMotion==='true' && d, detail: 'checked='+s.getAttribute('aria-checked')+' attr='+document.documentElement.dataset.reduceMotion+' transitionDuration='+getComputedStyle(thumb).transitionDuration};`, 4_000);
    await js(`(function(){ document.querySelector('${swM}').click(); })()`);
    const motionBack = await waitFor('reduce motion back', `
      var s=document.querySelector('${swM}'), attr=document.documentElement.dataset.reduceMotion;
      return {ok: s.getAttribute('aria-checked')===${JSON.stringify(m0)} && attr===${JSON.stringify(m0)}, detail: 'checked='+s.getAttribute('aria-checked')+' attr='+attr};`, 4_000);
    await esc(ctx);
    const closed = await waitFor('settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
    return [toggleOk && motion[0] && motionBack[0] && closed[0], `起始 state(原始)=${JSON.stringify(raw0)}; 归一=${normalized}; 起始 state=${JSON.stringify(st0)} dom=${dom0}; 减少透明度: ${toggleDetail}; 减弱动效: ${motion[1]} / 恢复: ${motionBack[1]}; Esc: ${closed[1]}`];
  });

  /* ========== 12. 弹出按钮 ========== */
  await step('弹出按钮(PopupButton):↓ 打开并高亮首项、当前项打勾;↓ Enter 选择生效;Esc 关闭且焦点回触发按钮;检查器工作区选择与模型选择均为弹出按钮(非原生 select)', async () => {
    const T = '[data-testid="status-filter"]';
    const M = '[data-testid="status-filter-menu"]';
    await js(`(function(){ var b=document.querySelector('${T}'); if(b) b.focus(); })()`);
    await keyOn(ctx, `document.querySelector('${T}')`, { key: DOWN });
    const opened = await waitFor('filter menu by ArrowDown', `
      var m=document.querySelector('${M}'), b=document.querySelector('${T}');
      if(!m) return {ok:false, detail:'menu not open'};
      var it=m.querySelectorAll('.menu-item'), act=m.querySelectorAll('.menu-item.is-active');
      return {ok: it.length>=4 && act.length===1 && document.activeElement===it[0] && m.querySelectorAll('.menu-check svg').length===1 && b.getAttribute('aria-haspopup')==='menu', detail: 'items='+it.length+' checked='+m.querySelectorAll('.menu-check svg').length+' firstFocused='+(document.activeElement===it[0])};`, 4_000);
    if (!opened[0]) return opened;
    await keyOn(ctx, 'document.activeElement', { key: DOWN });
    const pickLabel = (await js(`(function(){ var a=document.querySelector('${M} .menu-item.is-active'); window.__uvPick=a ? a.textContent.trim() : ''; return window.__uvPick; })()`)) as string;
    await keyOn(ctx, 'document.activeElement', { key: 'Enter' });
    const picked = await waitFor('picked option applied + focus returned', `
      var b=document.querySelector('${T}');
      return {ok: !document.querySelector('${M}') && (b.getAttribute('aria-label')||'').indexOf(window.__uvPick)>=0 && document.activeElement===b, detail: 'label='+b.getAttribute('aria-label')+' focusOnTrigger='+(document.activeElement===b)};`, 4_000);
    await keyOn(ctx, `document.querySelector('${T}')`, { key: DOWN });
    await waitFor('filter menu reopened', `return {ok: !!document.querySelector('${M}'), detail:'open'};`, 3_000);
    await esc(ctx);
    const escClosed = await waitFor('filter menu closed by Esc', `
      var b=document.querySelector('${T}');
      return {ok: !document.querySelector('${M}') && document.activeElement===b, detail: 'menu='+(document.querySelector('${M}')?'open':'closed')+' focusOnTrigger='+(document.activeElement===b)};`, 3_000);
    // 恢复「全部」
    await realClick(ctx, T);
    await waitFor('filter menu for restore', `return {ok: !!document.querySelector('${M}'), detail:'open'};`, 3_000);
    await js(`(function(){ var it=document.querySelector('${M} .menu-item'); if(it) it.click(); })()`);
    const restored = await waitFor('filter restored to all', `return {ok: !document.querySelector('${M}') && document.querySelectorAll('.session-item').length>=3, detail: 'rows='+document.querySelectorAll('.session-item').length};`, 4_000);
    // 检查器 Files 页的工作区选择 = 弹出按钮;模型选择 = 弹出按钮
    await ctx.clickTab('.dock', 'files');
    const popups = JSON.parse((await js(`(function(){
      var ws=document.querySelector('.dock [data-testid="ws-select"]'), model=document.querySelector('[data-testid="model-picker"]');
      return JSON.stringify({ ws: !!ws && ws.tagName==='BUTTON' && ws.getAttribute('aria-haspopup')==='menu', model: !!model && model.tagName==='BUTTON' && model.getAttribute('aria-haspopup')==='menu', selects: document.querySelectorAll('select').length }); })()`)) as string) as { ws: boolean; model: boolean; selects: number };
    await ctx.clickTab('.dock', 'overview');
    return [opened[0] && picked[0] && escClosed[0] && restored[0] && popups.ws && popups.model && popups.selects === 0,
      `${opened[1]}; ↓ Enter 选「${pickLabel}」: ${picked[1]}; Esc: ${escClosed[1]}; 恢复: ${restored[1]}; 检查器工作区选择=弹出按钮 ${popups.ws} / 模型选择=弹出按钮 ${popups.model} / 原生 select=${popups.selects}`];
  });

  /* ========== 13. Tooltip ========== */
  await step('Tooltip(macOS help tag):悬停 600ms 后出现 role=tooltip,文案 = 触发元素 aria-label,11px 圆角 6;移开消失(取代原生 title)', async () => {
    const T = '[data-testid="inspector-toggle"]';
    // 前置:收掉上一步(脚本点击不触发 mousedown / keydown)可能残留的 tooltip
    await keyOn(ctx, 'document.body', { key: 'Shift' });
    await waitFor('no tooltip before hover', `var t=document.querySelector('.tooltip'); return {ok: !t || getComputedStyle(t).visibility==='hidden', detail:'hidden'};`, 2_000);
    await js(`(function(){ document.querySelector('${T}').dispatchEvent(new MouseEvent('mouseover',{bubbles:true})); })()`);
    await sleep(350);
    const early = (await js(`(function(){ var t=document.querySelector('.tooltip'); return !t || getComputedStyle(t).visibility==='hidden' || t.textContent===''; })()`)) as boolean;
    const shown = await waitFor('tooltip after delay', `
      var b=document.querySelector('${T}'), t=document.querySelector('.tooltip'); if(!t) return {ok:false, detail:'no tooltip node'};
      var cs=getComputedStyle(t), want=b.getAttribute('aria-label')||'';
      return {ok: cs.visibility!=='hidden' && t.textContent===want && t.getAttribute('role')==='tooltip' && cs.fontSize==='11px' && cs.borderTopLeftRadius==='6px' && cs.position==='fixed', detail: 'text=「'+t.textContent.slice(0,20)+'」 matchesAria='+(t.textContent===want)+' font='+cs.fontSize+' radius='+cs.borderTopLeftRadius+' pos='+cs.position};`, 3_000);
    await shot('tooltip');
    await js(`(function(){ document.querySelector('${T}').dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:document.body})); })()`);
    const gone = await waitFor('tooltip hidden on leave', `var t=document.querySelector('.tooltip'); return {ok: !t || getComputedStyle(t).visibility==='hidden', detail: 'hidden'};`, 3_000);
    return [early && shown[0] && gone[0], `350ms 时未出现=${early}; ${shown[1]}; 移开: ${gone[1]}`];
  });

  /* ========== 14. 命令面板 ========== */
  await step('命令面板(Ctrl+K):Spotlight 式面板(距顶 20% / 宽 560 / 圆角 12),搜索框聚焦;↓ 移动高亮,Enter 执行的正是高亮项;↑ 绕回;无匹配提示;Esc 关闭且焦点回归', async () => {
    const ORIGIN = '[data-testid="inspector-toggle"]';
    await js(`(function(){ document.querySelector('${ORIGIN}').focus(); })()`);
    await globalKey(ctx, { key: 'k', ctrlKey: true });
    const opened = await waitFor('cmdk opened', `
      var c=document.querySelector('[data-testid="cmdk-overlay"] .cmdk'), input=c?c.querySelector('.cmdk-search input'):null;
      if(!c) return {ok:false, detail:'not open'};
      var r=c.getBoundingClientRect(), cs=getComputedStyle(c), items=c.querySelectorAll('[data-testid="cmdk-item"]'), on=c.querySelectorAll('.cmdk-item.is-active');
      return { ok: !!input && document.activeElement===input && Math.round(r.width)===560 && cs.borderTopLeftRadius==='12px' && Math.abs(r.top-window.innerHeight*0.2)<=1 && items.length>=10 && on.length===1 && on[0].getAttribute('aria-selected')==='true'
          && r.left>=0 && r.right<=window.innerWidth,
        detail: 'inputFocused='+(document.activeElement===input)+' panel='+Math.round(r.width)+'@top'+Math.round(r.top)+' (20%='+Math.round(window.innerHeight*0.2)+') radius='+cs.borderTopLeftRadius+' items='+items.length+' highlighted='+on.length};`, 4_000);
    if (!opened[0]) return opened;
    // ↓ 一路走到高亮项是 tab:logs,记下高亮项,Enter → 正是它被执行
    let target = '';
    for (let k = 0; k < 14 && target !== 'tab:logs'; k++) {
      await keyOn(ctx, 'document.activeElement', { key: DOWN });
      target = (await js(`(function(){ var a=document.querySelector('[data-testid="cmdk-item"].is-active'); return a ? a.getAttribute('data-command') : ''; })()`)) as string;
    }
    const before = (await js(`(function(){ var on=document.querySelector('[data-testid="cmdk-item"].is-active'), all=[].slice.call(document.querySelectorAll('[data-testid="cmdk-item"]'));
      return all.slice(0, all.indexOf(on)).map(function(x){ return x.getAttribute('data-command').split(':')[0]; }).join(','); })()`)) as string;
    await shot('cmdk-keyboard');
    await keyOn(ctx, 'document.activeElement', { key: 'Enter' });
    const ran = await waitFor('Enter ran highlighted', `
      var t=document.querySelector('.dock-tab[data-tab="logs"]');
      return {ok: !document.querySelector('[data-testid="cmdk-overlay"]') && !!t && t.getAttribute('aria-selected')==='true', detail: 'highlighted=${target} logsSelected='+(t?t.getAttribute('aria-selected'):'none')+' closed='+(document.querySelector('[data-testid="cmdk-overlay"]')===null)};`, 4_000);
    await globalKey(ctx, { key: 'k', ctrlKey: true });
    await waitFor('cmdk reopened', `return {ok: !!document.querySelector('[data-testid="cmdk-overlay"]'), detail:'open'};`, 3_000);
    await keyOn(ctx, 'document.activeElement', { key: 'ArrowUp' });
    const wrap = await waitFor('ArrowUp wraps to last', `
      var all=[].slice.call(document.querySelectorAll('[data-testid="cmdk-item"]')), on=document.querySelector('[data-testid="cmdk-item"].is-active');
      return {ok: !!on && on===all[all.length-1], detail: 'lastHighlighted='+(on===all[all.length-1])};`, 3_000);
    await ctx.typeInto('.cmdk-search input', 'zzj-没有这个命令');
    const empty = await waitFor('no-match hint', `var e=document.querySelector('.cmdk-empty'); return {ok: !!e && e.textContent.length>0 && document.querySelectorAll('[data-testid="cmdk-item"]').length===0, detail: e?e.textContent.slice(0,20):'none'};`, 3_000);
    await esc(ctx);
    const closed = await waitFor('cmdk closed by Esc + focus returned', `
      return {ok: !document.querySelector('[data-testid="cmdk-overlay"]') && document.activeElement===document.querySelector('${ORIGIN}'), detail: 'closed='+(document.querySelector('[data-testid="cmdk-overlay"]')===null)+' focusBack='+(document.activeElement===document.querySelector('${ORIGIN}'))};`, 3_000);
    await ctx.clickTab('.dock', 'overview');
    return [ran[0] && wrap[0] && empty[0] && closed[0], `${opened[1]}; ↓ 依次经过 [${before}] 到 ${target}; Enter: ${ran[1]}; ↑ 绕回: ${wrap[1]}; 无匹配: ${empty[1]}; Esc: ${closed[1]}`];
  });

  /* ========== 15. 更新浮层(Popover) ========== */
  await step('浮层(Popover):更新胶囊点开 → 焦点进入浮层;Esc 只关浮层、胶囊保留且焦点回胶囊;点外部关闭', async () => {
    const PILL = '[data-testid="update-banner"]';
    const POP = '[data-testid="update-popover"]';
    const base = { checking: false, currentVersion: '0.2.9', latest: null, notes: '', downloaded: false, error: '', channel: '', progress: null };
    win.webContents.send('update:state', { ...base, latest: 'v9.9.9', channel: 'verify', progress: { received: 10_000_000, total: 40_000_000, speedBps: 1_000_000 } });
    const pill = await waitFor('update pill', `var b=document.querySelector('${PILL}'); return {ok: !!b && b.classList.contains('downloading'), detail: 'pill='+(b?b.className:'none')};`, 4_000);
    if (!pill[0]) { win.webContents.send('update:state', base); return pill; }
    await realClick(ctx, PILL);
    const opened = await waitFor('popover opened', `
      var p=document.querySelector('${POP}'); if(!p) return {ok:false, detail:'not open'};
      var r=p.getBoundingClientRect();
      return { ok: p.getAttribute('role')==='dialog' && p.contains(document.activeElement) && r.left>=0 && r.top>=0 && r.right<=window.innerWidth && r.bottom<=window.innerHeight && !!p.querySelector('.update-bar-fill'),
        detail: 'role='+p.getAttribute('role')+' focusedIn='+(p.contains(document.activeElement))+' rect=['+[r.left,r.top,r.right,r.bottom].map(Math.round).join(',')+']'};`, 4_000);
    await esc(ctx);
    const escClosed = await waitFor('popover closed by Esc, pill stays, focus back', `
      var b=document.querySelector('${PILL}');
      return {ok: !document.querySelector('${POP}') && !!b && document.activeElement===b, detail: 'popover='+(document.querySelector('${POP}')?'open':'closed')+' pill='+(!!b)+' focusOnPill='+(!!b && document.activeElement===b)};`, 3_000);
    await realClick(ctx, PILL);
    await waitFor('popover reopened', `return {ok: !!document.querySelector('${POP}'), detail:'open'};`, 3_000);
    await outsideClick(ctx);
    const outside = await waitFor('popover closed by outside pointerdown', `return {ok: !document.querySelector('${POP}') && !!document.querySelector('${PILL}'), detail: document.querySelector('${POP}')?'still open':'closed'};`, 3_000);
    win.webContents.send('update:state', base);
    const cleared = await waitFor('pill cleared', `return {ok: !document.querySelector('${PILL}'), detail: 'pill='+(document.querySelector('${PILL}')?'still':'gone')};`, 4_000);
    return [opened[0] && escClosed[0] && outside[0] && cleared[0], `${pill[1]}; 打开: ${opened[1]}; Esc: ${escClosed[1]}; 点外部: ${outside[1]}; 复位: ${cleared[1]}`];
  });

  /* ========== 16. 反模式(蓝本 §10) ========== */
  await step('反模式(蓝本 §10):无原生 select / 无 title= 提示 / 无字符与 Emoji 图标 / 分组标题不全大写 / 分段控件非蓝底白字 / 不以应用名与技术串作标题 / 图标按钮均有 accessible name', async () => {
    await globalKey(ctx, { key: ',', ctrlKey: true });
    await waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 4_000);
    await ctx.clickTab(SETTINGS, 'general');
    await sleep(150);
    const raw = (await js(`(function(){
      var groups=['.ws-group-head','.dock-group-title','.settings-section','.cmdk-group-title'];
      var gels=groups.map(function(sel){ return document.querySelector(sel); }).filter(Boolean);
      var upper=gels.some(function(el){ var t=el.textContent.trim(); return t!=='' && /[a-z]/i.test(t) && t===t.toUpperCase(); });
      var transforms=gels.map(function(el){ return getComputedStyle(el).textTransform; });
      var on=document.querySelector('${SETTINGS} .seg button.on'), seg=on?getComputedStyle(on):null;
      var label=document.querySelector('${SETTINGS} .settings-k');
      var bar=document.querySelector('.titlebar');
      var segBg=seg?seg.backgroundColor:'none', segFg=seg?seg.color:'none', labelFg=label?getComputedStyle(label).color:'none';
      return JSON.stringify({
        selects: document.querySelectorAll('select').length,
        titled: document.querySelectorAll('[title]').length,
        chars: /[☰⚙⚑📎📁▍×✓⬢📱⚠]/.test(document.body.textContent),
        upper: upper, transforms: transforms,
        segBg: segBg, segSameAsLabel: segFg===labelFg,
        title: (document.querySelector('.toolbar-title')||{}).textContent||'',
        tech: /\\d+\\.\\d+\\.\\d+\\.\\d+:\\d+|runtime [\\w.\\-]+ ·/.test(bar.textContent),
        nameless: [].slice.call(document.querySelectorAll('.icon-btn, .doc-menu-btn, .session-export')).filter(function(b){ return (b.getAttribute('aria-label')||'').trim()===''; }).length,
        handCursor: [].slice.call(document.querySelectorAll('.btn, .session-item, .menu-item')).some(function(el){ return getComputedStyle(el).cursor==='pointer'; }),
      }); })()`)) as string;
    const q = JSON.parse(raw) as { selects: number; titled: number; chars: boolean; upper: boolean; transforms: string[]; segBg: string; segSameAsLabel: boolean; title: string; tech: boolean; nameless: number; handCursor: boolean };
    await shot('settings-general');
    await esc(ctx);
    const closed = await waitFor('settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
    const segOk = q.segBg === 'rgba(0, 0, 0, 0)' || q.segBg === 'transparent';
    const ok = q.selects === 0 && q.titled === 0 && !q.chars && !q.upper && q.transforms.every((t) => t === 'none') && segOk && q.segSameAsLabel
      && q.title !== 'HMH Desktop' && !q.tech && q.nameless === 0 && !q.handCursor && closed[0];
    return [ok, `原生 select=${q.selects}; title 属性=${q.titled}; 字符/Emoji 图标=${q.chars}; 全大写分组标题=${q.upper}(text-transform=${q.transforms.join('/')}); 分段选中段底色=${q.segBg} 文字同标签色=${q.segSameAsLabel}; 标题=「${q.title.slice(0, 20)}」 非应用名=${q.title !== 'HMH Desktop'}; 主栏技术串=${q.tech}; 无 accessible name 的图标按钮=${q.nameless}; 手型光标=${q.handCursor}; Esc: ${closed[1]}`];
  });
}
