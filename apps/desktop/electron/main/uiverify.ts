/**
 * UIVERIFY 钩子 —— 逐功能真实 UI 驱动验收(2026-10-10 用户指令:
 * "对每一个功能,每一个业务流程全面的验收")。
 *
 * 直接对渲染后的 DOM 断言(布局几何/可见性),并用原生事件驱动 React
 * (受控输入用原型 setter + input 事件;按钮 click;键盘走 window
 * keydown)。fake 模式跑完整任务链(发送→工具→审批→交付物→汇总);
 * real 模式只跑只读子集(不动真实会话、不烧 token)。
 * 每步输出 `UIVERIFY PASS|FAIL name | detail`,结尾 SUMMARY,exit code。
 */
import { app, BrowserWindow } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { captureChromeSeries, fmtChromeSample, type ChromeSeries } from './chromecapture.ts';
import { captureShowsWindow, chromeDeltas, judgeChrome, occludersOf, settle, windowsAbove, type ChromeMeasure, type ChromeVerdict, type Rgb } from './chrome-settle.ts';
import { runW2Steps } from './uiverify-w2.ts';
import { runW3Steps } from './uiverify-w3.ts';
import { runWProv1Steps, runWProv1WizardStep } from './uiverify-wprov1.ts';
import { runWFb1Steps } from './uiverify-wfb1.ts';
import { runKeySetupSteps, runKeySetupWizardStep } from './uiverify-keysetup.ts';
import { runPol2Steps } from './uiverify-pol2.ts';
import { runPol3Steps } from './uiverify-pol3.ts';
import { runNarrowSteps } from './uiverify-narrow.ts';
import { runMainNarrowSteps } from './uiverify-main-narrow.ts';
import { runApprovalSteps } from './uiverify-approval.ts';
import { runUpd1Steps } from './uiverify-upd1.ts';
import { runParity } from './parity.ts';
import { normalizeSidebar } from './uiverify-util.ts';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** 审批卡「批准」钮:按文字找,不依赖按钮顺序(alert 式卡片是 bordered「拒绝」在前)。 */
const APPROVE_BTN_JS = `[].slice.call(document.querySelectorAll('.approval-card button')).find(function(x){ var t=(x.textContent||'').trim(); return t.indexOf('批准')>=0 || t.indexOf('Approve')>=0; })`;

/** 输入区「+」附件菜单(蓝本 §5.12):未开时点触发钮;菜单项按 aria-label 关键字找(原独立按钮的 aria-label 经菜单项保留)。 */
const openComposerMenu = (): string => `(function(){ var add=document.querySelector('[data-testid="composer-add"]'); if (add && !add.disabled && !document.querySelector('[data-testid="composer-menu"]')) add.click(); })();`;
const composerMenuItem = (kwZh: string, kwEn: string): string =>
  `[].slice.call(document.querySelectorAll('[data-testid="composer-menu"] [role="menuitem"]')).find(function(x){ var a=x.getAttribute('aria-label')||''; return a.indexOf(${JSON.stringify(kwZh)})>=0 || a.indexOf(${JSON.stringify(kwEn)})>=0; })`;

