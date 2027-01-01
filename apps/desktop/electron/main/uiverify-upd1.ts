/**
 * UIVERIFY · 棒 UPD1 步(2026-12-31):「重启更新」真的启动安装程序。
 *
 * 由 uiverify.ts 在 fake 模式下调用:完整验收里排在原来的三步「更新胶囊」之前;迭代时 HMH_DESKTOP_UIVERIFY_SECTION=upd1 只跑这一段。
 * 主进程直发 mock 的 update:state 摆出就绪态 → 点「重启更新」→ 确认卡(标题 / 系统提示那句 / 三个按钮)→ Esc 关掉、焦点回到胶囊。
 * 真启动那一步要替身:HMH_DESKTOP_UIVERIFY_INSTALLER=<cmd.exe 副本的路径>(调用方经环境变量传进来、自己造)。
 *  - 替身必须是系统 cmd.exe 的逐字节副本(大小与 sha256 相同),否则那一步直接红、不点确认 —— 这台机器上绝不启动真安装器;
 *  - 确认后替身真的被创建,并把它收到的安装参数写进 marker(命令行怎么拼的在 update-apply.ts 的 uiverifyStandInArgs);
 *  - 把替身挪走再确认一次 → 真的走启动失败那条路(ENOENT):应用不退出、状态变失败、浮层里有「打开安装包所在位置」与「再试一次」。
 * 没设替身时:真启动那一步不跑,失败态用 mock 的状态摆出来(界面断言相同)。
 * 「打开安装包所在位置」在验收下不开资源管理器,主进程只记下要选中的路径(sectionCtx.updateReveals)。
 * 证据图另存到 HMH_DESKTOP_UIVERIFY_EVIDENCE 指定的目录(没指定就不另存)。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { uiverifyMarkerPath } from './update-apply.ts';
import { dismissGuide, evidenceShot } from './uiverify-wfb1-util.ts';
import { esc, resize, type Pair, type StepContext } from './uiverify-util.ts';

const PILL = '[data-testid="update-banner"]';
const POP = '[data-testid="update-popover"]';
const CARD = '[data-testid="update-confirm"]';
const SETTINGS = '[data-testid="settings-panel"]';
const MORE = '[data-testid="more-menu"]';
const READY = { checking: false, currentVersion: '0.2.9', latest: 'v0.3.0', notes: '修复若干问题', downloaded: true, error: '', channel: 'atomgit(国内)', progress: null, launchError: '' };
/** 文案原样(i18n 的 update 段)。 */
const ZH = {
  pill: '重启更新', title: '重启并安装更新 v0.3.0', note: '安装需要一会儿;如果系统问「是否允许此应用对你的设备进行更改」,请点「是」。当前任务不会丢。',
  buttons: ['稍后', '手动安装', '重启并安装'], manual: '手动安装', go: '重启并安装',
  failedPill: '没能启动安装程序', failed: '没能启动安装程序:找不到安装包文件(ENOENT)',
  reveal: '打开安装包所在位置', tryAgain: '再试一次', revealFailedToast: '打不开安装包所在的位置',
};
const EN = {
  pill: 'Restart & update', title: 'Restart & install update v0.3.0', note: 'The installation takes a moment. If Windows asks whether to allow this app to make changes to your device, click Yes. Your current tasks are not lost.',
  buttons: ['Later', 'Install manually', 'Restart & install'], manual: 'Install manually', go: 'Restart & install',
  failedPill: 'Installer not started', failed: 'The installer could not be started: the installer file is missing (ENOENT)',
  reveal: 'Show installer', tryAgain: 'Try again', revealFailedToast: 'Could not open the installer location',
};
type Words = { pill: string; title: string; note: string; buttons: string[]; manual: string; go: string; failedPill: string; failed: string; reveal: string; tryAgain: string; revealFailedToast: string };

const click = (ctx: StepContext, sel: string): Promise<unknown> => ctx.js(`(function(){ var el=document.querySelector(${JSON.stringify(sel)}); if(el) el.click(); return !!el; })()`);
const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
const alive = (ctx: StepContext): Promise<boolean> => ctx.js(`!!document.querySelector('.composer textarea') && !document.querySelector('${CARD}')`) as Promise<boolean>;
/** 截证据图之前等入场的动效走完(确认卡 400ms、浮层 150–200ms):断言在 DOM 上,刚打开就成立,可这时候截到的是半透明、甚至看不见的中间帧
 *  (实测:四张图全废)。只等有限的动效,常驻的(等待时的呼吸)不等。 */
