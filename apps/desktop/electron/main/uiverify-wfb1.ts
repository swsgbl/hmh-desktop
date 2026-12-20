/**
 * UIVERIFY · 棒 WFB1 步(发消息之后的界面反馈:等待 / 思考 / 排队 / 出错)。
 *
 * 由 uiverify.ts 在 fake 模式下调用:完整验收的 WPROV1 步之后;迭代时 HMH_DESKTOP_UIVERIFY_SECTION=wfb1
 * 只跑这一段(完整验收不带该变量,步数只增不减)。共 7 步:本文件是前五步(等待 / 思考 / 出错合成 / 出错归类 / 排队),
 * 后两步(英文文案 / 侧栏本地时间)在 uiverify-wfb1-tail.ts。
 * 场景经 POST /api/fake/scenario 编排,时间线在 packages/host-adapter/src/fake-scenarios.ts;其余失败形态经
 * /api/fake/emit 注入。断言的权威是界面上的 DOM 与 fake host 的 GET /api/fake/stats、/api/sessions。
 */
import { installVar, type StepContext } from './uiverify-util.ts';
import { runWFb1Tail } from './uiverify-wfb1-tail.ts';
import {
  ANSWER, CARDS, CUT_ERROR, INTERNAL_WARNING, LAST_ANSWER, LAST_DETAILS, OTHER_ERROR, PREVIEW_OF, RATE_LIMITED_ERROR, SLOW_SECONDS, TAG, THINK,
  THOUGHT_HEAD, WAIT, activeSession, dismissGuide, emit, evidenceShot, freshSession, hostCall, scenario, send, settledAfterReload, statsLine,
} from './uiverify-wfb1-util.ts';