async function runUiVerify(win: BrowserWindow, mode: 'fake' | 'real', hooks: UiVerifyHooks): Promise<void> {
  const shots = process.env.HMH_DESKTOP_UIVERIFY_SHOTS ?? join(app.getPath('temp'), 'hmh-uiverify');
  await mkdir(shots, { recursive: true }).catch(() => undefined);
  /** 每步:[名字, 过没过, 明细, 环境类别('' = 正常计分)]。 */
  const results: Array<[string, boolean, string, string]> = [];
  let shotIdx = 0;

  // 页面脚本抛错时带上出错的代码片段(Electron 只给一句"Script failed to execute",定位全靠它)
  const js = <T>(code: string): Promise<T> =>
    (win.webContents.executeJavaScript(code, true) as Promise<T>).catch((err: unknown) => {
      throw new Error(`${String(err).slice(0, 90)} | code: ${code.replace(/\s+/g, ' ').slice(0, 220)}`);
    });
  /** 一步的结果:[过没过, 明细]。第三个元素是环境类别(仪器不稳 / 被某窗口挡住):量不到,不算产品的红,单列一行 ENV。 */
  type StepResult = [boolean, string] | [boolean, string, string];
  const step = async (name: string, fn: () => Promise<StepResult>): Promise<void> => {
    let ok = false;
    let detail = '';
    let env = '';
    try {
      const r = await fn();
      [ok, detail] = r;
      env = r.length === 3 ? r[2] : '';
    } catch (err) {
      detail = (err instanceof Error && err.stack !== undefined ? err.stack : String(err)).slice(0, 300);
    }
    // 失败步骤附上本步期间窗口失焦 / 页面转隐藏的时刻(通过的不附):共享桌面上别的窗口抢焦点或遮挡时,
    // 依赖焦点的步骤(剪贴板写入)与依赖出帧的步骤(scroll 事件)会间歇失败——没有这条时间线就分不清外因与缺陷
    const focusEvents = (await js(`(function(){ var l=window.__uvFocusLog; if (!l) return ''; window.__uvFocusLog=[]; return l.join(' '); })()`).catch(() => '')) as string;
    if (!ok && focusEvents !== '') detail += ` ⟦步骤期间窗口失焦/可见性事件: ${focusEvents}⟧`;
    results.push([name, ok, detail, env]);
    console.log(env === '' ? `UIVERIFY ${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}` : `UIVERIFY ENV | ${name} | ${detail}`);
  };
  /** 轮询直到 predicateCode 返回 {ok:true,...} 或超时(返回最后的 detail)。 */
  const waitFor = async (label: string, predicateCode: string, timeoutMs: number): Promise<[boolean, string]> => {
    const started = Date.now();
    for (;;) {
      const r = (await js(`(function(){ try { return JSON.stringify((function(){ ${predicateCode} })()); } catch(e){ return JSON.stringify({ok:false, detail:String(e).slice(0,120)}); } })()`)) as string;
      let parsed: { ok?: boolean; detail?: string };
      try { parsed = JSON.parse(r) as { ok?: boolean; detail?: string }; } catch { parsed = { ok: false, detail: String(r).slice(0, 120) }; }
      if (parsed.ok === true) return [true, String(parsed.detail ?? '')];
      if (Date.now() - started > timeoutMs) return [false, `${label}: ${String(parsed.detail ?? 'timeout')}`];
      await sleep(250);
    }
  };
  const shot = async (label: string): Promise<void> => {
    shotIdx += 1;
    try {
      const img = await win.webContents.capturePage();
      await writeFile(join(shots, `${mode}-${String(shotIdx).padStart(2, '0')}-${label}.png`), img.toPNG());
    } catch { /* 截图失败不判死 */ }
  };

  /* ---- 受控输入(React:原型 setter 触发 onChange) ---- */
  const typeInto = (sel: string, text: string): Promise<unknown> =>
    js(`(function(){
      var el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return 'NOEL';
      var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(text)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return 'OK';
    })()`);

  /** 点图标页签(检查器 / 设置的页签无文字:按 data-tab 定位,与语言无关)。 */
  const clickTab = (scope: string, tab: string): Promise<unknown> =>
    js(`(function(){ var t=document.querySelector(${JSON.stringify(`${scope} [data-tab="${tab}"]`)}); if(t) t.click(); return !!t; })()`);

  /* ---- 启动等待:React 挂载 + host 绿点(real 的 hmharness 冷启动要编译
     整套 CLI 依赖,可到 30s+;不等绿点就开跑会全部超时误报) ---- */
  await waitFor('host ready', `var t=document.querySelector('.composer textarea'); return {ok: !!t, detail: t ? 'mounted' : 'no composer'};`, 20_000);
  await waitFor('host dot on', `var d=document.querySelector('.host-dot'); return {ok: !!d && d.classList.contains('on'), detail: d ? d.className : 'no dot'};`, mode === 'real' ? 60_000 : 20_000);
  await sleep(1_200); // 会话列表/顶栏数据落地
  // 诊断(不计步):窗口失焦 / 页面转隐藏事件的时间线,由 step() 在每步结束时读取并清空(见 step() 内注释)
  await js(`(function(){ window.__uvFocusLog=[]; ['blur','focus','visibilitychange'].forEach(function(t){ window.addEventListener(t, function(){ window.__uvFocusLog.push(t+'@'+Date.now()+(document.hasFocus()?'+focus':'-focus')+':'+document.visibilityState); }, false); }); return 'installed'; })()`).catch(() => undefined);
  // 诊断行(不计步):本次起步时的主题偏好与系统配色——区分"默认"与"上次运行遗留的 localStorage 偏好"
  console.log(`UIVERIFY-PREF hmh.theme=${JSON.stringify(await js(`localStorage.getItem('hmh.theme')`))} os-prefers-light=${String(await js(`window.matchMedia('(prefers-color-scheme: light)').matches`))} data-theme=${String(await js(`document.documentElement.dataset.theme`))}`);
  // 诊断行(不计步):启动耗时 = 主进程起点 → 渲染进程导航起点 → 首次内容绘制(FCP)。AP-W6「冷启动 ≤ 5s」的实测口径:
  // 量到首帧内容为止;系统文件缓存是否已热不在此列
  {
    const t = JSON.parse((await js(`(function(){ var n=performance, f=n.getEntriesByName('first-contentful-paint')[0]; return JSON.stringify({ nav: n.timeOrigin, fcp: f ? f.startTime : -1 }); })()`)) as string) as { nav: number; fcp: number };
    const toNav = Math.round(t.nav - performance.timeOrigin);
    console.log(`UIVERIFY-STARTUP main→nav=${toNav}ms nav→fcp=${Math.round(t.fcp)}ms total=${t.fcp < 0 ? 'n/a' : `${Math.round(toNav + t.fcp)}ms`}`);
  }

  /** 统一收尾:全量明细落盘(驱动器的 stdout 每行截到 300 字符,排障要看全文)+ SUMMARY + 按失败数退出。 */
  const finish = async (): Promise<void> => {
    // 环境类的那几步不计入通过数、也不计入总数(单列 env=),不影响退出码
    const scored = results.filter((r) => r[3] === '');
    const failed = scored.filter((r) => !r[1]).length;
    const env = results.length - scored.length;
    console.log(`UIVERIFY SUMMARY pass=${scored.length - failed}/${scored.length}${env > 0 ? ` env=${env}` : ''} mode=${mode} shots=${shots}`);
    await writeFile(join(shots, 'uiverify-last.log'), `${new Date().toISOString()} UIVERIFY mode=${mode}\n${results.map(([n, ok, d, e]) => `UIVERIFY ${e !== '' ? 'ENV' : ok ? 'PASS' : 'FAIL'} | ${n} | ${d}`).join('\n')}\n`).catch(() => undefined);
    await hooks.stopHost?.();
    app.exit(failed === 0 ? 0 : 1);
  };

  /** 「原生窗口控制条 vs 工具栏」取色:连拍到读数稳定才取中间一帧;量不到的单列为环境(不算红);失焦再量一次。 */
  async function chromeStep(): Promise<void> {
    await step('窗口控制条:原生 overlay 底色与工具栏同色(主题 × 材质档;桌面级截图 ΔRGB≤8)', async () => {
      const policy = hooks.chromeColor();
      const want = (policy.tier === 'acrylic' ? '#00000000' : policy.dark ? '#29292b' : '#ebebf0').toLowerCase();
      const policyOk = policy.color.toLowerCase() === want;
      const css = (await js(`getComputedStyle(document.querySelector('.titlebar')).backgroundColor`)) as string;
      const nums = (css.match(/\d+/g) ?? []).map(Number);
      const cssOpaque = policy.tier !== 'off' || (nums.length === 3 || nums[3] === 255);
      const cssNear = (rgb: Rgb): boolean => Math.abs(rgb.r - (nums[0] ?? -1)) <= 2 && Math.abs(rgb.g - (nums[1] ?? -1)) <= 2 && Math.abs(rgb.b - (nums[2] ?? -1)) <= 2;
      const handle = win.getNativeWindowHandle();
      const ownHwnd = handle.length >= 8 ? handle.readBigUInt64LE(0).toString() : String(handle.readUInt32LE(0));
      const measure = async (): Promise<ChromeMeasure> => {
        let series: ChromeSeries;
        try {
          series = await captureChromeSeries(win, join(shots, `${mode}-chrome-strip.png`));
        } catch (err) {
          return { kind: 'fail', detail: `desktop capture failed: ${String(err).slice(0, 140)}` };
        }
        const above = series.above === null ? null : windowsAbove(series.above, ownHwnd, process.pid);
        const blockers = occludersOf(above ?? [], series.patches);
        const sight = above === null ? 'occlusion=unknown' : blockers.length > 0 ? 'occlusion=blocked' : 'occlusion=clear';
        // 控制台每行只留 300 字符:逐帧只报两个差值;不稳的那一组把全文读数列出来
        const perFrame = series.frames.map((f) => { const d = chromeDeltas(f.sample); return `${d.deltaStrip.toFixed(1)}/${d.deltaGap.toFixed(1)}`; }).join(' ');
        const head = `overlay=${policy.color} tier=${policy.tier} dark=${policy.dark} toolbar-css=${css} fresh-frame=${series.fresh} ${sight} frames=${series.frames.length} Δ=[${perFrame}]`;
        // 整张截图只有寥寥几种颜色 = 截到的不是本窗口(被压住了)。三块同色看着像通过,所以这一条排在最前面
        const blank = series.frames.length > 0 && series.frames.every((f) => !captureShowsWindow(f.sample.colors));
        if (blank) return { kind: 'occluded', detail: `${head} capture=not-our-window(colours=${series.frames.map((f) => f.sample.colors).join(',')}) windows=${JSON.stringify(blockers)}` };
        const settled = settle(series.frames.map((f) => f.sample));
        if (settled.kind === 'unstable') return { kind: 'unstable', detail: `${head} readings=[${series.frames.map((f) => fmtChromeSample(f.sample)).join(' ; ')}]` };
        if (blockers.length > 0) return { kind: 'occluded', detail: `${head} windows=${JSON.stringify(blockers)}` };
        const colors = series.frames[settled.frames - 2]?.sample.colors ?? 0;
        const sample = { ...settled.reading, ...chromeDeltas(settled.reading), colors };
        const constOk = policy.tier !== 'off' || (cssNear(sample.toolbar) && cssNear(sample.strip));
        const ok = policyOk && cssOpaque && constOk && series.fresh && sample.deltaStrip <= 8 && sample.deltaGap <= 8;
        return { kind: ok ? 'pass' : 'fail', detail: `${head} ${fmtChromeSample(sample)}` };
      };
      const focusedAtStart = win.isFocused();
      const measureWithRetry = async (): Promise<ChromeVerdict> => {
        let blurred = !focusedAtStart;
        const onBlur = (): void => { blurred = true; };
        win.on('blur', onBlur);
        try {
          const first = judgeChrome(await measure(), 1, blurred);
          if (first.kind !== 'env' || !first.retry) return first;
          win.focus();
          const back = await waitFor('window active', `return {ok: document.documentElement.dataset.windowActive === 'true', detail: 'active='+document.documentElement.dataset.windowActive};`, 5_000);
          const second = judgeChrome(await measure(), 2, blurred || !back[0] || !win.isFocused());
          return { ...second, detail: `${first.detail} ⟶ ${back[0] ? '' : '焦点没拿回来; '}${second.detail}` };
        } finally {
          win.off('blur', onBlur);
        }
      };
      const verdict = await measureWithRetry();
      const focus = `focus-at-start=${focusedAtStart ? 'on' : 'off'}`;
      if (verdict.kind === 'env') return [true, `${focus} ${verdict.detail}`, verdict.env];
      return [verdict.kind === 'pass', `${focus} ${verdict.detail}`];
    });
  }

  /** 迭代用:HMH_DESKTOP_UIVERIFY_SECTION=w2|w3|wprov1|wfb1|keysetup|pol2|pol3|narrow1|main-narrow|upd1|parity 只跑对应棒次的步骤(完整验收不带该变量,步数只增不减)。 */
  const sectionCtx = { win, js, step, waitFor, shot, typeInto, clickTab, sleep, fakeEmit: hooks.fakeEmit, fakeRequest: hooks.fakeRequest, keySetupStubs: hooks.stubKeySetup, updateReveals: hooks.updateReveals, mainLog: hooks.mainLog, rearmInstaller: hooks.rearmInstaller };
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'upd1') {
    await runUpd1Steps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'w2') {
    await runW2Steps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'w3') {
    await runW3Steps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'wprov1') {
    if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'fake') await runWProv1WizardStep(sectionCtx);
    await runWProv1Steps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'wfb1') {
    await runWFb1Steps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'keysetup') {
    if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'fake') await runKeySetupWizardStep(sectionCtx);
    await runKeySetupSteps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'pol2') {
    await runPol2Steps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'pol3') {
    await runPol3Steps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'narrow1') {
    await runNarrowSteps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'main-narrow') {
    await runMainNarrowSteps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'approval') {
    await runApprovalSteps(sectionCtx);
    await finish();
    return;
  }
  if (process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'parity') {
    await runParity(sectionCtx);
    await finish();
    return;
  }

  /* ========== 专用:真实更新全流程验收(任务 13-C;驱动器 --update-real)
     前置 env:HMH_DESKTOP_UPDATE_FORCE_TAG 非空(强制视为有更新,当前 0.2.9
     == latest 0.2.9 仍走下载)。走真实检查链(direct → atomgit → …)→ 后台
     流式下载真实 Setup(112MB,atomgit 资产)→ downloaded 横幅。只断言就绪,
     绝不点击"重启更新"(避免把开发机的 electron dist 装坏)。 */
  if (process.env.HMH_DESKTOP_UIVERIFY_UPDATE === 'real') {
    await step('更新(真实):启动 30s 自动检查 → atomgit/镜像通道命中 → 后台下载进度横幅出现', async () => {
      return waitFor('downloading or ready banner', `var b=document.querySelector('.update-banner');
        if(!b) return {ok:false, detail:'no banner yet'};
        var t=b.textContent.replace(/\\s+/g,' ');
        return {ok: true, detail: t.slice(0,90)};`, 150_000);
    });
    await shot('update-real-downloading');
    await step('更新(真实):112MB 流式下载完成 → "重启更新"横幅就绪(不点击,不安装)', async () => {
      return waitFor('ready banner', `var b=document.querySelector('.update-banner');
        var btn=b?b.querySelector('.update-restart'):null;
        var links=b?b.querySelectorAll('a').length:-1;
        return {ok: !!btn && btn.disabled===false && links===0, detail: b ? b.textContent.replace(/\\s+/g,' ').slice(0,90) : 'no banner'};`, 900_000);
    });
    await shot('update-real-ready');
    await step('更新(真实):composer/侧栏不受横幅挤压(任务区可用)', async () => {
      const r = (await js(`(function(){
        var ta=document.querySelector('.composer textarea'), sb=document.querySelector('.sidebar');
        var tr=ta?ta.getBoundingClientRect():null;
        return JSON.stringify({ta: !!tr && tr.height>30 && tr.bottom<=window.innerHeight, sb: !!sb && getComputedStyle(sb).display!=='none'});
      })()`)) as string;
      const p = JSON.parse(r) as { ta: boolean; sb: boolean };
      return [p.ta && p.sb, `composer 可用=${p.ta} 侧栏正常=${p.sb}`];
    });
    await shot('final');
    await finish();
    return;
  }

  /* ========== 专用:仓库面板真实冒烟(任务 14-B;驱动器 --forge-real)
     env:HMH_DESKTOP_UIVERIFY_FORGE=real → forge 服务不走 fixture,直连本机
     gh/ag(已登录 swsgbl / hongfu)。只读:登录卡/仓库列表/Release 列表;
     写操作(合并/新建/发布)不触发——面板侧本就有确认卡门。host 仍走 fake,
     仓库面板与 host 无耦合。 */
  if (process.env.HMH_DESKTOP_UIVERIFY_FORGE === 'real') {
    await step('仓库(真实):双平台登录卡 —— gh=swsgbl / ag=hongfu', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="repos"]'); if(t) t.click(); })()`);
      return waitFor('both logged in', `var gh=document.querySelector('[data-testid="forge-host-github"]');
        var ag=document.querySelector('[data-testid="forge-host-atomgit"]');
        var ghOk = !!gh && gh.textContent.indexOf('swsgbl')>=0;
        var agOk = !!ag && ag.textContent.indexOf('hongfu')>=0;
        return {ok: ghOk && agOk, detail: 'gh='+(gh?gh.textContent.replace(/\\s+/g,' ').slice(0,40):'none')+' | ag='+(ag?ag.textContent.replace(/\\s+/g,' ').slice(0,40):'none')};`, 30_000);
    });
    await shot('forge-real-hosts');
    await step('仓库(真实):GitHub 我的仓库列表 ≥1 行', async () => {
      return waitFor('github repos', `var rows=document.querySelectorAll('[data-testid="forge-repo-row"]').length;
        return {ok: rows>=1, detail: 'rows='+rows};`, 45_000);
    });
    await step('仓库(真实):切 AtomGit → 列出 hongfu 仓库(含 hmh-desktop)', async () => {
      await js(`(function(){ var c=[].slice.call(document.querySelectorAll('.forge-host-chips .forge-chip')).find(function(x){return x.textContent==='AtomGit';}); if(c) c.click(); })()`);
      return waitFor('atomgit repos', `var rows=[].slice.call(document.querySelectorAll('[data-testid="forge-repo-row"]'));
        var hit = rows.some(function(x){return x.textContent.indexOf('hmh-desktop')>=0;});
        return {ok: rows.length>=1 && hit, detail: 'rows='+rows.length+(hit?' 含hmh-desktop':' 无hmh-desktop')};`, 45_000);
    });
    await shot('forge-real-atomgit-repos');
    await step('仓库(真实):进入 hongfu/hmh-desktop → Release 列表含 v0.2.10', async () => {
      await js(`(function(){ var r=[].slice.call(document.querySelectorAll('[data-testid="forge-repo-row"]')).find(function(x){return x.textContent.indexOf('hmh-desktop')>=0;}); var m=r?r.querySelector('.forge-main'):null; if(m) m.click(); })()`);
      return waitFor('releases with v0.2.10', `var rows=[].slice.call(document.querySelectorAll('[data-testid="forge-release-row"]'));
        var hit = rows.some(function(x){return x.textContent.indexOf('v0.2.10')>=0;});
        return {ok: rows.length>=1 && hit, detail: 'releases='+rows.length+(hit?' 含v0.2.10':' 无v0.2.10;首行='+(rows[0]?rows[0].textContent.replace(/\\s+/g,' ').slice(0,50):'none'))};`, 45_000);
    });
    await shot('forge-real-releases');
    await finish();
    return;
  }

  /* ========== 起点归一:多数步骤以"侧栏在"为前提。被中断的验收运行、取证流程(结构导出 / 图库)
     都可能把本地偏好留成"收起";不归一的话「布局」「会话列表」「窄窗抽屉」等步会连带失败。 ========== */
  await step('起点归一:侧栏偏好为展开(被中断的运行或取证流程可能留下"收起")', async () => {
    const r = await normalizeSidebar(sectionCtx);
    if (!r[0] || r[1] === '已展开') return r;
    await sleep(400);
    return r;
  });

  /* ========== 通用:布局几何(用户报障的直接断言) ========== */
  await step('布局:标题栏+三栏+composer 在视口内(输入框可见)', async () => {
    const r = (await js(`(function(){
      var q = document.querySelector.bind(document);
      var tb = q('.titlebar'), shell = q('.app-shell'), sb = q('.sidebar'), ws = q('.workspace'), ta = q('.composer textarea');
      var missing = [!tb && 'titlebar', !shell && 'shell', !sb && 'sidebar', !ws && 'workspace', !ta && 'textarea'].filter(Boolean).join(',');
      if (missing !== '') return JSON.stringify({ok:false, detail:'missing:'+missing});
      var r = ta.getBoundingClientRect(), vh = window.innerHeight, vw = window.innerWidth;
      var hint = q('.stream-empty'); var hr = hint ? hint.getBoundingClientRect() : null;
      return JSON.stringify({ ok: r.height > 30 && r.bottom <= vh && r.width > 100 && hr !== null && hr.top >= 0 && hr.bottom <= vh,
        detail: 'textarea y='+Math.round(r.y)+' h='+Math.round(r.height)+' bottom='+Math.round(r.bottom)+' vh='+vh+(hr ? ' hint y='+Math.round(hr.y) : ' no-hint') });
    })()`)) as string;
    const p = JSON.parse(r) as { ok: boolean; detail: string };
    return [p.ok === true, p.detail];
  });

  if (mode === 'fake') {
    /* ========== fake(向导构造,HMH_DESKTOP_UIVERIFY_WIZARD=fake):
       伪造未配置态 → 向导出现 → 检测(未装)→ 选择 → 内置 → 连上 ========== */
    if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'fake') {
      await step('向导:首启弹出欢迎页(开始配置/演示入口)', async () => {
        const w = await waitFor('wizard overlay', `var o=document.querySelector('.wizard-overlay');
          var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始配置';});
          return {ok: !!o && !!b, detail: o ? 'overlay+开始配置' : 'no overlay'};`, 12_000);
        await shot('wizard-welcome');
        return w;
      });
      /* ========== fake(向导构造,WPROV1):全新环境里在向导保存第一个 Provider → 自动选用 → 顶栏可点。
         必须在这里跑:向导的检测 / 安装只有在本变体下才是模拟的(不带 --wizard 时走真实检测与真实安装)。
         步骤结束时把 fake host 恢复成默认的两个 Provider 并重载页面,向导重新弹回欢迎页,后面的向导步照旧。 ========== */
      await runWProv1WizardStep(sectionCtx);
      /* ========== fake(向导构造,KEYSETUP):配置页上的「选服务商 → 粘贴密钥 → 保存」(步骤体在 uiverify-keysetup.ts) ========== */
      await runKeySetupWizardStep(sectionCtx);
      await step('向导:开始配置→检测(伪造未装)→未装即自动安装页(说明横幅+切换链接)', async () => {
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始配置';}); if(b) b.click(); })()`);
        const w = await waitFor('auto install page', `var p=document.querySelector('.wizard-card.wizard-page-install');
          if(!p) return {ok:false, detail:'not on install'};
          var t=p.textContent;
          var note=t.indexOf('未检测到 hmh CLI,已自动开始安装')>=0;
          var l1=t.indexOf('改用内置精简内核')>=0, l2=t.indexOf('演示模式')>=0;
          var bar=!!p.querySelector('.wizard-progress');
          var sel=document.querySelector('.wizard-card.wizard-page-select');
          return {ok: note&&l1&&l2&&bar&&!sel, detail: 'note='+note+' 内置链接='+l1+' 演示链接='+l2+' bar='+bar+' selectLeak='+!!sel};`, 12_000);
        await shot('wizard-auto-install');
        return w;
      });
      await step('向导:横幅"改用内置精简内核"→配置跳过→完成页→开始使用→关闭且已连接', async () => {
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-page-install .wizard-alt-link')).find(function(x){return x.textContent.indexOf('改用内置精简内核')>=0;}); if(b) b.click(); })()`);
        // 配置页:fake providers 已有密钥 → 自动跳过;兜底点"跳过"
        await waitFor('config or done', `var d=document.querySelector('.wizard-card.wizard-page-done');
          if(d) return {ok:true, detail:'done'};
          var c=document.querySelector('.wizard-card.wizard-page-config');
          if(c){ var s=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.indexOf('跳过')>=0;}); if(s) s.click(); }
          return {ok:false, detail:'waiting'};`, 15_000);
        const w = await waitFor('done page', `var d=document.querySelector('.wizard-card.wizard-page-done');
          var t=d?d.textContent:'';
          return {ok: !!d && t.indexOf('就绪')>=0 && t.indexOf('共享')>=0, detail: t.replace(/\\s+/g,' ').slice(0,60)};`, 8_000);
        await shot('wizard-done');
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始使用';}); if(b) b.click(); })()`);
        const closed = await waitFor('wizard closed + connected', `return {ok: !document.querySelector('.wizard-overlay') && !!document.querySelector('.host-dot.on'),
          detail: 'overlay='+(document.querySelector('.wizard-overlay')?'open':'closed')+' dot='+(document.querySelector('.host-dot.on')?'on':'off')};`, 10_000);
        return [w[0] && closed[0], `done: ${w[1]}; ${closed[1]}`];
      });
    }

    /* ========== fake:首跑引导层 ========== */
    await step('引导层:演示模式提示出现并可关闭', async () => {
      const w = await waitFor('guide', `var g=document.querySelector('.runtime-guide'); return {ok: !!g, detail: g ? 'shown' : 'not shown'};`, 8_000);
      if (!w[0]) return w;
      await js(`(function(){
        var btns = [].slice.call(document.querySelectorAll('.runtime-guide button'));
        var b = btns.find(function(x){ return x.textContent.indexOf('演示') >= 0; });
        if (b) b.click();
      })()`);
      return waitFor('guide gone', `return {ok: !document.querySelector('.runtime-guide'), detail: document.querySelector('.runtime-guide') ? 'still' : 'dismissed'};`, 5_000);
    });

    /* ========== fake:新建会话(Ctrl+N) ========== */
    await step('Ctrl+N 新建会话,输入框可用', async () => {
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'n', ctrlKey:true, bubbles:true}))`);
      return waitFor('textarea enabled', `var t=document.querySelector('.composer textarea');
        return {ok: !!t && t.disabled === false && (t.placeholder||'').indexOf('描述你的目标') >= 0, detail: t ? ('disabled='+t.disabled+' ph='+(t.placeholder||'').slice(0,20)) : 'no ta'};`, 5_000);
    });

    /* ========== fake:发送任务 → 用户轮出现(且仅一条,双消息回归) ========== */
    await step('输入并发送任务,用户消息上屏且不重复', async () => {
      await typeInto('.composer textarea', '验收任务:写入一个文件');
      await sleep(200);
      await js(`(function(){
        var btns = [].slice.call(document.querySelectorAll('.composer button'));
        var b = btns.find(function(x){ return x.textContent.trim() === '发送' || (x.getAttribute('aria-label')||'') === '发送'; });
        if (b) b.click();
      })()`);
      return waitFor('exactly one user turn', `var ts=[].slice.call(document.querySelectorAll('.turn.user')).filter(function(x){ return x.textContent.indexOf('验收任务') >= 0; });
        return {ok: ts.length === 1, detail: 'count='+ts.length+' text='+(ts[0]?ts[0].textContent.slice(0,30):'none')};`, 8_000);
    });

    /* ========== fake:工具卡(read_file 完成) ========== */
    await step('工具折叠卡:read_file 执行并完成', async () => {
      const w = await waitFor('tool card', `var c=[].slice.call(document.querySelectorAll('.tool-card'));
        var done = c.filter(function(x){ return x.textContent.indexOf('read_file') >= 0 && x.textContent.indexOf('# demo') >= 0; });
        return {ok: done.length >= 1, detail: 'cards='+c.length+' done='+done.length};`, 8_000);
      return w;
    });

    /* ========== fake:审批纵切片(用户报障核心之一) ========== */
    await step('审批:approval 卡出现(等待人工批准)', async () => {
      await shot('approval-pending');
      return waitFor('approval card', `var a=document.querySelector('.approval-card');
        return {ok: !!a && a.textContent.indexOf('需要批准') >= 0, detail: a ? a.textContent.replace(/\\s+/g,' ').slice(0, 60) : 'no approval card'};`, 8_000);
    });
    await step('审批:点批准 → 任务继续到交付物+汇总', async () => {
      await js(`(function(){
        var b=[].slice.call(document.querySelectorAll('.approval-card button')).find(function(x){ return x.textContent.trim()==='批准'; });
        if (b) b.click();
      })()`);
      const w = await waitFor('artifact+sum', `var art=document.querySelector('.artifact-card');
        var sum=document.querySelector('.turn-sum');
        var ast=[].slice.call(document.querySelectorAll('.turn')).filter(function(x){ return x.className.indexOf('user')<0 && x.textContent.indexOf('echo:')>=0; });
        return {ok: !!art && !!sum && ast.length>=1, detail: 'artifact='+(art?art.textContent.slice(0,30):'none')+' sum='+(sum?sum.textContent:'none')+' answered='+ast.length};`, 12_000);
      await shot('run-completed');
      return w;
    });

    /* ========== fake:历史会话内容(用户报障"看不到内容") ========== */
    await step('点击历史会话 → transcript 内容可见', async () => {
      await js(`(function(){ var it=document.querySelector('.session-item'); if (it) it.click(); })()`);
      return waitFor('history turns', `var ts=[].slice.call(document.querySelectorAll('.turn'));
        return {ok: ts.length >= 2, detail: 'turns='+ts.length+' first='+(ts[0]?ts[0].textContent.replace(/\\s+/g,' ').slice(0,40):'none')};`, 8_000);
    });

    /* ========== fake:五页签 ========== */
    await step('Dock:Overview 数据行', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="overview"]'); if(t) t.click(); })()`);
      return waitFor('overview rows', `var rows=[].slice.call(document.querySelectorAll('.dock-row'));
        var ver = rows.find(function(r){ return r.textContent.indexOf('运行时版本')>=0; });
        return {ok: rows.length >= 5 && !!ver, detail: 'rows='+rows.length+(ver?' ver='+ver.textContent.replace(/\\s+/g,' ').slice(0,40):'')};`, 6_000);
    });
    await step('Dock:Files 从当前工作区的根目录开始列(POL2:不再先列文件系统根)+ 文件预览', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="files"]'); if(t) t.click(); })()`);
      // 空路径列的是文件系统根(盘符 / /),得自己一层层点进工作区 —— 现在一进来就是当前工作区的根目录:面包屑是它的路径,文件直接列着
      const w = await waitFor('files listed at the workspace root', `
        var crumbs=(document.querySelector('.fs-path')||{}).textContent||'', rows=[].slice.call(document.querySelectorAll('.fs-row')).map(function(x){ return x.textContent; });
        return {ok: crumbs===${JSON.stringify('C:\\demo')} && rows.indexOf('README.md')>=0 && rows.indexOf('demo-workspace')<0, detail: 'crumbs='+crumbs+' rows='+rows.join('|')};`, 6_000);
      if (!w[0]) return w;
      await js(`(function(){ var f=[].slice.call(document.querySelectorAll('.fs-row')).find(function(x){return x.textContent.indexOf('README')>=0;}); if(f) f.click(); })()`);
      return waitFor('file preview', `var p=document.querySelector('.fs-preview');
        return {ok: !!p && p.textContent.indexOf('demo workspace') >= 0, detail: p ? p.textContent.replace(/\\s+/g,' ').slice(0,40) : 'no preview'};`, 6_000);
    });
    await step('Dock:Diff 变更行', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="diff"]'); if(t) t.click(); })()`);
      return waitFor('diff rows', `var rows=document.querySelectorAll('.diff-row').length;
        return {ok: rows >= 1, detail: 'diff rows='+rows};`, 6_000);
    });
    await step('Dock:Evidence 认知数据', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="evidence"]'); if(t) t.click(); })()`);
      return waitFor('evidence rows', `var rows=[].slice.call(document.querySelectorAll('.dock-row'));
        var mem = rows.find(function(r){ return r.textContent.indexOf('记忆层')>=0 || r.textContent.indexOf('Memory layers')>=0; });
        return {ok: !!mem && mem.textContent.indexOf('3') >= 0, detail: mem ? mem.textContent.replace(/\\s+/g,' ') : 'no memory row'};`, 6_000);
    });
    await step('Dock:Logs 面板(空态提示)', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="logs"]'); if(t) t.click(); })()`);
      const w = await waitFor('logs pane', `var l=document.querySelector('.logs-list');
        return {ok: !!l, detail: l ? ('rows='+l.querySelectorAll('.log-row').length) : 'no logs list'};`, 5_000);
      return w;
    });

    /* ========== fake:Dock:远程页签(手机远程控制面板+开机自启行) ========== */
    await step('Dock:远程页签(手机远程控制面板)', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="remote"]'); if(t) t.click(); })()`);
      return waitFor('remote pane', `var p=document.querySelector('.dock-body');
        var t = p ? p.textContent : '';
        var okT = t.indexOf('手机远程控制')>=0 || t.indexOf('Phone remote')>=0;
        var okA = t.indexOf('开机自启')>=0 || t.indexOf('Autostart')>=0;
        return {ok: !!p && okT && okA, detail: t.replace(/\\s+/g,' ').slice(0,60)};`, 6_000);
    });

    /* ========== fake:Dock:仓库页签(任务 14-B:gh/ag 登录+仓库/PR/Release;
       fixture = github 已登录(swsgbl) + atomgit 未装 → 一个 fixture 覆盖
       「登录卡」与「无 CLI 指引态」两个验收场景;写操作只到确认卡,不真发) ========== */
    await step('仓库:双平台状态卡(GitHub 已登录 swsgbl;AtomGit 未装 → 一行安装指引,无自动安装)', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="repos"]'); if(t) t.click(); })()`);
      return waitFor('forge host cards', `var pane=document.querySelector('[data-testid="forge-pane"]');
        if(!pane) return {ok:false, detail:'no pane'};
        var gh=document.querySelector('[data-testid="forge-host-github"]');
        var ag=document.querySelector('[data-testid="forge-host-atomgit"]');
        var ghOk = !!gh && gh.textContent.indexOf('swsgbl')>=0 && (gh.textContent.indexOf('已登录')>=0 || gh.textContent.indexOf('Signed in')>=0);
        // 未装 CLI:指引文案含 CLI 名 + 无登录按钮(不自动装,只指路)
        var agHint = !!ag && (ag.textContent.indexOf('未检测到')>=0 || ag.textContent.indexOf('CLI not detected')>=0);
        var agNoInstallBtn = !!ag && ag.querySelectorAll('button').length===0;
        return {ok: ghOk && agHint && agNoInstallBtn, detail: 'gh='+(gh?gh.textContent.replace(/\\s+/g,' ').slice(0,44):'none')+' | ag='+(ag?ag.textContent.replace(/\\s+/g,' ').slice(0,44):'none')};`, 6_000);
    });
    await step('仓库:我的仓库列表 + 行内三动作(克隆/浏览器/让 hmh 处理),点击进仓库详情', async () => {
      const w = await waitFor('repo rows', `var rows=document.querySelectorAll('[data-testid="forge-repo-row"]').length;
        return {ok: rows>=1, detail: 'rows='+rows};`, 6_000);
      if (!w[0]) return w;
      const acts = (await js(`(function(){ var r=document.querySelector('[data-testid="forge-repo-row"]');
        return JSON.stringify(r?[].slice.call(r.querySelectorAll('.forge-actions button')).map(function(b){return b.textContent;}):[]); })()`)) as string;
      const hasClone = acts.indexOf('克隆')>=0 || acts.indexOf('Clone')>=0;
      const hasAsk = acts.indexOf('hmh')>=0;
      await js(`(function(){ var r=document.querySelector('[data-testid="forge-repo-row"] .forge-main'); if(r) r.click(); })()`);
      const w2 = await waitFor('repo detail', `var pane=document.querySelector('[data-testid="forge-pane"]');
        var t = pane ? pane.textContent : '';
        return {ok: !!pane && t.indexOf('PR')>=0 && t.indexOf('Release')>=0, detail: t.replace(/\\s+/g,' ').slice(0,60)};`, 6_000);
      return [w2[0] && hasClone && hasAsk, `${w2[1]}; 动作=${acts.slice(0, 60)}`];
    });
    await step('仓库:PR 列表点合并 → 确认卡出现(合并方式默认 squash)→ 取消不真发', async () => {
      const w = await waitFor('pr rows', `var rows=document.querySelectorAll('[data-testid="forge-pr-row"]').length;
        return {ok: rows>=1, detail: 'pr rows='+rows};`, 6_000);
      if (!w[0]) return w;
      await js(`(function(){ var r=document.querySelector('[data-testid="forge-pr-row"]');
        var b=[].slice.call(r.querySelectorAll('button')).find(function(x){return x.textContent.indexOf('合并')>=0||x.textContent.indexOf('Merge')>=0;});
        if(b) b.click(); })()`);
      const w2 = await waitFor('merge confirm card', `var c=document.querySelector('[data-testid="forge-merge-confirm"]');
        var radio = c ? c.querySelector('input[type=radio]:checked') : null;
        return {ok: !!c && !!radio, detail: c ? '确认卡+方式单选('+radio.value+')' : 'no card'};`, 5_000);
      if (!w2[0]) return w2;
      await js(`(function(){ var c=document.querySelector('[data-testid="forge-merge-confirm"]');
        var b=[].slice.call(c.querySelectorAll('button')).find(function(x){return x.textContent.indexOf('取消')>=0||x.textContent.indexOf('Cancel')>=0;});
        if(b) b.click(); })()`);
      return waitFor('confirm dismissed', `return {ok: !document.querySelector('[data-testid="forge-merge-confirm"]'), detail:'closed'};`, 5_000);
    });
    await step('仓库:Release 区展示版本列表(fixture 含 v0.2.10)+ 新建表单弹层(tag 必填门)', async () => {
      const w = await waitFor('release rows', `var rows=[].slice.call(document.querySelectorAll('[data-testid="forge-release-row"]'));
        var has = rows.some(function(x){return x.textContent.indexOf('v0.2.10')>=0;});
        return {ok: rows.length>=1 && has, detail: 'rows='+rows.length+(has?' 含v0.2.10':' 无v0.2.10')};`, 6_000);
      if (!w[0]) return w;
      await js(`(function(){ var pane=document.querySelector('[data-testid="forge-pane"]');
        var b=[].slice.call(pane.querySelectorAll('button')).find(function(x){return x.textContent.indexOf('发布新版本')>=0||x.textContent.indexOf('New release')>=0;});
        if(b) b.click(); })()`);
      const w2 = await waitFor('release form', `var f=document.querySelector('[data-testid="forge-form"]');
        var submit = f ? [].slice.call(f.querySelectorAll('button')).pop() : null;
        return {ok: !!f && !!submit && submit.disabled===true, detail: f ? '表单出现,空 tag 时提交禁用' : 'no form'};`, 5_000);
      if (!w2[0]) return w2;
      await js(`(function(){ var f=document.querySelector('[data-testid="forge-form"]'); var x=f?f.querySelector('.forge-form-head button'):null; if(x) x.click(); })()`);
      return waitFor('form closed', `return {ok: !document.querySelector('[data-testid="forge-form"]'), detail:'closed'};`, 5_000);
    });

    /* ========== fake:搜索过滤 ========== */
    await step('会话搜索:过滤生效', async () => {
      const before = (await js(`document.querySelectorAll('.session-item').length`)) as number;
      await typeInto('.session-search', 'zzz-不存在的会话');
      const w = await waitFor('filtered empty', `var n=document.querySelectorAll('.session-item').length;
        return {ok: n === 0, detail: 'after='+n};`, 5_000);
      await typeInto('.session-search', '');
      await sleep(400);
      const after = (await js(`document.querySelectorAll('.session-item').length`)) as number;
      return [w[0] && after === before, `${w[1]}; 恢复后 ${after}===${before}`];
    });

    /* ========== fake:Ctrl+K 命令面板(Spotlight 式:搜索框 + 分组结果;蓝本 §5.13) ========== */
    await step('Ctrl+K 命令面板:打开并执行命令', async () => {
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'k', ctrlKey:true, bubbles:true}))`);
      const w = await waitFor('cmdk open', `var c=document.querySelector('[data-testid="cmdk-overlay"] .cmdk');
        var input=c?c.querySelector('.cmdk-search input'):null;
        var focused = !!input && document.activeElement === input;
        return {ok: !!c && !!input && focused, detail: c ? (input ? (focused ? 'open+search focused' : 'open+search unfocused') : 'open,no-search') : 'not open'};`, 5_000);
      if (!w[0]) return w;
      await js(`(function(){ var it=document.querySelector('[data-testid="cmdk-item"][data-command="tab:files"]'); if(it) it.click(); })()`);
      return waitFor('tab switched', `var t=document.querySelector('.dock-tab[data-tab="files"]');
        return {ok: !!t && t.getAttribute('aria-selected')==='true' && !document.querySelector('[data-testid="cmdk-overlay"]'), detail: 'files-selected='+(t?t.getAttribute('aria-selected'):'none')};`, 5_000);
    });

    /* ========== fake:设置面板(窗内浮层 + 图标页签;Ctrl+Shift+P 与 Ctrl+, 同效) ========== */
    await step('设置(Ctrl+Shift+P):面板打开,「模型服务」页签下已有服务商时「添加模型服务」收成一个按钮,点开是 Provider 表单(四张免费卡片、「其他服务商」默认收起(里面 7 个 chips)、密码框),Esc 关闭', async () => {
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'p', ctrlKey:true, shiftKey:true, bubbles:true}))`);
      const w = await waitFor('settings open', `var s=document.querySelector('[data-testid="settings-panel"]');
        return {ok: !!s && s.querySelectorAll('[role="tab"]').length >= 5, detail: s ? ('open tabs='+s.querySelectorAll('[role="tab"]').length) : 'not open'};`, 5_000);
      if (!w[0]) return w;
      await clickTab('[data-testid="settings-panel"]', 'providers');
      // KEY1:已有服务商时表单默认折叠成一个按钮
      const folded = await waitFor('add button', `var s=document.querySelector('[data-testid="settings-panel"]'); var b=s?s.querySelector('[data-testid="provider-add"]'):null;
        return {ok: !!b && b.textContent.trim() === '添加模型服务' && !s.querySelector('[data-testid="provider-setup"]'), detail: b ? ('button='+b.textContent.trim()) : 'no add button'};`, 5_000);
      if (!folded[0]) return folded;
      await js(`(function(){ var b=document.querySelector('[data-testid="provider-add"]'); if(b) b.click(); })()`);
      const form = await waitFor('provider form', `var s=document.querySelector('[data-testid="settings-panel"]'); var f=s?s.querySelector('[data-testid="provider-setup"]'):null;
        if(!f) return {ok:false, detail:'no form'};
        // KEY5:四张免费卡片 + 「其他服务商」里 7 个 chips(默认收起);密码框
        var cards=f.querySelectorAll('[data-testid="provider-free"] [role="radio"]').length, chips=f.querySelectorAll('[data-testid="provider-chips"] [role="radio"]').length, key=f.querySelector('[data-testid="provider-api-key"]'), oth=f.querySelector('[data-testid="provider-other"]');
        return {ok: cards === 4 && chips === 7 && !!oth && oth.open === false && !!key && key.type === 'password' && !s.querySelector('[data-testid="provider-add"]'), detail: 'cards='+cards+' chips='+chips+' otherOpen='+(oth?String(oth.open):'none')+' keyType='+(key?key.type:'none')};`, 5_000);
      if (!form[0]) return form;
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      return waitFor('settings closed', `return {ok: !document.querySelector('[data-testid="settings-panel"]'), detail: 'closed'};`, 5_000);
    });

    /* ========== fake:i18n 语言切换(设置 › 通用 › 语言分段) ========== */
    await step('语言切换:中文 → English → 恢复中文', async () => {
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'p', ctrlKey:true, shiftKey:true, bubbles:true}))`);
      const w = await waitFor('settings open', `var s=document.querySelector('[data-testid="settings-panel"]');
        return {ok: !!s, detail: s ? 'open' : 'not open'};`, 5_000);
      if (!w[0]) return w;
      await clickTab('[data-testid="settings-panel"]', 'general');
      const pick = (label: string): Promise<unknown> => js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="set-language"] button')).find(function(x){return x.textContent.trim()===${JSON.stringify(label)};}); if(b) b.click(); return !!b; })()`);
      const enPick = await pick('English');
      const en = await waitFor('english shown', `var b=document.querySelector('.titlebar .new-session-group .new-session');
        return {ok: !!b && b.textContent === 'New session', detail: 'btn='+(b?b.textContent:'none')};`, 5_000);
      await shot('english');
      const zhPick = await pick('中文');
      const zh = await waitFor('chinese back', `var b=document.querySelector('.titlebar .new-session-group .new-session');
        return {ok: !!b && b.textContent === '新建会话', detail: 'btn='+(b?b.textContent:'none')};`, 5_000);
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      return [enPick !== false && zhPick !== false && en[0] && zh[0], `en: ${en[1]}; zh: ${zh[1]}`];
    });

    /* ========== fake:工作区管理(左栏栏位 + 菜单 + 新建会话选工作区) ========== */
    await step('工作区:左栏工作区栏可见(当前工作区名)', async () => {
      return waitFor('workspace bar', `var b=document.querySelector('.workspace-bar');
        var n = b ? (b.querySelector('.ws-bar-name')||{}).textContent : '';
        return {ok: !!b && !!n && n.length > 0 && n.indexOf('加载') < 0, detail: 'bar='+(b?'yes':'no')+' name='+n};`, 8_000);
    });
    await step('工作区:菜单弹出,列表+当前高亮+添加入口;在指定工作区新建会话', async () => {
      await js(`(function(){ var b=document.querySelector('.workspace-bar'); if(b) b.click(); })()`);
      // 自绘菜单(ui/Menu):条目 = .menu-item;当前工作区 = 带勾(.menu-check 内有图标)
      const w = await waitFor('ws menu', `var m=document.querySelector('[data-testid="ws-menu"]');
        if(!m) return {ok:false, detail:'no menu'};
        var items = m.querySelectorAll('.menu-item').length;
        var cur = m.querySelectorAll('.menu-check svg').length;
        var add = m.textContent.indexOf('添加工作区')>=0 || m.textContent.indexOf('Add workspace')>=0;
        return {ok: items >= 2 && cur === 1 && add, detail: 'items='+items+' current='+cur+' add='+add};`, 6_000);
      if (!w[0]) return w;
      await shot('ws-menu');
      // 点第一个工作区项 = 在该工作区新建会话(菜单关闭、composer 可用)
      await js(`(function(){ var it=document.querySelector('[data-testid="ws-menu"] .menu-item'); if(it) it.click(); })()`);
      const closed = await waitFor('menu closed + session active', `var ta=document.querySelector('.composer textarea');
        return {ok: !document.querySelector('[data-testid="ws-menu"]') && !!ta && ta.disabled === false, detail: 'menu='+(document.querySelector('[data-testid="ws-menu"]')?'open':'closed')+' ta='+(ta?ta.disabled:'none')};`, 6_000);
      return [closed[0], `${w[1]}; ${closed[1]}`];
    });

    /* ========== fake:会话按工作区分组 + 展开/收起 ========== */
    await step('会话分组:组头出现(工作区名+数量)', async () => {
      return waitFor('group head', `var h=document.querySelector('.ws-group-head');
        var n = h ? (h.querySelector('.ws-group-name')||{}).textContent : '';
        var c = h ? (h.querySelector('.ws-group-count')||{}).textContent : '';
        return {ok: !!h && n.length > 0 && c.length > 0, detail: 'name='+n+' count='+c};`, 8_000);
    });
    await step('会话分组:点击组头收起,再点展开恢复', async () => {
      const before = (await js(`document.querySelectorAll('.session-item').length`)) as number;
      if (before === 0) return [false, 'no sessions to group'];
      await js(`(function(){ var h=document.querySelector('.ws-group-head'); if(h) h.click(); })()`);
      const collapsed = await waitFor('collapsed', `var g=document.querySelector('.ws-group');
        var hidden = document.querySelectorAll('.session-item').length < ${before};
        return {ok: hidden, detail: 'items='+document.querySelectorAll('.session-item').length+' before=${before}'};`, 5_000);
      await shot('ws-group-collapsed');
      await js(`(function(){ var h=document.querySelector('.ws-group-head'); if(h) h.click(); })()`);
      const expanded = await waitFor('expanded back', `var n=document.querySelectorAll('.session-item').length;
        return {ok: n >= ${before}, detail: 'items='+n};`, 5_000);
      return [collapsed[0] && expanded[0], `collapse: ${collapsed[1]}; expand: ${expanded[1]}`];
    });

    /* ========== fake:快捷键帮助面板(Ctrl+/) ========== */
    await step('快捷键帮助:Ctrl+/ 打开,Esc 关闭', async () => {
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'/', ctrlKey:true, bubbles:true}))`);
      const w = await waitFor('shortcuts open', `var s=document.querySelector('[data-testid="shortcuts-panel"]');
        var rows = s ? s.querySelectorAll('.shortcut-row').length : 0;
        return {ok: rows >= 5, detail: 'rows='+rows};`, 5_000);
      if (!w[0]) return w;
      await shot('shortcuts');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      return waitFor('shortcuts closed', `return {ok: !document.querySelector('[data-testid="shortcuts-overlay"]'), detail: 'closed'};`, 5_000);
    });

    /* ========== fake:侧栏收缩 + 状态过滤 ========== */
    await step('侧栏收缩:⇤ 收起左栏,⇥ 展开恢复', async () => {
      // HIG P3 组2:⇤/⇥ Emoji 已换 SVG icon,按钮以 aria-label(含"侧栏")定位
      const w = await waitFor('toggle btn', `var b=[].slice.call(document.querySelectorAll('.titlebar button')).find(function(x){return (x.getAttribute('aria-label')||'').indexOf('侧栏')>=0;});
        return {ok: !!b, detail: 'btn='+(b?b.getAttribute('aria-label'):'none')};`, 5_000);
      if (!w[0]) return w;
      await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.titlebar button')).find(function(x){return (x.getAttribute('aria-label')||'').indexOf('侧栏')>=0;}); if(b) b.click(); })()`);
      const hidden = await waitFor('sidebar hidden', `var sb=document.querySelector('.sidebar'), ws=document.querySelector('.workspace'), dk=document.querySelector('.dock');
        var gone = !sb || getComputedStyle(sb).display === 'none';
        // 收起后中栏必须占满、检查器仍在其右侧:侧栏脱格而列模板仍按三列排时,中栏会掉进宽 0 的第一格(界面塌陷)
        var wr = ws ? ws.getBoundingClientRect() : null, dr = dk ? dk.getBoundingClientRect() : null;
        var layoutOk = !!wr && wr.width > window.innerWidth * 0.5 && wr.left <= 1 && (!dr || (dr.left >= wr.right - 1 && dr.right <= window.innerWidth + 1));
        return {ok: gone && layoutOk, detail: 'display='+(sb?getComputedStyle(sb).display:'none')+' wsLeft='+(wr?Math.round(wr.left):'none')+' wsW='+(wr?Math.round(wr.width):'none')+' dockLeft='+(dr?Math.round(dr.left):'none')};`, 5_000);
      await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.titlebar button')).find(function(x){return (x.getAttribute('aria-label')||'').indexOf('侧栏')>=0;}); if(b) b.click(); })()`);
      const shown = await waitFor('sidebar back', `var sb=document.querySelector('.sidebar');
        return {ok: !!sb && getComputedStyle(sb).display !== 'none', detail: 'display='+(sb?getComputedStyle(sb).display:'none')};`, 5_000);
      return [hidden[0] && shown[0], `hide: ${hidden[1]}; show: ${shown[1]}`];
    });
    /* ========== fake:状态过滤(弹出按钮 + 自绘菜单;蓝本 §5.3 替换原生 select) ==========
       按序号选(0 全部 / 1 运行中 …),不依赖语言;选中后按钮的 accessible name 带当前档位。 */
    await step('状态过滤:弹出按钮菜单切到"运行中"不崩溃并恢复(无原生 select)', async () => {
      const btn = await waitFor('filter button', `var b=document.querySelector('[data-testid="status-filter"]');
        return {ok: !!b && b.tagName === 'BUTTON', detail: b ? b.tagName : 'none'};`, 5_000);
      if (!btn[0]) return btn;
      const before = (await js(`document.querySelectorAll('.session-item').length`)) as number;
      const pick = async (idx: number): Promise<[boolean, string]> => {
        await js(`(function(){ var b=document.querySelector('[data-testid="status-filter"]'); if(b) b.click(); })()`);
        const menu = await waitFor('filter menu', `var m=document.querySelector('[data-testid="status-filter-menu"]'); return {ok: !!m && m.querySelectorAll('.menu-item').length >= 4, detail: 'menu='+(m?'open':'none')};`, 3_000);
        if (!menu[0]) return menu;
        const clicked = (await js(`(function(){ var m=document.querySelector('[data-testid="status-filter-menu"]'); var it=m?m.querySelectorAll('.menu-item')[${idx}]:null; if(it){ window.__uvFilter=it.textContent.trim(); it.click(); } return !!it; })()`)) as boolean;
        if (!clicked) return [false, `item ${idx} missing`];
        return waitFor(`filter #${idx} applied`, `var b=document.querySelector('[data-testid="status-filter"]'); var a=(b?b.getAttribute('aria-label'):'')||'';
          return {ok: a.indexOf(window.__uvFilter) >= 0 && !document.querySelector('[data-testid="status-filter-menu"]'), detail: 'name='+a};`, 3_000);
      };
      const running = await pick(1);
      const r1 = (await js(`document.querySelectorAll('.session-item').length`)) as number;
      const all = await pick(0);
      const r2 = (await js(`document.querySelectorAll('.session-item').length`)) as number;
      return [running[0] && all[0] && r2 >= r1 && r2 >= 1, `running=${r1} all=${r2} (before=${before}); 运行中: ${running[1]}; 全部: ${all[1]}`];
    });

    /* ========== fake:模型选择器(工具栏弹出按钮 → 自绘菜单;切换 chat 路由) ========== */
    await step('模型选择器:顶栏菜单列出 providers 并可切换', async () => {
      const w = await waitFor('model button', `var b=document.querySelector('[data-testid="model-picker"]');
        return {ok: !!b && b.disabled === false, detail: b ? b.textContent : 'none'};`, 6_000);
      if (!w[0]) return w;
      await js(`(function(){ var b=document.querySelector('[data-testid="model-picker"]'); if(b) b.click(); })()`);
      const m = await waitFor('model menu', `var m=document.querySelector('[data-testid="model-menu"]');
        var items = m ? m.querySelectorAll('.menu-item').length : 0;
        var cur = m ? m.querySelectorAll('.menu-check svg').length : 0;
        return {ok: items >= 2 && cur === 1, detail: 'items='+items+' current='+cur};`, 5_000);
      if (!m[0]) return m;
      await shot('model-menu');
      // 切到第二个 provider(fake: demo-vision/fake-m-vision)
      await js(`(function(){ var its=[].slice.call(document.querySelectorAll('[data-testid="model-menu"] .menu-item')); var it=its[its.length-1]; if(it) it.click(); })()`);
      return waitFor('model switched', `var b=document.querySelector('[data-testid="model-picker"]');
        return {ok: !!b && b.textContent.indexOf('fake-m-vision') >= 0 && !document.querySelector('[data-testid="model-menu"]'), detail: 'badge='+(b?b.textContent:'none')};`, 6_000);
    });

    /* ========== fake:主题(浅色生效 → 深色生效 → 还原本步开始前的偏好,不把深色留给下一次运行) ========== */
    await step('主题:设置切浅色生效,切深色生效,末尾还原既有偏好', async () => {
      const pick = (zh: string, en: string): Promise<unknown> =>
        js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="set-theme"] button')).find(function(x){var t=x.textContent.trim(); return t===${JSON.stringify(zh)}||t===${JSON.stringify(en)};}); if(b) b.click(); return !!b; })()`);
      const pref0 = (await js(`localStorage.getItem('hmh.theme')`)) as string | null;
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'p', ctrlKey:true, shiftKey:true, bubbles:true}))`);
      const w = await waitFor('settings open', `var s=document.querySelector('[data-testid="settings-panel"]');
        return {ok: !!s, detail: s ? 'open' : 'not open'};`, 5_000);
      if (!w[0]) return w;
      // 外观在独立页签(W2 设置面板):先切到「外观」
      await clickTab('[data-testid="settings-panel"]', 'appearance');
      const pickedLight = await pick('浅色', 'Light');
      const light = await waitFor('light theme', `var dt=document.documentElement.dataset.theme;
        var bg = getComputedStyle(document.querySelector('.workspace')).backgroundColor;
        var m = /\\d+/g; var nums=(bg.match(m)||['0','0','0']).map(Number);
        return {ok: dt==='light' && nums[0]>200 && nums[1]>200 && nums[2]>200, detail: 'theme='+dt+' bg='+bg};`, 5_000);
      await shot('light-theme');
      const pickedDark = await pick('深色', 'Dark');
      const dark = await waitFor('dark back', `return {ok: document.documentElement.dataset.theme==='dark', detail: 'theme='+document.documentElement.dataset.theme};`, 5_000);
      // 还原:本步开始前是 浅色/深色 就点回去;原本无偏好或"跟随系统"→ 清除,回到默认(跟随系统)
      const restore = pref0 === 'light' ? await pick('浅色', 'Light') : pref0 === 'dark' ? await pick('深色', 'Dark') : await pick('跟随系统', 'System');
      const restored = restore === true
        ? await waitFor('preference restored', `var p=localStorage.getItem('hmh.theme'); return {ok: ${pref0 === null ? "p === 'system'" : `p === ${JSON.stringify(pref0)}`}, detail: 'pref='+p+' theme='+document.documentElement.dataset.theme};`, 5_000)
        : (await js(`localStorage.removeItem('hmh.theme')`), await waitFor('preference cleared', `return {ok: localStorage.getItem('hmh.theme') === null, detail: 'pref cleared'};`, 5_000));
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      return [pickedLight !== false && pickedDark !== false && light[0] && dark[0] && restored[0], `light: ${light[1]}; dark: ${dark[1]}; restore(→${pref0 ?? 'default'}): ${restored[1]}`];
    });

    /* ========== fake:语言切换入口(蓝本 §5.8:中|EN 移出工具栏,进设置与 ⋯ 自绘菜单) ==========
       ⋯ 菜单是 renderer 自绘菜单(ui/Menu,portal 到 body),DOM 直接驱动:
       打开 ⋯ → 悬停「语言」展开子菜单 → 点 English / 中文。 */
    await step('⋯ 菜单:语言切换(工具栏无 中/EN 分段;语言 › English / 中文 生效)', async () => {
      const noSeg = (await js(`!document.querySelector('.lang-seg') && !document.querySelector('.topbar')`)) as boolean;
      const more = await waitFor('more button', `var b=document.querySelector('[data-testid="more-menu-btn"]'); return {ok: !!b, detail: 'more='+(b?'present':'absent')};`, 5_000);
      if (!more[0]) return more;
      const pickLang = async (label: string, expect: string): Promise<[boolean, string]> => {
        await js(`(function(){ var b=document.querySelector('[data-testid="more-menu-btn"]'); if(b) b.click(); })()`);
        const opened = await waitFor('more menu', `var m=document.querySelector('[data-testid="more-menu"]'); return {ok: !!m, detail: m ? 'open' : 'none'};`, 4_000);
        if (!opened[0]) return opened;
        // 悬停「语言」(唯一带子菜单的项):停留 140ms 后子菜单展开
        await js(`(function(){ var m=document.querySelector('[data-testid="more-menu"]'); var it=[].slice.call(m.querySelectorAll('.menu-item')).find(function(x){return x.getAttribute('aria-haspopup')==='menu';}); if(it){ it.dispatchEvent(new MouseEvent('mouseover', {bubbles:true})); } return !!it; })()`);
        const sub = await waitFor('language submenu', `var ms=document.querySelectorAll('[role="menu"]'); var last=ms[ms.length-1];
          var hit=(last && ms.length >= 2) ? [].slice.call(last.querySelectorAll('.menu-item')).find(function(x){return x.textContent.trim()===${JSON.stringify(label)};}) : null;
          if(hit) hit.click();
          return {ok: !!hit, detail: 'menus='+ms.length};`, 4_000);
        if (!sub[0]) return sub;
        const shown = await waitFor('language applied', `var b=document.querySelector('.titlebar .new-session-group .new-session');
          return {ok: !!b && b.textContent === ${JSON.stringify(expect)} && !document.querySelector('[data-testid="more-menu"]'), detail: 'btn='+(b?b.textContent:'none')};`, 5_000);
        return [shown[0], `${sub[1]}; ${shown[1]}`];
      };
      const en = await pickLang('English', 'New session');
      const zh = await pickLang('中文', '新建会话');
      return [noSeg && en[0] && zh[0], `toolbar-no-lang-seg/no-topbar=${noSeg}; ${more[1]}; en: ${en[1]}; zh: ${zh[1]}`];
    });

    /* ========== fake:粘贴图片 → 缩略图 chip → 发送 → runtime 收到 ========== */
    await step('粘贴图片:缩略图 chip + 发送后 runtime 收到图片', async () => {
      // 新建会话确保 composer 可用
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'n', ctrlKey:true, bubbles:true}))`);
      await sleep(300);
      await js(`(function(){
        var ta = document.querySelector('.composer textarea');
        if (!ta) return;
        var c = document.createElement('canvas');
        c.width = 8; c.height = 8;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#3f9650'; ctx.fillRect(0, 0, 8, 8);
        c.toBlob(function(blob){
          var dt = new DataTransfer();
          dt.items.add(new File([blob], 'pasted.png', {type: 'image/png'}));
          ta.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true}));
        }, 'image/png');
      })()`);
      const chip = await waitFor('image chip', `var n=document.querySelectorAll('.att-chip.img').length;
        return {ok: n >= 1, detail: 'img chips='+n};`, 6_000);
      if (!chip[0]) return chip;
      await typeInto('.composer textarea', '看这张图');
      await sleep(200);
      await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.composer button')).find(function(x){return x.textContent.trim()==='发送'||(x.getAttribute('aria-label')||'')==='发送';}); if(b) b.click(); })()`);
      const done = await waitFor('image sent', `
        var ap = ${APPROVE_BTN_JS};
        if (ap && !ap.disabled) ap.click();
        var ts=[].slice.call(document.querySelectorAll('.turn'));
        var hit = ts.filter(function(x){ return x.className.indexOf('user')<0 && x.textContent.indexOf('[images: 1]') >= 0; });
        return {ok: hit.length >= 1, detail: 'runtime-echo-with-image='+hit.length};
      `, 15_000);
      await shot('pasted-image');
      return done;
    });

    /* ========== fake:「+」菜单里的上传入口 / 检查器浏览按钮就位 ========== */
    await step('附件与目录入口:「+」菜单含「上传文件」(原独立按钮的 aria-label 保留)+ 检查器「浏览…」按钮存在', async () => {
      const up = await waitFor('composer menu upload item', `
        ${openComposerMenu()}
        var add=document.querySelector('[data-testid="composer-add"]'), it=${composerMenuItem('上传', 'Upload')}, br=document.querySelector('.ws-picker button');
        return {ok: !!it && !!br, detail: 'upload-item='+(it?it.getAttribute('aria-label'):'none')+' browse='+!!br+' addDisabled='+(add?String(add.disabled):'no add button')};`, 5_000);
      await js(`(function(){ var el=document.activeElement; if (el) el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); })()`);
      const closed = await waitFor('composer menu closed', `return {ok: !document.querySelector('[data-testid="composer-menu"]'), detail:'closed'};`, 3_000);
      return [up[0] && closed[0], `${up[1]}; 菜单 Esc: ${closed[1]}`];
    });

    /* ========== fake:@ 附件选择器 ========== */
    await step('@ 附件:「+」→ 引用工作区文件(原 aria-label)→ 选择器出现并可选文件', async () => {
      await waitFor('composer menu open', `${openComposerMenu()} return {ok: !!document.querySelector('[data-testid="composer-menu"]'), detail:'open'};`, 5_000);
      await js(`(function(){ var b=${composerMenuItem('添加工作区文件附件', 'Attach a workspace file')}; if(b) b.click(); })()`);
      const w = await waitFor('att picker', `var p=document.querySelector('.att-picker');
        return {ok: !!p, detail: p ? 'open' : 'not open'};`, 5_000);
      if (!w[0]) return w;
      await typeInto('.att-picker input', 'read');
      const w2 = await waitFor('att results', `var r=document.querySelectorAll('.att-results .fs-row').length;
        return {ok: r >= 1, detail: 'results='+r};`, 6_000);
      if (!w2[0]) return w2;
      await js(`(function(){ var f=document.querySelector('.att-results .fs-row'); if(f) f.click(); })()`);
      return waitFor('att chip', `var c=document.querySelectorAll('.att-chip').length;
        return {ok: c >= 1, detail: 'chips='+c};`, 5_000);
    });

    /* ========== fake(向导构造):设置「重新配置」重入 + 选择持久 ========== */
    if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'fake') {
      await step('向导:设置「重新配置」重入 + 选择持久(wizard.json)', async () => {
        await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'p', ctrlKey:true, shiftKey:true, bubbles:true}))`);
        const open = await waitFor('settings open', `var s=document.querySelector('[data-testid="settings-panel"]');
          return {ok: !!s, detail: s ? 'open' : 'closed'};`, 5_000);
        if (!open[0]) return open;
        await clickTab('[data-testid="settings-panel"]', 'kernel');
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="settings-panel"] button')).find(function(x){return x.textContent.indexOf('重新配置')>=0;}); if(b) b.click(); })()`);
        const shown = await waitFor('wizard reopened', `return {ok: !!document.querySelector('.wizard-overlay'),
          detail: document.querySelector('.wizard-overlay') ? 'open' : 'closed'};`, 5_000);
        if (!shown[0]) return shown;
        await shot('wizard-reentry');
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='取消';}); if(b) b.click(); })()`);
        const closed = await waitFor('wizard closed', `return {ok: !document.querySelector('.wizard-overlay'), detail: 'closed'};`, 5_000);
        const st = (await js(`window.hmh.getWizard().then(function(r){return JSON.stringify(r);})`)) as string;
        const p = JSON.parse(st) as { persisted?: { done?: boolean; choice?: string } };
        const persisted = p.persisted?.done === true && p.persisted?.choice === 'bundled';
        return [closed[0] && persisted, `closed=${closed[0]} persisted=${JSON.stringify(p.persisted ?? null)}`];
      });

      /* ========== fake(向导构造):窄屏 360×640 全元素可达 + 单击选项即前进 ==========
         用户手机实测痛点:窄视口下选项/按钮被裁切点不到。伪造"检测到已装"
         (主进程 env 即时读)让向导出现三选项路径,缩到 360×640 后逐个
         elementFromPoint 断言(不是被裁切);再验证单击前进与取消。 */
      await step('向导:窄屏 360×640——三选项(含 note 整栏)与按钮全部可命中+单击即前进', async () => {
        process.env.HMH_DESKTOP_UIVERIFY_FAKE_DETECT_FOUND = '1';
        const size0 = win.getSize();
        const w0 = size0[0] ?? 1280;
        const h0 = size0[1] ?? 800;
        try {
          await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'p', ctrlKey:true, shiftKey:true, bubbles:true}))`);
          const open = await waitFor('settings open', `var s=document.querySelector('[data-testid="settings-panel"]'); return {ok: !!s, detail: s ? 'open' : 'closed'};`, 5_000);
          if (!open[0]) return open;
          await clickTab('[data-testid="settings-panel"]', 'kernel');
          await js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="settings-panel"] button')).find(function(x){return x.textContent.indexOf('重新配置')>=0;}); if(b) b.click(); })()`);
          const shown = await waitFor('wizard reopened', `return {ok: !!document.querySelector('.wizard-overlay'), detail: document.querySelector('.wizard-overlay') ? 'open' : 'closed'};`, 5_000);
          if (!shown[0]) return shown;
          await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始配置';}); if(b) b.click(); })()`);
          const detectPage = await waitFor('detect found page(3 options)', `var p=document.querySelector('.wizard-card.wizard-page-detect');
            var opts=p?p.querySelectorAll('.wizard-opt').length:0;
            return {ok: !!p && opts===3, detail: 'opts='+opts};`, 12_000);
          if (!detectPage[0]) return detectPage;
          // 单击选项即前进:点"仍要下载新版"应直接落到选择页(无需再点"下一步")
          await js(`(function(){ var o=[].slice.call(document.querySelectorAll('.wizard-opt')).find(function(x){return x.textContent.indexOf('仍要下载新版')>=0;}); if(o) o.click(); })()`);
          const selectPage = await waitFor('select page via single click', `var p=document.querySelector('.wizard-card.wizard-page-select');
            return {ok: !!p && p.querySelectorAll('.wizard-opt').length===3, detail: p ? 'select' : 'not select'};`, 6_000);
          if (!selectPage[0]) return [false, `单击选项未前进到选择页: ${selectPage[1]}`];
          // 缩到 360×640(minWidth 已在 UIVERIFY 下放宽),断言全部可命中
          win.setSize(360, 640);
          await sleep(500);
          const r = (await js(`(function(){
            function hit(el){ el.scrollIntoView({block:'nearest'}); var r=el.getBoundingClientRect();
              var x=r.left+r.width/2, y=r.top+r.height/2;
              var e=document.elementFromPoint(x,y);
              return !!(e && (e===el || el.contains(e))); }
            var card=document.querySelector('.wizard-card.wizard-page-select');
            var opts=[].slice.call(card.querySelectorAll('.wizard-opt'));
            var optHit=opts.map(hit);
            var notes=[].slice.call(card.querySelectorAll('.wizard-opt-note'));
            var noteHit=notes.map(function(n){ n.scrollIntoView({block:'nearest'}); var r=n.getBoundingClientRect();
              var e=document.elementFromPoint(r.left+r.width/2, r.top+Math.min(r.height/2, 8));
              return !!(e && opts.some(function(o){ return e===o || o.contains(e); })); });
            var act=document.querySelector('.wizard-card.wizard-page-select .wizard-actions .btn.primary');
            var footer=[].slice.call(document.querySelectorAll('.wizard-footer button'));
            return JSON.stringify({vw: window.innerWidth, vh: window.innerHeight, opts: opts.length,
              optHit: optHit, noteHit: noteHit, actHit: act ? hit(act) : false, ftHit: footer.map(hit)});
          })()`)) as string;
          const q = JSON.parse(r) as { vw: number; vh: number; opts: number; optHit: boolean[]; noteHit: boolean[]; actHit: boolean; ftHit: boolean[] };
          await shot('wizard-narrow-360-select');
          const narrowOk = q.opts === 3 && q.vw <= 380 && q.optHit.every(Boolean) && q.noteHit.every(Boolean) && q.actHit && q.ftHit.every(Boolean);
          // 窄屏下单击选项① = 选中并前进到安装页(verify 模拟进度,不落盘)
          await js(`(function(){ var o=[].slice.call(document.querySelectorAll('.wizard-opt')).find(function(x){return x.textContent.indexOf('下载安装完整 hmh CLI')>=0;}); if(o) o.click(); })()`);
          const adv = await waitFor('install page via single click', `var p=document.querySelector('.wizard-card.wizard-page-install');
            return {ok: !!p, detail: p ? 'installing' : 'not shown'};`, 6_000);
          await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='取消';}); if(b) b.click(); })()`);
          const closedNarrow = await waitFor('wizard closed at 360px', `return {ok: !document.querySelector('.wizard-overlay'), detail: 'closed'};`, 5_000);
          return [narrowOk && adv[0] && closedNarrow[0],
            `vp=${q.vw}x${q.vh} opts=${q.opts} optHit=[${q.optHit.join(',')}] noteHit=[${q.noteHit.join(',')}] 主按钮=${q.actHit} footer=[${q.ftHit.join(',')}]; 单击前进: ${adv[1]}; 窄屏取消: ${closedNarrow[1]}`];
        } finally {
          win.setSize(w0, h0);
          process.env.HMH_DESKTOP_UIVERIFY_FAKE_DETECT_FOUND = undefined;
        }
      });
    }

    /* ========== fake:窄窗抽屉 + 统一工具栏 ========== */
    await step('窄窗抽屉:760px 侧栏可达可关(遮罩点击 + Esc)', async () => {
      try { win.setMinimumSize(560, 600); win.setBounds({ width: 760, height: 700 }); } catch { /* best effort */ }
      const isNarrow = await waitFor('matchMedia 820', `return {ok: window.matchMedia('(max-width: 820px)').matches, detail: 'iw=' + window.innerWidth};`, 5_000);
      if (!isNarrow[0]) return isNarrow;
      // 等 React 按窄窗重渲染出抽屉按钮(aria-label 换成"抽屉"文案)再点——CSS 断点即时,
      // React state 有毫秒级延迟,盲点会落在旧的"收起侧栏"上
      const btn = await waitFor('drawer button', `var b=[].slice.call(document.querySelectorAll('.titlebar button')).find(function(x){return (x.getAttribute('aria-label')||'').indexOf('抽屉')>=0;});
        return {ok: !!b, detail: 'btn='+(b?b.getAttribute('aria-label'):'none')};`, 5_000);
      if (!btn[0]) return btn;
      await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.titlebar button')).find(function(x){return (x.getAttribute('aria-label')||'').indexOf('抽屉')>=0;}); if(b) b.click(); })()`);
      const opened = await waitFor('drawer open', `var sb=document.querySelector('.sidebar'), sc=document.querySelector('.sidebar-scrim');
        var r=sb?sb.getBoundingClientRect():null;
        return {ok: !!r && r.x >= 0 && r.x < 40 && !!sc, detail: 'x='+(r?Math.round(r.x):'none')+' scrim='+(sc?'yes':'no')};`, 5_000);
      await shot('drawer-open');
      // 遮罩点击关闭 → 侧栏滑出(x < 0)+ 遮罩消失
      await js(`(function(){ var sc=document.querySelector('.sidebar-scrim'); if(sc) sc.click(); })()`);
      const closed = await waitFor('drawer closed by scrim', `var sb=document.querySelector('.sidebar'), sc=document.querySelector('.sidebar-scrim');
        var r=sb?sb.getBoundingClientRect():null;
        return {ok: !!r && r.x < 0 && !sc, detail: 'x='+(r?Math.round(r.x):'none')+' scrim='+(sc?'yes':'no')};`, 5_000);
      // Esc 也能开/关
      await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.titlebar button')).find(function(x){return (x.getAttribute('aria-label')||'').indexOf('抽屉')>=0;}); if(b) b.click(); })()`);
      await waitFor('drawer reopen', `var sb=document.querySelector('.sidebar'); var r=sb?sb.getBoundingClientRect():null;
        return {ok: !!r && r.x >= 0 && r.x < 40, detail: 'x='+(r?Math.round(r.x):'none')};`, 5_000);
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      const escClosed = await waitFor('drawer closed by Esc', `var sb=document.querySelector('.sidebar'); var r=sb?sb.getBoundingClientRect():null;
        return {ok: !!r && r.x < 0, detail: 'x='+(r?Math.round(r.x):'none')};`, 5_000);
      // 恢复宽窗:侧栏回到 grid 列(display 非 none,正常列布局)
      try { win.setBounds({ width: 1280, height: 800 }); } catch { /* best effort */ }
      await sleep(400);
      const wide = await waitFor('wide restored', `var sb=document.querySelector('.sidebar'); var r=sb?sb.getBoundingClientRect():null;
        return {ok: !!r && r.width > 200 && getComputedStyle(sb).display !== 'none', detail: 'w='+(r?Math.round(r.width):'none')};`, 5_000);
      return [opened[0] && closed[0] && escClosed[0] && wide[0], `open: ${opened[1]}; scrim-close: ${closed[1]}; esc-close: ${escClosed[1]}; wide: ${wide[1]}`];
    });
    await step('统一工具栏:52px 全宽 + drag 区 + 右侧 150px 预留(按钮 no-drag;原生 overlay 高度一致;标题非应用名)', async () => {
      const r = (await js(`(function(){
        var tb=document.querySelector('.titlebar'), sb=document.querySelector('.titlebar .icon-btn');
        if(!tb || !sb) return JSON.stringify({ok:false, detail:'missing titlebar/sidebar-toggle'});
        var cs=getComputedStyle(tb), ss=getComputedStyle(sb), b=tb.getBoundingClientRect();
        var title=(document.querySelector('.toolbar-title')||{}).textContent||'';
        return JSON.stringify({ ok: cs.height === '52px' && Math.round(b.width) === window.innerWidth && Math.round(b.top) === 0
            && cs.webkitAppRegion === 'drag' && ss.webkitAppRegion === 'no-drag' && sb.getBoundingClientRect().height >= 36
            && parseFloat(cs.paddingRight) >= 150 && !document.querySelector('.topbar') && title !== 'HMH Desktop',
          detail: 'h='+cs.height+' w='+Math.round(b.width)+'/'+window.innerWidth+' top='+Math.round(b.top)+' region='+cs.webkitAppRegion+' btn-region='+ss.webkitAppRegion+' btn-h='+Math.round(sb.getBoundingClientRect().height)+' pad-r='+cs.paddingRight+' title='+title.slice(0,24) });
      })()`)) as string;
      const p = JSON.parse(r) as { ok: boolean; detail: string };
      // 原生 titleBarOverlay 的真实几何:Window Controls Overlay 暴露给页面的标题栏区域(Electron 44 无读回 overlay 的 API)
      const overlay = (await js(`(function(){ var w = navigator.windowControlsOverlay; if (!w) return 'n/a';
        var r = w.getTitlebarAreaRect(); return JSON.stringify({ h: r.height, w: Math.round(r.width), visible: w.visible }); })()`)) as string;
      let overlayOk = true;
      if (overlay !== 'n/a') {
        const o = JSON.parse(overlay) as { h: number; w: number; visible: boolean };
        // WCO 的标题栏区域不含原生窗口控制区:窗口宽 − 区域宽 = 控制区宽度,须落在工具栏右侧 150px 预留之内
        const controls = (win.getContentSize()[0] ?? 0) - o.w;
        overlayOk = o.h === 52 && o.visible === true && controls >= 100 && controls <= 150;
        return [p.ok === true && overlayOk, `${p.detail} overlay-h=${o.h} controls-w=${controls} (reserved 150)`];
      }
      return [p.ok === true && overlayOk, `${p.detail} overlay=${overlay}`];
    });

    /* ========== fake:原生窗口控制条 vs 工具栏(桌面级截图采样;capturePage 截不到系统按钮) ==========
       策略(chrome.ts):acrylic → overlay 全透明(控制条下方就是工具栏);off → 与工具栏不透明回退同值。
       允许差值:ΔRGB ≤ 8(工具栏 vs 控制条 / 工具栏 vs 右侧预留空白);off 档另要求主进程常量
       与 CSS 实际渲染色逐通道相差 ≤ 2(两处同值的回归门)。 */
    await chromeStep();

    await step('工具栏:标题 = 当前会话名;▾ 文档菜单列出 重命名 / 导出 / 归档(Esc 关闭)', async () => {
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'n', ctrlKey:true, bubbles:true}))`);
      const w = await waitFor('title follows session', `var t=document.querySelector('.toolbar-title');
        return {ok: !!t && t.textContent === '新会话' && !document.querySelector('.titlebar .titlebar-title'), detail: 'title='+(t?t.textContent:'none')};`, 5_000);
      if (!w[0]) return w;
      await js(`(function(){ var b=document.querySelector('.doc-menu-btn'); if(b) b.click(); })()`);
      const m = await waitFor('doc menu', `var d=document.querySelector('[data-testid="doc-menu"]');
        if(!d) return {ok:false, detail:'not open'};
        var items=[].slice.call(d.querySelectorAll('.menu-item')).map(function(x){return x.textContent;});
        return {ok: items.length === 3 && items.some(function(t){return t.indexOf('重命名')>=0;}) && items.some(function(t){return t.indexOf('导出')>=0;}) && items.some(function(t){return t.indexOf('归档')>=0;}),
          detail: 'items='+JSON.stringify(items)};`, 5_000);
      await shot('doc-menu');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      const closed = await waitFor('doc menu closed', `return {ok: !document.querySelector('[data-testid="doc-menu"]'), detail: document.querySelector('[data-testid="doc-menu"]') ? 'still open' : 'closed'};`, 5_000);
      return [m[0] && closed[0], `${w[1]}; ${m[1]}; esc: ${closed[1]}`];
    });

    await step('窗口失焦态:data-window-active 切换,列表选中行由 accent 实底换未强调灰底', async () => {
      win.focus();
      const active0 = await waitFor('window active', `return {ok: document.documentElement.dataset.windowActive === 'true', detail: 'active='+document.documentElement.dataset.windowActive};`, 5_000);
      if (!active0[0]) return active0;
      const bgOf = `(function(){ var r=document.querySelector('.session-row.active .session-item'); return r ? getComputedStyle(r).backgroundColor : 'none'; })()`;
      const bgActive = (await js(bgOf)) as string;
      // 让出焦点:临时开一个接收焦点的小窗 → 主窗口失焦
      const steer = new BrowserWindow({ width: 240, height: 120, x: 40, y: 40, show: false, webPreferences: { sandbox: true, contextIsolation: true } });
      try {
        await steer.loadURL('data:text/html,<title>uiverify focus steer</title>focus');
        steer.show();
        steer.focus();
        const blurred = await waitFor('window inactive', `return {ok: document.documentElement.dataset.windowActive === 'false', detail: 'active='+document.documentElement.dataset.windowActive};`, 6_000);
        const bgBlur = blurred[0] ? (await js(bgOf)) as string : '';
        await shot('window-inactive');
        steer.close();
        win.focus();
        const back = await waitFor('window active again', `return {ok: document.documentElement.dataset.windowActive === 'true', detail: 'active='+document.documentElement.dataset.windowActive};`, 6_000);
        const bgBack = back[0] ? (await js(bgOf)) as string : '';
        return [blurred[0] && back[0] && bgActive !== bgBlur && bgBack === bgActive, `active bg=${bgActive}; inactive bg=${bgBlur}; again=${bgBack}`];
      } finally {
        if (!steer.isDestroyed()) steer.close();
        win.focus();
      }
    });

    await step('材质阶梯:主进程档位 ↔ <html data-material> 一致;"减少透明度"→ 不透明档并可恢复(持久化)', async () => {
      const read = (): Promise<{ tier: string; supported: boolean; reduced: boolean; dom?: string }> =>
        js(`window.hmh.getState().then(function(s){ return JSON.stringify({ tier: s.material.tier, supported: s.material.supported, reduced: s.material.reduceTransparency, dom: document.documentElement.dataset.material }); })`).then((r) => JSON.parse(r as string) as { tier: string; supported: boolean; reduced: boolean; dom?: string });
      const st0 = await read();
      const consistent = st0.dom === st0.tier;
      // 规则:平台不支持 → 一定是不透明;不透明档下 html 背景是不透明实色(不留透视窗)
      const ruleOk = st0.supported || st0.tier === 'off';
      const htmlBg = (await js(`getComputedStyle(document.documentElement).backgroundColor`)) as string;
      const opaqueOk = st0.tier !== 'off' || !/^rgba\(\d+, \d+, \d+, 0\)$/.test(htmlBg);
      let toggleOk = true;
      let toggleDetail = 'n/a (unsupported)';
      if (st0.supported) {
        const resp = (await js(`window.hmh.setReduceTransparency(true).then(function(r){ return JSON.stringify(r); })`)) as string;
        const off = await waitFor('dom off after reduce', `return {ok: document.documentElement.dataset.material === 'off', detail: 'dom='+document.documentElement.dataset.material};`, 5_000);
        const st1 = await read();
        const back = (await js(`window.hmh.setReduceTransparency(${st0.reduced ? 'true' : 'false'}).then(function(r){ return JSON.stringify(r); })`)) as string;
        const st2 = await read();
        const restoreOk = st2.tier === (st0.reduced ? 'off' : (st0.tier)) && st2.reduced === st0.reduced;
        toggleOk = off[0] && st1.tier === 'off' && st1.reduced === true && st1.dom === 'off' && restoreOk;
        toggleDetail = `set(true)→${st1.tier}/reduced=${st1.reduced} resp=${resp.slice(0, 70)}; restore→${st2.tier}/reduced=${st2.reduced}`;
      }
      return [consistent && ruleOk && opaqueOk && toggleOk, `state=${JSON.stringify(st0)} html-bg=${htmlBg} rule=${ruleOk}; ${toggleDetail}`];
    });

    await step('字体与图标:Inter Variable 已加载;工具栏图标为 Lucide(stroke 1.75)且无字符图标', async () => {
      await js(`document.fonts.ready.then(function(){ return true; })`);
      const r = (await js(`(function(){
        var faces = []; document.fonts.forEach(function(f){ if (f.family.replace(/["']/g, '') === 'Inter Variable') faces.push(f.status); });
        var icons = [].slice.call(document.querySelectorAll('.titlebar svg.hmh-icon'));
        var stroke = icons.length > 0 && icons.every(function(x){ return x.getAttribute('stroke-width') === '1.75'; });
        var charIcon = /[☰⚙@▍⚑📎📁]/.test(document.querySelector('.titlebar').textContent);
        var sans = getComputedStyle(document.body).fontFamily.replace(/["']/g, '');
        return JSON.stringify({ loaded: faces.indexOf('loaded') >= 0, faces: faces.length, icons: icons.length, stroke: stroke, charIcon: charIcon, sans: sans.indexOf('Inter Variable') === 0 });
      })()`)) as string;
      const q = JSON.parse(r) as { loaded: boolean; faces: number; icons: number; stroke: boolean; charIcon: boolean; sans: boolean };
      return [q.loaded && q.icons >= 4 && q.stroke && !q.charIcon && q.sans, `inter-loaded=${q.loaded} (faces=${q.faces}) toolbar-icons=${q.icons} stroke1.75=${q.stroke} charIcon=${q.charIcon} body-font-inter=${q.sans}`];
    });

    /* ========== fake:W2 浮层 / 菜单 / 键盘 / 面板(蓝本 §5.6–§5.13;步骤体在 uiverify-w2.ts) ========== */
    await runW2Steps(sectionCtx);
    await runW3Steps(sectionCtx);
    /* ========== fake:只配了一个模型服务时能用它(保存后自动选用 / 单项下拉可用 / 未配置不空等;步骤体在 uiverify-wprov1.ts) ========== */
    await runWProv1Steps(sectionCtx);
    /* ========== fake:发消息之后的界面反馈(等待占位 / 思考块 / 排队 / 出错卡 / 侧栏本地时间;步骤体在 uiverify-wfb1.ts) ========== */
    await runWFb1Steps(sectionCtx);
    /* ========== fake:配置模型服务(KEY1:选服务商 → 粘贴密钥 → 保存;步骤体在 uiverify-keysetup.ts) ========== */
    await runKeySetupSteps(sectionCtx);
    /* ========== fake:工作区的三处(POL2:菜单里的长路径 / 添加工作区的反馈 / 「文件」页签从工作区根开始;步骤体在 uiverify-pol2.ts) ========== */
    await runPol2Steps(sectionCtx);
    /* ========== fake:工作区可以移除(POL3:三处工作区行的行尾「移除」叉 / 打开菜单时重拉列表 / Tab 走到叉;步骤体在 uiverify-pol3.ts) ========== */
    await runPol3Steps(sectionCtx);
    /* ========== fake:设置面板在窄窗下收窄(NARROW1:560 / 480 / 360 三个宽度;步骤体在 uiverify-narrow.ts) ========== */
    await runNarrowSteps(sectionCtx);
    /* ========== fake:主界面在窄窗下的布局(NARROW2:560 / 700 / 820 / 1100 四个宽度 + 对照 1280;步骤体在 uiverify-main-narrow.ts) ========== */
    await runMainNarrowSteps(sectionCtx);

    /* ========== fake:更新(UPD1)—— 确认卡、安装程序真的被启动(替身)、启动失败(步骤体在 uiverify-upd1.ts)。
       排在下面三步之前:那三步的最后一步点「稍后」之后胶囊在这次运行里不再出现 ========== */
    await runUpd1Steps(sectionCtx);

    /* ========== fake:更新胶囊 + 浮层(mock update:state 三态;任务 13-C;蓝本 §5.8 ⑥)
       主进程直发 mock 状态:检查中静默 → 下载中(胶囊;浮层里是进度/速度/进度条)→ 就绪
       ("重启更新"可点、无外链;点了先弹确认卡)→ 失败(重试流转 + 稍后关闭)。 */
    const openUpdatePopover = (): Promise<[boolean, string]> => js(`(function(){ var b=document.querySelector('[data-testid="update-banner"]'); if(b) b.click(); })()`)
      .then(() => waitFor('update popover', `var p=document.querySelector('[data-testid="update-popover"]'); return {ok: !!p, detail: p ? 'open' : 'none'};`, 4_000));
    await step('更新胶囊:检查中静默无胶囊 → 下载中胶囊出现(浮层含 版本/字节/速度/进度条)', async () => {
      const stBase = { checking: false, currentVersion: '0.2.9', latest: null, notes: '', downloaded: false, error: '', channel: '', progress: null };
      // checking 态:静默检查,不打扰任务区
      win.webContents.send('update:state', { ...stBase, checking: true });
      await sleep(400);
      const silent = (await js(`!document.querySelector('[data-testid="update-banner"]')`)) as boolean;
      // 下载中:胶囊出现;点开浮层 = 版本号 + 已下载/总字节 + 速度 + 进度条宽度
      win.webContents.send('update:state', { ...stBase, latest: 'v0.3.0', channel: 'atomgit(国内)', progress: { received: 47_000_000, total: 112_147_199, speedBps: 2_100_000 } });
      const pill = await waitFor('downloading pill', `var b=document.querySelector('[data-testid="update-banner"]');
        if(!b) return {ok:false, detail:'no pill'};
        return {ok: b.classList.contains('update-pill') && b.classList.contains('downloading') && !!b.querySelector('svg.update-ring'), detail: 'pill='+b.className.replace(/\\s+/g,' ')+' text='+b.textContent};`, 5_000);
      if (!pill[0]) return [silent && pill[0], `checking 静默=${silent}; ${pill[1]}`];
      const pop = await openUpdatePopover();
      if (!pop[0]) return [silent && pop[0], `checking 静默=${silent}; ${pill[1]}; ${pop[1]}`];
      const dl = await waitFor('downloading detail', `var p=document.querySelector('[data-testid="update-popover"]');
        var t=p.textContent.replace(/\\s+/g,' ');
        var bar=p.querySelector('.update-bar-fill');
        var w=bar?parseFloat(bar.style.width):0;
        return {ok: t.indexOf('v0.3.0')>=0 && t.indexOf('/')>=0 && t.indexOf('/s')>=0 && w>30 && w<=100, detail: 'text='+t.slice(0,70)+' barW='+w};`, 5_000);
      await shot('update-downloading');
      // Esc 只关浮层,胶囊留在工具栏(Esc 层级)
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      const esc = await waitFor('popover closed, pill stays', `return {ok: !document.querySelector('[data-testid="update-popover"]') && !!document.querySelector('[data-testid="update-banner"]'), detail: 'popover='+(document.querySelector('[data-testid="update-popover"]')?'open':'closed')};`, 4_000);
      return [silent && dl[0] && esc[0], `checking 静默=${silent}; ${pill[1]}; ${dl[1]}; esc: ${esc[1]}`];
    });
    await step('更新胶囊:就绪态"重启更新"可点、无外链引导,点了先弹确认卡(两个按钮:手动安装 / 重启并安装;Esc 关掉,应用存活)', async () => {
      win.webContents.send('update:state', { checking: false, currentVersion: '0.2.9', latest: 'v0.3.0', notes: '修复若干问题', downloaded: true, error: '', channel: 'atomgit(国内)', progress: null });
      const pill = await waitFor('ready pill', `var b=document.querySelector('[data-testid="update-banner"]');
        return {ok: !!b && b.classList.contains('ready') && b.textContent.indexOf('重启更新')>=0, detail: 'pill='+(b?b.textContent:'none')};`, 5_000);
      if (!pill[0]) return pill;
      const pop = await openUpdatePopover();
      if (!pop[0]) return [false, `${pill[1]}; ${pop[1]}`];
      const ready = await waitFor('ready detail', `var p=document.querySelector('[data-testid="update-popover"]');
        var btn=p?p.querySelector('.update-restart'):null;
        var links=p?p.querySelectorAll('a').length:-1;
        var noExt=p?(p.textContent.indexOf('下载页')<0 && p.textContent.indexOf('http')<0):false;
        return {ok: !!btn && btn.disabled===false && links===0 && noExt, detail: 'btn='+(btn?btn.textContent:'none')+' links='+links+' noExt='+noExt};`, 5_000);
      await shot('update-ready');
      if (!ready[0]) return [false, `${pill[1]}; ${ready[1]}`];
      // preload 桥在;UPD1:点「重启更新」先弹确认卡(「手动安装」「重启并安装」两个按钮),不再直接启动;
      // 确认了才调 applyUpdate(真启动那一段在 uiverify-upd1.ts,要替身)。Esc 关掉确认卡后应用存活。
      const hasBridge = (await js(`typeof window.hmh.applyUpdate === 'function' && typeof window.hmh.checkUpdate === 'function' && typeof window.hmh.revealUpdate === 'function'`)) as boolean;
      await js(`(function(){ var b=document.querySelector('[data-testid="update-popover"] .update-restart'); if(b) b.click(); })()`);
      const card = await waitFor('confirm card after restart', `var c=document.querySelector('[data-testid="update-confirm"]'); var m=c?c.querySelector('.update-confirm-manual'):null, g=c?c.querySelector('.update-confirm-restart'):null, p=document.querySelector('[data-testid="update-popover"]'); return {ok: !!m && m.textContent==='手动安装' && !!g && g.textContent==='重启并安装' && !p, detail: 'card='+(c?'open':'none')+' popover='+(p?'open':'closed')+' buttons='+(c?[].slice.call(c.querySelectorAll('button')).map(function(b){return b.textContent;}).join('/'):'' )};`, 4_000);
      await shot('update-confirm');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      await sleep(400);
      const alive = (await js(`!document.querySelector('[data-testid="update-confirm"]') && !!document.querySelector('[data-testid="update-banner"]') && !!document.querySelector('.composer textarea')`)) as boolean;
      return [hasBridge && card[0] && alive, `preload applyUpdate/checkUpdate/revealUpdate=${hasBridge}; 确认卡: ${card[1]}; Esc 关掉后胶囊与 composer 存活=${alive}; ${ready[1]}`];
    });
    await step('更新胶囊:失败态错误明细+重试流转,稍后可关闭', async () => {
      win.webContents.send('update:state', { checking: false, currentVersion: '0.2.9', latest: null, notes: '', downloaded: false, error: '全部检查通道失败(直连:超时(8s); atomgit(国内):HTTP 502; gh-proxy:超时(10s))', channel: '', progress: null });
      const pill = await waitFor('error pill', `var b=document.querySelector('[data-testid="update-banner"]');
        return {ok: !!b && b.classList.contains('error'), detail: 'pill='+(b?b.className:'none')};`, 5_000);
      if (!pill[0]) return pill;
      const pop = await openUpdatePopover();
      if (!pop[0]) return [false, `${pill[1]}; ${pop[1]}`];
      const err = await waitFor('error detail', `var p=document.querySelector('[data-testid="update-popover"]');
        var btn=p?p.querySelector('.update-retry'):null;
        return {ok: !!p && p.textContent.indexOf('更新检查失败')>=0 && p.textContent.indexOf('atomgit')>=0 && !!btn && btn.disabled===false, detail: p ? p.textContent.replace(/\\s+/g,' ').slice(0,90) : 'no popover'};`, 5_000);
      await shot('update-error');
      if (!err[0]) return [false, `${pill[1]}; ${err[1]}`];
      // 点重试 → 浮层收起并进入 checking(胶囊按状态机收起;真实 checkForUpdates 在后台跑,不影响本步)
      await js(`(function(){ var b=document.querySelector('[data-testid="update-popover"] .update-retry'); if(b) b.click(); })()`);
      const toChecking = await waitFor('pill hidden on retry', `return {ok: !document.querySelector('[data-testid="update-popover"]') && !document.querySelector('[data-testid="update-banner"]'), detail: 'popover='+(document.querySelector('[data-testid="update-popover"]')?'open':'closed')+' pill='+(document.querySelector('[data-testid="update-banner"]')?'shown':'hidden')};`, 8_000);
      // 恢复就绪态验证"稍后":点击后胶囊收起(会话内静默,下次启动再提醒)
      win.webContents.send('update:state', { checking: false, currentVersion: '0.2.9', latest: 'v0.3.0', notes: '', downloaded: true, error: '', channel: 'atomgit(国内)', progress: null });
      await waitFor('ready again', `return {ok: !!document.querySelector('[data-testid="update-banner"].update-pill.ready'), detail: 'ready'};`, 5_000);
      await openUpdatePopover();
      await js(`(function(){ var b=document.querySelector('[data-testid="update-popover"] .update-later'); if(b) b.click(); })()`);
      const dismissed = await waitFor('pill dismissed', `return {ok: !document.querySelector('[data-testid="update-banner"]') && !document.querySelector('[data-testid="update-popover"]'), detail: document.querySelector('[data-testid="update-banner"]') ? 'still' : 'dismissed'};`, 5_000);
      return [err[0] && toChecking[0] && dismissed[0], `重试→checking 收起=${toChecking[0]}; 稍后关闭=${dismissed[0]}`];
    });

    /* ========== fake:审批在别处被决定(NARROW4;步骤体在 uiverify-approval.ts)。放在「默认主题」那一步之前:那一步会重载页面 ========== */
    await runApprovalSteps(sectionCtx);

    /* ========== fake:默认主题(放在最后:要重载页面)==========
       清除本地偏好后重载 → <html data-theme> 必须跟随系统 prefers-color-scheme(蓝本:默认跟随系统);
       首次运行(hmh.theme 为 null)时这一步同时证明"全新 profile 首启不是深色"。 */
    await step('默认主题:无本地偏好时跟随系统(prefers-color-scheme),非固定深/浅色', async () => {
      await js(`localStorage.removeItem('hmh.theme')`);
      const reloaded = new Promise<void>((r) => win.webContents.once('did-finish-load', () => r()));
      win.webContents.reload();
      await reloaded;
      await waitFor('remounted', `var t=document.querySelector('.composer textarea'); return {ok: !!t, detail: 'mounted'};`, 20_000);
      await sleep(600);
      const r = (await js(`(function(){ var sysLight = window.matchMedia('(prefers-color-scheme: light)').matches;
        return JSON.stringify({ theme: document.documentElement.dataset.theme, sysLight: sysLight, pref: localStorage.getItem('hmh.theme') }); })()`)) as string;
      const p = JSON.parse(r) as { theme: string; sysLight: boolean; pref: string | null };
      const want = p.sysLight ? 'light' : 'dark';
      return [p.pref === null && p.theme === want, `pref=${JSON.stringify(p.pref)} os=${want} data-theme=${p.theme}`];
    });

    await shot('final');
  } else if ((process.env.HMH_DESKTOP_UIVERIFY_WIZARD ?? '') !== '') {
    /* ========== real(向导构造,互斥于常规 real 步骤):
       WZ2 本机真实检测(默认共享页)/ WZ3 下载安装实测 ========== */
    if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'detect') {
      await step('向导(真实):欢迎→检测到本机已装 CLI(默认共享,勾选正确)', async () => {
        const w = await waitFor('wizard overlay', `var o=document.querySelector('.wizard-overlay');
          var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始配置';});
          return {ok: !!o && !!b, detail: o ? 'overlay+开始配置' : 'no overlay'};`, 12_000);
        if (!w[0]) return w;
        await shot('wizard-real-welcome');
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始配置';}); if(b) b.click(); })()`);
        const found = await waitFor('detect found', `var p=document.querySelector('.wizard-card.wizard-page-detect');
          if(!p) return {ok:false, detail:'detect page not shown'};
          var t=p.textContent;
          var ok1=t.indexOf('检测到已安装 hmharness v')>=0;
          var ok2=t.indexOf('默认共享使用它(推荐)')>=0;
          var radio=p.querySelector('.wizard-opt.on');
          return {ok: ok1&&ok2&&!!radio, detail: t.replace(/\\s+/g,' ').slice(0,90)};`, 20_000);
        await shot('wizard-real-detect');
        return found;
      });
    } else if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'install') {
      await step('向导(真实):检测→仍要下载新版→选择①→进入安装页', async () => {
        const w = await waitFor('wizard overlay', `var o=document.querySelector('.wizard-overlay');
          return {ok: !!o, detail: o ? 'open' : 'closed'};`, 12_000);
        if (!w[0]) return w;
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始配置';}); if(b) b.click(); })()`);
        const found = await waitFor('detect found', `var p=document.querySelector('.wizard-card.wizard-page-detect');
          return {ok: !!p && p.textContent.indexOf('检测到已安装 hmharness v')>=0, detail: p ? p.textContent.replace(/\\s+/g,' ').slice(0,60) : 'no detect page'};`, 20_000);
        if (!found[0]) return found;
        await js(`(function(){ var o=[].slice.call(document.querySelectorAll('.wizard-opt')).find(function(x){return x.textContent.indexOf('仍要下载新版')>=0;}); if(o) o.click(); })()`);
        await sleep(200);
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='下一步';}); if(b) b.click(); })()`);
        const sel = await waitFor('select page ① on', `var p=document.querySelector('.wizard-card.wizard-page-select');
          var on=p?p.querySelector('.wizard-opt.on'):null;
          return {ok: !!p && !!on && on.textContent.indexOf('下载安装完整 hmh CLI')>=0, detail: p ? 'select ① on' : 'no select'};`, 8_000);
        if (!sel[0]) return sel;
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始安装';}); if(b) b.click(); })()`);
        return waitFor('install page', `var p=document.querySelector('.wizard-card.wizard-page-install');
          return {ok: !!p, detail: p ? 'installing' : 'not shown'};`, 8_000);
      });
      await step('向导(真实):安装进度可见(步骤文案/下载百分比滚动)', async () => {
        const w = await waitFor('progress visible', `var bar=document.querySelector('.wizard-progress');
          var log=document.querySelector('.wizard-install-log');
          var lines=log?log.textContent.split('\\n').filter(function(x){return x.trim()!=='';}):[];
          return {ok: !!bar && lines.length>=1, detail: 'bar='+(bar?'y':'n')+' lines='+lines.length+(lines.length>0?(' last='+(lines[lines.length-1]||'').slice(0,50)):'')};`, 60_000);
        await shot('wizard-real-install');
        return w;
      });
      await step('向导(真实):安装完成→配置跳过(已有密钥)→完成页→开始使用→新 runtime 连接', async () => {
        // 安装全程(npm 解析+下载+落盘;镜像 npmmirror 通常 <2 分钟),上限 8 分钟
        await waitFor('done page', `var d=document.querySelector('.wizard-card.wizard-page-done');
          if(d) return {ok:true, detail:'done'};
          var c=document.querySelector('.wizard-card.wizard-page-config');
          if(c){ var s=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.indexOf('跳过')>=0;}); if(s) s.click(); }
          var err=document.querySelector('.wizard-error');
          if(err) return {ok:false, detail:'install error: '+err.textContent.slice(0,80)};
          return {ok:false, detail:'installing…'};`, 8 * 60_000);
        const w = await waitFor('done ready text', `var d=document.querySelector('.wizard-card.wizard-page-done');
          var t=d?d.textContent:'';
          return {ok: !!d && t.indexOf('就绪')>=0, detail: t.replace(/\\s+/g,' ').slice(0,60)};`, 10_000);
        if (!w[0]) return w;
        await shot('wizard-real-done');
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.wizard-overlay button')).find(function(x){return x.textContent.trim()==='开始使用';}); if(b) b.click(); })()`);
        const connected = await waitFor('new runtime connected', `var dot=document.querySelector('.host-dot.on');
          var l=document.querySelector('.host-dot[role="img"]');
          var t = l ? (l.getAttribute('aria-label')||'') : '';
          return {ok: !!dot && t.indexOf('runtime')>=0, detail: 'dot='+(dot?'on':'off')+' label='+t.replace(/\\s+/g,' ').slice(0,50)};`, 60_000);
        const st = (await js(`window.hmh.getState().then(function(r){return JSON.stringify({mode:r.mode, runtimeEntry:r.runtimeEntry});})`)) as string;
        const p = JSON.parse(st) as { mode?: string; runtimeEntry?: string | null };
        const entryOk = (p.runtimeEntry ?? '').indexOf('.hmharness-global') >= 0;
        await shot('wizard-real-final');
        return [connected[0] && entryOk, `connected: ${connected[1]}; state=${st.slice(0, 90)}`];
      });
    }
    await shot('final');
  } else {
    /* ========== real:只读子集(不动真实会话) ========== */
    await step('连接状态:主栏状态点亮 + 读屏文本含 runtime 版本与端口(非 ?;技术细节不上主栏)', async () => {
      return waitFor('host dot + a11y label', `var d=document.querySelector('.host-dot[role="img"]');
        var t = d ? (d.getAttribute('aria-label')||'') : '';
        var visible = (document.querySelector('.host-label')||{textContent:''}).textContent;
        return {ok: !!d && d.classList.contains('on') && t.indexOf('?') < 0 && t.indexOf('runtime') >= 0 && visible.indexOf('runtime') < 0, detail: t.replace(/\\s+/g,' ').slice(0,60)};`, 15_000);
    });
    await step('会话列表:真实历史加载(数量>0)', async () => {
      return waitFor('sessions', `var n=document.querySelectorAll('.session-item').length;
        return {ok: n > 0, detail: 'sessions='+n};`, 15_000);
    });
    await step('点击历史会话 → 真实 transcript 内容可见', async () => {
      const n = (await js(`document.querySelectorAll('.session-item').length`)) as number;
      if (n === 0) return [false, 'no sessions to click'];
      await js(`(function(){ var it=document.querySelector('.session-item'); if (it) it.click(); })()`);
      const w = await waitFor('history turns', `var ts=[].slice.call(document.querySelectorAll('.turn'));
        return {ok: ts.length >= 1, detail: 'turns='+ts.length+' first='+(ts[0]?ts[0].textContent.replace(/\\s+/g,' ').slice(0,40):'none')};`, 15_000);
      await shot('real-history');
      return w;
    });
    await step('Dock:Overview 真实数据(runtime 版本非无数据)', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="overview"]'); if(t) t.click(); })()`);
      return waitFor('overview', `var rows=[].slice.call(document.querySelectorAll('.dock-row'));
        var ver = rows.find(function(r){ return r.textContent.indexOf('运行时版本')>=0; });
        return {ok: !!ver && ver.textContent.indexOf('无数据') < 0, detail: ver ? ver.textContent.replace(/\\s+/g,' ').slice(0,50) : 'no ver row'};`, 10_000);
    });
    await step('Dock:Diff 真实 git 状态(非加载中)', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="diff"]'); if(t) t.click(); })()`);
      return waitFor('diff', `var p=document.querySelector('.diff-pane');
        var t = p ? p.textContent : '';
        return {ok: !!p && t.indexOf('加载中') < 0, detail: t.replace(/\\s+/g,' ').slice(0,60)};`, 15_000);
    });
    await step('Dock:Evidence 真实认知数据', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="evidence"]'); if(t) t.click(); })()`);
      return waitFor('evidence', `var rows=[].slice.call(document.querySelectorAll('.dock-row'));
        var mem = rows.find(function(r){ return r.textContent.indexOf('记忆层')>=0 || r.textContent.indexOf('Memory layers')>=0; });
        return {ok: !!mem && mem.textContent.indexOf('…') < 0, detail: mem ? mem.textContent.replace(/\\s+/g,' ').slice(0,50) : 'no row'};`, 15_000);
    });
    await step('附件与目录入口:上传 + ⋯ 更多菜单(语言切换入口)+ 浏览按钮存在', async () => {
      await js(`(function(){ var t=document.querySelector('.dock-tab[data-tab="files"]'); if(t) t.click(); })()`);
      await waitFor('files tab', `var t=document.querySelector('.dock-tab[data-tab="files"]');
        return {ok: !!t && t.getAttribute('aria-selected')==='true', detail: 'selected='+(t?t.getAttribute('aria-selected'):'none')};`, 5_000);
      // real 模式 workspaces 请求走 runtime(冷启动后可能排队),放宽到 15s
      const ws = await waitFor('ws picker', `var w=document.querySelector('.ws-picker');
        return {ok: !!w, detail: w ? 'loaded' : 'workspaces not loaded yet'};`, mode === 'real' ? 15_000 : 6_000);
      // 「上传文件」在输入区的「+」菜单里(蓝本 §5.12):打开菜单 → 找到该项(原 aria-label 保留)→ Esc 关闭
      const up = await waitFor('composer menu upload item', `
        ${openComposerMenu()}
        var add=document.querySelector('[data-testid="composer-add"]'), it=${composerMenuItem('上传', 'Upload')};
        return {ok: !!it, detail: 'upload-item='+(it?it.getAttribute('aria-label'):'none')+' addDisabled='+(add?String(add.disabled):'no add button')};`, 5_000);
      await js(`(function(){ var el=document.activeElement; if (el) el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); })()`);
      await waitFor('composer menu closed', `return {ok: !document.querySelector('[data-testid="composer-menu"]'), detail:'closed'};`, 3_000);
      const r = (await js(`(function(){
        var lang = document.querySelector('[data-testid="more-menu-btn"]');
        var br = document.querySelector('.ws-picker button');
        return JSON.stringify({lang: !!lang, browse: !!br});
      })()`)) as string;
      const p = JSON.parse(r) as { lang: boolean; browse: boolean };
      return [up[0] && p.lang && p.browse, `upload=${up[0]}(${up[1]}) more-menu=${p.lang} browse=${p.browse}; ${ws[1]}`];
    });
    /* ========== real:真实任务端到端首验(发短任务→模型回复) ==========
       用户 glm-5.3 已配置;提示词约束直接回复。若 agent 请求审批,轮询里
       自动点批准(最多见卡即点,幂等)。超时 150s。 */
    if (process.env.HMH_DESKTOP_UIVERIFY_REAL_TASK === '1') {
      await step('真实任务:发送→模型回复(端到端首验)', async () => {
        await js(`window.dispatchEvent(new KeyboardEvent('keydown', {key:'n', ctrlKey:true, bubbles:true}))`);
        await sleep(400);
        await typeInto('.composer textarea', '请只回复两个字:收到(本次验收任务,不要使用任何工具,直接回复)');
        await sleep(200);
        await js(`(function(){ var b=[].slice.call(document.querySelectorAll('.composer button')).find(function(x){return x.textContent.trim()==='发送'||(x.getAttribute('aria-label')||'')==='发送';}); if(b) b.click(); })()`);
        const sent = await waitFor('user turn', `var t=document.querySelector('.turn.user');
          var s = (t && t.textContent) ? String(t.textContent) : '';
          return {ok: s.indexOf('收到')>=0 || s.indexOf('验收任务')>=0, detail: s.slice(0,30) || 'none'};`, 10_000);
        if (!sent[0]) return sent;
        const reply = await waitFor('assistant reply', `
          var ap = ${APPROVE_BTN_JS};
          if (ap && !ap.disabled) ap.click();
          var ts=[].slice.call(document.querySelectorAll('.turn')).filter(function(x){ return x.className.indexOf('user')<0 && x.className.indexOf('approval')<0 && x.className.indexOf('system')<0 && x.textContent.trim().length>0 && x.textContent.indexOf('回合')<0; });
          var sum = document.querySelector('.turn-sum');
          return {ok: ts.length>=1 && !!sum, detail: 'assistant='+ts.length+' sum='+(sum?sum.textContent:'none')+' first='+(ts[0]?ts[0].textContent.replace(/\\s+/g,' ').slice(0,40):'none')};
        `, 150_000);
        await shot('real-task');
        return reply;
      });
    }
    await step('会话分组:左栏按工作区分组(组头可见)', async () => {
      return waitFor('group head', `var h=document.querySelector('.ws-group-head');
        var n = h ? (h.querySelector('.ws-group-name')||{}).textContent : '';
        return {ok: !!h && n.length > 0, detail: 'name='+n};`, 15_000);
    });
    await step('工作区:左栏工作区栏可见(真实工作区名)', async () => {
      return waitFor('workspace bar', `var b=document.querySelector('.workspace-bar');
        var n = b ? (b.querySelector('.ws-bar-name')||{}).textContent : '';
        return {ok: !!b && !!n && n.length > 0 && n.indexOf('加载') < 0 && n.indexOf('Loading') < 0, detail: 'name='+n};`, 15_000);
    });
    await shot('final');
  }

  await finish();
}