const settleMotion = (ctx: StepContext): Promise<Pair> =>
  ctx.waitFor('entrance motion finished', `var running=document.getAnimations().filter(function(a){ return a.playState==='running' && a.effect && a.effect.getTiming().iterations!==Infinity; }); return {ok: running.length===0, detail: 'running='+running.length};`, 3_000);
const settledShot = async (ctx: StepContext, file: string): Promise<string> => {
  const settled = await settleMotion(ctx);
  return `${await evidenceShot(ctx, file)}${settled[0] ? '' : `(动效没走完: ${settled[1]})`}`;
};

/** 替身写的 marker 的文字。cmd.exe 的副本把 echo 重定向到文件时,写出来的编码随启动它的进程变:Electron 主进程(应用起来之后)
 *  启动的写 UTF-16LE(不带 BOM),node 启动的写 ANSI —— 两种都认。 */
const markerText = (file: string): string => {
  const raw = readFileSync(file);
  return (raw.includes(0) ? raw.toString('utf16le') : raw.toString('utf8')).replace(/^\uFEFF/, '').trim();
};
/** 等一个文件出现(最多 5 秒)。 */
async function waitFile(ctx: StepContext, file: string): Promise<boolean> {
  const until = Date.now() + 5_000;
  while (!existsSync(file) && Date.now() < until) await ctx.sleep(50);
  return existsSync(file);
}

/** 就绪态(主进程直发 mock 状态),等胶囊出现。 */
const showReady = (ctx: StepContext): Promise<Pair> => {
  ctx.win.webContents.send('update:state', READY);
  return ctx.waitFor('ready pill', `var b=document.querySelector('${PILL}'); return {ok: !!b && b.classList.contains('ready'), detail: 'pill='+(b?b.className:'none')};`, 5_000);
};

/** 打开更新详情浮层:胶囊在就点胶囊;并进了 ⋯ 菜单(窄窗)就点 ⋯ 里那一项 —— 就绪、失败两种态的文字都认。 */
async function openPopover(ctx: StepContext): Promise<Pair> {
  const via = (await ctx.js(`(function(){ var b=document.querySelector('${PILL}'); if(b) b.click(); return b ? 'pill' : 'none'; })()`)) as string;
  const direct = await ctx.waitFor('update popover', `return {ok: !!document.querySelector('${POP}'), detail: 'via=${via}'};`, 2_000);
  if (direct[0]) return direct;
  await click(ctx, '[data-testid="more-menu-btn"]');
  await ctx.waitFor('more menu', `return {ok: !!document.querySelector('${MORE} [role="menuitem"]'), detail:'open'};`, 2_000);
  const words = [ZH.pill, ZH.failedPill, EN.pill, EN.failedPill];
  const n = (await ctx.js(`(function(){ var it=[].slice.call(document.querySelectorAll('${MORE} [role="menuitem"]')).filter(function(x){ var t=(x.textContent||''); return ${JSON.stringify(words)}.some(function(w){ return t.indexOf(w)>=0; }); }); if(it.length===1) it[0].click(); return it.length; })()`)) as number;
  const merged = await ctx.waitFor('update popover (merged into the more menu)', `return {ok: !document.querySelector('${MORE}') && !!document.querySelector('${POP}'), detail: 'items=${n} popover='+(document.querySelector('${POP}')?'open':'none')};`, 4_000);
  return [merged[0], `${merged[1]}; 胶囊那条路: ${direct[1]}`];
}

/** 点浮层里的「重启更新」→ 确认卡打开(浮层收起)。 */
async function openConfirm(ctx: StepContext): Promise<Pair> {
  const pop = await openPopover(ctx);
  if (!pop[0]) return [false, `详情浮层没打开: ${pop[1]}`];
  await click(ctx, `${POP} .update-restart`);
  return ctx.waitFor('confirm card', `return {ok: !document.querySelector('${POP}') && !!document.querySelector('${CARD}'), detail: 'popover='+(document.querySelector('${POP}')?'open':'closed')+' card='+(document.querySelector('${CARD}')?'open':'none')};`, 4_000);
}

