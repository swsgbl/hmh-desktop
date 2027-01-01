/**
 * HMH Desktop — Electron 主进程(ADR-001/003/004)。
 *
 * 安全不变量(开发计划 M0 出口门 + Electron 官方安全清单):
 *  - renderer:contextIsolation + sandbox + 禁 nodeIntegration,严格 CSP;
 *  - 导航/新窗口一律拒绝(只加载我们自己的 renderer);
 *  - 每条 IPC 校验 sender 的顶层 frame URL 属于本应用,通道白名单;
 *  - host token 只存在于本进程与子进程 env,日志输出前先脱敏;
 *  - 单实例锁;退出时只停止自己 spawn 的 host(优雅→兜底 kill)。
 *
 * 阶段E(2026-10-10):main 持有 DesktopHostClient,SSE 信封流(event: hmh)
 * 经 50ms 批量推给 renderer;sendTask/approve/interrupt/sessions 全部转发
 * 给 host —— fake 与真实 hmharness desktop-host 走同一条代码路径。
 */
import { app, BrowserWindow, dialog, ipcMain, net, session, shell, Tray, Notification, Menu, nativeImage, nativeTheme } from 'electron';
import { join, dirname, basename, isAbsolute, resolve } from 'node:path';
import { existsSync, realpathSync, readFileSync } from 'node:fs';
import { createWriteStream } from 'node:fs';
import { writeFile, readFile, stat, rename } from 'node:fs/promises';
import { homedir, networkInterfaces, release } from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DesktopRuntimeSupervisor, DesktopHostClient, DesktopHttpError, envelopeFromFrame, fakeProbeModels, probeModels, type HostEndpoint, type HostState, type ProbeResult } from '@hmh-desktop/host-adapter';
import { isEventEnvelope, keyPageFor, parseProbeInput, type EventEnvelope } from '@hmh-desktop/contracts';
import { attachUiVerify, type UiVerifyHooks } from './uiverify.ts';
import { attachMaterialShots, type MaterialShotsApi } from './materialshots.ts';
import { attachVisualRegression } from './visualregression.ts';
import { chromeFor, windowBgFor, type MaterialTier } from './chrome.ts';
import { installTarget, resolveInstalledEntry, startCliInstall, type InstallProgress } from './installer.ts';
import { orderedCheckChannels, downloadCandidates, normalizeChannel, normalizeRelease, pickInstallerAsset, sizeMatches, summarizeCheckFailures, cmpVersion, type LatestRelease, type ReleaseAsset, type UpdateChannelId, type UpdateRepos } from './updater-channels.ts';
import { createForge, forgeFixtures, checkHost, checkRepo, checkState, type ForgeActionKind, type ForgeHost, type ForgeService } from './forge.ts';
import { resolveAttachedRuntime, resolveRuntime, type RuntimeFallback } from './runtime-resolve.ts';
import { AttachedRuntimeSupervisor } from './attached-host.ts';
import { streamChunkPayload } from './stream-chunk.ts';
import { buildInstallArgs, isPerMachineInstall, launchFailureCode, launchInstaller, uiverifyStandInArgs } from './update-apply.ts';

const here = import.meta.dirname ?? '.';
const isDev = process.env.HMH_DESKTOP_DEV === '1';
const rendererDevUrl = process.env.HMH_DESKTOP_RENDERER_URL ?? '';
const preloadPath = join(here, '../preload/index.cjs');
// 验收 / 导出系运行(UIVERIFY,以及经由它的结构导出与图库)关闭 Chromium 的原生窗口遮挡检测:共享桌面上被测窗口会被别的窗口
// 完全挡住,Chromium 随即判 hidden、停止出帧,scroll 事件不再派发(实测:visibility=hidden、4 秒出 1 帧;窗口置顶也挡不住)。
// 只影响带 HMH_DESKTOP_UIVERIFY 的测试运行,产品运行不变
if (process.env.HMH_DESKTOP_UIVERIFY === '1') app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

/* ---- 日志脱敏:token/authorization 永不进控制台 ---- */
const secrets: string[] = [];
function redact(s: string): string {
  let out = s;
  for (const sec of secrets) {
    if (sec.length >= 8) out = out.split(sec).join('[redacted]');
  }
  return out;
}
/** 验收可观测:UIVERIFY 下把主进程自己打出来的日志行留一份(驱动据此数「apply:」有几行)。 */
const uvLog: string[] = [];
function logInfo(tag: string, msg: string): void {
  const line = `[hmh-desktop:${tag}] ${redact(msg)}`;
  console.log(line);
  if (process.env.HMH_DESKTOP_UIVERIFY === '1') uvLog.push(line);
}
/** 安装程序正在启动(从这一次请求到进程创建成功 / 失败为止)。确认后到退出前的几十毫秒里再点一次胶囊 / ⋯ 菜单,不会启动第二个。 */
let launching = false;

