/**
 * UIVERIFY · 棒 W3 步(会话流 / 输入区 / 向导 / 性能;蓝本 §5.11–§5.13、§6、§12)。
 *
 * 由 uiverify.ts 在 fake 模式的 W2 步之后调用;迭代时 HMH_DESKTOP_UIVERIFY_SECTION=w3 只跑这一段
 * (完整验收不带该变量,步数只增不减)。确定形态(Markdown 回答 / 步骤组 / 出错的工具行)经 fake host
 * 的 /api/fake/emit 注入事件帧构造;审批链路仍走真实脚本任务(发送 → 审批 → 批准 / 拒绝)。
 */
import { runTaskToCompletion } from './uiverify-w2.ts';
import { evidenceShot, settledAfterReload } from './uiverify-wfb1-util.ts';
import { clickSend, esc, globalKey, installVar, keyOn, realClick, resize, type Pair, type StepContext } from './uiverify-util.ts';

const SESSION_MENU = '[data-testid="session-menu"]';
const MD = [
  '已完成修改,小结如下:', '',
  '## 改动说明', '',
  '- 新增 `parseBlocks` 解析器',
  '- 代码块带拷贝按钮', '',
  '> 注意:解析只认已闭合的标记。', '',
  '```ts',
  'export const answer = 42;',
  '```', '',
  '行内 `code`、**粗体**、*斜体*,以及 [文档链接](https://example.com/docs)。',
].join('\n');

const activeSession = (ctx: StepContext): Promise<string> =>
  ctx.js(`(function(){ var r=document.querySelector('.session-row.active'); return r ? r.dataset.sessionId : ''; })()`) as Promise<string>;

function emit(ctx: StepContext, sessionId: string, runId: string, kind: string, payload: Record<string, unknown>): Promise<boolean> {
  if (ctx.fakeEmit === undefined) return Promise.resolve(false);
  return ctx.fakeEmit(sessionId, runId, kind, payload);
}

/** 等某个 Toast 出现且文案命中;返回该 Toast 的文案。 */
function waitToast(ctx: StepContext, label: string, re: string, timeoutMs: number): Promise<Pair> {
  return ctx.waitFor(label, `
    var t=document.querySelector('[data-testid="toast"]');
    return {ok: !!t && t.getAttribute('role')==='status' && ${re}.test(t.textContent), detail: t ? t.textContent.slice(0,30) : 'no toast'};`, timeoutMs);
}

const SESSION_MENU_ITEM = `${SESSION_MENU} .menu-item`;

