/** renderer 侧的 preload bridge 类型(与 electron/preload 的 HmhBridge 同形)。 */
import type { EventEnvelope, ProbeResult } from '@hmh-desktop/contracts';

/** 保存的 runtime 入口已不存在、主进程自动改道(仅本次运行内有效;main 侧 RuntimeFallback 同形)。 */
export interface RuntimeFallbackDto {
  stale: string;
  entry: string;
  kind: 'external' | 'bundled' | 'none';
}

export interface BridgeState {
  hostState: string;
  hostPort: number | null;
  hostVersion: string | null;
  lastError: string | null;
  mode: 'fake' | 'real';
  runtimeEntry: string | null;
  droppedFrames: number;
  /** 应用版本(关于页;主进程 app.getVersion())。 */
  appVersion?: string;
  error?: string;
  /** 窗口材质档位快照(与 getMaterialTier / onMaterialChange 同形)。 */
  material: MaterialStateDto;
  runtimeFallback?: RuntimeFallbackDto | null;
}

export interface RuntimeInfoDto {
  mode: 'fake' | 'real';
  runtimeEntry: string | null;
  override: string;
  demo?: boolean;
  detected: string;
  detectedVersion?: string;
  detectedSource?: string;
}

export interface DetectRuntimeDto {
  found: boolean;
  version: string;
  entry: string;
  source: string;
  bundled: { ready: boolean; version: string };
  npm: boolean;
}

export interface InstallProgressDto {
  phase: 'check' | 'meta' | 'download' | 'extract' | 'npm' | 'done' | 'error';
  pct?: number;
  text: string;
  mirror?: string;
  entry?: string;
  error?: string;
}

export interface WizardStateDto {
  done: boolean;
  choice: string;
  suppressed: boolean;
  /** 验收构造(UIVERIFY_WIZARD)下附带的真实落盘状态(持久化断言用)。 */
  persisted?: { done: boolean; choice: string };
}

export interface SessionRowDto {
  id: string;
  title: string;
  task: string;
  outcome: string;
  turns: number;
  toolUses: number;
  time: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
}

export interface FsEntryDto {
  name: string;
  path: string;
  rel?: string;
}

export interface FsListDto {
  path: string;
  segments: FsEntryDto[];
  parent: string;
  dirs: FsEntryDto[];
  files?: FsEntryDto[];
}

export interface FsReadDto {
  path: string;
  rel: string;
  size: number;
  text?: string;
  binary?: boolean;
  truncated?: boolean;
}

export interface SessionPreviewDto {
  id: string;
  model: string;
  cwd: string;
  messages: Array<{ role: string; text: string; tools: string[] }>;
}

export interface ProviderDetailDto {
  name: string;
  model: string;
  baseUrl: string;
  hasKey: boolean;
  keyTail?: string;
}

/** 配置模型服务(KEY1)拉模型列表的结果:探测结果,或地址没过守卫时的错误。两种都不含密钥。 */
export type ProviderProbeDto = ProbeResult | { ok: false; error: string; code: string };

export interface WorkspaceDto {
  id: string;
  name: string;
  path: string;
}

export interface DiffRowDto {
  state: string;
  path: string;
}

export interface DiffDto {
  git: boolean;
  cwd: string;
  changed: DiffRowDto[];
  stat: string;
}

/** 应用内更新状态(main 经 update:state 推送;progress 下载中非空)。 */
export interface UpdateStateDto {
  checking: boolean;
  currentVersion: string;
  latest: string | null;
  notes: string;
  downloaded: boolean;
  error: string;
  channel: string;
  /** 安装程序没启动起来的原因(spawn 的 code;没有这种失败时是空的或缺省)。有它 = 这次的失败是「没启动起来」,不是「检查失败」。 */
  launchError?: string;
  progress: { received: number; total: number; speedBps: number } | null;
}

/* ---- 仓库面板(任务 14-B;gh/ag CLI 后端,main 侧 forge.ts 同形) ---- */
export type ForgeHost = 'github' | 'atomgit';

export interface ForgeHostStatusDto { installed: boolean; logged: boolean; user: string }
export interface ForgeStatusDto { github: ForgeHostStatusDto; atomgit: ForgeHostStatusDto }
export interface ForgeRepoDto { name: string; fullName: string; isPrivate: boolean; updatedAt: string; url: string; description: string }
export interface ForgePrDto { number: string; title: string; state: string; isDraft: boolean; updatedAt: string; url: string }
export interface ForgeIssueDto { number: string; title: string; state: string; updatedAt: string; url: string }
export interface ForgeReleaseDto { tag: string; name: string; createdAt: string; isDraft: boolean; isPrerelease: boolean }
/** forge 调用的统一错误形态(main 侧归一;renderer 判 ok 字段)。 */
export type ForgeOk<T> = { ok: true; data: T } | { ok: false; code: string; error: string };

