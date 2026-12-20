/**
 * NARROW4:审批在别处(命令行 / 另一个窗口)被决定之后,当前视图里还在等的那张卡置成已决定(没有钮),任务照常跑完;
 * 别的会话的结果帧不动这张卡。完整验收(假数据)里跑;迭代用 HMH_DESKTOP_UIVERIFY_SECTION=approval 只跑这一节。
 * 「在别处批准」= 驱动直接调假主机的 POST /api/approve(与 TUI / 另一个窗口同一条路),不点卡上的钮;
 * 假主机按内核同形广播原始帧 event: approvalDone → 主进程转成 kind: approval 的流块 → 页面置卡。
 */
import type { StepContext, Pair } from './uiverify-util.ts';
import { clickSend, normalizeSidebar } from './uiverify-util.ts';
import { activeSession, freshSession, hostCall } from './uiverify-wfb1-util.ts';

/** 最后一张审批卡的状态:几张卡、它上面有几个钮、它的结果行是什么(granted / rejected / none)。 */
const CARD = `var cs=[].slice.call(document.querySelectorAll('.approval-card')); var c=cs[cs.length-1]; var d=c?c.querySelector('.approval-decided'):null;
  var n=c?c.querySelectorAll('button').length:0; var dc=d?d.getAttribute('data-decision'):'none'; var info='cards='+cs.length+' buttons='+n+' decision='+dc;`;

const waiting = (ok: string): string => `${CARD} return {ok: ${ok}, detail: info};`;

export async function runApprovalSteps(ctx: StepContext): Promise<void> {
  const send = async (text: string): Promise<void> => {
    await ctx.typeInto('.composer textarea', text);
    await ctx.sleep(200);
    await clickSend(ctx);
  };

  await ctx.step('审批:新建会话发一条任务,卡在等(批准 / 拒绝两个钮)', async (): Promise<Pair> => {
    await normalizeSidebar(ctx);
    await ctx.waitFor('guide gone', `var g=document.querySelector('.runtime-guide'); if (g) { var b=[].slice.call(g.querySelectorAll('button')).find(function(x){ return x.textContent.indexOf('演示')>=0 || x.textContent.indexOf('demo')>=0; }); if (b) b.click(); } return {ok: true, detail: g ? 'dismissed' : 'none'};`, 1_000);
    const fresh = await freshSession(ctx);
    if (!fresh[0]) return fresh;
    await send('验收任务:在别处批准');
    return ctx.waitFor('approval card waiting', waiting("cs.length===1 && n===2 && dc==='none'"), 8_000);
  });

  await ctx.step('审批:别的会话的结果帧不动这张卡', async (): Promise<Pair> => {
    ctx.win.webContents.send('bridge:stream-chunk', { sessionId: 'elsewhere-n4', kind: 'approval', chunk: '{"name":"write_file","granted":true}' });
    await ctx.sleep(400);
    return ctx.waitFor('card untouched by another session', waiting("cs.length===1 && n===2 && dc==='none'"), 2_000);
  });

  await ctx.step('审批:在别处批准(直接调内核的 /api/approve)→ 卡置成已批准、没有钮;任务照常跑完', async (): Promise<Pair> => {
    const sid = await activeSession(ctx);
    const reply = await hostCall(ctx, 'POST', '/api/approve', { granted: true, sessionId: sid });
    const decided = await ctx.waitFor('card decided elsewhere', `var s=${JSON.stringify(JSON.stringify(reply))}; ${CARD} return {ok: cs.length===1 && n===0 && dc==='granted', detail: 'session='+${JSON.stringify(sid)}+' approve='+s+' '+info};`, 8_000);
    await ctx.shot('approval-decided-elsewhere');
    if (!decided[0]) return decided;
    return ctx.waitFor('run continues after the approval from elsewhere', `var sums=document.querySelectorAll('.turn-sum').length, ast=document.querySelectorAll('.artifact-card').length; ${CARD} return {ok: sums===1 && ast===1 && n===0 && dc==='granted', detail: 'sums='+sums+' artifacts='+ast+' '+info};`, 12_000);
  });
}