export async function runWFb1Steps(ctx: StepContext): Promise<void> {
  const { js, step, waitFor, sleep } = ctx;
  /** 出图配色(可选):HMH_DESKTOP_UIVERIFY_WFB1_THEME=light|dark 时先把主题偏好设成它并重载,收尾时还原。只影响证据图,不参与判定。 */
  const theme = process.env.HMH_DESKTOP_UIVERIFY_WFB1_THEME ?? '';
  let theme0: string | null = null;
  if (theme === 'light' || theme === 'dark') {
    theme0 = (await js(`localStorage.getItem('hmh.theme')`)) as string | null;
    await js(`localStorage.setItem('hmh.theme', ${JSON.stringify(theme)}); true;`);
    await settledAfterReload(ctx);
    await waitFor('theme applied', `return {ok: document.documentElement.dataset.theme === '${theme}', detail: 'theme='+document.documentElement.dataset.theme};`, 10_000);
  }
  await installVar(ctx);
  await dismissGuide(ctx);
  await waitFor('guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 4_000);

  /* ========== 1. 等待占位 ========== */
  await step('发消息之后(等待):发送后 1 秒内对话区出现助手占位(三个浅色圆点呼吸 +「正在连接模型…」,不弹窗不遮挡);超过 5 秒换成「模型响应较慢,已等待 N 秒…」且 N 逐秒递增;第一段正文一到占位撤下', async () => {
    const fresh = await freshSession(ctx);
    if (!fresh[0]) return [false, `新建会话: ${fresh[1]}`];
    if (await scenario(ctx, { name: 'slow', firstChunkMs: 8_000, chunkMs: 400 }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
    await send(ctx, '慢模型会怎么回答?');
    const soon = await waitFor('placeholder within 1s of send', `
      var w=document.querySelector('${WAIT}'); if(!w) return {ok:false, detail:'no placeholder'};
      var dt=performance.now()-window.__wfb1T0, dots=w.querySelectorAll('.wait-dots i'), tx=w.querySelector('.wait-text');
      var cs=getComputedStyle(tx), ds=getComputedStyle(w.querySelector('.wait-dots'));
      var size=dots.length===3 ? getComputedStyle(dots[0]) : null;
      var last=w.parentElement.lastElementChild===w;
      return { ok: dt <= 1000 && w.dataset.phase==='connecting' && tx.textContent==='正在连接模型…' && dots.length===3
          && cs.fontSize==='13px' && cs.color===window.__uvVar('--hmh-label-secondary') && ds.animationName==='hmh-wait'
          && !!size && size.width==='6px' && size.height==='6px' && size.backgroundColor===window.__uvVar('--hmh-label-tertiary')
          && w.getAttribute('role')==='status' && last && !document.querySelector('.overlay-backdrop'),
        detail: 'afterMs='+Math.round(dt)+' phase='+w.dataset.phase+' text='+tx.textContent+' dots='+dots.length+' font='+cs.fontSize+' color='+cs.color+' dots-color='+(size?size.backgroundColor:'none')+' anim='+ds.animationName+' lastInStream='+last};`, 4_000);
    if (!soon[0]) return [false, `占位: ${soon[1]}`];
    const sinceMs = (await js(`Math.round(performance.now() - window.__wfb1T0)`)) as number;
    const evidence1 = await evidenceShot(ctx, 'wfb1-waiting.png');
    const slow = await waitFor('slow label once 5s have passed', `
      var w=document.querySelector('${WAIT}'); if(!w) return {ok:false, detail:'placeholder gone'};
      var m=/^模型响应较慢,已等待 (\\d+) 秒…$/.exec(w.querySelector('.wait-text').textContent), sr=w.querySelector('.sr-only');
      return { ok: w.dataset.phase==='slow' && !!m && !!sr && sr.textContent==='模型响应较慢' && w.querySelector('.wait-text').getAttribute('aria-hidden')==='true',
        detail: 'phase='+w.dataset.phase+' text='+w.querySelector('.wait-text').textContent+' afterMs='+Math.round(performance.now()-window.__wfb1T0)};`, 9_000);
    if (!slow[0]) return [false, `占位: ${soon[1]}; 响应较慢: ${slow[1]}`];
    const n1 = (await js(SLOW_SECONDS)) as number;
    await sleep(2_200);
    const n2 = (await js(SLOW_SECONDS)) as number;
    const evidence2 = await evidenceShot(ctx, 'wfb1/wfb1-waiting-slow.png');
    const done = await waitFor('answer replaces the placeholder', `
      var a=${LAST_ANSWER};
      return {ok: !document.querySelector('${WAIT}') && !!a && a.textContent.indexOf(${JSON.stringify(ANSWER)})>=0, detail: 'placeholder='+(document.querySelector('${WAIT}')?'still':'gone')+' answer='+(a?a.textContent.slice(0,30):'none')};`, 8_000);
    return [n2 > n1 && n2 - n1 <= 3 && done[0],
      `占位: ${soon[1]}(截图时已等 ${sinceMs}ms); 响应较慢: ${slow[1]}; 秒数递增: ${n1} → ${n2}; 撤下: ${done[1]}; ${await statsLine(ctx)}; 证据图: ${evidence1}、${evidence2}`];
  });

  /* ========== 2. 思考块 ========== */
  await step('发消息之后(思考):reasoning 增量流式进正文上方一个「思考」块(默认折叠:「思考中…」+ 最新一行的截断预览),点开看全文(限高、可滚动);正文与思考分开,正文里没有思考文字;完成后思考块保留且折叠,标题变「思考了 N 秒」', async () => {
    const fresh = await freshSession(ctx);
    if (!fresh[0]) return [false, `新建会话: ${fresh[1]}`];
    if (await scenario(ctx, { name: 'reasoning', chunkMs: 500 }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
    await send(ctx, '介绍一下这个项目的结构');
    const live = await waitFor('thinking block (live, collapsed)', `
      var t=document.querySelector('${THINK}'); if(!t) return {ok:false, detail:'no thinking block'};
      var title=t.querySelector('.think-title'), pv=t.querySelector('.think-preview'), body=t.querySelector('.think-text');
      var cs=getComputedStyle(t), r=t.querySelector('.think-row').getBoundingClientRect(), col=document.querySelector('.stream-col').getBoundingClientRect();
      var expected=${PREVIEW_OF}(body.textContent), hasHead=body.textContent.indexOf(${JSON.stringify(THOUGHT_HEAD)})>=0, streaming=!!document.querySelector('.turn.streaming');
      return { ok: t.dataset.state==='live' && t.open===false && title.textContent==='思考中…' && hasHead
          && pv.textContent===expected && !streaming && !document.querySelector('${WAIT}')
          && cs.backgroundColor===window.__uvVar('--hmh-fill-tertiary') && cs.borderTopWidth==='0px' && cs.borderRadius==='10px' && r.height>=30 && Math.abs(t.getBoundingClientRect().width-col.width)<=1,
        detail: 'state='+t.dataset.state+' open='+t.open+' title='+title.textContent+' previewMatches='+(pv.textContent===expected)+' bodyHasThought='+hasHead+' streaming='+streaming+' bg='+cs.backgroundColor+' border='+cs.borderTopWidth+' radius='+cs.borderRadius+' rowH='+Math.round(r.height)+' w='+Math.round(t.getBoundingClientRect().width)+'/'+Math.round(col.width)};`, 6_000);
    if (!live[0]) return [false, `折叠态: ${live[1]}`];
    const evidenceLive = await evidenceShot(ctx, 'wfb1/wfb1-thinking-live.png');
    await js(`(function(){ var s=document.querySelector('${THINK} > summary'); if(s) s.click(); })()`);
    const open = await waitFor('thinking block opened: full text, capped and scrollable', `
      var t=document.querySelector('${THINK}'), body=t.querySelector('.think-text'), cs=getComputedStyle(body), r=body.getBoundingClientRect();
      var tr=getComputedStyle(t.querySelector('.tool-caret')).transform;
      var inView=r.bottom<=window.innerHeight && r.top>=0;
      return { ok: t.open===true && body.checkVisibility()===true && cs.maxHeight==='220px' && cs.overflowY==='auto' && body.scrollHeight>body.clientHeight && r.height<=220.5 && inView && tr!=='none'
          && t.querySelector('.think-title').textContent==='思考中…',
        detail: 'open='+t.open+' title='+t.querySelector('.think-title').textContent+' maxH='+cs.maxHeight+' overflowY='+cs.overflowY+' scrollH='+body.scrollHeight+' clientH='+body.clientHeight+' h='+Math.round(r.height)+' inViewport='+inView+' caretRotated='+(tr!=='none')};`, 9_000);
    const evidenceOpen = await evidenceShot(ctx, 'wfb1-thinking-open.png');
    await js(`(function(){ var s=document.querySelector('${THINK} > summary'); if(s) s.click(); })()`);
    const answered = await waitFor('text arrived: thinking done, block kept and collapsed above the answer', `
      var t=document.querySelector('${THINK}'), a=${LAST_ANSWER}; if(!t || !a) return {ok:false, detail:'block='+!!t+' answer='+!!a};
      var title=t.querySelector('.think-title').textContent, m=/^思考了 (\\d+) 秒$/.exec(title);
      var above=!!(t.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
      var aText=a.textContent, tText=t.querySelector('.think-text').textContent;
      var clean=aText.indexOf(${JSON.stringify(ANSWER)})>=0 && aText.indexOf(${JSON.stringify(THOUGHT_HEAD)})<0 && tText.indexOf(${JSON.stringify(ANSWER)})<0;
      return { ok: t.dataset.state==='done' && !!m && Number(m[1])>=1 && t.open===false && above && !t.querySelector('.think-preview') && clean
          && !!document.querySelector('.turn-sum') && !document.querySelector('${WAIT}'),
        detail: 'state='+t.dataset.state+' title='+title+' open='+t.open+' aboveAnswer='+above+' answerAndThoughtSeparate='+clean};`, 14_000);
    const evidenceDone = await evidenceShot(ctx, 'wfb1-thinking-collapsed.png');
    return [open[0] && answered[0],
      `折叠态: ${live[1]}; 点开: ${open[1]}; 完成后: ${answered[1]}; ${await statsLine(ctx)}; 证据图: ${evidenceLive}、${evidenceOpen}、${evidenceDone}`];
  });

  /* ========== 3. 失败卡 ========== */
  await step('发消息之后(出错):同一运行接连到来两条失败(被限流的主错误 + 内核子进程的内部警告)合成一张卡 —— 标题是人话「模型服务繁忙,请稍后重试或换一个模型」,原始文本与错误码收在默认折叠的「查看详情」里,UNKNOWN 不再当标签显示;点开两条原文都在', async () => {
    const fresh = await freshSession(ctx);
    if (!fresh[0]) return [false, `新建会话: ${fresh[1]}`];
    if (await scenario(ctx, { name: 'rate-limited', failDelayMs: 1_500 }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
    const before = (await js(`document.querySelectorAll('${CARDS}').length`)) as number;
    await send(ctx, '这一条会被限流');
    const waiting = await waitFor('placeholder shown while the run is still going', `
      var w=document.querySelector('${WAIT}'); return {ok: !!w && w.dataset.phase==='connecting', detail: w ? w.querySelector('.wait-text').textContent : 'no placeholder'};`, 3_000);
    const merged = await waitFor('one merged card with a plain-language title', `
      var cards=document.querySelectorAll('${CARDS}'), c=cards[cards.length-1]; if(!c) return {ok:false, detail:'no card'};
      var chip=c.querySelector('.status-chip'), d=c.querySelector('[data-testid="error-raw"]'), pres=d.querySelectorAll('pre');
      var text=c.innerText, cs=getComputedStyle(chip);
      var p0=pres[0]?pres[0].textContent:'', p1=pres[1]?pres[1].textContent:'';
      return { ok: cards.length === ${before} + 1 && chip.getAttribute('data-kind')==='rate_limited' && chip.textContent==='模型服务繁忙,请稍后重试或换一个模型'
          && !!chip.querySelector('.dot') && cs.color===window.__uvVar('--hmh-red-text') && d.open===false && pres.length===2
          && p0===${JSON.stringify(`UNKNOWN\n${RATE_LIMITED_ERROR}`)} && p1===${JSON.stringify(`UNKNOWN\n${INTERNAL_WARNING}`)}
          && text.indexOf('HTTP 429')<0 && text.indexOf('task child exit')<0 && text.indexOf('UNKNOWN')<0 && text.indexOf('provider')<0
          && !c.querySelector('.err-setup') && !!c.querySelector('.err-meta') && !document.querySelector('${WAIT}'),
        detail: 'cards='+cards.length+'(+'+(cards.length-${before})+') kind='+(chip?chip.getAttribute('data-kind'):'none')+' title='+(chip?chip.textContent:'none')+' open='+(d?String(d.open):'none')+' pres='+pres.length+' rawExact='+(p0===${JSON.stringify(`UNKNOWN\n${RATE_LIMITED_ERROR}`)}&&p1===${JSON.stringify(`UNKNOWN\n${INTERNAL_WARNING}`)})+' visibleHasRaw='+(text.indexOf('HTTP 429')>=0||text.indexOf('UNKNOWN')>=0)+' color='+cs.color+' placeholder='+(document.querySelector('${WAIT}')?'still':'gone')};`, 6_000);
    if (!merged[0]) return [false, `等待占位: ${waiting[1]}; 合成卡: ${merged[1]}`];
    const evidence = await evidenceShot(ctx, 'wfb1-error-merged.png');
    await js(`(function(){ var s=${LAST_DETAILS}.querySelector('summary'); if(s) s.click(); })()`);
    const opened = await waitFor('details opened: both raw texts visible', `
      var d=${LAST_DETAILS}, c=d.closest('.turn.system'), text=c.innerText;
      return { ok: d.open===true && text.indexOf(${JSON.stringify(RATE_LIMITED_ERROR)})>=0 && text.indexOf(${JSON.stringify(INTERNAL_WARNING)})>=0 && text.indexOf('UNKNOWN')>=0 && d.querySelectorAll('pre').length===2,
        detail: 'open='+d.open+' hasMain='+(text.indexOf('HTTP 429')>=0)+' hasWarning='+(text.indexOf('task child exit')>=0)};`, 4_000);
    await js(`(function(){ var s=${LAST_DETAILS}.querySelector('summary'); if(s) s.click(); })()`);
    return [waiting[0] && opened[0], `等待占位: ${waiting[1]}; 合成卡: ${merged[1]}; 点开: ${opened[1]}; ${await statsLine(ctx)}; 证据图: ${evidence}`];
  });

  await step('发消息之后(出错):其余失败按原文归类 —— 连不上(连接中途被断开的内核原文)「连不上模型服务,请检查网络或服务地址」(带「去配置」,后到的内部警告并进同一张卡)/ 其余「任务失败」/ 主动停止「已停止」(灰);原文都在折叠的详情里', async () => {
    const sid = await activeSession(ctx);
    if (sid === '') return [false, 'no active session'];
    /** 注入一次运行:started 之后隔一会儿再失败(与上一张卡之间留出用户消息上屏的时间)。 */
    const failWith = async (task: string, tag: string, code: string, message: string): Promise<boolean> => {
      const runId = `uv-wfb1-${tag}-${Date.now()}`;
      if (!await emit(ctx, sid, runId, 'run.started', { task, mode: 'auto' })) return false;
      await sleep(120);
      return emit(ctx, sid, runId, 'run.failed', { error: { code, message, retryable: true } });
    };
    const card = `var cards=document.querySelectorAll('${CARDS}'), c=cards[cards.length-1], chip=c.querySelector('.status-chip'), d=c.querySelector('[data-testid="error-raw"]')`;
    const before = (await js(`document.querySelectorAll('${CARDS}').length`)) as number;
    if (!await failWith('连不上验收', 'net', 'UNKNOWN', CUT_ERROR)) return [false, 'fakeEmit 不可用(仅 fake 模式)'];
    const unreachable = await waitFor('unreachable card', `
      ${card}, btn=c.querySelector('.err-setup'), pre=d.querySelector('pre'), rawCut=!!pre && pre.textContent===${JSON.stringify(`UNKNOWN\n${CUT_ERROR}`)};
      return { ok: cards.length === ${before} + 1 && chip.getAttribute('data-kind')==='unreachable' && chip.textContent==='连不上模型服务,请检查网络或服务地址' && !!btn && btn.textContent==='去配置' && !!d && d.open===false && d.querySelectorAll('pre').length===1 && rawCut,
        detail: 'cards=+'+(cards.length-${before})+' kind='+(chip?chip.getAttribute('data-kind'):'none')+' title='+(chip?chip.textContent:'none')+' setupBtn='+(btn?btn.textContent:'none')+' pres='+(d?d.querySelectorAll('pre').length:0)+' rawExact='+rawCut};`, 5_000);
    if (!await emit(ctx, sid, `uv-wfb1-warn-${Date.now()}`, 'run.failed', { error: { code: 'UNKNOWN', message: INTERNAL_WARNING, retryable: false } })) return [false, 'fakeEmit 失败'];
    const folded = await waitFor('late internal warning folded into the same card (other run id)', `
      ${card}, pres=d.querySelectorAll('pre');
      return { ok: cards.length === ${before} + 1 && pres.length===2 && pres[1].textContent===${JSON.stringify(`UNKNOWN\n${INTERNAL_WARNING}`)} && d.open===false,
        detail: 'cards=+'+(cards.length-${before})+' pres='+pres.length+' lastIsWarning='+(!!pres[1]&&pres[1].textContent===${JSON.stringify(`UNKNOWN\n${INTERNAL_WARNING}`)})};`, 5_000);
    if (!await failWith('任务失败验收', 'other', 'RUNTIME_CRASHED', OTHER_ERROR)) return [false, 'fakeEmit 失败'];
    const generic = await waitFor('generic failure card', `
      ${card}, pre=d.querySelector('pre');
      return { ok: cards.length === ${before} + 2 && chip.getAttribute('data-kind')==='failed' && chip.textContent==='任务失败' && !!pre && pre.textContent===${JSON.stringify(`RUNTIME_CRASHED\n${OTHER_ERROR}`)} && d.open===false && c.innerText.indexOf('EACCES')<0 && !c.querySelector('.err-setup'),
        detail: 'cards=+'+(cards.length-${before})+' kind='+(chip?chip.getAttribute('data-kind'):'none')+' title='+(chip?chip.textContent:'none')+' rawExact='+(!!pre&&pre.textContent===${JSON.stringify(`RUNTIME_CRASHED\n${OTHER_ERROR}`)})+' rawCollapsed='+(d?String(d.open):'none')+' visibleHasRaw='+(c.innerText.indexOf('EACCES')>=0)};`, 5_000);
    if (!await failWith('停止验收', 'stop', 'CANCELLED', 'interrupted')) return [false, 'fakeEmit 失败'];
    const stopped = await waitFor('stopped card (grey)', `
      ${card}, cs=getComputedStyle(chip);
      return { ok: cards.length === ${before} + 3 && chip.getAttribute('data-kind')==='stopped' && chip.textContent==='已停止' && cs.color===window.__uvVar('--hmh-gray-text') && !!chip.querySelector('.dot') && c.innerText.indexOf('CANCELLED')<0,
        detail: 'cards=+'+(cards.length-${before})+' kind='+(chip?chip.getAttribute('data-kind'):'none')+' title='+(chip?chip.textContent:'none')+' color='+cs.color};`, 5_000);
    return [unreachable[0] && folded[0] && generic[0] && stopped[0],
      `连不上: ${unreachable[1]}; 并入内部警告: ${folded[1]}; 其余: ${generic[1]}; 已停止: ${stopped[1]}`];
  });

  /* ========== 4. 排队 ========== */
  await step('发消息之后(排队):内核回 queued:true → 这条用户消息旁标「排队中」、占位写「排队中…」(不计时);任务真正开始后标记去掉、转回「正在连接模型…」;用户消息只上屏一次', async () => {
    const fresh = await freshSession(ctx);
    if (!fresh[0]) return [false, `新建会话: ${fresh[1]}`];
    if (await scenario(ctx, { name: 'queued', releaseMs: 3_000, firstChunkMs: 1_500, chunkMs: 300 }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
    const TEXT = '前面还有任务在跑,这条先排队';
    await send(ctx, TEXT);
    const queued = await waitFor('queued tag + queued placeholder within 1s', `
      var tag=document.querySelector('${TAG}'), w=document.querySelector('${WAIT}');
      if(!tag || !w) return {ok:false, detail:'tag='+!!tag+' placeholder='+!!w};
      var dt=performance.now()-window.__wfb1T0, pill=tag.querySelector('.turn-queued-tag'), bubble=tag.querySelector('.turn.user');
      var pr=pill.getBoundingClientRect(), br=bubble.getBoundingClientRect(), below=pr.top >= br.bottom - 1, right=Math.abs(pr.right - br.right) <= 1;
      return { ok: dt <= 1000 && pill.textContent==='排队中' && w.dataset.phase==='queued' && w.querySelector('.wait-text').textContent==='排队中…'
          && bubble.textContent.indexOf(${JSON.stringify(TEXT)})>=0 && below && right && !document.querySelector('.turn.streaming'),
        detail: 'afterMs='+Math.round(dt)+' tag='+pill.textContent+' phase='+w.dataset.phase+' text='+w.querySelector('.wait-text').textContent+' tagBelowBubble='+below+' rightAligned='+right};`, 4_000);
    const evidence = await evidenceShot(ctx, 'wfb1-queued.png');
    const sinceMs = (await js(`Math.round(performance.now() - window.__wfb1T0)`)) as number;
    const startedRun = await waitFor('queued task actually started: tag gone, back to connecting', `
      var users=[].slice.call(document.querySelectorAll('.turn.user')).filter(function(x){ return x.textContent.indexOf(${JSON.stringify(TEXT)})>=0; });
      var w=document.querySelector('${WAIT}');
      return { ok: !document.querySelector('${TAG}') && !!w && w.dataset.phase==='connecting' && w.querySelector('.wait-text').textContent==='正在连接模型…' && users.length===1,
        detail: 'tag='+(document.querySelector('${TAG}')?'still':'gone')+' phase='+(w?w.dataset.phase:'none')+' text='+(w?w.querySelector('.wait-text').textContent:'none')+' userTurns='+users.length+' afterMs='+Math.round(performance.now()-window.__wfb1T0)};`, 7_000);
    const done = await waitFor('queued task answered', `
      var a=${LAST_ANSWER}, users=[].slice.call(document.querySelectorAll('.turn.user')).filter(function(x){ return x.textContent.indexOf(${JSON.stringify(TEXT)})>=0; });
      return { ok: !document.querySelector('${WAIT}') && !document.querySelector('${TAG}') && !!a && a.textContent.indexOf(${JSON.stringify(ANSWER)})>=0 && users.length===1,
        detail: 'placeholder='+(document.querySelector('${WAIT}')?'still':'gone')+' answer='+(a?a.textContent.slice(0,24):'none')+' userTurns='+users.length};`, 8_000);
    return [queued[0] && startedRun[0] && done[0],
      `排队中: ${queued[1]}(截图时已等 ${sinceMs}ms); 开始: ${startedRun[1]}; 完成: ${done[1]}; ${await statsLine(ctx)}; 证据图: ${evidence}`];
  });

  await runWFb1Tail(ctx);

  // 收尾:fake host 回到默认(Provider、计数、待用的场景一并清掉,后面的步骤与下一次运行不受影响);出图配色还原
  await hostCall(ctx, 'POST', '/api/fake/reset', { providers: 'default' });
  if (theme0 !== null) await js(`${theme0 === null ? "localStorage.removeItem('hmh.theme')" : `localStorage.setItem('hmh.theme', ${JSON.stringify(theme0)})`}; true;`);
}