/* ---- 窗口材质(蓝本 §3 材质阶梯;main 侧同形) ----
   tier=acrylic:系统材质透出玻璃层;off:不透明回退(系统减少透明度 / 应用开关 / Win10 / 旋钮 off)。 */
export interface MaterialStateDto {
  tier: 'acrylic' | 'off';
  reduceTransparency: boolean;
  systemReduced: boolean;
  supported: boolean;
}

export interface HmhBridge {
  getState(): Promise<BridgeState>;
  runtimeInfo(): Promise<RuntimeInfoDto | { error: string; code: string }>;
  detectRuntime(): Promise<DetectRuntimeDto | { error: string; code: string }>;
  installCli(opts?: { forceTgz?: boolean; mirrorFirst?: 'npmjs' | 'npmmirror' }): Promise<{ ok: boolean; error?: string } | { error: string; code: string }>;
  onInstallProgress(cb: (p: InstallProgressDto) => void): () => void;
  getWizard(): Promise<WizardStateDto | { error: string; code: string }>;
  wizardComplete(choice: 'external' | 'install' | 'bundled' | 'demo', entry?: string): Promise<{ ok: boolean; mode?: string; test?: boolean } | { error: string; code: string }>;
  browseRuntime(title?: string): Promise<{ ok: boolean; entry?: string; canceled?: boolean } | { error: string; code: string }>;
  setRuntime(entry: string): Promise<{ ok: boolean; mode?: string } | { error: string; code: string }>;
  sessions(): Promise<{ sessions: SessionRowDto[]; nextCursor: string | null } | { error: string; code: string }>;
  /** queued = 会话还在运行,内核把这条任务排了队(轮到它开始时才有 run.started)。 */
  sendTask(text: string, sessionId: string, mode?: 'ask' | 'auto' | 'yolo', attachments?: string[], images?: Array<{ name: string; dataUrl: string }>): Promise<{ ok: boolean; runId?: string; queued?: boolean; code?: string } | { error: string; code: string }>;
  pickFiles(title?: string): Promise<{ ok: boolean; paths?: string[]; canceled?: boolean } | { error: string; code: string }>;
  pickDirectory(title?: string): Promise<{ ok: boolean; path?: string; canceled?: boolean } | { error: string; code: string }>;
  modelSet(name: string): Promise<{ ok: boolean; model?: string } | { error: string; code: string }>;
  remoteWebStatus(): Promise<{ up: boolean; version: string; lanIp: string; port: number; available: boolean; autostart: boolean } | { error: string; code: string }>;
  remoteWebStart(): Promise<{ ok: boolean; already?: boolean; lanUrl?: string } | { error: string; code: string }>;
  remoteWebStop(): Promise<{ ok: boolean } | { error: string; code: string }>;
  remoteWebAutostart(enabled: boolean): Promise<{ ok: boolean; autostart: boolean } | { error: string; code: string }>;
  onMenuAction(cb: (action: string) => void): () => void;
  chromeTheme(dark: boolean): Promise<{ ok: boolean } | { error: string; code: string }>;
  /** 建窗时的初始材质档位(同步;后续变化走 onMaterialChange)。 */
  getMaterialTier(): 'acrylic' | 'off';
  setReduceTransparency(enabled: boolean): Promise<{ ok: boolean; material: MaterialStateDto } | { error: string; code: string }>;
  onMaterialChange(cb: (st: MaterialStateDto) => void): () => void;
  onWindowActive(cb: (active: boolean) => void): () => void;
  fsSearch(q: string): Promise<{ results: Array<{ rel: string; path: string }> } | { error: string; code: string }>;
  approve(granted: boolean, sessionId: string): Promise<{ ok: boolean } | { error: string; code: string }>;
  interrupt(sessionId: string): Promise<{ ok: boolean } | { error: string; code: string }>;
  inject(text: string, sessionId: string): Promise<{ ok: boolean } | { error: string; code: string }>;
  exportSession(id: string, title?: string): Promise<{ ok: boolean; path?: string; canceled?: boolean } | { error: string; code: string }>;
  approvalGet(): Promise<{ settings?: { approval?: string } } | { error: string; code: string }>;
  approvalSet(mode: 'ask' | 'auto'): Promise<{ ok: boolean } | { error: string; code: string }>;
  providers(): Promise<{ providersDetail?: ProviderDetailDto[]; model?: string; chatProvider?: string; busySessions?: string[] } | { error: string; code: string }>;
  providerSave(provider: { name: string; baseUrl: string; model: string; apiKey?: string }): Promise<{ ok: boolean } | { error: string; code: string }>;
  /** 配置模型服务(KEY1):拉模型列表。地址不过守卫(不是 https、也不是本机回环地址)时回 { error, code },一次请求都不发。 */
  providerProbe(input: { baseUrl: string; apiKey: string }): Promise<ProviderProbeDto>;
  /** 配置模型服务(KEY1):用系统浏览器打开某家服务商的密钥页;预设表里没有的 id 回错误。 */
  providerKeyPage(id: string): Promise<{ ok: boolean } | { ok: false; error: string; code: string }>;
  workspaces(): Promise<{ current: string; items: WorkspaceDto[] } | { error: string; code: string }>;
  workspaceUse(id: string): Promise<{ ok: boolean } | { error: string; code: string }>;
  /** 答复里带着添加后的列表:{ ok, current, items }。 */
  workspaceAdd(name: string, path: string): Promise<{ ok: boolean; current?: string; items?: WorkspaceDto[] } | { error: string; code: string }>;
  /** 从列表移除工作区(POL3;只动列表)。答复里带着移除后的列表:{ ok, current, items }。 */
  workspaceDelete(id: string): Promise<{ ok: boolean; current?: string; items?: WorkspaceDto[] } | { error: string; code: string }>;
  sessionOp(id: string, op: 'archive' | 'delete'): Promise<{ ok: boolean } | { error: string; code: string }>;
  /** 会话重命名:runtime POST /api/sessions/:id/rename {title}(标题落在 workspaces.json,审计文件不变)。 */
  sessionRename(id: string, title: string): Promise<{ ok: boolean; title: string } | { error: string; code: string }>;
  fsList(path: string): Promise<FsListDto | { error: string; code: string }>;
  fsRead(path: string): Promise<FsReadDto | { error: string; code: string }>;
  cognitive(): Promise<Record<string, unknown> | { error: string; code: string }>;
  diff(sessionId: string): Promise<DiffDto | { error: string; code: string }>;
  sessionPreview(id: string): Promise<SessionPreviewDto | { error: string; code: string }>;
  stopHost(): Promise<{ ok: boolean }>;
  checkUpdate(): Promise<UpdateStateDto | { error: string; code: string }>;
  applyUpdate(): Promise<{ ok: boolean } | { error: string; code: string }>;
  /** 「打开安装包所在位置」(UPD1):在资源管理器里选中已下载的安装包;没下载时回 { error, code }。 */
  revealUpdate(): Promise<{ ok: boolean } | { error: string; code: string }>;
  onUpdateState(cb: (st: UpdateStateDto) => void): () => void;
  forgeStatus(): Promise<ForgeStatusDto | { error: string; code: string }>;
  forgeLogin(host: ForgeHost): Promise<ForgeOk<{ url: string }> | { error: string; code: string }>;
  forgeRepos(host: ForgeHost, page?: number): Promise<ForgeOk<{ repos: ForgeRepoDto[]; hasMore: boolean }> | { error: string; code: string }>;
  forgePrs(host: ForgeHost, repo: string, state?: string): Promise<ForgeOk<{ prs: ForgePrDto[] }> | { error: string; code: string }>;
  forgeIssues(host: ForgeHost, repo: string, state?: string): Promise<ForgeOk<{ issues: ForgeIssueDto[] }> | { error: string; code: string }>;
  forgeReleases(host: ForgeHost, repo: string): Promise<ForgeOk<{ releases: ForgeReleaseDto[] }> | { error: string; code: string }>;
  forgeAction(kind: string, host: ForgeHost, args: Record<string, unknown>): Promise<ForgeOk<{ url: string }> | { error: string; code: string }>;
  forgeOpen(url: string): Promise<{ ok: boolean } | { error: string; code: string }>;
  forgeResolve(path: string): Promise<{ host: ForgeHost; repo: string } | null | { error: string; code: string }>;
  onForgeLoginOutput(cb: (host: string, line: string) => void): () => void;
  onEventBatches(cb: (batch: EventEnvelope[]) => void): () => void;
  onHostState(cb: (state: string, info: { restartCount: number; lastError?: string }) => void): () => void;
  onStreamChunks(cb: (chunk: { sessionId: string; kind: string; chunk: string }) => void): () => void;
}

declare global {
  interface Window {
    hmh: HmhBridge;
  }
}

export const bridge: HmhBridge | undefined = typeof window !== 'undefined' ? window.hmh : undefined;