/** Esc 关掉确认卡:卡收起、焦点回到胶囊、更新还在(就绪)。 */
const cardClosedByEsc = (ctx: StepContext): Promise<Pair> =>
  ctx.waitFor('confirm card closed by Esc', `var b=document.querySelector('${PILL}'), a=document.activeElement; return {ok: !document.querySelector('${CARD}') && !!b && b.classList.contains('ready') && !!a && (a===b || b.contains(a)), detail: 'card='+(document.querySelector('${CARD}')?'open':'closed')+' focus='+(a ? a.tagName.toLowerCase()+'.'+String(a.className).split(' ')[0] : 'null')};`, 4_000);

/** 确认卡长什么样:角色 / 标题 / 系统提示那句(只有这一段:标题、一段正文、按钮行,没有第二段)/ 两个按钮与「稍后」/ 不透明 + 圆角 14 + 不开玻璃 / 卡与按钮都在窗口里 / 焦点在卡上。 */
const cardIs = (w: Words): string => `var c=document.querySelector('${CARD}'); if(!c) return {ok:false, detail:'no card'};
  var r=c.getBoundingClientRect(), vw=window.innerWidth, vh=window.innerHeight, cs=getComputedStyle(c);
  var t=function(el){ return (el.textContent||'').replace(/\\s+/g,' ').trim(); };
  var title=c.querySelector('.update-confirm-title'), go=c.querySelector('.update-confirm-restart'), manual=c.querySelector('.update-confirm-manual');
  var btns=[].slice.call(c.querySelectorAll('button')), kids=[].slice.call(c.children);
  var insideCard=btns.every(function(b){ var q=b.getBoundingClientRect(); return q.width>0 && q.height>0 && q.left>=r.left-0.5 && q.right<=r.right+0.5 && q.top>=r.top-0.5 && q.bottom<=r.bottom+0.5; });
  var checks={
    role:c.getAttribute('role')==='alertdialog', modal:c.getAttribute('aria-modal')==='true',
    title:!!title && title.textContent===${JSON.stringify(w.title)},
    // 正文只有一段、就是这一句;卡里除标题、这一段、按钮行之外没有别的
    note:kids.filter(function(k){ return k.tagName==='P'; }).length===1 && kids.some(function(k){ return k.tagName==='P' && t(k)===${JSON.stringify(w.note)}; }),
    onlyOneParagraph:kids.length===3 && kids[0]===title && kids[1].tagName==='P' && kids[2].classList.contains('update-confirm-actions'),
    go:!!go && t(go)===${JSON.stringify(w.go)}, manual:!!manual && t(manual)===${JSON.stringify(w.manual)},
    buttons:btns.map(t).join('|')===${JSON.stringify(w.buttons.join('|'))},
    insideWindow:r.left>=-0.5 && r.top>=-0.5 && r.right<=vw+0.5 && r.bottom<=vh+0.5, buttonsInsideCard:insideCard,
    opaque:cs.backgroundColor.indexOf('rgba')<0 || /,\\s*1\\)$/.test(cs.backgroundColor), radius:parseFloat(cs.borderTopLeftRadius)===14, noGlass:cs.backdropFilter==='none',
    focusOnCard:document.activeElement===c };
  var bad=Object.keys(checks).filter(function(k){ return !checks[k]; });
  var box=[r.left,r.top,r.width,r.height].map(function(n){ return Math.round(n*10)/10; }).join(',');
  return {ok: bad.length===0, detail: bad.length===0 ? 'title='+t(title)+' buttons='+btns.map(function(b){ return t(b)+'['+Math.round(b.getBoundingClientRect().width)+'x'+Math.round(b.getBoundingClientRect().height)+']'; }).join(' / ')+' card='+box+' in '+vw+'x'+vh+' bg='+cs.backgroundColor : '未按预期: '+bad.join(',')+' text='+t(c).slice(0,140)+' card='+box+' in '+vw+'x'+vh};`;

