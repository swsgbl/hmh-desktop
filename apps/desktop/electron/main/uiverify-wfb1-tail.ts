/**
 * UIVERIFY · 棒 WFB1 的后两步:英文文案、侧栏会话时间按本地时区(前五步在 uiverify-wfb1.ts)。
 */
import { installVar, type StepContext } from './uiverify-util.ts';
import {
  LAST_ANSWER, LAST_CARD, RATE_LIMITED_ERROR, THINK, WAIT, activeSession, dismissGuide, dismissWizard, emit, evidenceShot,
  freshSession, hostCall, reloadPage, scenario, send, settledAfterReload, type HostSession,
} from './uiverify-wfb1-util.ts';

export async function runWFb1Tail(ctx: StepContext): Promise<void> {
  const { js, step, waitFor, sleep } = ctx;
  /* ========== 5. 英文文案 ========== */
  await step('发消息之后(英文):同一套状态换成英文文案 —— Connecting to the model… / Thinking… / Thought for N seconds / The model service is busy… / View details;结束后恢复原语言', async () => {
    const locale0 = (await js(`localStorage.getItem('hmh.locale')`)) as string | null;
    await js(`localStorage.setItem('hmh.locale', 'en'); true;`);
    await settledAfterReload(ctx);
    try {
      const fresh = await freshSession(ctx);
      if (!fresh[0]) return [false, `新建会话: ${fresh[1]}`];
      if (await scenario(ctx, { name: 'slow', firstChunkMs: 1_200, chunkMs: 200 }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
      await send(ctx, 'English waiting label');
      const waiting = await waitFor('english waiting label', `
        var w=document.querySelector('${WAIT}'); return {ok: !!w && w.dataset.phase==='connecting' && w.querySelector('.wait-text').textContent==='Connecting to the model…', detail: w ? w.querySelector('.wait-text').textContent : 'no placeholder'};`, 3_000);
      await waitFor('first run answered', `return {ok: !document.querySelector('${WAIT}') && !!${LAST_ANSWER}, detail:'done'};`, 6_000);
      if (await scenario(ctx, { name: 'reasoning', chunkMs: 300 }) === null) return [false, 'fakeRequest 不可用(仅 fake 模式)'];
      await send(ctx, 'English thinking labels');
      const live = await waitFor('english thinking title (live)', `
        var t=document.querySelector('${THINK}'); return {ok: !!t && t.dataset.state==='live' && t.querySelector('.think-title').textContent==='Thinking…', detail: 'title='+(t?t.querySelector('.think-title').textContent:'none')};`, 5_000);
      const done = await waitFor('english thinking title (done)', `
        var t=document.querySelector('${THINK}'); if(!t) return {ok:false, detail:'no block'};
        var title=t.querySelector('.think-title').textContent;
        return { ok: t.dataset.state==='done' && /^Thought for \\d+ seconds?$/.test(title), detail: 'state='+t.dataset.state+' title='+title};`, 9_000);
      const sid = await activeSession(ctx);
      const runId = `uv-wfb1-en-${Date.now()}`;
      if (!await emit(ctx, sid, runId, 'run.started', { task: 'rate limited check', mode: 'auto' })) return [false, 'fakeEmit 不可用(仅 fake 模式)'];
      await sleep(120);
      if (!await emit(ctx, sid, runId, 'run.failed', { error: { code: 'UNKNOWN', message: RATE_LIMITED_ERROR } })) return [false, 'fakeEmit 失败'];
      const card = await waitFor('english failure card', `
        var c=${LAST_CARD}; if(!c) return {ok:false, detail:'no card'};
        var chip=c.querySelector('.status-chip'), d=c.querySelector('[data-testid="error-raw"]');
        return { ok: !!chip && chip.textContent==='The model service is busy. Try again later or switch to another model' && !!d && d.querySelector('summary').textContent==='View details' && d.open===false,
          detail: 'title='+(chip?chip.textContent:'none')+' details='+(d?d.querySelector('summary').textContent:'none')};`, 5_000);
      return [waiting[0] && live[0] && done[0] && card[0], `占位: ${waiting[1]}; 思考中: ${live[1]}; 思考结束: ${done[1]}; 失败卡: ${card[1]}`];
    } finally {
      // 恢复原语言(后面的步骤按中文断言)
      await js(`${locale0 === null ? "localStorage.removeItem('hmh.locale')" : `localStorage.setItem('hmh.locale', ${JSON.stringify(locale0)})`}; true;`);
      await reloadPage(ctx);
    }
  });

  /* ========== 6. 侧栏会话时间按本地时区 ========== */
  await step('侧栏会话时间:按本地时区显示 YYYY-MM-DD HH:MM(不再是 UTC 截断);重载后列表来自内核,逐行与"内核时间按本机时区格式化"的结果一致', async () => {
    // 重载:会话列表改由内核的 /api/sessions 提供(带内核记的 updatedAt),界面按本地时区排版
    await reloadPage(ctx);
    await dismissWizard(ctx);
    await installVar(ctx);
    await dismissGuide(ctx);
    await waitFor('guide dismissed', `return {ok: !document.querySelector('.runtime-guide'), detail:'closed'};`, 5_000);
    await waitFor('host dot on', `var d=document.querySelector('.host-dot'); return {ok: !!d && d.classList.contains('on'), detail: d ? d.className : 'no dot'};`, 20_000);
    const hostList = (await hostCall(ctx, 'GET', '/api/sessions')) as { sessions?: HostSession[] } | null;
    const byId: Record<string, string> = {};
    for (const s of hostList?.sessions ?? []) byId[s.id] = s.updatedAt;
    const checked = await waitFor('every sidebar time equals the local-time formatting of the kernel timestamp', `
      var byId=${JSON.stringify(byId)};
      var rows=[].slice.call(document.querySelectorAll('.session-row')), bad=[], seen=0, utcShown=0, offset=new Date().getTimezoneOffset(), shown=[];
      rows.forEach(function(row){
        var t=row.querySelector('.session-time'); if(!t || t.querySelector('.session-running-dot') || getComputedStyle(t).display==='none') return;
        var iso=byId[row.dataset.sessionId]; if(!iso) { bad.push('not-in-host'); return; }
        var d=new Date(iso), p=function(n){ return String(n).padStart(2,'0'); };
        var want=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
        seen++; shown.push(t.textContent); if(t.textContent===String(iso).slice(0,16).replace('T',' ')) utcShown++;
        if(t.textContent!==want) bad.push(t.textContent+'!='+want);
        if(!/^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}$/.test(t.textContent)) bad.push('format:'+t.textContent);
      });
      return { ok: Object.keys(byId).length >= 2 && seen >= 2 && bad.length===0 && (offset===0 || utcShown===0),
        detail: 'kernelSessions='+Object.keys(byId).length+' rows='+rows.length+' checked='+seen+' tzOffsetMin='+offset+' stillUtc='+utcShown+' bad='+JSON.stringify(bad.slice(0,4))+' shown='+JSON.stringify(shown.slice(0,3))+' kernel='+JSON.stringify(Object.values(byId).slice(0,3))};`, 15_000);
    await sleep(300);
    const evidence = await evidenceShot(ctx, 'wfb1-session-local-time.png');
    return [checked[0], `${checked[1]}; 证据图: ${evidence}`];
  });
}