export async function runW3Steps(ctx: StepContext): Promise<void> {
  const { js, step, waitFor, shot, win, sleep } = ctx;
  // 自洽起步:收掉可能残留的引导层
  await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.runtime-guide button')).find(function(x){ return x.textContent.indexOf('演示')>=0 || x.textContent.indexOf('demo')>=0; }); if(b) b.click(); })()`);
  await installVar(ctx);

  /* ========== 1. 空状态 ========== */
  await step('空状态(§5.11):新会话未发消息 = 居中 44px 线性图标(tertiary)+ title-1 标题 + secondary 说明,无按钮;归档当前会话后 = 无会话态出现 prominent「新建会话」,点击新建会话', async () => {
    await globalKey(ctx, { key: 'n', ctrlKey: true });
    const withSession = await waitFor('empty state (session active)', `
      var e=document.querySelector('.stream-empty'); if(!e) return {ok:false, detail:'no empty state'};
      var ic=e.querySelector('.stream-empty-icon'), ti=e.querySelector('.stream-empty-title'), tx=e.querySelector('.stream-empty-text');
      var ir=ic?ic.getBoundingClientRect():null, cs=ti?getComputedStyle(ti):null, er=e.getBoundingClientRect(), sr=document.querySelector('.stream').getBoundingClientRect();
      var cx=Math.abs((er.left+er.right)/2-(sr.left+sr.right)/2)<=2, cy=Math.abs((er.top+er.bottom)/2-(sr.top+sr.bottom)/2)<=6;
      return { ok: !!ir && Math.round(ir.width)===44 && Math.round(ir.height)===44 && getComputedStyle(ic).color===window.__uvVar('--hmh-label-tertiary')
          && !!cs && cs.fontSize==='22px' && cs.fontWeight==='600' && cs.color===window.__uvVar('--hmh-label')
          && !!tx && getComputedStyle(tx).color===window.__uvVar('--hmh-label-secondary') && !e.querySelector('.btn') && cx && cy,
        detail: 'icon='+(ir?Math.round(ir.width)+'x'+Math.round(ir.height):'none')+' title='+(cs?cs.fontSize+'/'+cs.fontWeight:'none')+' body='+!!tx+' button='+(e.querySelector('.btn')?'present':'none')+' centered='+cx+'/'+cy};`, 5_000);
    await shot('stream-empty-session');
    // 无会话态:需要一个 runtime 已知的会话(本地新建的会话归档会 404),先跑完一个任务
    await js(`(function(){ window.__uvApproved=false; })()`);
    const ran = await runTaskToCompletion(ctx, '空状态验收前置任务');
    if (!ran[0]) return [false, `前置任务: ${ran[1]}`];
    await js(`(function(){ var r=document.querySelector('.session-row.active'); r.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:220,clientY:220})); })()`);
    const menu = await waitFor('ctx menu', `return {ok: !!document.querySelector('${SESSION_MENU_ITEM}'), detail:'open'};`, 3_000);
    if (!menu[0]) return [false, `右键菜单: ${menu[1]}`];
    await js(`(function(){ var it=[].slice.call(document.querySelectorAll('${SESSION_MENU_ITEM}')).find(function(x){ return /归档|Archive/.test(x.textContent); }); if(it) it.click(); })()`);
    // POL1 15:没有会话时输入框不再禁用(空状态下直接打字就能开始,见下一步);「+」附件钮照旧禁用
    const none = await waitFor('no-session empty state', `
      var e=document.querySelector('.stream-empty'); if(!e) return {ok:false, detail:'no empty state'};
      var b=e.querySelector('.btn.primary'), ta=document.querySelector('.composer textarea'), add=document.querySelector('[data-testid="composer-add"]');
      return { ok: !!b && /新建会话|New session/.test(b.textContent) && getComputedStyle(b).backgroundColor===window.__uvVar('--hmh-accent') && !!ta && ta.disabled===false && !!add && add.disabled===true,
        detail: 'button='+(b?b.textContent:'none')+' composer='+(ta?('disabled='+ta.disabled):'no textarea')+' attachDisabled='+(add?String(add.disabled):'none')};`, 6_000);
    if (none[0]) await shot('stream-empty-no-session');
    await js(`(function(){ var b=document.querySelector('.stream-empty .btn.primary'); if(b) b.click(); })()`);
    const created = await waitFor('new session via empty-state button', `
      var ta=document.querySelector('.composer textarea'), row=document.querySelector('.session-row.active');
      return {ok: !!ta && ta.disabled===false && !!row && !document.querySelector('.stream-empty .btn.primary'), detail: 'row='+(row?'active':'none')+' textarea='+(ta?String(ta.disabled):'none')};`, 5_000);
    return [withSession[0] && none[0] && created[0], `有会话: ${withSession[1]}; 归档后: ${none[1]}; 点「新建会话」: ${created[1]}`];
  });

  /* ========== 1b. 空状态下直接打字就能开始(POL1 15) ========== */
  await step('空状态直接开始:没有会话时输入框可用(占位「描述你的目标…」、底部是回车发送的提示)、「+」附件钮照旧禁用、中间的「新建会话」还在;打字 + 回车 = 新建会话并把这一条发出去(侧栏多出一个选中行、流里恰有一条这条用户消息、任务跑到回合汇总、有助手的回答、草稿清空);再来一遍,这回点发送钮', async () => {
    const once = async (how: 'Enter' | 'send button', text: string): Promise<Pair> => {
      await settledAfterReload(ctx);
      await installVar(ctx);
      const start = JSON.parse((await js(`JSON.stringify({rows:document.querySelectorAll('.session-row').length, sums:document.querySelectorAll('.turn-sum').length})`)) as string) as { rows: number; sums: number };
      const empty = await waitFor('no session: the empty state kept, the composer enabled with the plain placeholder, attach still disabled', `
        var btn=document.querySelector('.stream-empty .btn.primary'), ta=document.querySelector('.composer textarea'), add=document.querySelector('[data-testid="composer-add"]'), hint=document.querySelector('[data-testid="composer-hint"]');
        return {ok: !!btn && /新建会话|New session/.test(btn.textContent) && !document.querySelector('.session-row.active') && !!ta && ta.disabled===false && ta.value==='' && /^(描述你的目标…|Describe your goal…)$/.test(ta.placeholder) && !!add && add.disabled===true && !!hint && /^(Enter 发送 · Shift\\+Enter 换行|Enter to send · Shift\\+Enter for a new line)$/.test(hint.textContent),
          detail: 'button='+(btn?btn.textContent.trim():'none')+' activeRow='+!!document.querySelector('.session-row.active')+' composer='+(ta?('disabled='+ta.disabled+' placeholder='+ta.placeholder):'none')+' attachDisabled='+(add?String(add.disabled):'none')+' hint='+(hint?hint.textContent:'none')};`, 20_000);
      if (!empty[0]) return [false, `空状态: ${empty[1]}`];
      await js(`window.__uvApproved=false; true;`);
      await ctx.typeInto('.composer textarea', text);
      // 证据图:空状态下输入框里已经有字 —— 这时侧栏还没有会话行、「+」仍是禁用的(按回车之前的那一刻)
      const typed = await waitFor('typed in the empty state: text in the composer, still no session row, attach still disabled', `
        var ta=document.querySelector('.composer textarea'), add=document.querySelector('[data-testid="composer-add"]');
        return {ok: !!ta && ta.value===${JSON.stringify(text)} && !document.querySelector('.session-row.active') && !!add && add.disabled===true && !!document.querySelector('.stream-empty'), detail: 'draft='+JSON.stringify(ta ? ta.value : null)+' activeRow='+!!document.querySelector('.session-row.active')+' attachDisabled='+(add?String(add.disabled):'none')};`, 3_000);
      const typedShot = how === 'Enter' ? await evidenceShot(ctx, 'w3-empty-typing-dark.png') : '未截(同一画面)';
      if (!typed[0]) return [false, `打字之后: ${typed[1]}`];
      if (how === 'Enter') {
        await keyOn(ctx, `document.querySelector('.composer textarea')`, { key: 'Enter' });
      } else if ((await clickSend(ctx)) !== true) return [false, '未找到「发送」按钮'];
      return waitFor(`sent from the empty state via the ${how}`, `
        var ap=document.querySelector('.approval-card .btn.primary');
        if (ap && !ap.disabled && !window.__uvApproved) { window.__uvApproved=true; ap.click(); }
        var rows=document.querySelectorAll('.session-row').length, active=document.querySelector('.session-row.active'), ta=document.querySelector('.composer textarea');
        var users=[].slice.call(document.querySelectorAll('.turn.user')).filter(function(x){ return x.textContent.indexOf(${JSON.stringify(text)}) >= 0; }).length;
        var sums=document.querySelectorAll('.turn-sum').length;
        var answered=[].slice.call(document.querySelectorAll('.turn:not(.user)')).some(function(x){ return x.textContent.indexOf('echo:')>=0; });
        return {ok: rows >= ${start.rows + 1} && !!active && !!ta && ta.value==='' && users===1 && sums > ${start.sums} && answered,
          detail: 'rows ${start.rows}→'+rows+' active='+(active?active.dataset.sessionId:'none')+' userTurns='+users+' sums ${start.sums}→'+sums+' answered='+answered+' draft='+(ta?JSON.stringify(ta.value):'none')+' approved='+!!window.__uvApproved+'; 打字之后(按回车 / 点发送之前): '+${JSON.stringify(`${typed[1]}; 证据图: ${typedShot}`)}};`, 15_000);
    };
    const viaEnter = await once('Enter', '空状态直接开始:回车');
    if (!viaEnter[0]) return [false, `回车: ${viaEnter[1]}`];
    const viaButton = await once('send button', '空状态直接开始:发送钮');
    // 收尾:回到上一步结束时的样子(一个刚新建、还没发消息的会话),后面的步骤不用改
    await globalKey(ctx, { key: 'n', ctrlKey: true });
    const tidy = await waitFor('fresh empty session for the steps that follow', `var ts=document.querySelectorAll('.turn').length, id=(document.querySelector('.session-row.active')||{dataset:{}}).dataset.sessionId||''; return {ok: ts===0 && id!=='', detail:'turns='+ts+' id='+id};`, 5_000);
    return [viaButton[0] && tidy[0], `回车: ${viaEnter[1]}; 发送钮: ${viaButton[1]}; 收尾: ${tidy[1]}`];
  });

  /* ========== 2. 用户气泡 + 助手回答排版 ========== */
  await step('会话流(§5.11):用户气泡右对齐(最大宽 72%,圆角 18/18/6/18,bg-bubble);助手回答无卡片——标题 semibold、列表、引用、代码块(bg-code 圆角 8 mono 12/18 内滚动)、行内代码(圆角 4)、链接为 accent 文字按钮(不跳转,无远程加载)', async () => {
    const sid = await activeSession(ctx);
    if (sid === '') return [false, 'no active session'];
    const runId = `uv-md-${Date.now()}`;
    if (!await emit(ctx, sid, runId, 'run.started', { task: '气泡与排版验收', mode: 'auto' })) return [false, 'fakeEmit 不可用(仅 fake 模式)'];
    const user = await waitFor('user turn', `var t=[].slice.call(document.querySelectorAll('.turn.user')).filter(function(x){ return x.textContent.indexOf('气泡与排版验收')>=0; }); return {ok: t.length===1, detail:'count='+t.length};`, 5_000);
    if (!user[0]) return user;
    if (!await emit(ctx, sid, runId, 'run.completed', { text: MD, turns: 1, toolUses: 2 })) return [false, 'fakeEmit 失败'];
    const w = await waitFor('assistant markdown rendered', `
      var u=[].slice.call(document.querySelectorAll('.turn.user')).pop(), a=u.nextElementSibling;
      if(!u || !a || !a.classList.contains('assistant') || !a.querySelector('.code-block')) return {ok:false, detail:'not rendered yet'};
      var col=document.querySelector('.stream-col'), cr=col.getBoundingClientRect(), ur=u.getBoundingClientRect(), ucs=getComputedStyle(u);
      var radius=[ucs.borderTopLeftRadius,ucs.borderTopRightRadius,ucs.borderBottomRightRadius,ucs.borderBottomLeftRadius].join(',');
      var acs=getComputedStyle(a), h=a.querySelector('.md-h2'), hcs=h?getComputedStyle(h):null;
      var code=a.querySelector('.turn-code'), ccs=getComputedStyle(code), ic=a.querySelector('.md-code'), ics=getComputedStyle(ic), lk=a.querySelector('.md-link');
      var bubbleRight=Math.abs(ur.right-cr.right)<=1, withinMax=ur.width<=cr.width*0.72+0.5;
      var plain=acs.backgroundColor==='rgba(0, 0, 0, 0)' && acs.boxShadow==='none' && parseFloat(acs.paddingLeft)===0 && parseFloat(acs.paddingRight)===0;
      var parts = !!h && hcs.fontWeight==='600' && hcs.fontSize==='17px' && a.querySelectorAll('.md-list li').length===2 && !!a.querySelector('.md-quote')
        && !!a.querySelector('strong') && !!a.querySelector('em')
        && ccs.backgroundColor===window.__uvVar('--hmh-bg-code') && ccs.borderTopLeftRadius==='8px' && ccs.fontSize==='12px' && ccs.lineHeight==='18px' && ccs.overflowX==='auto' && code.textContent.indexOf('export const answer = 42;')===0
        && ics.borderTopLeftRadius==='4px' && ics.backgroundColor===window.__uvVar('--hmh-fill-secondary') && ics.fontSize==='12px';
      var link = !!lk && lk.tagName==='BUTTON' && getComputedStyle(lk).color===window.__uvVar('--hmh-accent-text') && !a.querySelector('a[href]') && !a.querySelector('img, iframe, script, link[rel]');
      return { ok: bubbleRight && withinMax && radius==='18px,18px,6px,18px' && ucs.backgroundColor===window.__uvVar('--hmh-bg-bubble') && parseFloat(ucs.paddingTop)===8 && parseFloat(ucs.paddingLeft)===14
          && parseFloat(getComputedStyle(u.querySelector('.turn-text')).fontSize)===15 && plain && parts && link,
        detail: 'bubbleRight='+bubbleRight+' width='+Math.round(ur.width)+'/'+Math.round(cr.width*0.72)+' radius='+radius+' bubbleBg='+(ucs.backgroundColor===window.__uvVar('--hmh-bg-bubble'))+' assistantPlain='+plain+' h2='+(hcs?hcs.fontSize+'/'+hcs.fontWeight:'none')+' list='+a.querySelectorAll('.md-list li').length+' code='+(ccs.backgroundColor===window.__uvVar('--hmh-bg-code'))+'/'+ccs.borderTopLeftRadius+'/'+ccs.fontSize+' inlineCode='+ics.borderTopLeftRadius+' linkBtn='+(!!lk)};`, 6_000);
    await shot('stream-markdown');
    return w;
  });

  /* ========== 3. 拷贝:代码块 / 链接 ========== */
  await step('拷贝:代码块拷贝按钮静息不可见、hover / 聚焦规则存在(CSSOM),点击 → Toast「已拷贝代码」;回答里的链接点击 = Toast「已拷贝链接」且不发生跳转', async () => {
    const rest = (await js(`(function(){
      var rules=[];
      for (var i=0;i<document.styleSheets.length;i++){ var ss=document.styleSheets[i]; var rs; try { rs=ss.cssRules; } catch(e){ continue; }
        for (var j=0;j<rs.length;j++){ var r=rs[j]; if (r.selectorText && r.selectorText.indexOf('.code-block:hover .code-copy')>=0) rules.push(r.style.opacity); } }
      var btns=[].slice.call(document.querySelectorAll('.code-copy'));
      return JSON.stringify({ rules: rules, hidden: btns.length>0 && btns.every(function(b){ return getComputedStyle(b).opacity==='0'; }), aria: btns.every(function(b){ return (b.getAttribute('aria-label')||'')!==''; }), count: btns.length });
    })()`)) as string;
    const q = JSON.parse(rest) as { rules: string[]; hidden: boolean; aria: boolean; count: number };
    if (q.rules.indexOf('1') < 0 || !q.hidden || !q.aria) return [false, `hover 规则=${q.rules.join('/')}; 静息不可见=${q.hidden}; aria-label=${q.aria}`];
    const href0 = (await js(`location.href`)) as string;
    // 剪贴板写入要求文档有焦点:窗口先置前并确认;浏览器侧的焦点比渲染进程晚一拍(刚置前的头几百毫秒
    // 写入会被拒),所以先探到"可写"再点按钮。探不出来就如实失败,不把被拒当成通过。
    win.focus();
    win.webContents.focus();
    const focused = await waitFor('document focus', `return {ok: document.hasFocus(), detail:'hasFocus='+document.hasFocus()};`, 3_000);
    if (!focused[0]) return [false, `窗口未获得焦点,剪贴板写入无法验证(${focused[1]})`];
    let warm: Pair = [false, 'not probed'];
    for (let i = 0; i < 16 && !warm[0]; i++) {
      const r = (await js(`navigator.clipboard.writeText('uv').then(function(){ return 'ok'; }, function(e){ return (e&&e.name)+': '+(e&&e.message); })`)) as string;
      warm = r === 'ok' ? [true, `第 ${i + 1} 次探测可写`] : [false, r];
      if (!warm[0]) await sleep(250);
    }
    if (!warm[0]) return [false, `剪贴板不可写(${warm[1]}),无法验证拷贝`];
    /** 点一个拷贝入口并取 Toast 文字。Toast 是「复制失败」且期间窗口失焦(共享桌面上被别的窗口抢走焦点后,浏览器会拒绝
     *  无焦点文档的剪贴板写入)时,重新置前、等 Toast 清掉再点,最多 3 次,每次都记进明细;窗口一直有焦点仍然失败 = 真失败,不重试。 */
    const copyOnce = async (clickJs: string, label: string, re: RegExp): Promise<string> => {
      const notes: string[] = [];
      for (let attempt = 1; attempt <= 3; attempt++) {
        await waitFor('no stale toast', `return {ok: !document.querySelector('[data-testid="toast"]'), detail:'clear'};`, 6_000);
        await js(`(function(){ window.__uvFocusLog=[]; return true; })()`);
        await js(clickJs);
        const t = await waitToast(ctx, label, '/./', 4_000);
        if (re.test(t[1])) return notes.length === 0 ? t[1] : `${t[1]}(此前 ${notes.join('; ')})`;
        const lostFocus = (await js(`(function(){ var l=window.__uvFocusLog||[]; return !document.hasFocus() || l.some(function(x){ return x.indexOf('blur')===0 || (x.indexOf('visibilitychange')===0 && x.slice(-6)==='hidden'); }); })()`)) as boolean;
        notes.push(`第 ${attempt} 次 ${t[1]}(${lostFocus ? '窗口失焦/被遮挡' : '窗口有焦点'})`);
        if (!lostFocus) break;
        win.focus();
        win.webContents.focus();
        await waitFor('document focus again', `return {ok: document.hasFocus(), detail:'hasFocus='+document.hasFocus()};`, 3_000);
      }
      return `复制失败 ${notes.join('; ')}`;
    };
    const t1 = await copyOnce(`(function(){ var b=[].slice.call(document.querySelectorAll('.code-copy')).pop(); if(b) b.click(); })()`, 'code copied toast', /已拷贝代码|Code copied/);
    const t2 = await copyOnce(`(function(){ var l=[].slice.call(document.querySelectorAll('.md-link')).pop(); if(l) l.click(); })()`, 'link copied toast', /已拷贝链接|Link copied/);
    const href1 = (await js(`location.href`)) as string;
    const copied = /已拷贝代码|Code copied/.test(t1) && /已拷贝链接|Link copied/.test(t2);
    return [copied && href0 === href1, `hover/聚焦规则 opacity=${q.rules.join('/')} 静息 opacity=0:${q.hidden}; 焦点=${focused[1]}; 剪贴板${warm[1]}; 代码块: ${t1}; 链接: ${t2}; 页面未跳转=${href0 === href1}`];
  });

  /* ========== 4. 工具行 / 步骤组 ========== */
  await step('工具活动(§5.11):运行中 = 转圈 +「执行中」;完成后 = 绿勾 + 耗时,容器 fill-tertiary 圆角 10 无边框;连续 3 个完成的工具合并为「3 个步骤」折叠组;出错的工具单独成行(红叉 +「失败」);展开 = 分组单元格内的参数 / 输出(mono,最高 220)', async () => {
    const sid = await activeSession(ctx);
    if (sid === '') return [false, 'no active session'];
    const runId = `uv-tools-${Date.now()}`;
    if (!await emit(ctx, sid, runId, 'run.started', { task: '多步骤工具验收', mode: 'auto' })) return [false, 'fakeEmit 不可用'];
    await waitFor('user turn', `var t=[].slice.call(document.querySelectorAll('.turn.user')).filter(function(x){ return x.textContent.indexOf('多步骤工具验收')>=0; }); return {ok: t.length===1, detail:'count='+t.length};`, 5_000);
    const tools: Array<[string, Record<string, unknown>, string]> = [
      ['read_file', { path: 'src/app.ts' }, 'export const a = 1;'],
      ['grep', { pattern: 'parseBlocks' }, 'src/markdown.tsx:12'],
      ['list_files', { path: 'src' }, 'app.ts\nmarkdown.tsx'],
    ];
    let running: Pair = [false, 'skipped'];
    let i = 0;
    for (const [name, args, out] of tools) {
      await emit(ctx, sid, runId, 'tool.started', { name, argsPreview: JSON.stringify(args) });
      if (i === 0) {
        running = await waitFor('running tool row', `
          var c=document.querySelector('.tool-card[data-state="running"]'); if(!c) return {ok:false, detail:'no running card'};
          var sp=c.querySelector('.spinner'), st=c.querySelector('.tool-status-text'), cs=getComputedStyle(c);
          return { ok: !!sp && getComputedStyle(sp).borderTopColor===window.__uvVar('--hmh-accent') && /执行中|Running/.test(st.textContent)
              && cs.backgroundColor===window.__uvVar('--hmh-fill-tertiary') && cs.borderTopWidth==='0px' && cs.borderTopLeftRadius==='10px'
              && getComputedStyle(c.querySelector('.tool-name')).fontSize==='12px',
            detail: 'spinner='+!!sp+' status='+(st?st.textContent:'none')+' bg='+cs.backgroundColor+'/'+window.__uvVar('--hmh-fill-tertiary')+' border='+cs.borderTopWidth+' radius='+cs.borderTopLeftRadius};`, 4_000);
      }
      await sleep(160);
      await emit(ctx, sid, runId, 'tool.completed', { name, isError: false, outputPreview: out });
      await sleep(60);
      i += 1;
    }
    await emit(ctx, sid, runId, 'tool.started', { name: 'write_file', argsPreview: JSON.stringify({ path: 'out.txt' }) });
    await sleep(120);
    await emit(ctx, sid, runId, 'tool.completed', { name: 'write_file', isError: true, outputPreview: 'EACCES: permission denied' });
    await emit(ctx, sid, runId, 'run.completed', { text: '三步完成,写入失败。', turns: 1, toolUses: 4 });
    const w = await waitFor('tool group + error row', `
      var g=document.querySelector('.tool-group[data-count="3"]'); if(!g || !document.querySelector('.tool-card[data-state="error"]')) return {ok:false, detail:'group='+(!!g)};
      var cards=g.querySelectorAll('.tool-card'), err=document.querySelector('.tool-card[data-state="error"]');
      var name=g.querySelector('.tool-name'), ncs=getComputedStyle(name), st=g.querySelector('.tool-status-text'), gcs=getComputedStyle(g);
      var names=[].slice.call(cards).map(function(c){ return c.getAttribute('data-tool'); }).join(',');
      var meta=g.querySelector('.tool-group-meta').textContent;
      var idle = document.querySelectorAll('.tool-card[data-state="running"]').length===0 && document.querySelectorAll('.stream .spinner').length===0;
      return { ok: !g.open && /3 个步骤|3 steps/.test(name.textContent) && cards.length===3 && names==='read_file,grep,list_files' && meta.indexOf('read_file')>=0
          && gcs.backgroundColor===window.__uvVar('--hmh-fill-tertiary') && gcs.borderTopWidth==='0px' && gcs.borderTopLeftRadius==='10px'
          && ncs.fontSize==='12px' && /mono/i.test(ncs.fontFamily) && /ms|s$|完成|Done/.test(st.textContent) && getComputedStyle(g.querySelector('.tool-mark')).color===window.__uvVar('--hmh-green-text')
          && err.getAttribute('data-tool')==='write_file' && /失败|Failed/.test(err.querySelector('.tool-status-text').textContent) && getComputedStyle(err.querySelector('.tool-mark')).color===window.__uvVar('--hmh-red-text') && idle,
        detail: 'group='+(g?name.textContent:'none')+' closed='+(g?!g.open:false)+' members='+names+' meta='+meta+' bg='+(gcs.backgroundColor===window.__uvVar('--hmh-fill-tertiary'))+' border='+gcs.borderTopWidth+' duration='+(st?st.textContent:'none')+' errorRow='+err.querySelector('.tool-status-text').textContent+' idle='+idle};`, 6_000);
    await shot('stream-tools');
    // 展开:组 → 第一张工具卡;参数 / 输出 = 分组单元格内的 mono 块(最高 220,内滚动)
    await js(`(function(){ var g=document.querySelector('.tool-group[data-count="3"]'); g.querySelector('summary').click(); g.querySelector('.tool-card summary').click(); })()`);
    const open = await waitFor('group + card open', `
      var g=document.querySelector('.tool-group[data-count="3"]'), c=g.querySelector('.tool-card');
      if (!g.open || !c.open) return {ok:false, detail:'groupOpen='+g.open+' cardOpen='+c.open};
      var ks=[].slice.call(c.querySelectorAll('.tool-cell-k')).map(function(k){ return k.textContent; }).join(','), ios=c.querySelectorAll('.tool-io');
      var m1=getComputedStyle(ios[0]), cell=getComputedStyle(c.querySelector('.tool-cell'));
      return { ok: ios.length===2 && /参数|Input/.test(ks) && /输出|Output/.test(ks) && m1.maxHeight==='220px' && m1.overflowY==='auto' && /mono/i.test(m1.fontFamily)
          && cell.backgroundColor===window.__uvVar('--hmh-bg-grouped-cell') && ios[0].textContent.indexOf('src/app.ts')>=0 && ios[1].textContent.indexOf('export const a = 1;')>=0,
        detail: 'labels='+ks+' io='+ios.length+' maxHeight='+m1.maxHeight+' overflow='+m1.overflowY+' cellBg='+(cell.backgroundColor===window.__uvVar('--hmh-bg-grouped-cell'))};`, 4_000);
    await shot('stream-tools-open');
    await js(`(function(){ var g=document.querySelector('.tool-group[data-count="3"]'); g.querySelector('.tool-card summary').click(); g.querySelector('summary').click(); })()`);
    const ok = running[0] && w[0] && open[0];
    return [ok, `运行中: ${running[1]}; 完成后: ${w[1]}; 展开: ${open[1]}`];
  });

  /* ========== 5. 审批卡:alert 式 + 决定态 ========== */
  await step('审批卡(§5.11):alert 式——橙色 TriangleAlert +「需要批准:工具名」+ 正文;目标 / 权限分组键值;参数预览 mono;按钮右对齐 = bordered「拒绝」+ prominent「批准」;发丝描边 + shadow-md(无粗边框);拒绝 →「已拒绝」结果行且不再执行写入;批准 →「已批准」', async () => {
    await globalKey(ctx, { key: 'n', ctrlKey: true });
    await sleep(400);
    await ctx.typeInto('.composer textarea', '审批卡验收:写入文件');
    if ((await clickSend(ctx)) !== true) return [false, '未找到「发送」按钮'];
    const pending = await waitFor('approval card', `
      var c=document.querySelector('.approval-card'); if(!c) return {ok:false, detail:'no card'};
      var cs=getComputedStyle(c), icon=c.querySelector('.approval-icon .hmh-icon'), title=c.querySelector('.approval-title'), text=c.querySelector('.approval-text');
      var ks=[].slice.call(c.querySelectorAll('.approval-field .approval-k')).map(function(k){ return k.textContent; }).join(',');
      var args=c.querySelector('.approval-args'), acs=getComputedStyle(args), btns=c.querySelectorAll('.approval-actions button');
      var fields=getComputedStyle(c.querySelector('.approval-fields'));
      var right = btns.length===2 && Math.abs(btns[1].getBoundingClientRect().right-(c.getBoundingClientRect().right-parseFloat(cs.paddingRight)))<=1;
      var hairline = cs.borderTopWidth==='0px' && cs.outlineStyle==='none' && cs.boxShadow.indexOf('0px 0px 0px 0.5px')>=0 && cs.boxShadow.indexOf('3px')<0;
      return { ok: getComputedStyle(icon).color===window.__uvVar('--hmh-orange-text') && /需要批准:|Approval required:/.test(title.textContent) && title.textContent.indexOf('write_file')>=0
          && !!text && getComputedStyle(text).color===window.__uvVar('--hmh-label-secondary') && ks.indexOf('目标')>=0 && ks.indexOf('权限')>=0 && fields.backgroundColor===window.__uvVar('--hmh-bg-grouped-cell')
          && !!args && /mono/i.test(acs.fontFamily) && args.textContent.indexOf('out.txt')>=0
          && btns.length===2 && /拒绝|Reject/.test(btns[0].textContent) && !btns[0].classList.contains('primary') && getComputedStyle(btns[0]).backgroundColor===window.__uvVar('--hmh-bg-elevated')
          && /批准|Approve/.test(btns[1].textContent) && btns[1].classList.contains('primary') && right && hairline && c.getAttribute('aria-label')!==null,
        detail: 'icon='+getComputedStyle(icon).color+' title='+title.textContent+' keys='+ks+' argsMono='+(/mono/i.test(acs.fontFamily))+' buttons='+btns.length+' rightAligned='+right+' hairline='+hairline+' radius='+cs.borderTopLeftRadius};`, 10_000);
    if (pending[0]) await shot('stream-approval-card');
    // 拒绝:结果行 + 不执行写入
    await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.approval-card .approval-actions button'))[0]; if(b) b.click(); })()`);
    const rejected = await waitFor('rejected state', `
      var c=document.querySelector('.approval-card'), d=c?c.querySelector('.approval-decided'):null;
      var wrote=[].slice.call(document.querySelectorAll('.tool-card')).some(function(x){ return x.getAttribute('data-tool')==='write_file'; });
      return { ok: !!d && d.getAttribute('data-decision')==='rejected' && /已拒绝|Rejected/.test(d.textContent) && !c.querySelector('.approval-actions button')
          && getComputedStyle(c.querySelector('.approval-icon .hmh-icon')).color===window.__uvVar('--hmh-gray-text') && !wrote,
        detail: 'decision='+(d?d.textContent:'none')+' buttonsLeft='+c.querySelectorAll('button').length+' writeToolRan='+wrote};`, 10_000);
    // 第二个任务:批准 → 结果行「已批准」
    await sleep(500);
    await ctx.typeInto('.composer textarea', '审批卡验收:批准写入');
    if ((await clickSend(ctx)) !== true) return [false, '未找到「发送」按钮(第二次)'];
    const second = await waitFor('second approval card', `
      var cs=[].slice.call(document.querySelectorAll('.approval-card')), c=cs[cs.length-1];
      return {ok: cs.length===2 && !!c && !!c.querySelector('.approval-actions .btn.primary') && !c.querySelector('.approval-decided'), detail:'cards='+cs.length};`, 10_000);
    if (!second[0]) return [false, `第二张审批卡: ${second[1]}; 拒绝: ${rejected[1]}`];
    // 「批准」钮在上一决定后的 400ms 防抖期内是禁用的(禁用钮的 click 是空操作):先等它可用再点
    const readyBtn = await waitFor('approve button enabled', `
      var cs=[].slice.call(document.querySelectorAll('.approval-card')), c=cs[cs.length-1], b=c?c.querySelector('.approval-actions .btn.primary'):null;
      return {ok: !!b && !b.disabled, detail:'cards='+cs.length+' disabled='+(b?String(b.disabled):'no button')};`, 5_000);
    if (!readyBtn[0]) return [false, `第二张卡的「批准」钮不可点: ${readyBtn[1]}; 拒绝: ${rejected[1]}`];
    await js(`(function(){ var cs=[].slice.call(document.querySelectorAll('.approval-card')); cs[cs.length-1].querySelector('.approval-actions .btn.primary').click(); })()`);
    const granted = await waitFor('granted state + write tool ran', `
      var cs=[].slice.call(document.querySelectorAll('.approval-card')), c=cs[cs.length-1], d=c?c.querySelector('.approval-decided'):null;
      var wrote=[].slice.call(document.querySelectorAll('.tool-card')).some(function(x){ return x.getAttribute('data-tool')==='write_file' && x.getAttribute('data-state')==='done'; });
      return { ok: !!d && d.getAttribute('data-decision')==='granted' && /已批准|Approved/.test(d.textContent) && !c.querySelector('.approval-actions button')
          && getComputedStyle(c.querySelector('.approval-icon .hmh-icon')).color===window.__uvVar('--hmh-green-text') && wrote,
        detail: 'decision='+(d?d.textContent:'none')+' writeToolRan='+wrote};`, 12_000);
    return [pending[0] && rejected[0] && granted[0], `待批准: ${pending[1]}; 拒绝: ${rejected[1]}; 批准: ${granted[1]}`];
  });

  /* ========== 6. 交付物 + 回合汇总 ========== */
  await step('交付物与回合汇总(§5.11):交付物 = 中性分组行(绿色 FileCheck 图标 + 文件名 + secondary 提示,无绿色染底);回合汇总 = footnote 10 secondary,左对齐且位于回答下方', async () => {
    const w = await waitFor('artifact + summary', `
      var art=[].slice.call(document.querySelectorAll('.artifact-card')).pop(); if(!art) return {ok:false, detail:'no artifact'};
      var sums=[].slice.call(document.querySelectorAll('.turn-sum')), sum=sums[sums.length-1]; if(!sum) return {ok:false, detail:'no summary'};
      var ans=sum.previousElementSibling; if(!ans || !ans.classList.contains('assistant')) return {ok:false, detail:'summary not under answer'};
      var acs=getComputedStyle(art), ic=art.querySelector('.artifact-icon .hmh-icon'), hint=art.querySelector('.artifact-hint');
      var sr=sum.getBoundingClientRect(), ar=ans.getBoundingClientRect(), scs=getComputedStyle(sum);
      var left=Math.abs(sr.left-ar.left)<=1, below=sr.top>=ar.bottom-1;
      return { ok: acs.backgroundColor===window.__uvVar('--hmh-bg-grouped-cell') && getComputedStyle(ic).color===window.__uvVar('--hmh-green-text')
          && getComputedStyle(hint).color===window.__uvVar('--hmh-label-secondary') && acs.borderTopWidth==='0px' && acs.borderTopLeftRadius==='10px'
          && left && below && scs.fontSize==='10px' && scs.color===window.__uvVar('--hmh-label-secondary') && /回合|turns?/.test(sum.textContent),
        detail: 'artifactBg='+(acs.backgroundColor===window.__uvVar('--hmh-bg-grouped-cell'))+' iconGreen='+(getComputedStyle(ic).color===window.__uvVar('--hmh-green-text'))+' summaryLeftAligned='+left+' belowAnswer='+below+' font='+scs.fontSize+' text='+sum.textContent};`, 8_000);
    await shot('stream-run');
    return w;
  });

  /* ========== 7. 流式光标 / 自动滚动 / 有新内容 ========== */
  await step('流式与自动滚动(§5.11):流式光标 = 2×16 accent 竖条(非字符)且跟在最后一段末尾;贴底跟随 + 工具栏出滚动边缘发丝线;上滚后不再跟随,底部居中出现玻璃胶囊「有新内容」,点击回到底部并消失;回合结束光标消失、发丝线随滚动位置出现 / 消失', async () => {
    const sid = await activeSession(ctx);
    if (sid === '') return [false, 'no active session'];
    const chunk = (text: string): void => { win.webContents.send('bridge:stream-chunk', { sessionId: sid, kind: 'text', chunk: text }); };
    const scroll = `var el=document.querySelector('.stream'); el.dispatchEvent(new Event('scroll'));`;
    const atBottom = `el.scrollHeight-el.scrollTop-el.clientHeight<2`;
    // 光标永远跟在"最后一个块"的末尾:先只有一个标题块 → 光标在标题里;再补两段正文 → 光标挪到最后一段
    chunk('# 流式验收');
    const cursor = await waitFor('streaming cursor', `
      var c=document.querySelector('.turn.streaming .cursor'); if(!c) return {ok:false, detail:'no cursor'};
      var r=c.getBoundingClientRect(), cs=getComputedStyle(c), h=document.querySelector('.turn.streaming .md-h1');
      var first = !!h && c.parentElement===h;
      return { ok: Math.round(r.width)===2 && Math.round(r.height)===16 && cs.backgroundColor===window.__uvVar('--hmh-accent') && cs.borderTopLeftRadius==='1px' && cs.display==='inline-block' && first && document.body.textContent.indexOf('▍')<0,
        detail: r.width+'x'+r.height+' bg='+(cs.backgroundColor===window.__uvVar('--hmh-accent'))+' inLastBlock='+first};`, 5_000);
    chunk('\n\n第一段。\n\n第二段正文。');
    const cursorTail = await waitFor('cursor at tail of last paragraph', `
      var c=document.querySelector('.turn.streaming .cursor'); if(!c) return {ok:false, detail:'no cursor'};
      var p=c.parentElement;
      return { ok: p.classList.contains('turn-text') && c.parentElement.lastChild===c, detail: 'parent='+(p?p.className:'none')};`, 5_000);
    // 长回答让会话流溢出:贴底跟随,工具栏出滚动边缘发丝线
    const body = Array.from({ length: 36 }, (_, k) => `第 ${k + 1} 段:${'流式输出期间的自动滚动验收文字。'.repeat(3)}`).join('\n\n');
    for (const piece of body.match(/[\s\S]{1,200}/g) ?? []) { chunk(piece); await sleep(12); }
    const follow = await waitFor('pinned to bottom + toolbar hairline', `
      var el=document.querySelector('.stream'), tb=document.querySelector('.titlebar'), cs=getComputedStyle(tb);
      var bottom=${atBottom}, scrolled=tb.classList.contains('scrolled') && cs.boxShadow.indexOf('-0.5px')>=0;
      return { ok: bottom && el.scrollTop>0 && scrolled && !document.querySelector('.stream-unread'), detail: 'atBottom='+bottom+' scrollTop='+Math.round(el.scrollTop)+' toolbarScrolled='+scrolled};`, 5_000);
    // 上滚:不再跟随,发丝线消失
    await js(`(function(){ var el=document.querySelector('.stream'); el.scrollTop=0; ${scroll} })()`);
    const top = await waitFor('scrolled to top by user', `
      var tb=document.querySelector('.titlebar');
      return { ok: !tb.classList.contains('scrolled') && getComputedStyle(tb).boxShadow.indexOf('-0.5px')<0 && !document.querySelector('.stream-unread'), detail: 'toolbarScrolled='+tb.classList.contains('scrolled')};`, 4_000);
    chunk(`\n\n${'新内容到达。'.repeat(40)}`);
    const pill = await waitFor('new-content pill', `
      var el=document.querySelector('.stream'), p=document.querySelector('.stream-unread'), w=document.querySelector('.stream-wrap');
      if(!p) return {ok:false, detail:'no pill'};
      var pr=p.getBoundingClientRect(), wr=w.getBoundingClientRect(), cs=getComputedStyle(p), acr=document.documentElement.dataset.material==='acrylic';
      var blur=cs.backdropFilter!=='none';
      var probe=document.createElement('div'); probe.className='menu'; document.body.appendChild(probe); var pv=getComputedStyle(probe).backdropFilter; probe.remove();
      return { ok: el.scrollTop<2 && /有新内容|New content/.test(p.textContent) && Math.abs((pr.left+pr.right)/2-(wr.left+wr.right)/2)<=2 && pr.bottom<=wr.bottom && pr.top>=wr.top
          && cs.borderTopLeftRadius==='999px' && blur===acr && p.tagName==='BUTTON',
        detail: 'stayedAtTop='+(el.scrollTop<2)+' text='+p.textContent+' centered='+(Math.abs((pr.left+pr.right)/2-(wr.left+wr.right)/2)<=2)+' radius='+cs.borderTopLeftRadius+' glassBlur='+blur+' value='+cs.backdropFilter+' menuProbe='+pv+' token='+getComputedStyle(document.documentElement).getPropertyValue('--hmh-glass-blur')+' acrylic='+acr};`, 5_000);
    await shot('stream-new-content');
    await js(`(function(){ document.querySelector('.stream-unread').click(); })()`);
    const back = await waitFor('back to bottom', `
      var el=document.querySelector('.stream'), tb=document.querySelector('.titlebar');
      return { ok: ${atBottom} && !document.querySelector('.stream-unread') && tb.classList.contains('scrolled'), detail: 'atBottom='+(${atBottom})};`, 4_000);
    // 回合结束:流式光标消失(光标只在流式期间存在)
    await emit(ctx, sid, `uv-stream-${Date.now()}`, 'run.completed', { text: '# 流式验收\n\n第一段。\n\n第二段正文。', turns: 1, toolUses: 0 });
    const done = await waitFor('cursor gone after run', `return {ok: !document.querySelector('.cursor') && !document.querySelector('.turn.streaming'), detail: document.querySelector('.cursor') ? 'still there' : 'gone'};`, 5_000);
    await waitFor('pinned after completion', `var el=document.querySelector('.stream'); return {ok: ${atBottom}, detail:'scrollTop='+Math.round(el.scrollTop)};`, 4_000);
    const ok = cursor[0] && cursorTail[0] && follow[0] && top[0] && pill[0] && back[0] && done[0];
    return [ok, `光标: ${cursor[1]}; 光标位置: ${cursorTail[1]}; 贴底: ${follow[1]}; 上滚: ${top[1]}; 胶囊: ${pill[1]}; 回底: ${back[1]}; 结束: ${done[1]}`];
  });

  /* ========== 8. 检查器滚动边缘发丝线 ========== */
  await step('滚动边缘发丝线:检查器主体上滚后页签条下沿出现分隔线;回到顶部 / 换页签后消失', async () => {
    if (!(await js(`!!document.querySelector('.dock')`)) as boolean) await globalKey(ctx, { key: 'i', ctrlKey: true, altKey: true });
    const size0 = win.getSize();
    const w0 = size0[0] ?? 1280;
    const h0 = size0[1] ?? 800;
    const over = `document.querySelector('[data-testid="dock-body"]').scrollHeight-document.querySelector('[data-testid="dock-body"]').clientHeight`;
    /** 页签条当前状态:"scrolled/hairline" = 带 scrolled 类且计算样式含 inset 发丝线。 */
    const readState = async (): Promise<string> => (await js(`(function(){ var t=document.querySelector('.dock-tabs'); return (t.classList.contains('scrolled')?'scrolled':'plain')+'/'+(getComputedStyle(t).boxShadow.indexOf('-0.5px')>=0?'hairline':'no-hairline'); })()`)) as string;
    const min0 = win.getMinimumSize();
    try {
      // 前面的 760 抽屉步把最小尺寸抬到 560×600 且不还原;本步要压到 420 高,先放宽(结束后还原)
      try { win.setMinimumSize(320, 360); } catch { /* best effort */ }
      // 把窗口压矮(检查器主体不足一屏高),找出一个内容溢出、主体可滚动的页签;都不溢出就如实失败
      const sized = await resize(ctx, w0, 420);
      if (!sized[0]) return sized;
      // 前置:页面必须在出帧。被别的窗口完全挡住时 Chromium 判 hidden、不出帧、不派发 scroll 事件——先等它回到可见;
      // 等不到就如实失败并说明原因,不与"发丝线没出现"混为一谈
      const visible = await waitFor('page visible (not occluded)', `return {ok: document.visibilityState==='visible', detail:'visibility='+document.visibilityState};`, 5_000);
      if (!visible[0]) return [false, `窗口被遮挡或隐藏(${visible[1]}):页面不出帧、scroll 事件不派发,本步无法验证`];
      const order = ['repos', 'overview', 'files', 'logs', 'diff', 'evidence', 'remote'];
      const seen: string[] = [];
      let picked = '';
      for (const t of order) {
        await ctx.clickTab('.dock', t);
        await sleep(120);
        const room = (await js(`(function(){ return ${over}; })()`)) as number;
        seen.push(`${t}:${room}`);
        if (room > 40) { picked = t; break; }
      }
      if (picked === '') return [false, `${w0}x420 下检查器各页签主体都不溢出(无法验证): ${seen.join(' ')}`];
      const setScroll = (top: string): Promise<unknown> => js(`(function(){ var b=document.querySelector('[data-testid="dock-body"]'); b.scrollTop=${top}; return b.scrollTop; })()`);
      // 诊断:发丝线由 scroll 事件驱动,而 scroll 事件要等页面出帧才派发——记下主体实际收到的事件、页面可见性与帧计数,失败时能分清"没滚"还是"事件没到"
      await js(`(function(){ var b=document.querySelector('[data-testid="dock-body"]'); window.__uvDock={ev:[],frames:0}; b.addEventListener('scroll', function(){ window.__uvDock.ev.push(b.scrollTop); }, {passive:true}); (function f(){ window.__uvDock.frames+=1; if (window.__uvDock.frames<2000) requestAnimationFrame(f); })(); return true; })()`);
      const scrollDiag = (want: boolean): string => `var t=document.querySelector('.dock-tabs'), b=document.querySelector('[data-testid="dock-body"]'), d=window.__uvDock; return {ok: t.classList.contains('scrolled')===${want}, detail: 'scrolledClass='+t.classList.contains('scrolled')+' scrollTop='+Math.round(b.scrollTop)+' max='+(b.scrollHeight-b.clientHeight)+' events='+(d?d.ev.join(','):'-')+' visibility='+document.visibilityState+' frames='+(d?d.frames:'-')};`;
      const waitScrolled = (label: string, want: boolean): Promise<Pair> => waitFor(label, scrollDiag(want), 4_000);
      await setScroll('b.scrollHeight');
      const scrolled = await waitScrolled('hairline when scrolled', true);
      const s1 = await readState();
      await setScroll('0');
      const top = await waitScrolled('hairline gone at top', false);
      const s2 = await readState();
      await setScroll('b.scrollHeight');
      await waitScrolled('hairline again', true);
      await ctx.clickTab('.dock', order[(order.indexOf(picked) + 1) % order.length] ?? 'overview');
      const reset = await waitFor('hairline gone after tab switch', `
        return {ok: !document.querySelector('.dock-tabs').classList.contains('scrolled') && document.querySelector('[data-testid="dock-body"]').scrollTop===0, detail:'scrollTop='+document.querySelector('[data-testid="dock-body"]').scrollTop};`, 4_000);
      const s3 = await readState();
      await ctx.clickTab('.dock', 'overview');
      return [scrolled[0] && s1 === 'scrolled/hairline' && top[0] && s2 === 'plain/no-hairline' && reset[0] && s3 === 'plain/no-hairline',
        `窗口 ${w0}x420,溢出页签=${picked}(各页签溢出量 ${seen.join(' ')}); 滚到底: ${scrolled[1]} / ${s1}; 回顶: ${s2}; 再滚到底后换页签: ${reset[1]} / ${s3}`];
    } finally {
      try { win.setMinimumSize(min0[0] ?? 320, min0[1] ?? 360); win.setSize(w0, h0); } catch { /* best effort */ }
    }
  });

  /* ========== 9. 玻璃只在玻璃层 ========== */
  await step('玻璃只在玻璃层(铁律 3):acrylic 档位下菜单 / 浮层 / Tooltip / Toast /「有新内容」胶囊的 backdrop-filter 生效,减少透明度后全部为 none;内容层(会话流 / 输入区 / 侧栏列表 / 检查器 / 设置面板 / 遮罩)自身与祖先链上都没有 backdrop-filter', async () => {
    const SETTINGS = '[data-testid="settings-panel"]';
    const MORE_BTN = '[data-testid="more-menu-btn"]';
    /** 真实打开的 ⋯ 菜单 + 同名类的探针元素 = 玻璃层;内容层查元素自身与整条祖先链。 */
    const probe = async (): Promise<{ layers: Record<string, string>; content: Record<string, string> }> => {
      const raw = (await js(`(function(){
        function bf(el){ return getComputedStyle(el).backdropFilter; }
        var layers={ menu: bf(document.querySelector('[data-testid="more-menu"]')) };
        ['popover','tooltip','toast','stream-unread'].forEach(function(n){ var d=document.createElement('div'); d.className=n; d.style.cssText='position:fixed;left:-9999px;top:0'; document.body.appendChild(d); layers[n]=bf(d); d.remove(); });
        function chain(sel){ var el=document.querySelector(sel); if(!el) return 'missing'; var hit=[]; for (var e=el; e && e!==document.documentElement; e=e.parentElement){ if (bf(e)!=='none') hit.push(String(e.className).split(' ')[0]||e.tagName); } return hit.length ? hit.join('>') : 'clean'; }
        var content={ answer: chain('.turn.assistant'), bubble: chain('.turn.user'), composer: chain('.composer textarea'), sessionList: chain('.session-list'), dockBody: chain('[data-testid="dock-body"]'), settings: chain('${SETTINGS}'), overlay: chain('.sheet-overlay') };
        return JSON.stringify({ layers: layers, content: content });
      })()`)) as string;
      return JSON.parse(raw) as { layers: Record<string, string>; content: Record<string, string> };
    };
    const material = (): Promise<string> => js(`document.documentElement.dataset.material || 'off'`) as Promise<string>;
    // 上一步刚改过窗口尺寸:等 resize 事件落地(菜单开着时来 resize 会直接关)
    await resize(ctx, win.getSize()[0] ?? 1280, win.getSize()[1] ?? 800);
    await sleep(400);
    const mat0 = await material();
    await realClick(ctx, MORE_BTN);
    const menu = await waitFor('more menu open', `return {ok: !!document.querySelector('[data-testid="more-menu"]'), detail:'open'};`, 3_000);
    if (!menu[0]) return menu;
    await globalKey(ctx, { key: ',', ctrlKey: true });
    await waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 4_000);
    const p0 = await probe();
    await esc(ctx);
    await waitFor('settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
    await esc(ctx);
    await waitFor('menu closed', `return {ok: !document.querySelector('[data-testid="more-menu"]'), detail:'closed'};`, 3_000);
    const wantBlur = mat0 === 'acrylic';
    const layersOk = Object.values(p0.layers).every((v) => (wantBlur ? v.startsWith('blur(') : v === 'none'));
    const contentOk = Object.values(p0.content).every((v) => v === 'clean');
    // 减少透明度(开关可用时):玻璃层全部回到 none
    let offDetail = 'n/a';
    let offOk = true;
    if (wantBlur) {
      const SW = '[data-testid="set-reduce-transparency"] [role="switch"]';
      await globalKey(ctx, { key: ',', ctrlKey: true });
      await waitFor('settings open for material', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 4_000);
      await ctx.clickTab(SETTINGS, 'general');
      await sleep(150);
      const disabled = (await js(`(function(){ var s=document.querySelector('${SW}'); return s ? s.disabled : null; })()`)) as boolean | null;
      if (disabled === false) {
        await js(`(function(){ document.querySelector('${SW}').click(); })()`);
        const off = await waitFor('material off', `return {ok: (document.documentElement.dataset.material||'off')==='off', detail:'material='+(document.documentElement.dataset.material||'off')};`, 6_000);
        await realClick(ctx, MORE_BTN);
        await waitFor('more menu open (off)', `return {ok: !!document.querySelector('[data-testid="more-menu"]'), detail:'open'};`, 3_000);
        const p1 = await probe();
        offOk = off[0] && Object.values(p1.layers).every((v) => v === 'none');
        offDetail = `${off[1]}; 玻璃层 backdrop-filter: ${Object.entries(p1.layers).map(([k, v]) => `${k}=${v}`).join(' ')}`;
        // Esc 只关最上层(菜单);设置面板仍开着,直接在原处把开关拨回去
        await esc(ctx);
        await waitFor('menu closed (off)', `return {ok: !document.querySelector('[data-testid="more-menu"]'), detail:'closed'};`, 3_000);
        await waitFor('settings still open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 3_000);
        await ctx.clickTab(SETTINGS, 'general');
        await sleep(150);
        await js(`(function(){ document.querySelector('${SW}').click(); })()`);
        await waitFor('material restored', `return {ok: (document.documentElement.dataset.material||'off')===${JSON.stringify(mat0)}, detail:'material='+(document.documentElement.dataset.material||'off')};`, 6_000);
      } else {
        offDetail = '开关不可用(系统已关透明效果或平台不支持)';
        offOk = mat0 !== 'acrylic';
      }
      await esc(ctx);
      await waitFor('settings closed (restore)', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
    }
    return [layersOk && contentOk && offOk, `档位=${mat0}; 玻璃层: ${Object.entries(p0.layers).map(([k, v]) => `${k}=${v}`).join(' ')}; 内容层祖先链: ${Object.entries(p0.content).map(([k, v]) => `${k}=${v}`).join(' ')}; 减少透明度: ${offDetail}`];
  });

  /* ========== 10. 输入区:浮动输入卡(§5.12) ========== */
  const MENU_LABELS = [['引用工作区文件', '上传文件', '选择文件夹'], ['Reference a workspace file', 'Upload files', 'Choose folder']];
  const MENU_ARIAS = [['添加工作区文件附件', '上传本地文件(可多选)', '添加工作区文件夹'], ['Attach a workspace file', 'Upload local files (multi-select)', 'Add a workspace folder']];
  const MENU_ICONS = ['at-sign', 'paperclip', 'folder-plus'];
  await step('输入区(§5.12):浮动输入卡 = 不透明 elevated、圆角 18、左右内缩 16、shadow-sm,聚焦 → shadow-lg + 焦点环;左下圆形「+」(aria-label「添加附件」)↓ 键盘打开菜单 = @ 引用文件 / 上传文件 / 选择文件夹(顺序与图标固定,原 aria-label 保留),Enter → 引用选择器,选中后焦点回输入框;chip 圆角 full、图片缩略图 44×44 圆角 8;多行输入自增高 44 → 封顶 200 后内滚;右下圆形 prominent 发送钮(aria-label「发送」);footnote 随 Enter 行为设置变化;拖放 = 整卡覆盖 + 2px accent 环,移出即消失;运行中发送钮 =「注入运行中任务」', async () => {
    const CARD = '[data-testid="composer-card"]';
    const ADD = '[data-testid="composer-add"]';
    const SEND = '[data-testid="composer-send"]';
    const MENU = '[data-testid="composer-menu"]';
    const HINT = '[data-testid="composer-hint"]';
    const TA = '.composer textarea';
    await installVar(ctx);
    if ((await activeSession(ctx)) === '') await globalKey(ctx, { key: 'n', ctrlKey: true });
    await waitFor('composer enabled', `var t=document.querySelector('${TA}'); return {ok: !!t && t.disabled===false, detail:'enabled='+(t?!t.disabled:false)};`, 5_000);
    /** 一组候选(中 / 英)里有一个与数组逐项相等。 */
    const oneOf = 'function oneOf(arr, sets){ return sets.some(function(s){ return s.length===arr.length && s.every(function(v,k){ return arr[k]===v; }); }); }';
    const rest = await waitFor('card rest geometry', `
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      var c=document.querySelector('${CARD}'), f=document.querySelector('.composer'), cs=getComputedStyle(c), cr=c.getBoundingClientRect(), fr=f.getBoundingClientRect(), box=cs.boxShadow;
      var okBg=cs.backgroundColor===window.__uvVar('--hmh-bg-elevated'), inset=[Math.round(cr.left-fr.left), Math.round(fr.right-cr.right)].join('/');
      var tr=document.querySelector('${TA}').getBoundingClientRect(), okTa=Math.round(tr.height)===44;
      return { ok: okBg && okTa && cs.borderTopLeftRadius==='18px' && /0px 0px 0px 0\\.5px/.test(box) && !/0px 0px 0px 3px/.test(box)
          && Math.abs(cr.left-fr.left-16)<=0.5 && Math.abs(fr.right-cr.right-16)<=0.5 && Math.abs(cr.top-fr.top-12)<=0.5 && cr.bottom<=window.innerHeight && cs.backdropFilter==='none',
        detail: 'bg='+okBg+' radius='+cs.borderTopLeftRadius+' inset='+inset+' top='+Math.round(cr.top-fr.top)+' textareaH='+Math.round(tr.height)+' shadow='+box};`, 4_000);
    await js(`document.querySelector('${TA}').focus(); true`);
    const focus = await waitFor('card focus ring', `
      var c=document.querySelector('${CARD}'), box=getComputedStyle(c).boxShadow, ta=document.querySelector('${TA}');
      return { ok: document.activeElement===ta && /0px 0px 0px 3px/.test(box) && /0px 12px 32px/.test(box) && box.indexOf(window.__uvVar('--hmh-accent-fill'))>=0, detail: 'shadow='+box};`, 4_000);
    await shot('composer-focus');
    await js(`document.activeElement.blur(); true`);
    const add = await waitFor('plus button', `
      var b=document.querySelector('${ADD}'), r=b.getBoundingClientRect(), cs=getComputedStyle(b);
      return { ok: Math.round(r.width)===28 && Math.round(r.height)===28 && cs.borderTopLeftRadius==='999px' && b.getAttribute('aria-haspopup')==='menu' && /添加附件|Add attachment/.test(b.getAttribute('aria-label')) && cs.backgroundColor===window.__uvVar('--hmh-fill-secondary'),
        detail: Math.round(r.width)+'x'+Math.round(r.height)+' radius='+cs.borderTopLeftRadius+' label='+b.getAttribute('aria-label')+' haspopup='+b.getAttribute('aria-haspopup')};`, 4_000);
    await keyOn(ctx, `document.querySelector('${ADD}')`, { key: 'ArrowDown' });
    const menu = await waitFor('plus menu by ArrowDown', `
      var m=document.querySelector('${MENU}'); if(!m) return {ok:false, detail:'menu not open'};
      var it=[].slice.call(m.querySelectorAll('[role="menuitem"]')), add=document.querySelector('${ADD}'), ar=add.getBoundingClientRect(), mr=m.getBoundingClientRect();
      var lab=it.map(function(x){ return x.textContent.trim(); }), ari=it.map(function(x){ return x.getAttribute('aria-label'); });
      var ic=it.map(function(x){ var s=x.querySelector('.menu-icon svg'); return s ? (String(s.getAttribute('class')).split(' ').filter(function(c){ return c.indexOf('lucide-')===0; })[0] || '').replace('lucide-','') : ''; });
      ${oneOf}
      var above=mr.bottom<=ar.top+1;
      return { ok: it.length===3 && oneOf(lab, ${JSON.stringify(MENU_LABELS)}) && oneOf(ari, ${JSON.stringify(MENU_ARIAS)}) && ic.join(',')===${JSON.stringify(MENU_ICONS.join(','))}
          && document.activeElement===it[0] && add.getAttribute('aria-expanded')==='true' && above,
        detail: 'labels='+lab.join(' > ')+' aria='+ari.join(' > ')+' icons='+ic.join(',')+' firstFocused='+(document.activeElement===it[0])+' above='+above};`, 4_000);
    // 菜单 120ms 淡入:截图前等动画结束
    await sleep(250);
    await shot('composer-menu');
    // 指针恰好停在菜单上时,合成鼠标移动会把高亮改到指针下的那一项(与 macOS 菜单同理);
    // 键盘路径先用 Home 把高亮确定性地收回首项,再 Enter —— 绝不能靠"当前高亮项"去激活(可能是「上传 / 选择文件夹」= 系统对话框)
    await keyOn(ctx, 'document.activeElement', { key: 'Home' });
    const firstActive = await waitFor('first item active after Home', `
      var it=document.querySelectorAll('${MENU} [role="menuitem"]');
      return {ok: it.length===3 && it[0].classList.contains('is-active') && document.activeElement===it[0], detail:'active0='+(it[0]?it[0].classList.contains('is-active'):'none')+' focused0='+(it[0]?document.activeElement===it[0]:false)};`, 3_000);
    await keyOn(ctx, 'document.activeElement', { key: 'Enter' });
    const picker = await waitFor('plus menu → @ picker', `
      var p=document.querySelector('.att-picker');
      return {ok: !!p && !document.querySelector('${MENU}') && document.activeElement===(p?p.querySelector('input'):null), detail:'picker='+!!p+' menu='+!!document.querySelector('${MENU}')};`, 4_000);
    await ctx.typeInto('.att-picker input', 'read');
    await waitFor('att results', `var r=document.querySelectorAll('.att-results .fs-row').length; return {ok: r >= 1, detail: 'results='+r};`, 6_000);
    await js(`(function(){ var f=document.querySelector('.att-results .fs-row'); if(f) f.click(); })()`);
    const chip = await waitFor('file chip + picker closed + focus back', `
      var c=document.querySelector('.att-chip:not(.img)'), cs=c?getComputedStyle(c):null, ta=document.querySelector('${TA}');
      if(!c) return {ok:false, detail:'no file chip'};
      return { ok: !document.querySelector('.att-picker') && document.activeElement===ta && cs.borderTopLeftRadius==='999px' && cs.backgroundColor===window.__uvVar('--hmh-fill-secondary') && cs.fontSize==='12px' && !!c.querySelector('button[aria-label]'),
        detail: 'radius='+cs.borderTopLeftRadius+' bg='+(cs.backgroundColor===window.__uvVar('--hmh-fill-secondary'))+' font='+cs.fontSize+' pickerClosed='+!document.querySelector('.att-picker')+' focusBack='+(document.activeElement===ta)};`, 5_000);
    await js(`(function(){
      var ta=document.querySelector('${TA}'), c=document.createElement('canvas'); c.width=8; c.height=8;
      var g=c.getContext('2d'); g.fillStyle='#3f9650'; g.fillRect(0,0,8,8);
      c.toBlob(function(blob){ var dt=new DataTransfer(); dt.items.add(new File([blob],'pasted.png',{type:'image/png'})); ta.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true})); }, 'image/png');
    })()`);
    const img = await waitFor('image chip', `
      var c=document.querySelector('.att-chip.img'), t=c?c.querySelector('.att-thumb'):null, r=t?t.getBoundingClientRect():null;
      return { ok: !!r && Math.round(r.width)===44 && Math.round(r.height)===44 && getComputedStyle(t).borderTopLeftRadius==='8px' && !!c.querySelector('button[aria-label]'),
        detail: r ? (r.width+'x'+r.height+' radius='+getComputedStyle(t).borderTopLeftRadius) : 'no image chip'};`, 6_000);
    await shot('composer-chips');
    await ctx.typeInto(TA, '');
    const send = await waitFor('send button + footnote', `
      var b=document.querySelector('${SEND}'), r=b.getBoundingClientRect(), cs=getComputedStyle(b), h=document.querySelector('${HINT}'), hs=getComputedStyle(h);
      var lab=b.getAttribute('aria-label');
      return { ok: Math.round(r.width)===28 && Math.round(r.height)===28 && cs.borderTopLeftRadius==='999px' && cs.backgroundColor===window.__uvVar('--hmh-accent') && cs.color===window.__uvVar('--hmh-label-on-accent')
          && (lab==='发送'||lab==='Send') && b.disabled===true && hs.fontSize==='10px' && hs.color===window.__uvVar('--hmh-label-secondary'),
        detail: Math.round(r.width)+'x'+Math.round(r.height)+' label='+lab+' disabled='+b.disabled+' hint='+h.textContent+' hintFont='+hs.fontSize};`, 4_000);
    // 多行自增高:10 行 → 封顶 200(单行 44 已在静息几何里断言)
    await ctx.typeInto(TA, '一\n二\n三\n四\n五\n六\n七\n八\n九\n十');
    const grow = await waitFor('textarea auto-grow capped at 200', `
      var t=document.querySelector('${TA}'), r=t.getBoundingClientRect(), cs=getComputedStyle(t);
      return { ok: Math.round(r.height)===200 && cs.fieldSizing==='content' && cs.overflowY==='auto' && document.querySelector('${SEND}').disabled===false, detail: 'height='+Math.round(r.height)+' fieldSizing='+cs.fieldSizing+' overflowY='+cs.overflowY};`, 4_000);
    await shot('composer-multiline');
    await ctx.typeInto(TA, '');
    await waitFor('textarea back to 44', `var r=document.querySelector('${TA}').getBoundingClientRect(); return {ok: Math.round(r.height)===44, detail:'height='+Math.round(r.height)};`, 4_000);
    // footnote 随「Enter 键行为」设置变化(设置 → 通用 → 分段控件),结束后还原
    await globalKey(ctx, { key: ',', ctrlKey: true });
    const opened = await waitFor('settings open', `return {ok: !!document.querySelector('[data-testid="settings-panel"]'), detail:'open'};`, 4_000);
    if (!opened[0]) return [false, `设置面板: ${opened[1]}`];
    await ctx.clickTab('[data-testid="settings-panel"]', 'general');
    await sleep(150);
    const RADIO = `[data-testid="set-enter"] [role="radio"]`;
    const firstIsSend = (await js(`(function(){ var o=document.querySelectorAll('${RADIO}'); return o.length===2 && o[0].getAttribute('aria-checked')==='true'; })()`)) as boolean;
    const hintRe = (send: boolean): string => (send ? '/^(Enter 发送 · Shift\\+Enter 换行|Enter to send · Shift\\+Enter for a new line)$/' : '/^(Ctrl\\+Enter 发送 · Enter 换行|Ctrl\\+Enter to send · Enter for a new line)$/');
    const flip = async (toSend: boolean): Promise<Pair> => {
      await js(`(function(){ var o=document.querySelectorAll('${RADIO}'); o[${toSend ? 0 : 1}].click(); })()`);
      return waitFor(`hint (${toSend ? 'enter sends' : 'ctrl+enter sends'})`, `
        var o=document.querySelectorAll('${RADIO}'), h=document.querySelector('${HINT}');
        return {ok: o[${toSend ? 0 : 1}].getAttribute('aria-checked')==='true' && ${hintRe(toSend)}.test(h.textContent), detail:'hint='+h.textContent};`, 4_000);
    };
    const flipped = await flip(!firstIsSend);
    const restoredHint = await flip(firstIsSend);
    await esc(ctx);
    await waitFor('settings closed', `return {ok: !document.querySelector('[data-testid="settings-panel"]'), detail:'closed'};`, 3_000);
    // 拖放:dragover → 整卡覆盖;dragleave(移出输入区)→ 消失
    await js(`(function(){ document.querySelector('.composer').dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true})); })()`);
    const drop = await waitFor('drop overlay', `
      var o=document.querySelector('.drop-overlay'), c=document.querySelector('${CARD}'); if(!o) return {ok:false, detail:'no overlay'};
      var os=getComputedStyle(o), or=o.getBoundingClientRect(), cr=c.getBoundingClientRect();
      var covers=['left','top','right','bottom'].every(function(k){ return Math.abs(or[k]-cr[k])<=0.5; });
      return { ok: os.backgroundColor===window.__uvVar('--hmh-accent-fill') && os.boxShadow.indexOf(window.__uvVar('--hmh-accent'))>=0 && /inset/.test(os.boxShadow) && /2px/.test(os.boxShadow)
          && covers && /松开以添加附件|Drop to attach/.test(o.textContent) && document.querySelector('.composer').classList.contains('dragover'),
        detail: 'bg='+(os.backgroundColor===window.__uvVar('--hmh-accent-fill'))+' shadow='+os.boxShadow+' coversCard='+covers+' text='+o.textContent};`, 4_000);
    await shot('composer-drop');
    await js(`(function(){ document.querySelector('.composer').dispatchEvent(new DragEvent('dragleave',{bubbles:true,cancelable:true,relatedTarget:document.querySelector('.titlebar')})); })()`);
    const dropGone = await waitFor('drop overlay gone after dragleave', `return {ok: !document.querySelector('.drop-overlay') && !document.querySelector('.composer').classList.contains('dragover'), detail:'gone'};`, 4_000);
    // 运行中:发送钮 =「注入运行中任务」(停止钮在工具栏);回合结束恢复「发送」
    const sid = await activeSession(ctx);
    const runId = `uv-composer-${Date.now()}`;
    if (sid === '' || !await emit(ctx, sid, runId, 'run.started', { task: '输入区运行态验收', mode: 'auto' })) return [false, 'fakeEmit 不可用(仅 fake 模式)'];
    const busyOn = await waitFor('send = inject while running', `
      var b=document.querySelector('${SEND}'), h=document.querySelector('${HINT}'), ta=document.querySelector('${TA}'), lab=b.getAttribute('aria-label');
      return { ok: /注入运行中任务|Inject into running task/.test(lab) && /注入|inject/i.test(h.textContent) && /注入|inject/i.test(ta.placeholder), detail: 'label='+lab+' hint='+h.textContent};`, 5_000);
    await shot('composer-busy');
    await emit(ctx, sid, runId, 'run.completed', { text: '运行态验收结束。', turns: 1, toolUses: 0 });
    const busyOff = await waitFor('send = send after run', `
      var lab=document.querySelector('${SEND}').getAttribute('aria-label');
      return { ok: lab==='发送'||lab==='Send', detail: 'label='+lab};`, 5_000);
    await js(`(function(){ [].slice.call(document.querySelectorAll('.att-chip button')).reverse().forEach(function(b){ b.click(); }); })()`);
    await waitFor('chips removed', `return {ok: !document.querySelector('.att-chip'), detail:'chips='+document.querySelectorAll('.att-chip').length};`, 3_000);
    await shot('composer');
    // 浅色取证(本机系统是深色,前面的截图都是深色):设置 → 外观 → 浅色,截静息 +「+」菜单,再还原原主题
    const SETTINGS = '[data-testid="settings-panel"]';
    const THEME_RADIO = `[data-testid="set-theme"] [role="radio"]`;
    const theme0 = (await js(`document.documentElement.dataset.theme || ''`)) as string;
    const idx0 = (await js(`(function(){ var o=document.querySelectorAll('${THEME_RADIO}'); for (var i=0;i<o.length;i++){ if(o[i].getAttribute('aria-checked')==='true') return i; } return -1; })()`)) as number;
    await globalKey(ctx, { key: ',', ctrlKey: true });
    const themePanel = await waitFor('settings open (theme)', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 4_000);
    if (!themePanel[0]) return [false, `设置面板(主题): ${themePanel[1]}`];
    await ctx.clickTab(SETTINGS, 'appearance');
    await sleep(150);
    await js(`(function(){ var o=document.querySelectorAll('${THEME_RADIO}'); o[1].click(); })()`);
    const light = await waitFor('light theme', `return {ok: document.documentElement.dataset.theme==='light', detail:'theme='+document.documentElement.dataset.theme};`, 4_000);
    await esc(ctx);
    await waitFor('settings closed (theme)', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
    await sleep(250);
    await shot('composer-rest-light');
    await keyOn(ctx, `document.querySelector('${ADD}')`, { key: 'ArrowDown' });
    const menuLight = await waitFor('plus menu open (light)', `return {ok: !!document.querySelector('${MENU}'), detail:'open'};`, 4_000);
    await sleep(250);
    await shot('composer-menu-light');
    await esc(ctx);
    const menuLightClosed = await waitFor('plus menu closed (light)', `return {ok: !document.querySelector('${MENU}'), detail:'closed'};`, 3_000);
    await globalKey(ctx, { key: ',', ctrlKey: true });
    await waitFor('settings open (restore theme)', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 4_000);
    await ctx.clickTab(SETTINGS, 'appearance');
    await sleep(150);
    await js(`(function(){ var o=document.querySelectorAll('${THEME_RADIO}'); o[${idx0 < 0 ? 0 : idx0}].click(); })()`);
    const themeBack = await waitFor('theme restored', `return {ok: (document.documentElement.dataset.theme||'')===${JSON.stringify(theme0)}, detail:'theme='+(document.documentElement.dataset.theme||'')};`, 4_000);
    await esc(ctx);
    await waitFor('settings closed (restore theme)', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
    const ok = rest[0] && focus[0] && add[0] && menu[0] && firstActive[0] && picker[0] && chip[0] && img[0] && send[0] && grow[0] && flipped[0] && restoredHint[0] && drop[0] && dropGone[0] && busyOn[0] && busyOff[0]
      && light[0] && menuLight[0] && menuLightClosed[0] && themeBack[0];
    return [ok, `静息: ${rest[1]}; 聚焦: ${focus[1]}; 「+」: ${add[1]}; 菜单: ${menu[1]}; Home 收回首项: ${firstActive[1]}; 引用选择器: ${picker[1]}; 文件 chip: ${chip[1]}; 图片 chip: ${img[1]}; 发送钮 / footnote: ${send[1]}; 多行自增高: ${grow[1]}; 设置切换: ${flipped[1]} → ${restoredHint[1]}; 拖放: ${drop[1]} / ${dropGone[1]}; 运行中: ${busyOn[1]} / ${busyOff[1]}; 浅色取证: ${light[1]} / 菜单 ${menuLight[1]} / ${menuLightClosed[1]} / 还原 ${themeBack[1]}`];
  });
}