/** 失败态的浮层:原因那一句 +「打开安装包所在位置」+「再试一次」,没有「重试」(那是检查失败才有的)。 */
const failedPopoverIs = (w: Words): string => `var p=document.querySelector('${POP}'); if(!p) return {ok:false, detail:'no popover'};
  var t=function(el){ return (el.textContent||'').replace(/\\s+/g,' ').trim(); };
  var reveal=p.querySelector('.update-reveal'), again=p.querySelector('.update-try-again'), retry=p.querySelector('.update-retry');
  var checks={ text:t(p).indexOf(${JSON.stringify(w.failed)})>=0, reveal:!!reveal && t(reveal)===${JSON.stringify(w.reveal)}, again:!!again && t(again)===${JSON.stringify(w.tryAgain)}, noCheckRetry:!retry, close:!!p.querySelector('.update-dismiss') };
  var bad=Object.keys(checks).filter(function(k){ return !checks[k]; });
  return {ok: bad.length===0, detail: bad.length===0 ? 'text='+t(p).slice(0,120)+' buttons='+[].slice.call(p.querySelectorAll('button')).map(t).join(' / ') : '未按预期: '+bad.join(',')+' text='+t(p).slice(0,120)};`;

/** 失败态的胶囊:红的、文字「没能启动安装程序」、可访问名是带原因的整句。 */
const failedPillIs = (w: Words): string => `var b=document.querySelector('${PILL}'); if(!b) return {ok:false, detail:'no pill'};
  return {ok: b.classList.contains('error') && b.textContent===${JSON.stringify(w.failedPill)} && b.getAttribute('aria-label')===${JSON.stringify(w.failed)}, detail: 'pill='+b.className+' / '+b.textContent+' / '+b.getAttribute('aria-label')};`;

/** 语言切换(设置 › 通用里的分段控件),切完把设置关掉。 */
async function setLanguage(ctx: StepContext, label: 'English' | '中文', expectNewSession: string): Promise<Pair> {
  await click(ctx, '[data-testid="settings-btn"]');
  const open = await ctx.waitFor('settings open', `return {ok: !!document.querySelector('${SETTINGS}'), detail:'open'};`, 4_000);
  if (!open[0]) return open;
  await ctx.clickTab(SETTINGS, 'general');
  const picked = (await ctx.js(`(function(){ var b=[].slice.call(document.querySelectorAll('[data-testid="set-language"] button')).find(function(x){return x.textContent.trim()===${JSON.stringify(label)};}); if(b) b.click(); return !!b; })()`)) as boolean;
  const shown = await ctx.waitFor(`language ${label}`, `var b=document.querySelector('.titlebar .new-session-group .new-session'); return {ok: !!b && b.textContent === ${JSON.stringify(expectNewSession)}, detail: 'btn='+(b?b.textContent:'none')};`, 5_000);
  await esc(ctx);
  const closed = await ctx.waitFor('settings closed', `return {ok: !document.querySelector('${SETTINGS}'), detail:'closed'};`, 3_000);
  return [picked && shown[0] && closed[0], `${shown[1]}; 设置关掉=${closed[0]}`];
}

/** 把更新状态收成「什么都没有」,后面的步骤(完整验收里原来的三步「更新胶囊」)从干净的状态开始。 */
const showNothing = (ctx: StepContext): Promise<void> => {
  ctx.win.webContents.send('update:state', { ...READY, latest: null, notes: '', downloaded: false, channel: '' });
  return Promise.resolve();
};