/* ---- 单实例 ---- */
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  /* ---- host 监管 + 桥客户端 ---- */
  interface BridgeSnapshot {
    hostState: HostState;
    hostPort: number | null;
    hostVersion: string | null;
    lastError: string | null;
    mode: 'fake' | 'real';
    runtimeEntry: string | null;
  }
  /** 自己 spawn 的 host,或(dev 专用)附着上去的外部内核。 */
  let supervisor: DesktopRuntimeSupervisor | AttachedRuntimeSupervisor | null = null;
  let client: DesktopHostClient | null = null;
  /** 测试模式的收尾先停掉自己 spawn 的 host:app.exit 不发 before-quit,会绕过文件末尾那条「先停 host 再退」;
   *  host 子进程还活着时浏览器进程的收尾会间歇卡在它身上,直到子进程结束(2026-12-09 实测:停掉子进程后约 1s 内正常退出)。 */
  const stopHost = async (): Promise<void> => {
    if (supervisor !== null) await supervisor.stop().catch(() => undefined);
  };
  const exitTestMode = async (code: number): Promise<void> => {
    await stopHost();
    app.exit(code);
  };
  let bridge: BridgeSnapshot = { hostState: 'stopped', hostPort: null, hostVersion: null, lastError: null, mode: 'fake', runtimeEntry: null };
  /** 事件批量缓冲:高频 SSE 不逐条过 IPC,50ms 批量 flush(渲染不卡)。 */
  let eventBuffer: EventEnvelope[] = [];
  let flushTimer: NodeJS.Timeout | null = null;
  let sseAbort: AbortController | null = null;
  let lastEventId = '';
  /** 未知/畸形信封计数(SCHEMA_MISMATCH 面向诊断,不崩)。 */
  let droppedFrames = 0;

  function pushEvent(env: EventEnvelope): void {
    eventBuffer.push(env);
    if (eventBuffer.length > 2_000) eventBuffer.splice(0, eventBuffer.length - 2_000);
    if (flushTimer === null) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        const batch = eventBuffer;
        eventBuffer = [];
        for (const w of BrowserWindow.getAllWindows()) {
          if (!w.isDestroyed()) w.webContents.send('bridge:event-batch', batch);
        }
      }, 50);
    }
    notifyEvent(env);
  }

  /* ---- 系统托盘 + 通知(03 号 §一:桌面产品需要系统托盘、通知) ----
     审批等待必须打扰(用户必须决策);完成/失败仅在窗口失焦时提醒。 */
  const TRAY_ICON_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAR0lEQVR4nGNgQAPSsor/8WF09URrxGsQqZoxDIEJ6Dd+B2N0hbjEMWwn1QCwIYPTAFyYfgYMfBiQZADFCYkqSZnizERJdgYAlL5rsDc2aTcAAAAASUVORK5CYII=';
  let tray: Tray | null = null;
  const sendMenuAction = (a: string): void => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('menu:action', a);
    }
  };
  const mainWindow = (): BrowserWindow | undefined => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
  function focusMainWindow(): void {
    const win = mainWindow();
    if (win === undefined) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  function setupTray(): void {
    if (tray !== null) return;
    const icon = nativeImage.createFromDataURL(`data:image/png;base64,${TRAY_ICON_BASE64}`);
    tray = new Tray(icon);
    tray.setToolTip('HMH Desktop');
    tray.on('click', focusMainWindow);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '新建会话', click: (): void => sendMenuAction('new-session') },
      { label: '显示主窗口', click: focusMainWindow },
      { label: '手机远程控制', click: (): void => sendMenuAction('open-remote') },
      { label: '设置', click: (): void => sendMenuAction('open-settings') },
      { type: 'separator' },
      { label: '退出', click: (): void => { app.quit(); } },
    ]));
  }
  function notifyEvent(env: EventEnvelope): void {
    // 验收/截图/渲染探针/视觉回归模式静默(不往用户桌面弹测试通知)
    if (process.env.HMH_DESKTOP_UIVERIFY === '1' || process.env.HMH_DESKTOP_SNAPSHOT !== undefined || process.env.HMH_DESKTOP_RENDER_TEST === '1' || process.env.HMH_DESKTOP_VISREG === '1' || process.env.HMH_DESKTOP_MATERIAL_SHOTS !== undefined) return;
    if (!Notification.isSupported()) return;
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
    const focused = win?.isFocused() ?? false;
    const mk = (title: string, body: string): void => {
      const n = new Notification({ title, body, icon: nativeImage.createFromDataURL(`data:image/png;base64,${TRAY_ICON_BASE64}`) });
      n.on('click', focusMainWindow);
      n.show();
    };
    if (env.kind === 'approval.required') {
      const p = env.payload as { tool?: string };
      mk('HMH 需要审批', `${String(p.tool ?? '操作')} 等待你的批准`);
    } else if (env.kind === 'run.completed' && !focused) {
      mk('HMH 任务完成', `会话 ${env.sessionId} 的任务已完成`);
    } else if (env.kind === 'run.failed' && !focused) {
      mk('HMH 任务失败', `会话 ${env.sessionId} 的任务失败,点击查看`);
    }
  }

  /* ---- 窗口材质阶梯 + 标题栏 overlay(蓝本 §3 / §5.8)----
     隐藏式标题栏:原生窗口控制由 titleBarOverlay 提供,不自绘红绿灯。
     档位全自动,不许手动分支:① Win11 22H2+ 且系统透明效果开、应用开关关 → acrylic;
     ② 系统关闭透明效果(nativeTheme.prefersReducedTransparency)/ 应用内"减少透明度" /
     Win10 → 不透明;③ 旋钮 HMH_DESKTOP_MATERIAL=off|auto。
     Electron 44.7.0 实测(桌面级截图,证据 evidence/apple-design/material/):
     backgroundColor 带 alpha(#RRGGBB00)+ backgroundMaterial:'acrylic' 即透出系统材质,
     不需要 transparent:true;titleBarOverlay.color 必须全透明(#00000000),否则右上角
     原生窗口控制下面是一块不透明色块;关材质时必须同时把底色改回不透明——只关材质
     会得到整窗透视。官方文档:backgroundMaterial 取值 auto|none|mica|acrylic|tabbed,
     "including behind the non-client area","only supported on Windows 11 22H2 and up";
     backgroundColor 的 alpha "#AARRGGBB format is supported if transparent is set to true"
     (本机实测不设 transparent 也生效,故不加 transparent 以保持窗口类不变)。
     原生窗口控制条底色按 主题 × 材质档 取值,策略与实测依据见 ./chrome.ts。 */
  interface MaterialState { tier: MaterialTier; reduceTransparency: boolean; systemReduced: boolean; supported: boolean }
  const MATERIAL_KNOB = (process.env.HMH_DESKTOP_MATERIAL ?? 'auto').trim().toLowerCase() || 'auto';
  if (MATERIAL_KNOB !== 'off' && MATERIAL_KNOB !== 'auto') {
    logInfo('material', `unknown HMH_DESKTOP_MATERIAL="${MATERIAL_KNOB.slice(0, 20)}", using auto`);
  }
  let reduceTransparencyPref = false;
  let chromeDark = nativeTheme.shouldUseDarkColors;
  let acrylicAccepted = true; // setBackgroundMaterial 被平台拒绝后置 false,自动落到不透明档

  function windowsAcrylicSupported(): boolean {
    if (process.platform !== 'win32') return false;
    const build = Number(release().split('.')[2]);
    return Number.isInteger(build) && build >= 22621; // Windows 11 22H2
  }
  function materialState(): MaterialState {
    const systemReduced = nativeTheme.prefersReducedTransparency;
    const supported = windowsAcrylicSupported() && acrylicAccepted;
    const tier: MaterialTier = MATERIAL_KNOB === 'off' ? 'off'
      : supported && !systemReduced && !reduceTransparencyPref ? 'acrylic' : 'off';
    return { tier, reduceTransparency: reduceTransparencyPref, systemReduced, supported };
  }

  function applyMaterial(): void {
    let st = materialState();
    for (const w of BrowserWindow.getAllWindows()) {
      if (w.isDestroyed()) continue;
      try {
        // 先开材质再透明底、先不透明底再关材质:任何一帧都不出现"透明底 + 无材质"的透视窗
        if (st.tier === 'acrylic') w.setBackgroundMaterial('acrylic');
        w.setBackgroundColor(windowBgFor(chromeDark, st.tier));
        if (st.tier !== 'acrylic') w.setBackgroundMaterial('none');
        w.setTitleBarOverlay(chromeFor(chromeDark, st.tier));
      } catch (err) {
        acrylicAccepted = false;
        st = materialState();
        try {
          w.setBackgroundColor(windowBgFor(chromeDark, 'off'));
          w.setTitleBarOverlay(chromeFor(chromeDark, 'off'));
        } catch { /* 平台不支持 overlay:保持不透明窗口即可 */ }
        logInfo('material', `acrylic rejected by platform, falling back to opaque (${String(err).slice(0, 80)})`);
      }
      w.webContents.send('chrome:material', st);
    }
    logInfo('material', `tier=${st.tier} supported=${st.supported} systemReduced=${st.systemReduced} pref=${st.reduceTransparency} knob=${MATERIAL_KNOB}`);
  }
  nativeTheme.on('updated', () => { applyMaterial(); });

  /* ---- 本地偏好(userData/preferences.json;只存 UI 偏好,不进 runtime config) ---- */
  const prefsFile = (): string => join(app.getPath('userData'), 'preferences.json');
  async function loadPrefs(): Promise<{ reduceTransparency: boolean }> {
    try {
      const v = JSON.parse(await readFile(prefsFile(), 'utf8')) as { reduceTransparency?: unknown };
      return { reduceTransparency: v.reduceTransparency === true };
    } catch { return { reduceTransparency: false }; }
  }
  async function savePrefs(next: { reduceTransparency: boolean }): Promise<void> {
    await writeFile(prefsFile(), JSON.stringify(next, null, 2), 'utf8').catch(() => undefined);
  }

  /* ---- 应用内更新(2026-10-26:自研轻量更新器,零依赖;GitHub Releases 通道)
     流程:启动 30s 后静默检查 → fetch latest release tag → 比版本 → 后台流式
     下载 Setup exe 到临时目录(进度推送 renderer 横幅)→"重启更新"→ 确认卡 →
     启动安装程序、启动成功了才退出应用(下次启动即新版;UPD1)——全程不跳浏览器。
     2026-10-29 双通道根修(用户国内收不到推送):检查通道镜像回退链
     (直连 8s → gh-proxy → ghfast)+ 命中通道粘性记忆 + 下载同源优先。
     同日任务 13-C:atomgit 国内首选通道(链第二位,国内直连匿名可读)+ 流式
     下载进度 + 下载 size 校验 + "重启更新"非模态横幅(renderer)。
     旋钮:UPDATE_REPO / UPDATE_REPO_ATOMGIT 覆盖双仓;HMH_DESKTOP_UPDATE_FORCE_TAG
     非空 → 无视版本比较强制走更新流程(验收用,不重打包)。 */
  const UPDATE_REPOS: UpdateRepos = {
    github: process.env.UPDATE_REPO ?? 'swsgbl/hmh-desktop',
    atomgit: process.env.UPDATE_REPO_ATOMGIT ?? 'hongfu/hmh-desktop',
  };
  const UPDATE_FORCE_TAG = process.env.HMH_DESKTOP_UPDATE_FORCE_TAG ?? '';
  interface UpdateProgress { received: number; total: number; speedBps: number }
  /** launchError:安装程序没启动起来的原因(spawn 的 code;'' = 没有这种失败)。界面靠它把「没启动起来」与「检查失败」分开。 */
  interface UpdateState { checking: boolean; currentVersion: string; latest: string | null; notes: string; downloaded: boolean; error: string; channel: string; progress: UpdateProgress | null; launchError: string }
  let updateState: UpdateState = { checking: false, currentVersion: app.getVersion(), latest: null, notes: '', downloaded: false, error: '', channel: '', progress: null, launchError: '' };
  let installerPath: string | null = null;
  /** 验收替身:HMH_DESKTOP_UIVERIFY_INSTALLER=<cmd.exe 副本的路径>。设了它,「重启并安装」真的走 launchInstaller 去打这个替身,但应用不退出;只在 UIVERIFY 下认。
   *  UIVERIFY 下没设它时不启动任何东西 —— 连 --update-real 真下载下来的安装包也不启动:这一步修好之后,误点一步就会把开发机的 electron dist 装坏。 */
  const UIVERIFY_INSTALLER = process.env.HMH_DESKTOP_UIVERIFY === '1' ? (process.env.HMH_DESKTOP_UIVERIFY_INSTALLER ?? '') : '';
  const installerToLaunch = (): string | null => (process.env.HMH_DESKTOP_UIVERIFY === '1' ? (UIVERIFY_INSTALLER === '' ? null : UIVERIFY_INSTALLER) : installerPath);
  /** UIVERIFY 专用:「打开安装包所在位置」在验收下不开资源管理器,只记下要选中的安装包。 */
  const updateReveals: string[] = [];
  const bumpUpdate = (patch: Partial<UpdateState>): void => {
    updateState = { ...updateState, ...patch };
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('update:state', updateState);
    }
  };
  /** 通道粘性:上次成功命中的检查通道(userData/update-channel.json,与 runtime.json 同模式)。 */
  const updateChannelFile = (): string => join(app.getPath('userData'), 'update-channel.json');
  async function loadStickyChannel(): Promise<UpdateChannelId | null> {
    try {
      const v = JSON.parse(await readFile(updateChannelFile(), 'utf8')) as { channel?: unknown };
      return normalizeChannel(v.channel);
    } catch { return null; }
  }
  async function saveStickyChannel(id: UpdateChannelId): Promise<void> {
    await writeFile(updateChannelFile(), JSON.stringify({ channel: id }, null, 2), 'utf8').catch(() => undefined);
  }
  async function checkForUpdates(): Promise<UpdateState> {
    if (updateState.checking || updateState.downloaded) return updateState;
    bumpUpdate({ checking: true, error: '' });
    logInfo('update', `checking… (current v${app.getVersion()})${UPDATE_FORCE_TAG !== '' ? ` force-tag=${UPDATE_FORCE_TAG}` : ''}`);
    const failures: Array<{ label: string; reason: string }> = [];
    try {
      const sticky = await loadStickyChannel();
      const channels = orderedCheckChannels(sticky ?? undefined);
      for (const ch of channels) {
        let rel: LatestRelease | null = null;
        try {
          const r = await fetch(ch.apiUrl(UPDATE_REPOS), {
            headers: { 'user-agent': 'hmh-desktop-updater' },
            signal: AbortSignal.timeout(ch.timeoutMs),
          });
          if (!r.ok) { failures.push({ label: ch.label, reason: `HTTP ${r.status}` }); logInfo('update', `${ch.label} → HTTP ${r.status}`); continue; }
          // 镜像可能回 200 但内容非 JSON(HTML 错误页);GitHub 回对象、atomgit
          // 回数组——normalizeRelease 统一归一,形状不对按本通道失败回退
          rel = normalizeRelease(await r.json());
          if (rel === null) { failures.push({ label: ch.label, reason: '响应无 tag_name' }); logInfo('update', `${ch.label} → 无 tag_name`); continue; }
        } catch (err) {
          const e = err as { cause?: { code?: unknown } };
          const reason = err instanceof Error && err.name === 'TimeoutError'
            ? `超时(${Math.round(ch.timeoutMs / 1000)}s)`
            : String(e.cause?.code ?? err).slice(0, 60);
          failures.push({ label: ch.label, reason });
          logInfo('update', `${ch.label} → fail ${reason}`);
          continue;
        }
        const tag = rel.tag_name;
        logInfo('update', `latest=${tag} assets=${(rel.assets ?? []).length} via ${ch.label}${sticky === ch.id ? '(sticky)' : ''}`);
        await saveStickyChannel(ch.id); // 粘性:下次先试本通道
        bumpUpdate({ checking: false, latest: tag, notes: String(rel.body ?? '').slice(0, 600), channel: ch.id });
        // 有新版(或 FORCE_TAG 验收旋钮)且未下载过 → 后台下载安装包
        if ((UPDATE_FORCE_TAG !== '' || cmpVersion(app.getVersion(), tag) < 0) && !updateState.downloaded) {
          void downloadInstaller(rel.assets ?? [], tag);
        }
        return updateState;
      }
      const summary = summarizeCheckFailures(failures);
      logInfo('update', `check failed: all channels (${summary})`);
      bumpUpdate({ checking: false, error: `全部检查通道失败(${summary})`.slice(0, 200) });
    } catch (err) {
      logInfo('update', `check failed: ${String(err).slice(0, 140)}`);
      bumpUpdate({ checking: false, error: String(err).slice(0, 120) });
    }
    return updateState;
  }
  /** 后台流式下载安装包:分块写盘(112MB 不再整驻内存),进度(已下载/总字节/
   *  速度)经 update:state 推 renderer 横幅;落盘后按资产元数据 size 校验。 */
  async function downloadInstaller(assets: readonly ReleaseAsset[], tag: string): Promise<void> {
    try {
      const asset = pickInstallerAsset(assets);
      if (asset === null) { bumpUpdate({ error: 'release 无安装包资产' }); return; }
      const dest = join(app.getPath('temp'), asset.name);
      // 上次会话已把同版本安装包完整下到临时目录(size 对得上)→ 直接复用,
      // 不再拉 112MB;这就是"用户忽略横幅继续用,下次启动仍一键可装"的落地。
      try {
        const st = await stat(dest);
        if (sizeMatches(asset.size, st.size)) {
          installerPath = dest;
          bumpUpdate({ downloaded: true, progress: null });
          logInfo('update', `复用已下载 ${asset.name}(${Math.round(st.size / 1e6)}MB) → ${dest}`);
          return;
        }
      } catch { /* 不存在则正常下载 */ }
      // 下载候选链:atomgit 命中 → atomgit 直链/API 端点优先,GitHub 主仓镜像兜底
      const candidates = downloadCandidates({ channel: updateState.channel, tag, assetUrl: asset.browser_download_url, assetName: asset.name, repos: UPDATE_REPOS });
      let lastErr = '';
      for (const u of candidates) {
        try {
          logInfo('update', `trying ${new URL(u).host}…`);
          const r = await fetch(u, { signal: AbortSignal.timeout(900_000) });
          if (!r.ok) { lastErr = `HTTP ${r.status}`; logInfo('update', `→ HTTP ${r.status}`); continue; }
          if (r.body === null) { lastErr = '无响应体'; continue; }
          const total = Number(r.headers.get('content-length') ?? 0) > 0 ? Number(r.headers.get('content-length')) : asset.size;
          const destTmp = `${dest}.part`;
          const out = createWriteStream(destTmp);
          let received = 0;
          let lastBump = 0;
          const t0 = Date.now();
          const reader = r.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done === true || value === undefined) break;
            received += value.byteLength;
            out.write(value);
            // 进度节流:≤ 每 400ms 一帧,IPC 不洪泛;首块立即上报(总字节尽快可见)
            const now = Date.now();
            if (received === value.byteLength || now - lastBump > 400) {
              lastBump = now;
              bumpUpdate({ progress: { received, total, speedBps: Math.round(received / Math.max((now - t0) / 1000, 0.1)) } });
            }
          }
          await new Promise<void>((res, rej) => { out.end((err?: Error | null) => { if (err !== null && err !== undefined) rej(err); else res(); }); });
          if (received < 1_000_000) { lastErr = `内容异常(${received}B)`; logInfo('update', `→ ${lastErr}`); continue; }
          if (!sizeMatches(asset.size, received)) { lastErr = `size 不符(元数据 ${asset.size}B / 实收 ${received}B)`; logInfo('update', `→ ${lastErr}`); continue; }
          await rename(destTmp, dest);
          installerPath = dest;
          bumpUpdate({ downloaded: true, progress: null });
          logInfo('update', `已下载 ${asset.name}(${Math.round(received / 1e6)}MB) → ${dest}`);
          return;
        } catch (err) {
          const e = err as { cause?: { code?: unknown } };
          lastErr = String(e.cause?.code ?? err).slice(0, 80);
          logInfo('update', `→ fail ${lastErr}`);
          bumpUpdate({ progress: null });
        }
      }
      bumpUpdate({ error: `下载失败:全部下载通道失败(${lastErr})`.slice(0, 160), progress: null });
    } catch (err) {
      bumpUpdate({ error: `下载失败: ${String(err).slice(0, 120)}`, progress: null });
    }
  }
  /** 启动安装程序,启动成功了才退出应用(安装器带着 --updated:先等应用自己退出再动手)。参数与权限的规矩在 update-apply.ts。
   *  启动失败(安装包不在了、没有权限、被杀毒软件拦下…):留在应用里,状态改成失败并把原因推给界面。
   *  防重入:启动中再来请求直接回话 busy,不重复启动。 */
  function applyUpdate(): { ok: boolean; busy?: boolean } {
    const target = installerToLaunch();
    // 验收可观测:每次 apply 请求都留日志(没有可启动的安装包时点击"重启更新"
    // 不退出,UIVERIFY 断言"点击后进程存活"配合这行日志构成完整证据链)。
    logInfo('update', `apply requested (installer=${target === null ? 'none' : basename(target)})`);
    if (target === null) return { ok: false };
    if (launching) {
      logInfo('update', 'apply skipped: the installer is already being launched');
      return { ok: true, busy: true };
    }
    launching = true;
    void launchUpdate(target);
    return { ok: true };
  }
  async function launchUpdate(target: string): Promise<void> {
    try {
      const installDir = dirname(process.execPath);
      const installArgs = buildInstallArgs(installDir, isPerMachineInstall(installDir));
      logInfo('update', `apply: ${target} → ${installDir}`);
      const { child, spawned } = launchInstaller(spawn, target, UIVERIFY_INSTALLER !== '' ? uiverifyStandInArgs(target, installArgs) : installArgs);
      await spawned;
      child.unref();
    } catch (err) {
      // 启动失败:闸重新打开(可以再试一次),留在应用里
      const code = launchFailureCode(err);
      logInfo('update', `apply failed: ${code}`);
      bumpUpdate({ downloaded: false, error: `没能启动安装程序(${code})`, launchError: code, progress: null });
      launching = false;
      return;
    }
    // 启动成功:应用退出,闸就一直占着(生产形态下不会再有请求被处理)。验收形态应用不退出,由驱动在下一步之前重新打开闸
    if (UIVERIFY_INSTALLER !== '') return;
    app.exit(0);
  }

  /** 原生应用菜单栏:仅 Alt 呼出(autoHideMenuBar),保留系统级能力(剪贴板 / 窗口)与全部应用入口。
   *  应用内交互一律走 renderer 的自绘菜单(蓝本 §5.6;系统托盘菜单保持原生)。这里的快捷键只显示
   *  不注册(registerAccelerator: false)——真正的处理在 renderer 的 keydown,避免重复触发。 */
  function buildAppMenu(): void {
    const template: Array<Electron.MenuItemConstructorOptions> = [
      {
        label: '文件',
        submenu: [
          { label: '新建会话', accelerator: 'CmdOrCtrl+N', registerAccelerator: false, click: (): void => sendMenuAction('new-session') },
          { label: '设置…', accelerator: 'CmdOrCtrl+,', registerAccelerator: false, click: (): void => sendMenuAction('open-settings') },
          { label: '键盘快捷键', accelerator: 'CmdOrCtrl+/', registerAccelerator: false, click: (): void => sendMenuAction('shortcuts') },
          { type: 'separator' },
          { role: 'quit', label: '退出' },
        ],
      },
      {
        label: '编辑',
        submenu: [
          { role: 'undo', label: '撤销' },
          { role: 'redo', label: '重做' },
          { type: 'separator' },
          { role: 'cut', label: '剪切' },
          { role: 'copy', label: '复制' },
          { role: 'paste', label: '粘贴' },
          { role: 'selectAll', label: '全选' },
        ],
      },
      {
        label: '窗口',
        submenu: [
          { role: 'minimize', label: '最小化' },
          { role: 'zoom', label: '缩放' },
          { type: 'separator' },
          { role: 'close', label: '关闭' },
        ],
      },
      {
        label: '帮助',
        submenu: [
          { label: '手机远程控制', click: (): void => sendMenuAction('open-remote') },
          {
            label: '语言',
            submenu: [
              { label: '中文', click: (): void => sendMenuAction('locale-zh') },
              { label: 'English', click: (): void => sendMenuAction('locale-en') },
            ],
          },
          { type: 'separator' },
          {
            label: '检查更新…',
            click: (): void => {
              if (updateState.downloaded) { sendMenuAction('update-apply'); return; }
              void checkForUpdates().then((st) => {
                const newer = st.latest !== null && (cmpVersion(st.currentVersion, st.latest) < 0 || UPDATE_FORCE_TAG !== '');
                showInfoBox({
                  type: 'info',
                  title: '检查更新',
                  message: newer
                    ? `发现新版本 v${st.latest}!`
                    : (st.error !== '' ? `检查失败:${st.error}` : `已是最新版本(v${st.currentVersion})`),
                  detail: newer ? `${st.notes}\n\n安装包正在后台下载,完成后工具栏的更新胶囊可一键"重启更新"(无需打开下载页)。` : '',
                });
              });
            },
          },
          {
            label: '关于 HMH Desktop',
            click: (): void => {
              showInfoBox({
                type: 'info',
                title: '关于 HMH Desktop',
                message: 'HMH Desktop',
                detail: `app v${app.getVersion()} · 更新通道:${updateState.channel || '-'}\nruntime: hmharness ${bridge.hostVersion ?? '(未连接)'}${useBundledRuntime ? '(内置)' : ''}\n模式: ${bridge.mode === 'real' ? (useBundledRuntime ? '真实 hmharness(内置 runtime)' : '真实 hmharness(外部安装)') : '演示(假数据)'}\n\n与 CLI / TUI / 网页版共享同一 HMH_HOME。`,
              });
            },
          },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }
  /** 信息对话框(原生菜单栏的"关于 / 检查更新"用):有主窗口时挂在它上面(模态),没有就独立弹出。 */
  function showInfoBox(options: Electron.MessageBoxOptions): void {
    const win = mainWindow();
    if (win === undefined) void dialog.showMessageBox(options);
    else void dialog.showMessageBox(win, options);
  }

  /* ---- 手机远程控制(03 号:Web 7788 是浏览器/远程/手机入口,ADR-005:
     Desktop 不默认打开 LAN —— 这里是用户显式启动的入口) ---- */
  const WEB_PORT = 7788;
  async function probeWebRemote(): Promise<{ up: boolean; version: string }> {
    try {
      const r = await fetch(`http://127.0.0.1:${WEB_PORT}/api/state`, { signal: AbortSignal.timeout(1500) });
      if (!r.ok) return { up: false, version: '' };
      const d = (await r.json()) as { daemonVersion?: string };
      return { up: true, version: String(d.daemonVersion ?? '') };
    } catch { return { up: false, version: '' }; }
  }
  /** 开机自启是否已装(runtime web-daemon 的启动项文件存在性;0.23.37 新能力)。 */
  function webAutostartInstalled(): boolean {
    const home = process.env.HOME ?? '';
    const candidates = process.platform === 'win32'
      ? [join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'hmharness-web-daemon.cmd')]
      : process.platform === 'darwin'
        ? [join(home, 'Library', 'LaunchAgents', 'hmharness-web-daemon.plist')]
        : [join(home, '.config', 'systemd', 'user', 'hmharness-web-daemon.service')];
    return candidates.some((p) => { try { return existsSync(p); } catch { return false; } });
  }
  /** 手机可路由的 LAN IP(RFC1918,排除虚拟网卡)。 */
  function lanIpOf(): string {
    const VIRTUAL = /vmware|virtual|hyper-?v|vethernet|wsl|tailscale|loopback|bluetooth|vbox|docker|tap-|pseudo/i;
    const isRfc1918 = (a: string): boolean => /^10\./.test(a) || /^192\.168\./.test(a) || /^172\.(1[6-9]|2\d|3[01])\./.test(a);
    let lanIp = '';
    let fallback = '';
    for (const [name, list] of Object.entries(networkInterfaces())) {
      for (const n of list ?? []) {
        if (n.family !== 'IPv4' || n.internal || !isRfc1918(n.address)) continue;
        if (!VIRTUAL.test(name)) lanIp = lanIp || n.address;
        else fallback = fallback || n.address;
      }
    }
    return lanIp || fallback;
  }
  /** CLI 入口:源码 repo 布局(main.ts,经 tsx)或 npm 安装布局(dist/main.js
   *  直跑——从 runtime 入口上溯找 @hmharness/cli 包;嵌套/提升/源码三种布局通吃)。 */
  function cliEntryOf(): string {
    if (runtimeEntry === '' || runtimeEntry === null) return '';
    try {
      const p = join(repoRootOf(runtimeEntry), 'packages', 'cli', 'src', 'main.ts');
      if (existsSync(p)) return p;
    } catch { /* 非 repo 布局 */ }
    let dir = dirname(runtimeEntry);
    for (let i = 0; i < 8; i++) {
      if (existsSync(join(dir, 'dist', 'main.js')) && pkgNameAt(dir) === '@hmharness/cli') return join(dir, 'dist', 'main.js');
      if (basename(dir) === '@hmharness' && existsSync(join(dir, 'cli', 'dist', 'main.js'))) return join(dir, 'cli', 'dist', 'main.js');
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return '';
  }
  function runCli(args: string[]): void {
    const entry = cliEntryOf();
    if (entry === '') return;
    const isTs = entry.endsWith('.ts');
    const repo = repoRootOf(runtimeEntry ?? entry);
    const child = spawn(process.execPath, isTs ? ['--import', 'tsx', entry, ...args] : [entry, ...args], {
      cwd: isTs ? repo : dirname(entry),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
    child.unref();
  }

  function broadcastHostState(s: HostState, info: { restartCount: number; lastError?: string }): void {
    bridge = { ...bridge, hostState: s, hostPort: supervisor?.endpoint?.port ?? null, hostVersion: supervisor?.endpoint?.version ?? null };
    logInfo('host', `state=${s}${info.lastError !== undefined ? ` err=${info.lastError}` : ''}`);
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('bridge:host-state', s, info);
    }
  }

  /** SSE 流订阅:信封(event: hmh)批量推 renderer;高频 delta/line 原帧
   *  作为流块转发(renderer 拼接当前 assistant 占位)。断线自动重连。 */
  async function pumpEvents(): Promise<void> {
    if (client === null) return;
    for (;;) {
      const c = client;
      if (c === null) return;
      try {
        for await (const frame of c.rawEvents(lastEventId === '' ? undefined : lastEventId, sseAbort?.signal)) {
          if (frame.event === 'hmh') {
            const env = envelopeFromFrame(frame);
            if (env === null) {
              droppedFrames += 1;
              continue;
            }
            lastEventId = env.eventId;
            pushEvent(env);
          } else if (frame.event === 'delta' || frame.event === 'line' || frame.event === 'approvalDone') {
            const payload = streamChunkPayload(frame);
            if (payload === null) continue; // 畸形流块:跳过
            for (const w of BrowserWindow.getAllWindows()) {
              if (!w.isDestroyed()) w.webContents.send('bridge:stream-chunk', payload);
            }
          }
        }
        return; // 流正常结束(host 关闭)
      } catch {
        // 断线:短退避后重连(supervisor 可能正在重启 host)
        await new Promise((r) => setTimeout(r, 1_000));
        if (sseAbort?.signal.aborted) return;
      }
    }
  }

  /* ---- hmharness runtime 自动发现(2026-10-10 用户定调:装过 hmharness 的
     机器零配置直连,复用 CLI/TUI/web 7788 的同一 HMH_HOME——config/providers/
     会话历史天然共享)。v5.1 发现顺序:显式配置 > where hmh(源码 link 与
     @hmharness/cli npm 安装两种布局)> npm 全局根(同)> 向导安装目录
     ~/.hmharness-global > 常见源码位置。 */
  const runtimeConfigFile = (): string => join(app.getPath('userData'), 'runtime.json');
  /** runtime.json:{ entry(手动/向导选择的入口), demo(持久演示模式) }。 */
  async function loadRuntimeConfig(): Promise<{ entry: string; demo: boolean }> {
    try {
      const v = JSON.parse(await readFile(runtimeConfigFile(), 'utf8')) as { entry?: unknown; demo?: unknown };
      return {
        entry: typeof v.entry === 'string' && v.entry !== '' && isAbsolute(v.entry) ? v.entry : '',
        demo: v.demo === true,
      };
    } catch { return { entry: '', demo: false }; }
  }
  async function saveRuntimeConfig(cfg: { entry: string; demo: boolean }): Promise<void> {
    await writeFile(runtimeConfigFile(), JSON.stringify(cfg, null, 2), 'utf8').catch(() => undefined);
  }
  async function loadRuntimeEntryOverride(): Promise<string> {
    return (await loadRuntimeConfig()).entry;
  }
  async function saveRuntimeEntryOverride(entry: string): Promise<void> {
    await saveRuntimeConfig({ entry, demo: (await loadRuntimeConfig()).demo });
  }

  interface ExternalRuntime { entry: string; version: string; source: string }

  /** 读包版本(package.json 的 version 字段;失败空串)。 */
  function pkgVersionAt(dir: string): string {
    try {
      const v = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version?: unknown };
      return typeof v.version === 'string' ? v.version : '';
    } catch { return ''; }
  }
  /** 读包名(同上;@hmharness/cli 布局识别用)。 */
  function pkgNameAt(dir: string): string {
    try {
      const v = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: unknown };
      return typeof v.name === 'string' ? v.name : '';
    } catch { return ''; }
  }

  /** npm 安装的 @hmharness/cli → desktop-host 编译入口(嵌套与提升两种布局)。 */
  function entryFromCliDir(cliDir: string): string {
    const nested = join(cliDir, 'node_modules', '@hmharness', 'web', 'dist', 'desktop-host.js');
    if (existsSync(nested)) return nested;
    const hoisted = join(dirname(cliDir), 'web', 'dist', 'desktop-host.js');
    if (existsSync(hoisted)) return hoisted;
    return '';
  }

  /** 外部发现(供自动连接与向导检测页共用)。优先级:env > where hmh > npm
   *  全局根 > 向导安装目录 ~/.hmharness-global > 源码仓扫描;同一层内
   *  "已装 CLI(npm 布局)" 先于 "源码 repo 布局"。 */
  function detectExternalRuntime(): ExternalRuntime {
    // 1) 环境变量显式覆盖(高级用户)
    const envEntry = process.env.HMH_DESKTOP_REAL_ENTRY;
    if (envEntry !== undefined && envEntry !== '' && isAbsolute(envEntry)) {
      return { entry: envEntry, version: '', source: 'env' };
    }

    const whereRepos = new Set<string>();
    const whereClis: string[] = [];
    const npmRepos = new Set<string>();
    let npmCli = '';
    // 2) where hmh:npm link(源码根布局)与 @hmharness/cli npm 安装布局
    try {
      const out = execFileSync('where', ['hmh'], { encoding: 'utf8', timeout: 4_000, windowsHide: true });
      for (const line of out.split(/\r?\n/)) {
        const bin = line.trim();
        if (bin === '') continue;
        try {
          const binDir = dirname(bin);
          const linked = join(binDir, 'node_modules', 'hmharness');
          if (existsSync(linked)) whereRepos.add(realpathSync(linked));
          const cli = join(binDir, 'node_modules', '@hmharness', 'cli');
          if (existsSync(cli)) whereClis.push(cli);
        } catch { /* bin 布局不符,跳过 */ }
      }
    } catch { /* hmh 不在 PATH */ }
    // 3) npm 全局根(两种布局同 where)
    try {
      const out = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', timeout: 6_000, windowsHide: true });
      const root = out.trim();
      const linked = join(root, 'hmharness');
      if (existsSync(linked)) npmRepos.add(realpathSync(linked));
      const cli = join(root, '@hmharness', 'cli');
      if (existsSync(cli)) npmCli = cli;
    } catch { /* npm 不可用 */ }

    // 已装 CLI(@hmharness/cli npm 布局;desktop-host 为编译产物可直跑):
    // where(PATH 真相)> npm 全局根 > 向导安装目录
    for (const [cli, source] of [[whereClis[0] ?? '', 'where-hmh'], [npmCli, 'npm-global']] as Array<[string, string]>) {
      if (cli === '') continue;
      const entry = entryFromCliDir(cli);
      if (entry !== '') return { entry, version: pkgVersionAt(cli), source };
    }
    const wizardEntry = resolveInstalledEntry(installTarget());
    if (wizardEntry !== '') {
      return { entry: wizardEntry, version: pkgVersionAt(join(installTarget(), 'node_modules', '@hmharness', 'cli')), source: 'wizard-install' };
    }

    // 源码 repo 布局(where > npm 全局 > 常见源码位置;命中须有入口与依赖)
    const repos = new Set<string>([...whereRepos, ...npmRepos]);
    const bases = ['C:\\', 'D:\\', 'E:\\', 'F:\\', 'G:\\', 'H:\\', homedir(), join(homedir(), 'Developer')];
    for (const base of bases) {
      try {
        const p = resolve(base, 'hmharness');
        if (existsSync(p)) repos.add(p);
      } catch { /* 盘不存在 */ }
    }
    for (const repo of repos) {
      const entry = join(repo, 'packages', 'web', 'src', 'desktop-host.ts');
      if (existsSync(entry) && existsSync(join(repo, 'node_modules'))) {
        return { entry, version: pkgVersionAt(repo), source: 'source-repo' };
      }
    }
    return { entry: '', version: '', source: '' };
  }

  function detectRealEntry(): string {
    return detectExternalRuntime().entry;
  }

  /** 解析 runtime 入口所属的 hmharness 仓库根(packages/web/src|dist 上溯)。 */
  function repoRootOf(entry: string): string {
    let dir = dirname(entry);
    for (let i = 0; i < 6; i++) {
      if (existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'packages', 'web'))) return dir;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return dirname(entry);
  }

  let runtimeEntry = ''; // 当前实际使用的真实 runtime 入口(''=未接)
  let useBundledRuntime = false; // v5:是否在用内置 runtime(关于/面板标注)
  let runtimeFallback: RuntimeFallback | null = null; // 保存的入口失效后改道的记录(进程内,供界面说明)

  /** 内置 runtime(v5 开箱即用):打包后随 extraResources 平铺在 resources/;
     dev 用仓库内构建产物(scripts/bundle-runtime.mjs)。自包含单文件,无 tsx、
     无 repo node_modules 依赖。 */
  function bundledRuntimePath(repoRoot: string): string {
    return join(app.isPackaged ? process.resourcesPath : join(repoRoot, 'apps', 'desktop', 'resources'), 'runtime', 'runtime.cjs');
  }

  /** 内置 runtime 元信息(向导"内置精简内核"选项的版本标注)。 */
  function bundledRuntimeInfo(): { ready: boolean; version: string } {
    const repoRoot = join(here, '..', '..', '..', '..');
    const p = bundledRuntimePath(repoRoot);
    let version = '';
    try {
      const v = JSON.parse(readFileSync(join(dirname(p), 'package.json'), 'utf8')) as { version?: unknown };
      version = typeof v.version === 'string' ? v.version : '';
    } catch { /* 元数据缺失则只报 ready */ }
    return { ready: existsSync(p), version };
  }

  /** npm 是否在 PATH(向导选择页 ① 的安装方式标注;where 快探,不做完整探测)。 */
  function npmOnPath(): boolean {
    try {
      execFileSync('where', ['npm'], { encoding: 'utf8', timeout: 4_000, windowsHide: true });
      return true;
    } catch { return false; }
  }

  /* ---- 首启安装向导状态(v5.1) ---- */
  const wizardFile = (): string => join(app.getPath('userData'), 'wizard.json');
  async function loadWizardState(): Promise<{ done: boolean; choice: string }> {
    try {
      const v = JSON.parse(await readFile(wizardFile(), 'utf8')) as { done?: unknown; choice?: unknown };
      return { done: v.done === true, choice: typeof v.choice === 'string' ? v.choice : '' };
    } catch { return { done: false, choice: '' }; }
  }
  async function saveWizardState(choice: string): Promise<void> {
    await writeFile(wizardFile(), JSON.stringify({ done: true, choice }, null, 2), 'utf8').catch(() => undefined);
  }
  /** 向导自动弹出抑制:测试/开发环境不弹(UIVERIFY/SNAPSHOT/RENDER_TEST/
   *  DOMPROBE/SECURITY_TEST/FAKE/dev);HMH_DESKTOP_WIZARD_FORCE=1 强制弹(验收)。 */
  function wizardSuppressed(): boolean {
    if (process.env.HMH_DESKTOP_WIZARD_FORCE === '1') return false;
    return isDev
      || process.env.HMH_DESKTOP_UIVERIFY === '1'
      || process.env.HMH_DESKTOP_SNAPSHOT !== undefined
      || process.env.HMH_DESKTOP_VISREG === '1'
      || process.env.HMH_DESKTOP_RENDER_TEST === '1'
      || process.env.HMH_DESKTOP_DOMPROBE === '1'
      || process.env.HMH_DESKTOP_SECURITY_TEST === '1'
      || process.env.HMH_DESKTOP_FAKE === '1';
  }

  /** host 就绪(首次启动、crash 自愈后的重启、或 dev 附着成功):端口/token 都是新的,
      重建桥客户端并重新订阅 SSE(renderer 的 EventStore 靠 eventId 去重)。 */
  function onHostReady(ep: HostEndpoint, real: boolean): void {
    client = new DesktopHostClient(`http://127.0.0.1:${ep.port}`, ep.token);
    sseAbort?.abort();
    sseAbort = new AbortController();
    lastEventId = '';
    void pumpEvents();
    logInfo('host', `bridge ready on 127.0.0.1:${ep.port} (runtime ${ep.version}, mode ${bridge.mode}${real ? `, entry=${runtimeEntry}${useBundledRuntime ? ' [bundled]' : ''}` : ''})`);
  }

  function noteHostStartFailure(err: unknown): void {
    const detail = (() => { try { return JSON.stringify(err); } catch { return String(err); } })().slice(0, 400);
    bridge = { ...bridge, hostState: 'failed', lastError: detail };
    logInfo('host', `start failed: ${detail}`);
  }

  /** 发现顺序:显式覆盖(含向导选择:外部入口/内置路径/演示)> 内置开关
     (HMH_DESKTOP_BUNDLED=1)> 外部发现(dev 相邻仓库 / where hmh / npm 全局 /
     向导安装目录 / 源码位置)> 内置兜底。外部优先=老用户继续用自己装的版本;
     内置=新机器装完直连真实内核。HMH_DESKTOP_FAKE=1 或 runtime.json demo=true
     (向导"演示模式"选择,持久)进演示。保存的入口已不存在时不进演示:
     丢弃它、按原顺序重新解析,并把修正结果落盘(runtime-resolve.ts)。 */
  async function startHost(): Promise<void> {
    const repoRoot = join(here, '..', '..', '..', '..'); // apps/desktop/dist-electron/main → repo root
    const packaged = app.isPackaged;
    // dev 专用(WDRV1):附着到一个已经在运行的内核,不 spawn。值不合法时拒绝启动任何内核 ——
    // 悄悄忽略会回落到下面的正常解析,那样对着的就是用户的真实 ~/.hmharness。
    const attach = resolveAttachedRuntime(packaged, process.env.HMH_DESKTOP_DEV_RUNTIME);
    if (attach.kind !== 'off') {
      if (attach.kind === 'invalid') {
        bridge = { ...bridge, hostState: 'failed', lastError: `HMH_DESKTOP_DEV_RUNTIME rejected: ${attach.reason}` };
        logInfo('host', `HMH_DESKTOP_DEV_RUNTIME rejected: ${attach.reason} - not starting any host`);
        return;
      }
      runtimeEntry = attach.baseUrl;
      bridge = { ...bridge, mode: 'real', runtimeEntry: `${attach.baseUrl} (attached)` };
      supervisor = new AttachedRuntimeSupervisor(
        { onStateChange: broadcastHostState, onReady: (ep) => onHostReady(ep, true) },
        { baseUrl: attach.baseUrl, port: attach.port, token: process.env.HMH_DESKTOP_DEV_RUNTIME_TOKEN ?? '' },
      );
      try {
        await supervisor.start();
      } catch (err) {
        noteHostStartFailure(err);
      }
      return;
    }
    const cfg = await loadRuntimeConfig();
    const plan = resolveRuntime({
      forceFake: process.env.HMH_DESKTOP_FAKE === '1' || cfg.demo,
      forceBundled: process.env.HMH_DESKTOP_BUNDLED === '1',
      savedEntry: cfg.entry,
      packaged,
      adjacent: join(repoRoot, '..', 'hmharness', 'packages', 'web', 'src', 'desktop-host.ts'),
      bundled: bundledRuntimePath(repoRoot),
      exists: existsSync,
      detectExternal: detectRealEntry,
      log: (m) => logInfo('host', m),
    });
    if (plan.persist !== null) await saveRuntimeConfig(plan.persist);
    const entry = plan.entry;
    const useReal = plan.mode === 'real';
    runtimeEntry = entry;
    useBundledRuntime = plan.bundled;
    runtimeFallback = plan.fallback;
    bridge = {
      ...bridge,
      mode: plan.mode,
      runtimeEntry: useReal ? (useBundledRuntime ? `${entry} (bundled)` : entry) : null,
    };
    let spec: { command: string; args: string[]; env: Record<string, string>; cwd?: string };
    if (useBundledRuntime) {
      spec = {
        command: process.execPath,
        args: [entry], // 自包含单文件:electron-as-node 直跑,无 tsx 无 repo
        env: { ELECTRON_RUN_AS_NODE: '1' },
      };
    } else if (useReal && entry.endsWith('.js')) {
      spec = {
        command: process.execPath,
        args: [entry], // npm 安装的编译产物:ESM 依赖按文件位置解析,直跑即可
        cwd: dirname(entry),
        env: { ELECTRON_RUN_AS_NODE: '1' },
      };
    } else if (useReal) {
      const repo = repoRootOf(entry);
      spec = {
        command: process.execPath,
        args: ['--import', 'tsx', entry],
        cwd: repo, // bare 'tsx' 与 workspace 依赖都从 repo 的 node_modules 解析
        env: { ELECTRON_RUN_AS_NODE: '1' },
      };
    } else if (packaged) {
      spec = {
        command: process.execPath,
        args: [join(process.resourcesPath, 'fake-host.cjs')],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      };
    } else {
      spec = {
        command: process.execPath,
        // 直接走包真实路径(node_modules 里的 workspace junction 会被 ESM
        // realpath 化,导致 fake-host 的 argv[1]/import.meta.url 匹配失效)
        args: ['--import', 'tsx', join(repoRoot, 'packages', 'host-adapter', 'src', 'fake-host.ts')],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      };
    }
    supervisor = new DesktopRuntimeSupervisor(spec, {
      onStateChange: broadcastHostState,
      // 首次启动与 crash 自愈后的重启都会走这里
      onReady: (ep) => onHostReady(ep, useReal),
    });
    try {
      await supervisor.start();
    } catch (err) {
      noteHostStartFailure(err);
    }
  }

  /* ---- IPC 白名单 + sender 校验 ---- */
  const allowedOrigins = new Set<string>(
    isDev && rendererDevUrl
      ? [rendererDevUrl]
      : [pathToFileURL(join(here, '..', '..', 'dist-renderer', 'index.html')).href],
  );

  function senderTrusted(senderFrame: Electron.WebFrameMain | null | undefined): boolean {
    if (senderFrame === null || senderFrame === undefined) return false;
    let top: Electron.WebFrameMain | null = senderFrame;
    while (top?.parent !== null && top?.parent !== undefined) top = top.parent;
    const url = top?.url ?? '';
    for (const origin of allowedOrigins) {
      if (url === origin || url.startsWith(`${origin}/`) || url.startsWith(`${origin}?`)) return true;
    }
    return false;
  }

  /** 需要 host 就绪的 IPC handler 公共壳:未就绪返回结构化错误。 */
  function hostCall<T>(event: Electron.IpcMainInvokeEvent, fn: (c: DesktopHostClient) => Promise<T>): Promise<T | { error: string; code: string }> {
    if (!senderTrusted(event.senderFrame)) return Promise.resolve({ error: 'untrusted sender', code: 'FORBIDDEN' });
    if (client === null || bridge.hostState !== 'ready') {
      return Promise.resolve({ error: `host not ready (${bridge.hostState})`, code: 'HOST_NOT_READY' });
    }
    return fn(client).catch((err: unknown) => {
      const detail = (() => { try { return JSON.stringify(err); } catch { return String(err); } })().slice(0, 300);
      return { error: detail, code: 'BRIDGE_ERROR' };
    });
  }

  /* ---- 仓库面板服务(任务 14-B)----
   * gh/ag CLI 的 main 侧封装;UIVERIFY fake 模式全量走 fixture(不碰磁盘/网络/凭据)。
   * 登录行经 forge:login-line 推给全部窗口;URL 外开走 shell.openExternal。 */
  let wsRootsCache: string[] = [];
  let realForge: ForgeService | null = null;
  // UIVERIFY_FORGE=real:UIVERIFY 框架内跑真实 gh/ag 冒烟(只读),forge 不走 fixture
  const forgeFixtureOff = process.env.HMH_DESKTOP_UIVERIFY_FORGE === 'real';
  const fixtureForge: ForgeService = (() => {
    const f = forgeFixtures();
    return {
      status: async () => f.status,
      repos: async (host) => ({ ok: true as const, data: f.repos(host) }),
      prs: async () => ({ ok: true as const, data: f.prs }),
      issues: async () => ({ ok: true as const, data: f.issues }),
      releases: async () => ({ ok: true as const, data: f.releases }),
      action: async () => f.action,
      login: async () => f.login,
      resolve: () => f.resolve,
    };
  })();
  function forgeSvc(): ForgeService {
    if (process.env.HMH_DESKTOP_UIVERIFY === '1' && !forgeFixtureOff) return fixtureForge;
    if (realForge === null) {
      realForge = createForge(undefined, {
        allowedRoots: () => wsRootsCache,
        onLoginLine: (host, line) => {
          logInfo('forge', `${host} login: ${line.slice(0, 160)}`);
          for (const w of BrowserWindow.getAllWindows()) {
            if (!w.isDestroyed()) w.webContents.send('forge:login-line', host, line);
          }
        },
        openExternal: (url) => { void shell.openExternal(url); },
      });
    }
    return realForge;
  }

  /** 模型服务配置(KEY1)的探测:假主机模式用替身(不联网),真实模式发一次 GET。全应用只有这一处为探测发请求。 */
  const runProviderProbe = (baseUrl: string, apiKey: string): Promise<ProbeResult> =>
    (bridge.mode === 'fake' ? fakeProbeModels : probeModels)(net.fetch, baseUrl, apiKey);
  /** 探测与密钥页外开的执行点:验收(UIVERIFY)把它们换成计数替身 —— 链接不真的打开浏览器,还能数出「不许的地址一次都没探测」。 */
  const keySetup = {
    probe: runProviderProbe,
    openKeyPage: (url: string): void => { void shell.openExternal(url); },
  };

  function registerIpc(): void {
    ipcMain.handle('bridge:get-state', (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender' };
      return { ...bridge, droppedFrames, material: materialState(), appVersion: app.getVersion(), runtimeFallback };
    });

    ipcMain.handle('bridge:sessions', (event) =>
      hostCall(event, (c) => c.getJson<{ sessions: Array<{ id: string; title: string; task: string; outcome: string; turns: number; toolUses: number; time: string; cwd: string; createdAt: string; updatedAt: string }> }>('/api/sessions?limit=100')));

    ipcMain.handle('bridge:send-task', (event, text: unknown, sessionId: unknown, mode: unknown, attachments: unknown, images: unknown) => {
      const task = typeof text === 'string' ? text.slice(0, 20_000) : '';
      const sid = typeof sessionId === 'string' ? sessionId.slice(0, 80) : '';
      const m = mode === 'auto' || mode === 'yolo' ? mode : 'ask';
      // 附件:后端授权 DTO 的绝对路径(@ 选择器/📎 上传只来自本地文件系统)
      const atts = Array.isArray(attachments) ? attachments.filter((a): a is string => typeof a === 'string').slice(0, 10) : [];
      // 图片:runtime vision 链协议 {name, dataUrl} base64(≤3 张 ≤6MB,renderer 生成)
      const imgs = Array.isArray(images)
        ? images
            .filter((im): im is { name: string; dataUrl: string } =>
              typeof im === 'object' && im !== null && typeof (im as { name?: unknown }).name === 'string' && typeof (im as { dataUrl?: unknown }).dataUrl === 'string')
            .slice(0, 3)
            .map((im) => ({ name: im.name.slice(0, 120), dataUrl: im.dataUrl.slice(0, 8_500_000) }))
        : [];
      if (task === '' || sid === '') return Promise.resolve({ ok: false, code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.postJson<{ ok: boolean; runId?: string }>('/api/task', { text: task, sessionId: sid, mode: m, attachments: atts, images: imgs }));
    });

    // ---- 模型切换(runtime POST /api/model:切 chat 路由,config 即时生效) ----
    ipcMain.handle('bridge:model-set', (event, name: unknown) => {
      const n = typeof name === 'string' ? name.trim().slice(0, 80) : '';
      if (n === '') return Promise.resolve({ error: 'name required', code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.postJson<{ ok: boolean; model?: string }>('/api/model', { name: n }));
    });

    // ---- 应用内更新(GitHub Releases;自研零依赖更新器) ----
    ipcMain.handle('bridge:check-update', async (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      return checkForUpdates();
    });
    // 界面先弹确认卡,确认后才到这里;这里立刻回话(安装程序启动中再来 = busy),安装程序启动成功后应用自己退出(回话与否都不影响)
    ipcMain.handle('bridge:apply-update', (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      if (installerToLaunch() === null) return { error: 'no installer downloaded', code: 'HOST_NOT_READY' };
      return applyUpdate();
    });
    // 「打开安装包所在位置」(杀毒软件拦截、权限被拒时的出路):在资源管理器里选中已下载的安装包
    ipcMain.handle('update:reveal', (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const target = installerToLaunch();
      if (target === null) return { error: 'no installer downloaded', code: 'HOST_NOT_READY' };
      // 安装包已经不在了(临时目录被清、启动失败就是 ENOENT 的那种):资源管理器里没东西可选,如实回错误,界面说一声
      if (!existsSync(target)) return { error: 'installer file is missing', code: 'HOST_NOT_READY' };
      if (process.env.HMH_DESKTOP_UIVERIFY === '1') updateReveals.push(target);
      else shell.showItemInFolder(target);
      return { ok: true };
    });

    // ---- 标题栏主题同步(overlay 符号色与不透明回退色随主题)+ 材质开关 ----
    ipcMain.handle('bridge:chrome-theme', (event, dark: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      chromeDark = dark === true;
      applyMaterial();
      return { ok: true };
    });
    ipcMain.handle('bridge:set-reduce-transparency', async (event, enabled: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      if (typeof enabled !== 'boolean') return { error: 'enabled must be a boolean', code: 'BAD_REQUEST' };
      reduceTransparencyPref = enabled;
      await savePrefs({ reduceTransparency: enabled });
      applyMaterial();
      return { ok: true, material: materialState() };
    });

    // ---- 手机远程控制(7788 web 守护;用户显式启动,ADR-005 不默认开 LAN) ----
    ipcMain.handle('bridge:remote-web-status', async (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const p = await probeWebRemote();
      return { up: p.up, version: p.version, lanIp: lanIpOf(), port: WEB_PORT, available: cliEntryOf() !== '', autostart: webAutostartInstalled() };
    });
    // ---- 开机自启(0.23.37 web install-daemon/uninstall-daemon;登录即守护在线) ----
    ipcMain.handle('bridge:remote-web-autostart', async (event, enabled: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      if (cliEntryOf() === '') return { error: 'no hmharness runtime detected', code: 'HOST_NOT_READY' };
      runCli(['web', enabled === true ? 'install-daemon' : 'uninstall-daemon']);
      // install-daemon 立即拉起守护:轮询确认;uninstall 即时生效
      if (enabled === true) {
        for (let i = 0; i < 50; i++) {
          await new Promise((r) => setTimeout(r, 500));
          if ((await probeWebRemote()).up) return { ok: true, autostart: webAutostartInstalled() };
        }
        return { error: 'daemon did not come up within 25s', code: 'RUNTIME_CRASHED' };
      }
      return { ok: true, autostart: webAutostartInstalled() };
    });
    ipcMain.handle('bridge:remote-web-start', async (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      if (cliEntryOf() === '') return { error: 'no hmharness runtime detected', code: 'HOST_NOT_READY' };
      if ((await probeWebRemote()).up) {
        return { ok: true, already: true, lanUrl: `http://${lanIpOf() || '127.0.0.1'}:${WEB_PORT}` };
      }
      runCli(['web', 'start', '--exposure=lan']);
      // 守护进程冷启动(tsx 编译整套 CLI):轮询 25s
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 500));
        if ((await probeWebRemote()).up) {
          return { ok: true, lanUrl: `http://${lanIpOf() || '127.0.0.1'}:${WEB_PORT}` };
        }
      }
      return { error: 'web daemon did not come up within 25s (see HMH_HOME/web.log)', code: 'RUNTIME_CRASHED' };
    });
    ipcMain.handle('bridge:remote-web-stop', async (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      runCli(['web', 'stop']);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 400));
        if (!(await probeWebRemote()).up) return { ok: true };
      }
      const still = (await probeWebRemote()).up;
      return still ? { error: 'still running', code: 'BRIDGE_ERROR' } : { ok: true };
    });

    // ---- 📎 文件上传(本地多选;runtime 校验 insideWs,工作区外文件会被 400) ----
    ipcMain.handle('bridge:pick-files', async (event, title: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
      if (win === undefined) return { error: 'no window', code: 'BRIDGE_ERROR' };
      const r = await dialog.showOpenDialog(win, {
        title: typeof title === 'string' && title !== '' ? title.slice(0, 120) : '选择要附加的文件(可多选)',
        properties: ['openFile', 'multiSelections'],
      });
      if (r.canceled || r.filePaths.length === 0) return { ok: false, canceled: true };
      return { ok: true, paths: r.filePaths.slice(0, 10) };
    });

    // ---- 📁 目录选择(工作区添加的浏览按钮;原生 chooser) ----
    ipcMain.handle('bridge:pick-directory', async (event, title: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
      if (win === undefined) return { error: 'no window', code: 'BRIDGE_ERROR' };
      const r = await dialog.showOpenDialog(win, {
        title: typeof title === 'string' && title !== '' ? title.slice(0, 120) : '选择文件夹',
        properties: ['openDirectory'],
      });
      if (r.canceled || r.filePaths[0] === undefined) return { ok: false, canceled: true };
      return { ok: true, path: r.filePaths[0] };
    });

    // ---- @ 附件:工作区文件搜索(runtime 授权的路径来源) ----
    ipcMain.handle('bridge:fs-search', (event, q: unknown) => {
      const query = typeof q === 'string' ? q.slice(0, 200) : '';
      if (query === '') return Promise.resolve({ results: [] });
      return hostCall(event, (c) => c.getJson<{ results: Array<{ rel: string; path: string }> }>(`/api/fs/search?q=${encodeURIComponent(query)}`));
    });

    ipcMain.handle('bridge:approve', (event, granted: unknown, sessionId: unknown) =>
      hostCall(event, (c) => c.postJson<{ ok: boolean }>('/api/approve', {
        granted: granted === true,
        sessionId: typeof sessionId === 'string' ? sessionId.slice(0, 80) : '',
      })));

    ipcMain.handle('bridge:interrupt', (event, sessionId: unknown) =>
      hostCall(event, (c) => c.postJson<{ ok: boolean }>('/api/interrupt', {
        sessionId: typeof sessionId === 'string' ? sessionId.slice(0, 80) : '',
      })));

    // ---- M4:工作区文件面(路径授权在 runtime:insideWs 校验) ----
    ipcMain.handle('bridge:fs-list', (event, path: unknown) => {
      const p = typeof path === 'string' ? path.slice(0, 1000) : '';
      return hostCall(event, (c) => c.getJson<Record<string, unknown>>(`/api/fs?files=1${p !== '' ? `&path=${encodeURIComponent(p)}` : ''}`));
    });

    ipcMain.handle('bridge:fs-read', (event, path: unknown) => {
      const p = typeof path === 'string' ? path.slice(0, 1000) : '';
      if (p === '') return Promise.resolve({ error: 'path required', code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.getJson<Record<string, unknown>>(`/api/fs/read?path=${encodeURIComponent(p)}`));
    });

    ipcMain.handle('bridge:inject', (event, text: unknown, sessionId: unknown) => {
      const t = typeof text === 'string' ? text.slice(0, 20_000) : '';
      const sid = typeof sessionId === 'string' ? sessionId.slice(0, 80) : '';
      if (t === '' || sid === '') return Promise.resolve({ ok: false, code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.postJson<{ ok: boolean }>('/api/inject', { text: t, sessionId: sid }));
    });

    // ---- 会话导出(export.md → 保存对话框;文件写入只在 main) ----
    ipcMain.handle('bridge:export-session', async (event, id: unknown, title: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const sid = typeof id === 'string' ? id.replace(/[^a-zA-Z0-9_:.@-]/g, '').slice(0, 80) : '';
      if (sid === '') return { error: 'id required', code: 'BAD_REQUEST' };
      if (client === null || bridge.hostState !== 'ready') return { error: `host not ready (${bridge.hostState})`, code: 'HOST_NOT_READY' };
      try {
        const md = await client.getText(`/api/sessions/${encodeURIComponent(sid)}/export.md`);
        const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
        if (win === undefined) return { error: 'no window', code: 'BRIDGE_ERROR' };
        const r = await dialog.showSaveDialog(win, {
          title: typeof title === 'string' && title !== '' ? title.slice(0, 80) : '导出会话',
          defaultPath: `hmh-${sid}.md`,
          filters: [{ name: 'Markdown', extensions: ['md'] }],
        });
        if (r.canceled || r.filePath === undefined || r.filePath === '') return { ok: false, canceled: true };
        await writeFile(r.filePath, md, 'utf8');
        logInfo('export', `session ${sid} → ${r.filePath}`);
        return { ok: true, path: r.filePath };
      } catch (err) {
        const detail = (() => { try { return JSON.stringify(err); } catch { return String(err); } })().slice(0, 300);
        return { error: detail, code: 'BRIDGE_ERROR' };
      }
    });

    // ---- 审批模式读写(权威在 runtime config;切换必须显式) ----
    ipcMain.handle('bridge:approval-get', (event) =>
      hostCall(event, (c) => c.getJson<{ settings?: { approval?: string } }>('/api/state')));

    ipcMain.handle('bridge:approval-set', (event, mode: unknown) => {
      const m = mode === 'auto' ? 'auto' : mode === 'ask' ? 'ask' : '';
      if (m === '') return Promise.resolve({ error: 'mode must be ask|auto', code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.postJson<{ ok: boolean }>('/api/config', { approval: m }));
    });

    // ---- hmharness runtime 连接(自动发现 + 手动覆盖 + 热切换) ----
    ipcMain.handle('bridge:runtime-info', async (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const d = detectExternalRuntime();
      const cfg = await loadRuntimeConfig();
      return {
        mode: bridge.mode,
        runtimeEntry: bridge.runtimeEntry,
        override: cfg.entry,
        demo: cfg.demo,
        detected: d.entry,
        detectedVersion: d.version,
        detectedSource: d.source,
      };
    });

    ipcMain.handle('bridge:browse-runtime', async (event, title: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
      if (win === undefined) return { error: 'no window', code: 'BRIDGE_ERROR' };
      const r = await dialog.showOpenDialog(win, {
        title: typeof title === 'string' && title !== '' ? title.slice(0, 120) : '选择 hmharness 的 desktop-host 入口',
        properties: ['openFile'],
        filters: [{ name: 'desktop-host', extensions: ['ts', 'js'] }],
      });
      if (r.canceled || r.filePaths[0] === undefined) return { ok: false, canceled: true };
      return { ok: true, entry: r.filePaths[0] };
    });

    /** 设置/清除手动入口后热重启 host(空串=回到自动发现)。 */
    ipcMain.handle('bridge:set-runtime', async (event, entry: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const e = typeof entry === 'string' ? entry.trim() : '';
      if (e !== '' && (!isAbsolute(e) || !existsSync(e))) {
        return { error: '入口必须是存在的绝对路径(desktop-host.ts)', code: 'BAD_REQUEST' };
      }
      await saveRuntimeEntryOverride(e);
      // 热切换:先优雅停掉当前 host,再按新配置拉起
      sseAbort?.abort();
      if (supervisor !== null) await supervisor.stop();
      await startHost();
      return { ok: true, mode: bridge.mode };
    });

    // ---- v5.1 首启安装向导:本机检测 / 下载安装(进度事件) / 向导状态 ----
    ipcMain.handle('bridge:detect-runtime', (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const info = bundledRuntimeInfo();
      // UIVERIFY 向导步的"伪造未配置态":fake 模式下恒报未检测
      // (真实检测路径由 real 变体验收,见 evidence/setup-wizard/)。
      // UIVERIFY_FAKE_DETECT_FOUND=1(uiverify 窄屏场景运行中动态置位):
      // 伪造"检测到已装",让向导出现检测页三选项 → 单击前进 → 选择页。
      if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'fake' && process.env.HMH_DESKTOP_FAKE === '1') {
        if (process.env.HMH_DESKTOP_UIVERIFY_FAKE_DETECT_FOUND === '1') {
          return { found: true, version: '0.0.0-verify', entry: 'verify://fake-entry', source: 'verify', bundled: info, npm: npmOnPath() };
        }
        return { found: false, version: '', entry: '', source: '', bundled: info, npm: npmOnPath() };
      }
      const d = detectExternalRuntime();
      return { found: d.entry !== '', version: d.version, entry: d.entry, source: d.source, bundled: info, npm: npmOnPath() };
    });

    ipcMain.handle('bridge:install-cli', (event, opts: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const o = (opts ?? {}) as { forceTgz?: unknown; mirrorFirst?: unknown };
      // UIVERIFY fake 向导:自动安装路径走模拟进度(不碰磁盘/网络/不热切换),
      // 且不发 done——验收要在安装页点"改用内置"切换链接。
      if (process.env.HMH_DESKTOP_UIVERIFY_WIZARD === 'fake' && process.env.HMH_DESKTOP_FAKE === '1') {
        const sendSim = (p: InstallProgress): void => {
          for (const w of BrowserWindow.getAllWindows()) {
            if (!w.isDestroyed()) w.webContents.send('install:progress', p);
          }
        };
        void (async () => {
          sendSim({ phase: 'check', text: '检查 npm…(verify 模拟)' });
          await new Promise((r) => setTimeout(r, 400));
          sendSim({ phase: 'npm', text: 'npm install @hmharness/cli → ~/.hmharness-global(verify 模拟,不落盘)' });
        })();
        return { ok: true, test: true };
      }
      return startCliInstall(
        {
          sendProgress: (p: InstallProgress): void => {
            logInfo('install', `${p.phase}${p.pct !== undefined ? ` ${p.pct}%` : ''} ${p.text}`);
            for (const w of BrowserWindow.getAllWindows()) {
              if (!w.isDestroyed()) w.webContents.send('install:progress', p);
            }
          },
          log: (m: string): void => { logInfo('install', m); },
          // 安装成功即持久化并热切换(向导随后收尾;中途取消也已生效)
          onInstalled: (entry: string): void => {
            void (async () => {
              await saveRuntimeConfig({ entry, demo: false });
              sseAbort?.abort();
              if (supervisor !== null) await supervisor.stop();
              await startHost();
            })();
          },
        },
        {
          forceTgz: o.forceTgz === true,
          mirrorFirst: o.mirrorFirst === 'npmmirror' ? 'npmmirror' : o.mirrorFirst === 'npmjs' ? 'npmjs' : undefined,
        },
      );
    });

    ipcMain.handle('bridge:get-wizard', async (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const variant = process.env.HMH_DESKTOP_UIVERIFY_WIZARD;
      if (variant !== undefined && variant !== '') {
        // 验收构造:强制向导可见且视为未配置(可重复跑);persisted=真实落盘
        // 状态(向导步断言"选择持久"用,不影响 UI 判定)
        const w = await loadWizardState();
        return { done: false, choice: '', suppressed: false, persisted: { done: w.done, choice: w.choice } };
      }
      const w = await loadWizardState();
      const cfg = await loadRuntimeConfig();
      // 已配置过 runtime(手动入口/向导选择/演示)视同已完成首启
      return { done: w.done || cfg.entry !== '' || cfg.demo, choice: w.choice, suppressed: wizardSuppressed() };
    });

    /** 向导收尾:持久化选择并应用(external/bundled→入口覆盖;demo→持久演示;
     *  install→入口已由安装器持久化,只记状态)。fake/测试环境只记状态。 */
    ipcMain.handle('bridge:wizard-complete', async (event, choice: unknown, entry: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const c = choice === 'external' || choice === 'install' || choice === 'bundled' || choice === 'demo' ? choice : '';
      if (c === '') return { error: 'choice must be external|install|bundled|demo', code: 'BAD_REQUEST' };
      const e = typeof entry === 'string' ? entry : '';
      await saveWizardState(c);
      if (process.env.HMH_DESKTOP_FAKE === '1') return { ok: true, mode: bridge.mode, test: true };
      const repoRoot = join(here, '..', '..', '..', '..');
      if (c === 'external' || c === 'bundled') {
        const target = c === 'bundled' ? bundledRuntimePath(repoRoot) : e;
        if (target === '' || !isAbsolute(target) || !existsSync(target)) {
          return { error: 'runtime 入口不存在', code: 'BAD_REQUEST' };
        }
        await saveRuntimeConfig({ entry: target, demo: false });
      } else if (c === 'demo') {
        await saveRuntimeConfig({ entry: '', demo: true });
      }
      if (c !== 'install') {
        // install:安装器已在 onInstalled 持久化并热切换,这里不再重启
        sseAbort?.abort();
        if (supervisor !== null) await supervisor.stop();
        await startHost();
      }
      return { ok: true, mode: bridge.mode };
    });

    // ---- Provider 设置(03 §七:key 只出 hasKey/末四位;保存直写 runtime) ----
    ipcMain.handle('bridge:providers', (event) =>
      hostCall(event, (c) => c.getJson<{ providersDetail?: Array<{ name: string; model: string; baseUrl: string; hasKey: boolean; keyTail?: string }>; model?: string }>('/api/state')));

    ipcMain.handle('bridge:provider-save', (event, provider: unknown) => {
      const p = provider as { name?: unknown; baseUrl?: unknown; model?: unknown; apiKey?: unknown };
      const name = typeof p?.name === 'string' ? p.name.slice(0, 80) : '';
      const baseUrl = typeof p?.baseUrl === 'string' ? p.baseUrl.slice(0, 300) : '';
      const model = typeof p?.model === 'string' ? p.model.slice(0, 120) : '';
      if (name === '' || baseUrl === '' || model === '') return Promise.resolve({ error: 'name/baseUrl/model required', code: 'BAD_REQUEST' });
      const body: Record<string, unknown> = { name, baseUrl, model };
      // apiKey 只在显式输入时上传,绝不回显(renderer 表单提交后即清空)
      if (typeof p?.apiKey === 'string' && p.apiKey !== '') body.apiKey = p.apiKey.slice(0, 300);
      return hostCall(event, (c) => c.postJson<{ ok: boolean }>('/api/providers', body));
    });

    // ---- 模型服务配置(KEY1):拉模型列表。先过地址守卫(只许 https,或 http 且主机是本机):不过就回错误,一次 fetch 都不发 ----
    ipcMain.handle('bridge:provider-probe', (event, input: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const ask = parseProbeInput(input);
      return ask.ok ? keySetup.probe(ask.baseUrl, ask.apiKey) : ask;
    });

    // ---- 模型服务配置(KEY1):用系统浏览器打开服务商的密钥页。渲染进程只能传预设 id,URL 从预设表里取;表里没有的回错误 ----
    ipcMain.handle('bridge:provider-key-page', (event, id: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const page = keyPageFor(id);
      if (page === null) return { ok: false, code: 'BAD_REQUEST', error: 'unknown provider' };
      keySetup.openKeyPage(page);
      return { ok: true };
    });

    // ---- 工作区(03 §六;切换语义与 web 相同:runtime 单选 cwd) ----
    // 列表同时缓存为 forge 的上传/克隆路径门(允许的工作区根)
    ipcMain.handle('bridge:workspaces', (event) =>
      hostCall(event, async (c) => {
        const r = await c.getJson<{ current: string; items: Array<{ id: string; name: string; path: string }> }>('/api/workspaces');
        wsRootsCache = r.items.map((w) => w.path);
        return r;
      }));

    ipcMain.handle('bridge:workspace-use', (event, id: unknown) => {
      const wid = typeof id === 'string' ? id.slice(0, 60) : '';
      if (wid === '') return Promise.resolve({ error: 'id required', code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.postJson<{ ok: boolean }>('/api/workspaces/use', { id: wid }));
    });

    ipcMain.handle('bridge:workspace-add', (event, name: unknown, path: unknown) => {
      const n = typeof name === 'string' ? name.slice(0, 120) : '';
      const p = typeof path === 'string' ? path.slice(0, 1000) : '';
      if (p === '') return Promise.resolve({ error: 'path required', code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.postJson<{ ok: boolean }>('/api/workspaces', { name: n === '' ? undefined : n, path: p }));
    });

    // 从列表移除工作区(POL3;只动列表,不删文件)。成了顺手换掉 forge 的允许根,与列表保持一致
    ipcMain.handle('bridge:workspace-delete', (event, id: unknown) => {
      const wid = typeof id === 'string' ? id.slice(0, 60) : '';
      if (wid === '') return Promise.resolve({ error: 'id required', code: 'BAD_REQUEST' });
      return hostCall(event, async (c) => {
        const r = await c.postJson<{ ok: boolean; current: string; items: Array<{ id: string; name: string; path: string }> }>('/api/workspaces/delete', { id: wid });
        wsRootsCache = r.items.map((w) => w.path);
        return r;
      });
    });

    // ---- 会话归档/删除(移入 archive/trash,可恢复;runtime 权威) ----
    ipcMain.handle('bridge:session-op', (event, id: unknown, op: unknown) => {
      const sid = typeof id === 'string' ? id.replace(/[^a-zA-Z0-9_:.@-]/g, '').slice(0, 80) : '';
      const o = op === 'archive' || op === 'delete' ? op : '';
      if (sid === '' || o === '') return Promise.resolve({ error: 'id and op(archive|delete) required', code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.postJson<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(sid)}/${o}`, {}));
    });

    // ---- 会话重命名(runtime POST /api/sessions/:id/rename {title};标题由 runtime 落盘) ----
    ipcMain.handle('bridge:session-rename', (event, id: unknown, title: unknown) => {
      const sid = typeof id === 'string' ? id.replace(/[^a-zA-Z0-9_:.@-]/g, '').slice(0, 80) : '';
      const t = typeof title === 'string' ? title.trim().slice(0, 120) : '';
      if (sid === '' || t === '') return Promise.resolve({ error: 'id and title required', code: 'BAD_REQUEST' });
      // runtime 里还没有这个会话(本地新建、尚未发出首条消息)→ NOT_FOUND:视图层留到首条消息发出后再补存
      return hostCall(event, (c) => c.postJson<{ ok: boolean; title?: string }>(`/api/sessions/${encodeURIComponent(sid)}/rename`, { title: t }).catch((err: unknown) => {
        if (err instanceof DesktopHttpError && (err.detail.message.startsWith('HTTP 404') || err.detail.message.includes('session not found'))) {
          return { ok: false, code: 'NOT_FOUND' as const, error: 'session not found' };
        }
        throw err;
      }));
    });

    // ---- M4:Diff 面板(只读 git 变更;授权在 runtime) ----
    ipcMain.handle('bridge:diff', (event, sessionId: unknown) => {
      const sid = typeof sessionId === 'string' ? sessionId.slice(0, 80) : '';
      return hostCall(event, (c) => c.getJson<Record<string, unknown>>(`/api/diff${sid !== '' ? `?sessionId=${encodeURIComponent(sid)}` : ''}`));
    });

    // ---- M5:认知状态(结构化事实;缺数据字段由 UI 显示"无数据") ----
    ipcMain.handle('bridge:cognitive', (event) =>
      hostCall(event, (c) => c.getJson<Record<string, unknown>>('/api/cognitive')));

    // ---- 历史会话预览(最后 80 条,每条 500 字;runtime 权威数据) ----
    ipcMain.handle('bridge:session-preview', (event, id: unknown) => {
      const sid = typeof id === 'string' ? id.replace(/[^a-zA-Z0-9_:.@-]/g, '').slice(0, 80) : '';
      if (sid === '') return Promise.resolve({ error: 'id required', code: 'BAD_REQUEST' });
      return hostCall(event, (c) => c.getJson<Record<string, unknown>>(`/api/sessions/${encodeURIComponent(sid)}`));
    });

    ipcMain.handle('bridge:stop-host', (event) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender' };
      void (async () => {
        sseAbort?.abort();
        await supervisor?.stop();
        app.quit();
      })();
      return { ok: true };
    });

    // ---- 仓库面板 IPC(任务 14-B:逐方法白名单 + 参数校验;renderer 永不 spawn) ----
    const forgeErr = (event: Electron.IpcMainInvokeEvent, fn: () => Promise<unknown>): Promise<unknown> => {
      if (!senderTrusted(event.senderFrame)) return Promise.resolve({ error: 'untrusted sender', code: 'FORBIDDEN' });
      return fn().catch((err: unknown) => ({ ok: false, code: 'BRIDGE_ERROR', error: String(err).slice(0, 300) }));
    };
    ipcMain.handle('forge:status', (event) => forgeErr(event, () => forgeSvc().status()));
    ipcMain.handle('forge:login', (event, h: unknown) => {
      const host = checkHost(h);
      if (host === null) return Promise.resolve({ ok: false, code: 'BAD_REQUEST', error: 'host must be github|atomgit' });
      return forgeErr(event, () => forgeSvc().login(host));
    });
    ipcMain.handle('forge:repos', (event, h: unknown, page: unknown) => {
      const host = checkHost(h);
      const p = typeof page === 'number' && Number.isFinite(page) ? Math.floor(page) : 1;
      if (host === null) return Promise.resolve({ ok: false, code: 'BAD_REQUEST', error: 'host must be github|atomgit' });
      return forgeErr(event, () => forgeSvc().repos(host, p));
    });
    const repoArgs = (h: unknown, repo: unknown): { host: ForgeHost; repo: string } | { bad: string } => {
      const host = checkHost(h);
      const r = checkRepo(repo);
      if (host === null || r === null) return { bad: 'host must be github|atomgit, repo must be owner/name' };
      return { host, repo: r };
    };
    ipcMain.handle('forge:prs', (event, h: unknown, repo: unknown, state: unknown) => {
      const a = repoArgs(h, repo);
      if ('bad' in a) return Promise.resolve({ ok: false, code: 'BAD_REQUEST', error: a.bad });
      return forgeErr(event, () => forgeSvc().prs(a.host, a.repo, checkState(state)));
    });
    ipcMain.handle('forge:issues', (event, h: unknown, repo: unknown, state: unknown) => {
      const a = repoArgs(h, repo);
      if ('bad' in a) return Promise.resolve({ ok: false, code: 'BAD_REQUEST', error: a.bad });
      return forgeErr(event, () => forgeSvc().issues(a.host, a.repo, checkState(state)));
    });
    ipcMain.handle('forge:releases', (event, h: unknown, repo: unknown) => {
      const a = repoArgs(h, repo);
      if ('bad' in a) return Promise.resolve({ ok: false, code: 'BAD_REQUEST', error: a.bad });
      return forgeErr(event, () => forgeSvc().releases(a.host, a.repo));
    });
    const ACTION_KINDS: readonly ForgeActionKind[] = ['pr_create', 'pr_merge', 'issue_create', 'release_create', 'release_upload', 'repo_clone'];
    ipcMain.handle('forge:action', (event, k: unknown, h: unknown, args: unknown) => {
      const kind = ACTION_KINDS.find((x) => x === k);
      const a = repoArgs(h, (args as { repo?: unknown } | null | undefined)?.repo);
      if (kind === undefined || 'bad' in a) return Promise.resolve({ ok: false, code: 'BAD_REQUEST', error: 'kind/host/repo 校验失败' });
      const raw = (args ?? {}) as Record<string, unknown>;
      // 逐字段过类型 + 长度门;深度语义校验在 forge.ts buildActionArgs(拼命令前最后防线)
      const pas = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
      const fa = {
        repo: a.repo,
        number: pas(raw.number, 20), title: pas(raw.title, 300), body: pas(raw.body, 20_000),
        base: pas(raw.base, 200), head: pas(raw.head, 200), tag: pas(raw.tag, 120),
        name: pas(raw.name, 300), notes: pas(raw.notes, 60_000), file: pas(raw.file, 1_000),
        dir: pas(raw.dir, 1_000), method: pas(raw.method, 10),
        prerelease: raw.prerelease === true,
      };
      return forgeErr(event, () => forgeSvc().action(kind, a.host, fa));
    });
    // 逃生口:仅双平台域名可外开(renderer 禁 window.open;UIVERIFY 只回 ok)
    ipcMain.handle('forge:open', (event, url: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      const u = typeof url === 'string' ? url.slice(0, 2_000) : '';
      if (!/^https:\/\/([a-z0-9-]+\.)*(github\.com|atomgit\.com)\//.test(u)) {
        return { ok: false, code: 'BAD_REQUEST', error: '仅 github.com / atomgit.com 链接可打开' };
      }
      if (process.env.HMH_DESKTOP_UIVERIFY === '1' && !forgeFixtureOff) return { ok: true };
      void shell.openExternal(u);
      return { ok: true };
    });
    ipcMain.handle('forge:resolve', (event, p: unknown) => {
      if (!senderTrusted(event.senderFrame)) return { error: 'untrusted sender', code: 'FORBIDDEN' };
      if (process.env.HMH_DESKTOP_UIVERIFY === '1' && !forgeFixtureOff) return forgeFixtures().resolve;
      const path = typeof p === 'string' ? p.slice(0, 1_000) : '';
      return forgeSvc().resolve(path);
    });
  }

  /* ---- 窗口与安全策略 ---- */
  // 03 §七:Desktop 本地只存 UI 偏好/窗口状态(userData/window-state.json)
  const windowStateFile = (): string => join(app.getPath('userData'), 'window-state.json');
  async function loadBounds(): Promise<{ width: number; height: number; x?: number; y?: number } | null> {
    try {
      return JSON.parse(await readFile(windowStateFile(), 'utf8')) as { width: number; height: number; x?: number; y?: number };
    } catch { return null; }
  }
  async function saveBounds(win: BrowserWindow): Promise<void> {
    try { await writeFile(windowStateFile(), JSON.stringify(win.getBounds()), 'utf8'); } catch { /* best effort */ }
  }

  async function createWindow(): Promise<BrowserWindow | null> {
    const saved = await loadBounds();
    const mat = materialState();
    const win = new BrowserWindow({
      width: saved?.width ?? 1440,
      height: saved?.height ?? 900,
      ...(saved?.x !== undefined && saved?.y !== undefined ? { x: saved.x, y: saved.y } : {}),
      // HIG 阶段2(11-A):窄窗下限 560(04 号规格;原 960 使 ≤820px 抽屉断点不可达);
      // UIVERIFY 窄屏验收(11-B,wizard 360×640 全元素可达)需临时放宽到 320×360。
      minWidth: process.env.HMH_DESKTOP_UIVERIFY === '1' ? 320 : 560,
      minHeight: process.env.HMH_DESKTOP_UIVERIFY === '1' ? 360 : 600,
      show: false,
      // 随主题的不透明底(避免闪屏);acrylic 档再叠系统材质(见"窗口材质阶梯")
      backgroundColor: windowBgFor(chromeDark, mat.tier),
      title: 'HMH Desktop',
      // 隐藏式标题栏:原生窗口控制由 overlay 提供;菜单栏 autoHide(Alt 呼出)
      titleBarStyle: 'hidden',
      // overlay 高度 = 统一工具栏高度(不一致会露出/遮住一截);颜色随主题与材质档
      titleBarOverlay: chromeFor(chromeDark, mat.tier),
      autoHideMenuBar: true,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        webSecurity: true,
        spellcheck: false,
        devTools: isDev,
        // 首帧前就拿到材质档位(preload 同步读 argv),避免"不透明 → 半透明"闪一下
        additionalArguments: [`--hmh-material=${mat.tier}`],
      },
    });
    if (mat.tier === 'acrylic') {
      try {
        win.setBackgroundMaterial('acrylic');
      } catch (err) {
        // 平台拒绝材质:立刻回到不透明档(不留"透明底 + 无材质"的透视窗)
        acrylicAccepted = false;
        win.setBackgroundColor(windowBgFor(chromeDark, 'off'));
        try { win.setTitleBarOverlay(chromeFor(chromeDark, 'off')); } catch { /* 无 overlay 的平台 */ }
        logInfo('material', `acrylic rejected by platform, falling back to opaque (${String(err).slice(0, 80)})`);
      }
    }
    win.once('ready-to-show', () => win.show());
    win.on('close', () => { void saveBounds(win); });
    // 窗口激活/失焦 → renderer data-window-active(失焦时列表选中换未强调色)
    win.on('focus', () => { if (!win.isDestroyed()) win.webContents.send('window:active', true); });
    win.on('blur', () => { if (!win.isDestroyed()) win.webContents.send('window:active', false); });

    // 只允许加载我们自己的 renderer;任何导航/新窗口一律拒绝
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
      const ok = [...allowedOrigins].some((o) => url === o || url.startsWith(`${o}/`) || url.startsWith(`${o}?`));
      if (!ok) {
        logInfo('nav', `blocked navigation to ${url.slice(0, 120)}`);
        e.preventDefault();
      }
    });

    if (isDev && rendererDevUrl) {
      void win.loadURL(rendererDevUrl);
    } else {
      void win.loadFile(join(here, '..', '..', 'dist-renderer', 'index.html'));
    }
    // 页面加载完重播当前 host 状态:ready 广播若早于 renderer 订阅即丢失,
    // renderer 的 get-state 快照 + 这里的重播双保险(多窗口/重载场景也覆盖)。
    win.webContents.once('did-finish-load', () => {
      if (!win.isDestroyed()) {
        win.webContents.send('bridge:host-state', bridge.hostState, { restartCount: 0 });
        win.webContents.send('chrome:material', materialState());
        win.webContents.send('window:active', win.isFocused());
      }
    });
    return win;
  }

  app.whenReady().then(async () => {
    reduceTransparencyPref = (await loadPrefs()).reduceTransparency;
    // UIVERIFY:fake 模式验收须在 startHost 读 env 之前强制 fake;VISREG(视觉回归)同规则
    if (process.env.HMH_DESKTOP_VISREG === '1' || (process.env.HMH_DESKTOP_UIVERIFY === '1' && process.env.HMH_DESKTOP_UIVERIFY_MODE !== 'real')) {
      process.env.HMH_DESKTOP_FAKE = '1';
    }
    // Windows 通知归属(否则显示为 electron.exe)
    app.setAppUserModelId('dev.hmh.desktop');
    setupTray();
    buildAppMenu();
    // 启动 30s 后静默检查更新(有新版仅后台下载,不打扰;失败静默,下次启动再试)。
    // dev 也检查:行为与打包版一致,且 FORCE_TAG 旋钮下 dev 即可全流程验收。
    // UIVERIFY 不排(真实更新全流程验收 --update-real 除外:它的第一步等的就是这次检查):验收靠主进程推 update:state
    // 摆更新胶囊,这次检查推来的真实状态会把摆好的胶囊盖掉。
    if (process.env.HMH_DESKTOP_UIVERIFY !== '1' || process.env.HMH_DESKTOP_UIVERIFY_UPDATE === 'real') {
      setTimeout(() => { void checkForUpdates(); }, 30_000);
    }
    // CSP(dev 与 prod 不同;prod 不允许任何远程源)
    const csp = isDev
      ? [
          "default-src 'self'",
          `script-src 'self' ${rendererDevUrl}`,
          "style-src 'self' 'unsafe-inline'",
          `connect-src 'self' ${rendererDevUrl} ws://127.0.0.1:*`,
          "img-src 'self' data:",
          "font-src 'self' data:",
        ].join('; ')
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [csp],
        },
      });
    });

    registerIpc();
    // createWindow 是 async(bounds 恢复);安全自测/渲染自检在窗口就绪后挂载
    void createWindow().then((win) => {
      if (win === null) return;
      if (process.env.HMH_DESKTOP_UIVERIFY === '1') {
        attachUiVerify(win, {
          // 当前生效的窗口控制条配色(控制条同色断言用)
          chromeColor: () => {
            const tier = materialState().tier;
            return { ...chromeFor(chromeDark, tier), tier, dark: chromeDark };
          },
          // UIVERIFY fake 模式专用:往 fake host 注入事件帧(构造步骤组 / 交付物等确定形态;真实 runtime 无此端点)
          fakeEmit: async (sessionId, runId, kind, payload) => {
            if (bridge.mode !== 'fake' || client === null) return false;
            try {
              await client.postJson('/api/fake/emit', { sessionId, runId, kind, payload });
              return true;
            } catch {
              return false;
            }
          },
          // UIVERIFY fake 模式专用:直接读 / 改 fake host 的状态(模型服务的三条场景);真实 runtime 没有 /api/fake/*,
          // 且 bridge.mode 不是 fake 时一律不转发。返回该次请求的 JSON,调不到返回 null。
          fakeRequest: async (method, path, body) => {
            if (bridge.mode !== 'fake' || client === null) return null;
            try {
              return method === 'POST' ? await client.postJson<unknown>(path, body ?? {}) : await client.getJson<unknown>(path);
            } catch (err) {
              // 步骤只会报「fakeRequest 不可用」;没有这行分不清是模式不对还是这次请求失败了
              console.log(`UIVERIFY-FAKEREQ-ERR ${method} ${path} :: ${String(err).slice(0, 240)}`);
              return null;
            }
          },
          stopHost,
          // UIVERIFY keysetup 专用:探测与密钥页外开换成计数替身。探测仍走真实代码(假主机模式 = 替身 / 回环地址 = 真探测)并记下地址;
          // 密钥页只记 URL,不打开浏览器。返回的计数器由步骤断言。
          stubKeySetup: () => {
            const counts = { probes: [] as string[], opened: [] as string[] };
            keySetup.probe = async (baseUrl, apiKey) => { counts.probes.push(baseUrl); return runProviderProbe(baseUrl, apiKey); };
            keySetup.openKeyPage = (url) => { counts.opened.push(url); };
            return counts;
          },
          // UIVERIFY upd1 专用:「打开安装包所在位置」记下要选中的安装包,不开资源管理器;主进程的日志行留给驱动数;
          // 启动成功之后闸还占着(生产形态应用那时已经退出)—— 下一步要再启动时由驱动重新打开
          updateReveals: () => updateReveals,
          mainLog: () => uvLog,
          rearmInstaller: (): boolean => { const held = launching; launching = false; return held; },
        });
      }
      const shotsDir = process.env.HMH_DESKTOP_MATERIAL_SHOTS;
      if (shotsDir !== undefined && shotsDir !== '') {
        attachMaterialShots(win, {
          materialState,
          setReduceTransparency: async (enabled) => {
            reduceTransparencyPref = enabled;
            await savePrefs({ reduceTransparency: enabled });
            applyMaterial();
          },
        });
      }
      // 视觉回归截图钩子:HMH_DESKTOP_VISREG=1,确定性视口截图后退出(scripts/visual-regression.mjs 驱动)
      if (process.env.HMH_DESKTOP_VISREG === '1') attachVisualRegression(win);
      if (process.env.HMH_DESKTOP_SECURITY_TEST === '1') {
        win.webContents.once('did-finish-load', () => {
          void securitySelfTest(win);
        });
      }
      // UI 截图钩子:HMH_DESKTOP_SNAPSHOT=<file.png> 在界面就绪后截图退出
      // (装机诊断用:亲眼看渲染结果,而不是只数 root 子节点)。
      const snap = process.env.HMH_DESKTOP_SNAPSHOT;
      if (snap !== undefined && snap !== '') {
        win.webContents.once('did-finish-load', () => {
          setTimeout(() => {
            void (async () => {
              try {
                const img = await win.webContents.capturePage();
                const { writeFile: wf } = await import('node:fs/promises');
                await wf(snap, img.toPNG());
                console.log(`SNAPSHOT ok ${snap} ${img.getSize().width}x${img.getSize().height}`);
              } catch (err) {
                console.log(`SNAPSHOT error ${String(err).slice(0, 120)}`);
              }
              const app2 = app;
              setTimeout(() => app2.exit(0), 500);
            })();
          }, Number(process.env.HMH_DESKTOP_SNAPSHOT_DELAY_MS ?? 12_000));
        });
      }
      // DOM 结构探针:HMH_DESKTOP_DOMPROBE=1 输出关键元素的 box/display/children,
      // 再退出(诊断"React 挂载了但某块 UI 不可见"这类问题;截图之外的硬证据)。
      if (process.env.HMH_DESKTOP_DOMPROBE === '1') {
        win.webContents.once('did-finish-load', () => {
          setTimeout(() => {
            void (async () => {
              try {
                const r = (await win.webContents.executeJavaScript(`(function(){
                  var pick = function(sel){
                    var els = document.querySelectorAll(sel);
                    return Array.prototype.slice.call(els, 0, 4).map(function(el){
                      var cs = getComputedStyle(el);
                      var b = el.getBoundingClientRect();
                      return { cls: (el.className||'').toString().slice(0,80), tag: el.tagName,
                        display: cs.display, vis: cs.visibility, opacity: cs.opacity,
                        pos: cs.position, z: cs.zIndex, overflow: cs.overflow,
                        x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height),
                        text: (el.innerText||'').replace(/\\s+/g,' ').slice(0,60) };
                    });
                  };
                  var sels = ['html','body','#root','.app-shell','.sidebar','.workspace','.topbar','.stream','.empty-hint','.composer','.composer-row','.composer textarea','.composer-side','.att-picker','.att-chips','.sidepanel','.runtime-guide','.overlay','.turn','.card'];
                  var out = {};
                  sels.forEach(function(s){ try { out[s] = pick(s); } catch(e){ out[s] = [{err: String(e).slice(0,80)}]; } });
                  out.__meta = {
                    styleSheets: document.styleSheets.length,
                    sheet0rules: (document.styleSheets[0] && document.styleSheets[0].cssRules) ? document.styleSheets[0].cssRules.length : -1,
                    rootChildren: document.getElementById('root') ? document.getElementById('root').children.length : -1,
                    bodyChildren: document.body.children.length,
                    innerHTMLLen: document.body.innerHTML.length,
                    viewport: window.innerWidth + 'x' + window.innerHeight
                  };
                  return JSON.stringify(out);
                })()`, true)) as string;
                console.log(`DOMPROBE ${r}`);
              } catch (err) {
                console.log(`DOMPROBE error ${String(err).slice(0, 200)}`);
              }
              await exitTestMode(0);
            })();
          }, Number(process.env.HMH_DESKTOP_DOMPROBE_DELAY_MS ?? 9_000));
        });
      }
      // 渲染自检(2026-10-10 装机黑屏教训:bridge ready ≠ 界面渲染了)。
      // #root 在 React 挂载后必有子节点;空 = 资源路径/CSP/脚本加载坏了。
      if (process.env.HMH_DESKTOP_RENDER_TEST === '1') {
        win.webContents.once('did-finish-load', () => {
          setTimeout(() => {
            void (async () => {
              try {
                const n = (await win.webContents.executeJavaScript(
                  'document.getElementById("root") ? document.getElementById("root").children.length : -1', true,
                )) as number;
                const ok = n > 0;
                console.log(`RENDER-TEST ${ok ? 'ok' : 'EMPTY'} rootChildren=${n}`);
                await exitTestMode(ok ? 0 : 1);
              } catch (err) {
                console.log(`RENDER-TEST ERROR ${String(err).slice(0, 120)}`);
                await exitTestMode(1);
              }
            })();
          }, 2_500);
        });
      }
    });
    void startHost();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
  });

  async function securitySelfTest(win: BrowserWindow): Promise<void> {
    const results: Array<[string, boolean, string]> = [];
    const check = async (name: string, probe: () => Promise<[boolean, string]>): Promise<void> => {
      try {
        const [ok, detail] = await probe();
        results.push([name, ok, detail]);
      } catch (err) {
        results.push([name, false, String(err).slice(0, 120)]);
      }
    };
    const js = (code: string): Promise<unknown> => win.webContents.executeJavaScript(code, true);

    await check('renderer 无可用的 process/require(sandbox 生效)', async () => {
      const r = (await js(`(function(){
        var t = function(f){ try { var v = f(); return (v === undefined || v === null) ? 'unavailable' : typeof v; } catch(e){ return 'blocked'; } };
        return JSON.stringify([t(function(){return process}), t(function(){return require}), t(function(){return globalThis.process})]);
      })()`)) as string;
      const parsed = JSON.parse(r) as string[];
      const p = parsed[0] ?? 'unknown';
      const req = parsed[1] ?? 'unknown';
      const safe = (v: string): boolean => v === 'unavailable' || v === 'blocked';
      return [safe(p) && safe(req), `process=${p} require=${req}`];
    });
    await check('window.hmh 只有白名单方法(无 ipcRenderer/额外面)', async () => {
      const r = (await js('Object.keys(window.hmh || {}).sort().join(",")')) as string;
      const allow = ['applyUpdate', 'approve', 'approvalGet', 'approvalSet', 'browseRuntime', 'checkUpdate', 'chromeTheme', 'cognitive', 'detectRuntime', 'diff', 'exportSession', 'forgeAction', 'forgeIssues', 'forgeLogin', 'forgeOpen', 'forgePrs', 'forgeReleases', 'forgeRepos', 'forgeResolve', 'forgeStatus', 'fsList', 'fsRead', 'fsSearch', 'getMaterialTier', 'getState', 'getWizard', 'inject', 'installCli', 'interrupt', 'modelSet', 'onEventBatches', 'onForgeLoginOutput', 'onHostState', 'onInstallProgress', 'onMaterialChange', 'onMenuAction', 'onStreamChunks', 'onUpdateState', 'onWindowActive', 'pickDirectory', 'pickFiles', 'providerKeyPage', 'providerProbe', 'providerSave', 'providers', 'remoteWebAutostart', 'remoteWebStart', 'remoteWebStatus', 'remoteWebStop', 'revealUpdate', 'runtimeInfo', 'sendTask', 'sessionOp', 'sessionPreview', 'sessionRename', 'sessions', 'setReduceTransparency', 'setRuntime', 'stopHost', 'wizardComplete', 'workspaces', 'workspaceAdd', 'workspaceDelete', 'workspaceUse'];
      const got = r === '' ? [] : r.split(',');
      const unexpected = got.filter((k) => !allow.includes(k));
      return [unexpected.length === 0, `keys=${r}`];
    });
    await check('外部导航被拦截(URL 不变)', async () => {
      const before = win.webContents.getURL();
      await js('location.href = "https://example.invalid/x"; "noop"').catch(() => 'noop');
      await new Promise((r2) => setTimeout(r2, 1_200));
      const after = win.webContents.getURL();
      return [after === before, `${before} → ${after}`];
    });
    await check('window.open 被拒绝(返回 null 且无新窗口)', async () => {
      const before = BrowserWindow.getAllWindows().length;
      const r = (await js('String(window.open("https://example.invalid"))')) as string;
      await new Promise((r2) => setTimeout(r2, 400));
      const after = BrowserWindow.getAllWindows().length;
      return [r === 'null' && after === before, `open()=${r} windows=${before}→${after}`];
    });
    await check('CSP 存在(meta 注入或响应头)', async () => {
      const meta = (await js('Boolean(document.querySelector("meta[http-equiv=\'Content-Security-Policy\']"))')) as boolean;
      const headerCsp = isDev ? 'dev: header CSP 由 onHeadersReceived 注入(不适用 meta 断言)' : 'prod';
      return [meta || isDev, `meta=${meta} ${headerCsp}`];
    });
    await check('bridge:get-state 正常返回(host 桥可用)', async () => {
      const r = (await js('window.hmh.getState().then(s => JSON.stringify(s)).catch(e => "ERR:"+e)')) as string;
      return [r.startsWith('{') && r.includes('hostState'), r.slice(0, 80)];
    });
    await check('XSS:恶意任务文本只以文本渲染(不执行)', async () => {
      const payload = '<img src=x onerror="window.__xss=1"><script>window.__xss=2<\/script>"&\'';
      const sendR = (await js(`window.hmh.sendTask(${JSON.stringify(payload)}, 'sec-xss-1', 'auto').then(r=>JSON.stringify(r)).catch(e=>'ERR:'+e)`)) as string;
      if (!sendR.includes('"ok":true')) return [false, `sendTask 未受理: ${sendR.slice(0, 80)}`];
      // fake host echo 回来后经 React 渲染(用户消息 + 助手 echo 双路径)
      await new Promise((r2) => setTimeout(r2, 3_000));
      const probe = (await js(`JSON.stringify({
        xssFlag: typeof window.__xss,
        imgCount: document.querySelectorAll('img[src="x"]').length,
        scriptRan: document.body.innerText.indexOf('window.__xss=2') >= 0
      })`)) as string;
      const p = JSON.parse(probe) as { xssFlag: string; imgCount: number; scriptRan: boolean };
      return [p.xssFlag === 'undefined' && p.imgCount === 0, `xssFlag=${p.xssFlag} img=${p.imgCount}`];
    });

    let failed = 0;
    for (const [name, ok, detail] of results) {
      console.log(`SECURITY-TEST ${ok ? 'PASS' : 'FAIL'} | ${name} | ${redact(detail)}`);
      if (!ok) failed += 1;
    }
    console.log(`SECURITY-TEST SUMMARY pass=${results.length - failed}/${results.length}`);
    await exitTestMode(failed === 0 ? 0 : 1);
  }

  // 退出:优雅停止自己 spawn 的 host(shutdown 端点 → 兜底只 kill 自己的句柄)
  app.on('before-quit', (e) => {
    if (supervisor !== null && supervisor.state !== 'stopped') {
      e.preventDefault();
      sseAbort?.abort();
      void supervisor.stop().finally(() => app.quit());
    }
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
