/**
 * 证据图库专用界面(任务书 W3-5:空状态 / 拖放态 / 审批卡 / 820 窄窗抽屉 / 窗口失焦态)与空闲性能采样(W3-4)。
 * HMH_DESKTOP_PARITY_GALLERY=1 时由 parity.ts 在全部标准界面之后调用——那时主界面已就绪且有活动会话。
 */
import { app, BrowserWindow, type ProcessMetric } from 'electron';
import { clickSend, esc, globalKey, type Pair, type StepContext } from './uiverify-util.ts';
import { present, type Capture, type Options } from './parity-util.ts';

/** 回合已收尾:没有"待决定"的审批卡(被拒绝 / 批准后卡片保留为结果行),也没有任务在运行。 */
const settle = (ctx: StepContext): Promise<Pair> =>
  ctx.waitFor('run settled', `var pending=[].slice.call(document.querySelectorAll('.approval-card')).filter(function(c){ return !c.querySelector('.approval-decided'); }).length; return {ok: pending===0 && !document.querySelector('[data-testid="run-chip"]'), detail:'approval pending='+pending+' run='+(document.querySelector('[data-testid="run-chip"]')?'busy':'idle')};`, 15_000);

async function runGallery(ctx: StepContext, o: Options, capture: Capture): Promise<void> {
  const want = (surface: string): boolean => o.only.includes(surface);
  const t = o.theme;
  if (want('gallery-approval')) {
    await ctx.step(`gallery ${t}: approval card`, async () => {
      // fake host 在 ask 模式下每个任务都先 read_file 再请求 write_file 审批
      await ctx.typeInto('.composer textarea', '帮我把结果写入一个文件');
      await ctx.sleep(150);
      await clickSend(ctx);
      const card = await present(ctx, '.approval-card', 15_000);
      if (!card[0]) return [false, `approval card: ${card[1]}`];
      await ctx.sleep(400);
      const shot = await capture('gallery-approval');
      // 收尾:拒绝,让回合结束(不留下等待审批的会话)
      await ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('.approval-card button')).find(function(x){ var s=(x.textContent||'').trim(); return s.indexOf('拒绝')>=0 || s.indexOf('Deny')>=0 || s.indexOf('Reject')>=0; }); if(b) b.click(); })()`);
      const done = await settle(ctx);
      return [shot[0] && done[0], `${shot[1]}; settle: ${done[1]}`];
    });
  }
  if (want('gallery-empty')) {
    await ctx.step(`gallery ${t}: empty state`, async () => {
      await globalKey(ctx, { key: 'n', ctrlKey: true });
      const e = await present(ctx, '.stream-empty', 6_000);
      if (!e[0]) return [false, `empty state: ${e[1]}`];
      await ctx.sleep(300);
      return capture('gallery-empty');
    });
  }
  if (want('gallery-drop')) {
    await ctx.step(`gallery ${t}: composer drop`, async () => {
      await ctx.js(`document.querySelector('.composer').dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true})); true`);
      const over = await present(ctx, '.drop-overlay', 4_000);
      if (!over[0]) return [false, `drop overlay: ${over[1]}`];
      await ctx.sleep(250);
      const shot = await capture('gallery-drop');
      await ctx.js(`(function(){ document.querySelector('.composer').dispatchEvent(new DragEvent('dragleave',{bubbles:true,cancelable:true,relatedTarget:document.querySelector('.titlebar')})); })()`);
      const left = await ctx.waitFor('drop overlay gone', `return {ok: !document.querySelector('.drop-overlay'), detail:'gone'};`, 3_000);
      return [shot[0] && left[0], `${shot[1]}; clear: ${left[1]}`];
    });
  }
  if (want('gallery-narrow-820')) {
    await ctx.step(`gallery ${t}: 820px drawer`, async () => {
      ctx.win.setContentSize(820, o.h);
      const narrow = await ctx.waitFor('window 820', `return {ok: window.innerWidth===820, detail:'inner='+window.innerWidth};`, 5_000);
      if (!narrow[0]) { ctx.win.setContentSize(o.w, o.h); return narrow; }
      try {
        // CSS 断点即时,React 要下一拍才按窄窗重渲染出抽屉开关:等到按钮的无障碍名变成"…抽屉"再点,
        // 否则这一下会落在旧的「收起侧栏」上(UIVERIFY 的 760 抽屉步记着同一个坑)
        const ready = await ctx.waitFor('drawer toggle rendered', `var b=document.querySelector('.titlebar button'); return {ok: !!b && /抽屉|drawer/i.test(b.getAttribute('aria-label')||''), detail:'label='+(b?b.getAttribute('aria-label'):'none')};`, 5_000);
        if (!ready[0]) return [false, `drawer toggle: ${ready[1]}`];
        await ctx.js(`(function(){ var b=document.querySelector('.titlebar button'); if(b) b.click(); })()`);
        const open = await ctx.waitFor('drawer open', `var s=document.querySelector('.sidebar'); if(!s) return {ok:false, detail:'no sidebar'}; var r=s.getBoundingClientRect(); return {ok: r.width>200 && r.left>=-1, detail:'x='+Math.round(r.left)+' w='+Math.round(r.width)};`, 5_000);
        if (!open[0]) return [false, `drawer: ${open[1]}`];
        await ctx.sleep(450);
        return await capture('gallery-narrow-820');
      } finally {
        ctx.win.setContentSize(o.w, o.h);
      }
    });
  }
  if (want('gallery-unfocused')) {
    await ctx.step(`gallery ${t}: window inactive`, async () => {
      ctx.win.focus();
      // 让出焦点:临时开一个接收焦点的小窗 → 主窗口失焦(与 UIVERIFY 失焦态步同一手法)
      const steer = new BrowserWindow({ width: 240, height: 120, x: 40, y: 40, show: false, webPreferences: { sandbox: true, contextIsolation: true } });
      try {
        await steer.loadURL('data:text/html,<title>parity focus steer</title>focus');
        steer.show();
        steer.focus();
        const blurred = await ctx.waitFor('window inactive', `return {ok: document.documentElement.dataset.windowActive==='false', detail:'active='+document.documentElement.dataset.windowActive};`, 6_000);
        if (!blurred[0]) return blurred;
        await ctx.sleep(300);
        return await capture('gallery-unfocused');
      } finally {
        if (!steer.isDestroyed()) steer.close();
        ctx.win.focus();
      }
    });
  }
}

/**
 * 空闲性能采样(W3-4):主界面无浮层、无任务运行时,① 页面里仍在运行的动画;② 10 秒内各进程 CPU。
 * CPU 用 cumulativeCPUUsage(进程启动以来的 CPU 秒数)做差 —— Electron 文档:percentCPUUsage 的区间会被任何一次
 * getAppMetrics() 调用(包括依赖库)重置,要测自己控制的区间应使用累计值。
 */
async function idleSample(ctx: StepContext, seconds: number): Promise<Pair> {
  await ctx.sleep(2_000);
  const running = JSON.parse((await ctx.js(`JSON.stringify(document.getAnimations().filter(function(a){ return a.playState==='running'; }).map(function(a){ var e=a.effect, t=e && e.target, c=t && t.className, n=typeof c==='string'?c:((c&&c.baseVal)||''); return (a.animationName||a.id||a.constructor.name)+'@'+(t?t.tagName.toLowerCase()+'.'+n.split(' ')[0]:'?'); }))`)) as string) as string[];
  const byType = (metrics: ProcessMetric[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const m of metrics) {
      if (m.cpu.cumulativeCPUUsage === undefined) continue;
      out[m.type] = (out[m.type] ?? 0) + m.cpu.cumulativeCPUUsage;
    }
    return out;
  };
  const started = Date.now();
  const m0 = app.getAppMetrics();
  const instant: number[] = [];
  while (Date.now() - started < seconds * 1_000) {
    await ctx.sleep(1_000);
    instant.push(app.getAppMetrics().reduce((sum, m) => sum + m.cpu.percentCPUUsage, 0));
  }
  const wall = (Date.now() - started) / 1_000;
  const a = byType(m0);
  const b = byType(app.getAppMetrics());
  const pct = Object.fromEntries(Object.keys(b).map((k) => [k, +(((b[k] ?? 0) - (a[k] ?? 0)) / wall * 100).toFixed(2)]));
  const total = +Object.values(pct).reduce<number>((sum, v) => sum + v, 0).toFixed(2);
  const detail = `running animations=${running.length}${running.length > 0 ? ` [${[...new Set(running)].join(', ')}]` : ''}; ${wall.toFixed(1)}s CPU(单核%)=${Object.entries(pct).map(([k, v]) => `${k} ${v}`).join(' / ')} / total ${total}; percentCPUUsage 每秒=[${instant.map((v) => v.toFixed(1)).join(',')}]`;
  console.log(`IDLE-SAMPLE ${detail}`);
  return [running.length === 0, detail];
}

export async function galleryFlow(ctx: StepContext, o: Options, capture: Capture): Promise<void> {
  const want = (surface: string): boolean => o.only.includes(surface);
  if (want('gallery-approval') || want('gallery-empty') || want('gallery-drop') || want('gallery-narrow-820') || want('gallery-unfocused')) await runGallery(ctx, o, capture);
  await ctx.step(`gallery ${o.theme}: idle sample`, async () => {
    // 回到默认主界面:关掉可能残留的浮层、尺寸复原
    await esc(ctx);
    ctx.win.setContentSize(o.w, o.h);
    await ctx.waitFor('main idle', `return {ok: !document.querySelector('.cmdk, .sheet-overlay, .wizard-overlay, .runtime-guide, [data-testid="run-chip"]'), detail:'clean'};`, 5_000);
    return idleSample(ctx, 10);
  });
}