export async function runUpd1Steps(ctx: StepContext): Promise<void> {
  const { js, step, waitFor } = ctx;
  const standIn = process.env.HMH_DESKTOP_UIVERIFY_INSTALLER ?? '';
  const onlyThisSection = process.env.HMH_DESKTOP_UIVERIFY_SECTION === 'upd1';
  const installDir = dirname(process.execPath);
  const marker = standIn === '' ? '' : uiverifyMarkerPath(standIn);
  await dismissGuide(ctx);

  /* ========== 1. 确认卡 ========== */
  await step('更新(UPD1):就绪态点「重启更新」→ 确认卡(重启并安装更新 v0.3.0 / 系统提示那句 / 稍后 · 手动安装 · 重启并安装;不透明、圆角 14、不开玻璃;焦点在卡上),Esc 关掉、焦点回到胶囊', async () => {
    const ready = await showReady(ctx);
    if (!ready[0]) return [false, `就绪态的胶囊没出现: ${ready[1]}`];
    const card = await openConfirm(ctx);
    if (!card[0]) return [false, `确认卡没打开: ${card[1]}`];
    const look = await waitFor('confirm card looks right', cardIs(ZH), 4_000);
    const evidence = look[0] ? await settledShot(ctx, 'upd1-confirm-zh.png') : '未截(卡没通过检查)';
    await esc(ctx);
    const closed = await cardClosedByEsc(ctx);
    return [look[0] && closed[0], `${card[1]}; ${look[1]}; Esc: ${closed[1]}; 证据图: ${evidence}`];
  });

  /* ========== 2. 确认卡里的「手动安装」 ========== */
  await step('更新(UPD1):确认卡里的「手动安装」= 打开安装包所在位置(主进程记下要选中的安装包;验收下不开资源管理器;没有安装包时界面说一声),卡收起', async () => {
    const card = await openConfirm(ctx);
    if (!card[0]) return [false, `确认卡没打开: ${card[1]}`];
    const n0 = ctx.updateReveals?.().length ?? 0;
    await click(ctx, `${CARD} .update-confirm-manual`);
    const closed = await waitFor('card closed after "install manually"', `return {ok: !document.querySelector('${CARD}'), detail: 'card='+(document.querySelector('${CARD}')?'open':'closed')};`, 4_000);
    if (standIn === '') {
      // 没有替身 → 主进程没有可指的安装包:界面说一声(Toast),不悄悄吞掉
      const toast = await waitFor('toast: cannot open the location', `var s=[].slice.call(document.querySelectorAll('[data-testid="toast"]')).some(function(x){ return (x.textContent||'').indexOf(${JSON.stringify(ZH.revealFailedToast)})>=0; }); return {ok: s, detail: 'toast='+s};`, 3_000);
      return [closed[0] && toast[0], `${closed[1]}; 没设替身 → ${toast[1]}`];
    }
    const recorded = ctx.updateReveals?.() ?? [];
    return [closed[0] && recorded.length === n0 + 1 && recorded[recorded.length - 1] === standIn, `${closed[1]}; 主进程记下「打开安装包所在位置」${n0}→${recorded.length},记的路径是替身=${recorded[recorded.length - 1] === standIn}`];
  });

  /* ========== 3. 真启动(要替身;只跑这一节而没设替身时如实红) ========== */
  if (standIn !== '' || onlyThisSection) {
    await step('更新(UPD1):确认「重启并安装」→ 安装程序真的被启动(替身写了 marker,里面是它收到的安装参数:/S --updated … /D=安装目录,不加引号),应用不退出', async () => {
      if (standIn === '') return [false, '没设 HMH_DESKTOP_UIVERIFY_INSTALLER:这一步要有 cmd.exe 的副本当替身'];
      const cmdExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe');
      let same = false;
      try { same = statSync(standIn).size === statSync(cmdExe).size && sha256(standIn) === sha256(cmdExe); } catch { same = false; }
      // 硬闸:不是系统 cmd.exe 的逐字节副本,就不点确认 —— 这台机器上绝不启动真安装器
      if (!same) return [false, `替身不是 cmd.exe 的副本(大小或 sha256 不同,或读不到),拒绝启动: ${standIn}`];
      rmSync(marker, { force: true });
      const card = await openConfirm(ctx);
      if (!card[0]) return [false, `确认卡没打开: ${card[1]}`];
      await click(ctx, `${CARD} .update-confirm-restart`);
      const written = await waitFile(ctx, marker);
      const text = written ? markerText(marker) : '';
      const argsOk = text.startsWith('ok /S --updated ') && text.endsWith(`/D=${installDir}`) && !text.includes('"');
      const ok = written && argsOk && await alive(ctx);
      return [ok, `marker 出现=${written} 安装参数对=${argsOk} 应用存活=${await alive(ctx)}; marker 内容: ${JSON.stringify(text)}; 期望:以 "ok /S --updated " 开头、以 ${JSON.stringify(`/D=${installDir}`)} 结尾、不含引号${text.includes('/allusers') ? '; 带 /allusers(这台机器登记着所有用户的安装)' : '; 没带 /allusers'}`];
    });
  }

  /* ========== 3b. 防重入(POL1 13):确认之后立刻再发一次 ========== */
  if (standIn !== '') {
    await step('更新(UPD1):确认「重启并安装」之后立刻再发一次 apply-update(确认后到退出前又点了一次胶囊 / ⋯ 菜单)→ 那一次回 busy、不重复启动:marker 里只有一份、主进程日志里 apply: 只有一行、应用存活', async () => {
      const cmdExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe');
      let same = false;
      try { same = statSync(standIn).size === statSync(cmdExe).size && sha256(standIn) === sha256(cmdExe); } catch { same = false; }
      // 硬闸:不是系统 cmd.exe 的逐字节副本,就不点确认 —— 这台机器上绝不启动真安装器
      if (!same) return [false, `替身不是 cmd.exe 的副本(大小或 sha256 不同,或读不到),拒绝启动: ${standIn}`];
      // 上一步启动成功之后闸一直占着(生产形态应用那时已经退出):这一步要从「没有在启动的安装程序」开始
      ctx.rearmInstaller?.();
      rmSync(marker, { force: true });
      const applyLines = (): string[] => (ctx.mainLog?.() ?? []).filter((l) => l.includes('] apply: '));
      const n0 = applyLines().length;
      const card = await openConfirm(ctx);
      if (!card[0]) return [false, `确认卡没打开: ${card[1]}`];
      // 确认(渲染层发出第一次 apply-update);紧跟的这一次从页面里直接发,同一段脚本里、不等前一次的回话
      const again = (await js(`(function(){
        var btn=document.querySelector('${CARD} .update-confirm-restart'); if(!btn) return JSON.stringify({error:'no confirm button'});
        btn.click();
        return window.hmh.applyUpdate().then(function(r){ return JSON.stringify({reply:r}); }, function(e){ return JSON.stringify({error:String(e)}); });
      })()`)) as string;
      const written = await waitFile(ctx, marker);
      // 真启动了第二个的话,这时候它已经把第二份追加进 marker
      await ctx.sleep(800);
      const copies = written ? markerText(marker).split(/\r?\n/).filter((l) => l.trim() !== '') : [];
      const added = applyLines().slice(n0);
      const stillAlive = await alive(ctx);
      const reply = JSON.parse(again) as { reply?: { ok?: boolean; busy?: boolean }; error?: string };
      const busy = reply.reply?.ok === true && reply.reply.busy === true;
      return [written && copies.length === 1 && added.length === 1 && busy && stillAlive,
        `再发一次的回话: ${again}(busy=${busy}); marker 出现=${written} 份数=${copies.length}(内容: ${JSON.stringify(copies)}); 主进程日志里新增的 apply: ${added.length} 行 ${JSON.stringify(added)}; 应用存活=${stillAlive}`];
    });
  }

  /* ========== 4. 启动失败 ========== */
  await step('更新(UPD1):安装程序启动不了 → 应用不退出,胶囊变「没能启动安装程序」(可访问名带原因),⋯ 菜单那一项写全原因、点了打开详情;浮层里是原因 +「打开安装包所在位置」+「再试一次」(没有「重试」;设了替身时点它真的再启动一次)', async () => {
    let real = false;
    // 上一步启动成功之后闸一直占着(生产形态应用那时已经退出):这一步要走启动失败那条路,先把闸打开
    ctx.rearmInstaller?.();
    if (standIn !== '') {
      // 真的走一遍失败:把替身挪走,确认 → launchInstaller 拒绝(ENOENT)
      renameSync(standIn, `${standIn}.moved`);
      const card = await openConfirm(ctx);
      if (!card[0]) { renameSync(`${standIn}.moved`, standIn); return [false, `确认卡没打开: ${card[1]}`]; }
      await click(ctx, `${CARD} .update-confirm-restart`);
      real = true;
    } else {
      // 没有替身:主进程直发失败态(与真启动失败时主进程推来的一样)
      ctx.win.webContents.send('update:state', { ...READY, notes: '', downloaded: false, error: '没能启动安装程序(ENOENT)', launchError: 'ENOENT' });
    }
    const failed = await waitFor('launch-failed pill', failedPillIs(ZH), 6_000);
    const stillAlive = await alive(ctx);
    // ⋯ 菜单里那一项:文字是带原因的整句、恰好一项,点了打开详情浮层
    await click(ctx, '[data-testid="more-menu-btn"]');
    const opened = await waitFor('more menu', `return {ok: !!document.querySelector('${MORE} [role="menuitem"]'), detail:'open'};`, 2_000);
    let viaMenu = '⋯ 菜单没打开';
    if (opened[0]) {
      const items = JSON.parse((await js(`JSON.stringify([].slice.call(document.querySelectorAll('${MORE} [role="menuitem"]')).map(function(x){ return (x.textContent||'').replace(/\\s+/g,' ').trim(); }))`)) as string) as string[];
      const hit = items.filter((t) => t === ZH.failed);
      if (hit.length === 1) await js(`(function(){ var it=[].slice.call(document.querySelectorAll('${MORE} [role="menuitem"]')).find(function(x){ return (x.textContent||'').replace(/\\s+/g,' ').trim()===${JSON.stringify(ZH.failed)}; }); if(it) it.click(); return !!it; })()`);
      viaMenu = hit.length === 1 ? '恰有一项' : `这样的项 ${hit.length} 个:${items.join(' / ')}`;
      if (hit.length === 1) {
        const pop = await waitFor('failed detail via the more menu', `return {ok: !document.querySelector('${MORE}') && !!document.querySelector('${POP}'), detail: 'popover='+(document.querySelector('${POP}')?'open':'closed')};`, 4_000);
        viaMenu += `; 点它打开详情=${pop[0]}`;
      }
    }
    const look = await waitFor('launch-failed detail', failedPopoverIs(ZH), 4_000);
    const evidence = look[0] ? await settledShot(ctx, 'upd1-launch-failed.png') : '未截(浮层没通过检查)';
    if (standIn !== '') renameSync(`${standIn}.moved`, standIn);
    if (!look[0]) { await esc(ctx); return [false, `真的启动失败=${real}; ${failed[1]}; 应用存活=${stillAlive}; ⋯ 菜单: ${viaMenu}; ${look[1]}`]; }
    // 「再试一次」:替身回来了 → 真的再启动一次(marker 重新出现)
    let again = '没设替身,没点「再试一次」';
    let againOk = true;
    if (standIn !== '') {
      rmSync(marker, { force: true });
      await click(ctx, `${POP} .update-try-again`);
      const rewritten = await waitFile(ctx, marker);
      againOk = rewritten && await alive(ctx);
      again = `点「再试一次」→ marker 重新出现=${rewritten} 应用存活=${await alive(ctx)}`;
    }
    // 「打开安装包所在位置」:主进程记下的路径
    await esc(ctx).catch(() => undefined);
    const pop = await openPopover(ctx);
    const n0 = ctx.updateReveals?.().length ?? 0;
    await click(ctx, `${POP} .update-reveal`);
    const revealClosed = await waitFor('popover closed after reveal', `return {ok: !document.querySelector('${POP}'), detail: 'popover='+(document.querySelector('${POP}')?'open':'closed')};`, 4_000);
    const recorded = ctx.updateReveals?.() ?? [];
    const revealOk = standIn === '' ? true : recorded.length === n0 + 1 && recorded[recorded.length - 1] === standIn;
    return [failed[0] && stillAlive && viaMenu.startsWith('恰有一项') && viaMenu.endsWith('true') && look[0] && againOk && pop[0] && revealClosed[0] && revealOk,
      `真的启动失败=${real}; ${failed[1]}; 应用存活=${stillAlive}; ⋯ 菜单: ${viaMenu}; 浮层: ${look[1]}; ${again}; 「打开安装包所在位置」: 浮层收起=${revealClosed[0]} 主进程记下的路径是替身=${revealOk}; 证据图: ${evidence}`];
  });

  /* ========== 5. 窄窗(560×600,生产环境的最小窗口)+ 英文 ========== */
  await step('更新(UPD1):560×600 的窗口里确认卡收得下(卡与三个按钮都在窗口里、按钮不被裁切);英文:Restart & install update v0.3.0 / Windows 那句 / Later · Install manually · Restart & install', async () => {
    const [wasW, wasH] = ctx.win.getSize();
    const before: [number, number] = [wasW ?? 1280, wasH ?? 800];
    // 数 resize 事件:浮层一听 resize 就关(蓝本:锚点定格、不追随),缩窗后迟到的 resize 事件会把刚打开的浮层关掉
    await js(`(function(){ window.__uvResize=0; window.addEventListener('resize', function(){ window.__uvResize+=1; }); return true; })()`);
    const narrowed = await resize(ctx, 560, 600);
    const eventsAtReturn = (await js(`window.__uvResize`)) as number;
    // resize() 只等到 innerWidth 变了就返回,页面的 resize 事件这时候还没派发(实测:返回时 0 个)—— 等它到了、再留一点给尾随的
    await ctx.waitFor('resize event delivered', `return {ok: window.__uvResize >= 1, detail: 'events='+window.__uvResize};`, 3_000);
    await ctx.sleep(300);
    const eventsAfterSettle = (await js(`window.__uvResize`)) as number;
    const resizeNote = `resize 事件:resize() 返回时 ${eventsAtReturn} 个、等它送达后共 ${eventsAfterSettle} 个`;
    let narrowLook: Pair = [false, '没缩到 560×600,没量'];
    let narrowEvidence = '未截';
    if (narrowed[0]) {
      const ready = await showReady(ctx);
      const pillAt560 = (await js(`(function(){ var b=document.querySelector('${PILL}'), tb=document.querySelector('.titlebar'); if(!b) return 'no pill; merged='+(tb?tb.getAttribute('data-merged-update'):'?'); var r=b.getBoundingClientRect(); return 'pill '+Math.round(r.left)+','+Math.round(r.top)+' '+Math.round(r.width)+'x'+Math.round(r.height)+' display='+getComputedStyle(b).display; })()`)) as string;
      const card = ready[0] ? await openConfirm(ctx) : ready;
      if (!card[0]) {
        narrowLook = [false, `${pillAt560}; 窄窗里确认卡没打开: ${card[1]}`];
      } else {
        narrowLook = await waitFor('narrow confirm card', cardIs(ZH), 4_000);
        if (!narrowLook[0]) narrowLook = [false, `${pillAt560}; ${card[1]}; ${narrowLook[1]}`];
        else narrowLook = [true, `${pillAt560}; ${narrowLook[1]}`];
        if (narrowLook[0]) narrowEvidence = await settledShot(ctx, 'upd1-confirm-narrow.png');
        await esc(ctx);
      }
    }
    ctx.win.setSize(before[0], before[1]);
    const restored = await waitFor('window size restored', `return {ok: Math.abs(window.innerWidth-${before[0]})<=1 && Math.abs(window.innerHeight-${before[1]})<=1, detail: 'inner='+window.innerWidth+'x'+window.innerHeight};`, 5_000);
    const toEn = await setLanguage(ctx, 'English', 'New session');
    if (!toEn[0]) return [false, `窄窗 560×600: ${narrowed[1]}; ${resizeNote}; ${narrowLook[1]}; 还原窗口: ${restored[1]}; 切英文失败: ${toEn[1]}`];
    let enLook: Pair = [false, '没跑'];
    let enEvidence = '未截';
    let pillEn = '没出现';
    try {
      const ready = await showReady(ctx);
      pillEn = (await js(`(function(){ var b=document.querySelector('${PILL}'); return b ? b.textContent : 'none'; })()`)) as string;
      const card = ready[0] ? await openConfirm(ctx) : ready;
      if (!card[0]) enLook = [false, `英文确认卡没打开: ${card[1]}`];
      else {
        enLook = await waitFor('english confirm card', cardIs(EN), 4_000);
        if (enLook[0]) enEvidence = await settledShot(ctx, 'upd1-confirm-en.png');
        await esc(ctx);
      }
    } finally {
      const back = await setLanguage(ctx, '中文', '新建会话');
      if (!back[0]) enLook = [false, `${enLook[1]}; 切回中文失败: ${back[1]}`];
    }
    return [narrowed[0] && narrowLook[0] && restored[0] && enLook[0], `窄窗 560×600: ${narrowed[1]}; ${resizeNote}; ${narrowLook[1]}; 证据图: ${narrowEvidence}; 还原窗口: ${restored[1]}; 英文胶囊文字: ${pillEn}; ${enLook[1]}; 证据图: ${enEvidence}`];
  });

  await showNothing(ctx);
}