/** 主进程提供给验收的钩子。
 *  chromeColor = 当前生效的 titleBarOverlay 配色与档位(控制条同色断言用)。 */
export interface UiVerifyHooks {
  chromeColor(): { color: string; tier: string; dark: boolean };
  /** fake 模式专用:直接往 fake host 注入一帧事件(/api/fake/emit 测试钩子;真实 runtime 没有这个端点)。 */
  fakeEmit?(sessionId: string, runId: string, kind: string, payload: Record<string, unknown>): Promise<boolean>;
  /** fake 模式专用:直接调 fake host 的 HTTP 端点(GET /api/state、/api/fake/stats,POST /api/fake/reset;真实 runtime 没有 /api/fake/*)。调不到返回 null。 */
  fakeRequest?(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<unknown>;
  /** 收尾用:停掉主进程 spawn 的 host。app.exit 不发 before-quit,不停的话 host 子进程还活着时浏览器进程的收尾会间歇卡住。 */
  stopHost?(): Promise<void>;
  /** UIVERIFY keysetup 专用:探测与密钥页外开换成计数替身(探测仍走真实代码并记下地址;密钥页只记 URL,不打开浏览器)。 */
  stubKeySetup?(): { probes: string[]; opened: string[] };
  /** UIVERIFY upd1 专用:「打开安装包所在位置」不开资源管理器,记下要选中的安装包;主进程到此刻打出来的日志行(数「apply:」有几行);
   *  重新打开「安装程序正在启动」的闸(启动成功后它一直占着,生产形态应用那时已经退出)。 */
  updateReveals?(): string[];
  mainLog?(): string[];
  rearmInstaller?(): boolean;
}

export function attachUiVerify(win: BrowserWindow, hooks: UiVerifyHooks): void {
  const mode = process.env.HMH_DESKTOP_UIVERIFY_MODE === 'real' ? 'real' : 'fake';
  // 渲染进程的报错与 React 警告转发到 stdout(驱动器只放行含 UIVERIFY 的行):页面脚本抛错时据此定位
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) console.log(`UIVERIFY-CONSOLE[${level}] ${message.slice(0, 300)} (${sourceId.split(/[\\/]/).pop()}:${line})`);
  });
  win.webContents.once('did-finish-load', () => {
    // 给 host 启动留时间;步骤内部各自轮询等待
    setTimeout(() => { void runUiVerify(win, mode, hooks); }, 3_000);
  });
}
