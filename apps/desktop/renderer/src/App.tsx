/**
 * HMH Desktop renderer(阶段E+ M4/M5)。
 * 左栏会话导航 / 中栏聊天流(流式 delta、工具折叠卡、审批卡)/ 右 Context Dock
 * (Overview / Files / Diff / Evidence / Logs / Remote / Repos)/ 底部 Composer。
 * 界面组件在 components/(工具栏 / 侧栏 / 检查器 / 设置 / 命令面板 / 聊天流),
 * 浮层原语在 ui/(菜单 / 浮层 / Tooltip / Toast / Esc 层级栈)。
 * 审批的权威在 runtime,UI 只转述与转发;Files/Evidence 的路径与数据全部来自后端授权 DTO。
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactElement } from 'react';
import { INITIAL_PROVIDER_SETUP, freePresets, providerInputOf, providerSetupReducer } from '@hmh-desktop/contracts';
import type { EventEnvelope, RunStatus } from '@hmh-desktop/contracts';
import { bridge, type BridgeState, type DiffDto, type FsListDto, type ProviderDetailDto, type UpdateStateDto, type WorkspaceDto } from './bridge.ts';
import { useChrome } from './chrome.ts';
import { useLocale } from './i18n.ts';
import { needsModelSetup, providerSavedHint, saveProviderThenSelect } from './model-route.ts';
import { appendFailure, classifyFailure } from './failures.ts';
import { decideApprovalCard, parseApprovalDone } from './approval-decision.ts';
import {
  appendItem, appendThinking, closeThinking, findEcho, isEchoOf, isQueuedReply, reduceWait,
  QUEUE_FALLBACK_MS, STOP_GRACE_MS, type WaitState,
} from './run-feedback.ts';
import { runtimeFallbackToast } from './runtime-fallback.ts';
import { fsStartPath } from './files-start.ts';
import { sameWorkspacePath, whereOfPath } from './workspace-where.ts';
import { errorText } from './host-error.ts';
import { removeWorkspaceWith, wsRemoveControl } from './workspace-remove.ts';
import { createBridgeRenameLedger, listedTitle, type RenameLedger } from './rename-reconcile.ts';
import { useReduceMotion, useTheme } from './theme.ts';
import { SetupWizard } from './SetupWizard.tsx';
import { RepoSlashPanel } from './ForgePanel.tsx';
import { ChatStream, type Item, type StreamEdges } from './components/ChatStream.tsx';
import { Composer } from './components/Composer.tsx';
import { CommandPalette, ShortcutsPanel, type Command } from './components/CommandPalette.tsx';
import { DOCK_TABS, Inspector, type DockTab, type FsPreview, type RemoteWebDto } from './components/Inspector.tsx';
import { SettingsPanel, type SettingsTab } from './components/SettingsPanel.tsx';
import { Sidebar, type SessionOp, type SessionRow, type StatusFilter } from './components/Sidebar.tsx';
import { Toolbar, type WsMenuApi } from './components/Toolbar.tsx';
import { UpdateConfirm } from './components/UpdateConfirm.tsx';
import { updatePhase } from './components/UpdatePill.tsx';
import { closeAllLayers, closeTopLayer, useEscapeLayer } from './ui/layers.ts';
import { mi, sep, type MenuEntry } from './ui/Menu.tsx';
import { boxOf, type Box } from './ui/position.ts';
import { ToastHost, useToast } from './ui/Toast.tsx';
import { TooltipHost } from './ui/Tooltip.tsx';

export function App(): ReactElement {
  return (
    <TooltipHost>
      <ToastHost>
        <AppInner />
      </ToastHost>
    </TooltipHost>
  );
}

function AppInner(): ReactElement {
  const { locale, L, setLocale } = useLocale();
  const { theme, setTheme } = useTheme();
  const { reduceMotion, setReduceMotion } = useReduceMotion();
  const { material } = useChrome();
  const { toast } = useToast();
  const [state, setState] = useState<BridgeState | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [activeSession, setActiveSession] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [streaming, setStreaming] = useState('');
  const [runStatus, setRunStatus] = useState<RunStatus | null>(null);
  const [draft, setDraft] = useState('');
  const [dockOpen, setDockOpen] = useState(true);
  const [dockTab, setDockTab] = useState<DockTab>('overview');
  const [hostState, setHostState] = useState<string>('stopped');
  const [hostInfo, setHostInfo] = useState<{ restartCount: number; lastError?: string }>({ restartCount: 0 });
  const [approvalBusy, setApprovalBusy] = useState(false);
  // Files 面板(M4)
  const [fsPath, setFsPath] = useState('');
  const [fsData, setFsData] = useState<FsListDto | null>(null);
  const [fsPreview, setFsPreview] = useState<FsPreview | null>(null);
  // Evidence 面板(M5)
  const [cog, setCog] = useState<Record<string, unknown> | null>(null);
  // Diff 面板(M4)
  const [diff, setDiff] = useState<DiffDto | null>(null);
  // Logs 面板:runtime 的 line 流(运行日志,最近 200 条)
  const [logs, setLogs] = useState<Array<{ sessionId: string; text: string }>>([]);
  // Ctrl+K 命令面板 / 设置浮层 / 分页游标 / 本地偏好
  const [cmdOpen, setCmdOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // v5.1 首启安装向导(未配置+未连接过自动弹;设置「重新配置」重入)
  const [wizardOpen, setWizardOpen] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [enterSends, setEnterSends] = useState<boolean>(() => {
    try { return window.localStorage.getItem('hmh.enterSends') !== 'newline'; } catch { return true; }
  });
  const [approvalMode, setApprovalMode] = useState<'ask' | 'auto'>('ask');
  // Provider 设置(03 §七)
  const [providers, setProviders] = useState<ProviderDetailDto[]>([]);
  // 应用内更新(任务 13-C):状态订阅见下方 effect;updateDismissed=
  // 用户点"稍后"→ 本次会话静默,下次启动再提醒
  const [update, setUpdate] = useState<UpdateStateDto | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  // 「重启并安装更新」确认卡(UPD1):只在更新还是「已下载、可以装」时开着 —— 状态变了(例如安装程序没启动起来)它自己收起,原因在胶囊的浮层里
  const [updateConfirming, setUpdateConfirming] = useState(false);
  const updateConfirmOpen = updateConfirming && update !== null && updatePhase(update) === 'ready';
  useEffect(() => { if (updateConfirming && !updateConfirmOpen) setUpdateConfirming(false); }, [updateConfirming, updateConfirmOpen]);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [currentModel, setCurrentModel] = useState<string>('');
  // 是否已从 host 读到过 model:没读到时 currentModel 的空串不代表「没配置」
  const [modelKnown, setModelKnown] = useState<boolean>(false);
  const [chatProvider, setChatProvider] = useState<string>('');
  // 配置模型服务(KEY1):设置页与向导共用同一份表单状态(状态机在 contracts)
  const [providerSetup, dispatchProviderSetup] = useReducer(providerSetupReducer, INITIAL_PROVIDER_SETUP);
  const [providerAdding, setAdding] = useState(false);
  const [providerHint, setProviderHint] = useState('');
  // 点开「添加模型服务」= 开始新的一份:上一次保存留下的提示收掉,免得看着像这一份已经存过
  const setProviderAdding = useCallback((on: boolean): void => { setAdding(on); if (on) setProviderHint(''); }, []);
  // 会话搜索(03 §六)+ 状态过滤(全部/运行中/已完成/失败)
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  // 侧栏收缩(03 §六:左侧导航可收缩;本地偏好)+ 运行中会话集合
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try { return window.localStorage.getItem('hmh.sidebarCollapsed') === '1'; } catch { return false; }
  });
  // HIG 阶段2(RFC §1):≤820px 窄窗侧栏=覆盖式抽屉(遮罩+可关),不再 display:none 消失
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 820px)').matches : false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 820px)');
    const onChange = (e: MediaQueryListEvent): void => { setNarrow(e.matches); if (!e.matches) setDrawerOpen(false); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  /** 侧栏开关:窄窗=开合抽屉;宽窗=收展(本地偏好)。工具栏按钮 / 菜单 / Ctrl+B 共用。 */
  const sidebarVisible = narrow ? drawerOpen : !sidebarCollapsed;
  const toggleSidebar = useCallback((): void => {
    if (narrow) { setDrawerOpen((v) => !v); return; }
    setSidebarCollapsed((v) => {
      try { window.localStorage.setItem('hmh.sidebarCollapsed', v ? '0' : '1'); } catch { /* 私有模式 */ }
      return !v;
    });
  }, [narrow]);
  const [busySessions, setBusySessions] = useState<Set<string>>(new Set());
  // 发出之后、第一段内容之前的等待(助手占位 + 状态文字);内核回 queued:true 的那条用户消息旁标「排队中」
  const [wait, setWait] = useState<WaitState | null>(null);
  const waitRef = useRef<WaitState | null>(null);
  const [queuedId, setQueuedId] = useState<string | null>(null);
  /** 排队中收到运行结束,那是前一个运行的:再等这么久任务还没开始,就当内核没排上。 */
  const queueFallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 用户最近一次点停止的会话与时刻:其后不久的运行失败按「已停止」说(内核的停止措辞不可知)。 */
  const stopRequested = useRef<{ sessionId: string; at: number } | null>(null);
  // 工作区(03 §六)
  const [workspaces, setWorkspaces] = useState<{ current: string; items: WorkspaceDto[] } | null>(null);
  const [wsAddPath, setWsAddPath] = useState('');
  // 工作区菜单只有一个实例,从工具栏"新建会话 ▾"或侧栏"工作区"行打开(anchor 决定挂在谁下面)
  const [wsMenuState, setWsMenuState] = useState<{ where: 'toolbar' | 'sidebar'; anchor: Box; keyboard: boolean } | null>(null);
  // @ 附件(03 §六 composer 附件)
  const [attOpen, setAttOpen] = useState(false);
  const [attQuery, setAttQuery] = useState('');
  const [attResults, setAttResults] = useState<Array<{ rel: string; path: string }>>([]);
  const [attachments, setAttachments] = useState<Array<{ rel: string; path: string }>>([]);
  // 图片附件(runtime vision 链:base64 dataUrl,≤3 张 ≤6MB,无需落盘)
  const [images, setImages] = useState<Array<{ name: string; dataUrl: string }>>([]);
  const [dragOver, setDragOver] = useState(false);
  // 收藏(本地偏好)
  const [pinned, setPinned] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(window.localStorage.getItem('hmh.pinned') ?? '[]') as string[]); } catch { return new Set(); }
  });
  // 会话分组收起状态(按 cwd 键,本地偏好)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(window.localStorage.getItem('hmh.collapsedWs') ?? '[]') as string[]); } catch { return new Set(); }
  });
  const toggleGroup = useCallback((key: string): void => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      try { window.localStorage.setItem('hmh.collapsedWs', JSON.stringify([...next])); } catch { /* 私有模式 */ }
      return next;
    });
  }, []);
  const activeRef = useRef('');
  activeRef.current = activeSession;
  /** 最近一次本地发送的任务原文(去重键:run.started 的 task 以它结尾即为同一条)。 */
  const sentRef = useRef('');
  /** 各会话尚未处理的审批卡:只有所属会话在视图中时才上屏,其余经 Toast「查看」跳转后补上。 */
  const pendingApprovals = useRef(new Map<string, Item[]>());
  /** 会话流滚动边缘(顶部 / 底部之外还有内容):驱动工具栏下沿与输入区上沿的发丝线。 */
  const [streamEdge, setStreamEdge] = useState<StreamEdges>({ top: false, bottom: false });

  // ---- 会话重命名(W2):runtime 已知的会话直接持久化;本地新建的会话按线程号改名 runtime 会 404
  // (线程号从不落盘,发过第一句话也是)→ 记进对账账本,按这个线程第一个回合建的那条内核记录补存(rename-reconcile.ts) ----
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const titleOverlay = useRef<Record<string, string>>({});
  const setOverlay = useCallback((id: string, title: string | null): void => {
    const next = { ...titleOverlay.current };
    if (title === null) delete next[id]; else next[id] = title;
    titleOverlay.current = next;
  }, []);
  const renameLedgerRef = useRef<RenameLedger | null>(null);
  if (renameLedgerRef.current === null && bridge !== undefined) {
    renameLedgerRef.current = createBridgeRenameLedger(bridge, (threadId) => setOverlay(threadId, null));
  }
  // applyEnvelope 是空依赖的稳定回调:语言包 / Toast / 打开会话经 ref 取最新值
  const LRef = useRef(L);
  LRef.current = L;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const openSessionRef = useRef<(id: string) => Promise<void>>(async () => undefined);

  // ---- 等待占位(WFB1):状态机在 run-feedback.ts 的 reduceWait;这里只负责同一批事件里也能读到最新值 ----
  /** 改等待状态:ref 与 state 同步更新(一批信封在重渲染之前连续处理,后一条要看到前一条改过的值)。 */
  const commitWait = useCallback((next: WaitState | null): void => {
    waitRef.current = next;
    setWait(next);
  }, []);
  const cancelQueueFallback = useCallback((): void => {
    if (queueFallback.current === null) return;
    clearTimeout(queueFallback.current);
    queueFallback.current = null;
  }, []);
  const armQueueFallback = useCallback((): void => {
    cancelQueueFallback();
    queueFallback.current = setTimeout(() => {
      queueFallback.current = null;
      if (waitRef.current?.queued !== true) return;
      commitWait(null);
      setQueuedId(null);
    }, QUEUE_FALLBACK_MS);
  }, [commitWait, cancelQueueFallback]);
  /** 第一段内容到了(正文 / 思考 / 工具 / 审批 / 交付物):占位撤下。 */
  const contentArrived = useCallback((): void => {
    cancelQueueFallback();
    commitWait(null);
  }, [commitWait, cancelQueueFallback]);
  /** 运行结束(完成 / 失败):占位撤下;排队中的任务还在等前一个运行让位,保持不动并设兜底。 */
  const runEnded = useCallback((): void => {
    const next = reduceWait(waitRef.current, { type: 'ended' });
    commitWait(next);
    if (next !== null) armQueueFallback();
  }, [commitWait, armQueueFallback]);
  /** 离开当前会话视图(切换 / 新建 / 删除):等待与排队标记不跟过去。 */
  const leaveSession = useCallback((): void => {
    cancelQueueFallback();
    commitWait(null);
    setQueuedId(null);
  }, [commitWait, cancelQueueFallback]);

  const applyEnvelope = useCallback((env: EventEnvelope) => {
    // 会话流只收当前会话的事件:别的会话(手机远程 / TUI / 网页版 / 本窗口里切走的会话)的
    // 用户轮与工具卡不混进当前视图——那些会话的审批经 Toast「查看」跳转后才上屏
    const inView = env.sessionId === activeRef.current;
    if (env.kind === 'run.started') {
      setRunStatus('running');
      setStreaming('');
      // 去重:send() 已本地即时上屏同一条用户消息(optimistic 回显),
      // run.started 信封回流时不再重复 push —— 否则每条消息渲染两遍。
      // 附件/图片任务的 task 是 runtime 组装版([images]/[referenced files]
      // 前缀+原文),故以"task 以本地发送的原文结尾"判定同一消息。
      const task = String((env.payload as { task?: string }).task ?? '');
      renameLedgerRef.current?.runStarted(env.sessionId, task, env.occurredAt);
      if (inView) {
        cancelQueueFallback();
        // 本窗口发的那条:排队中的转回等待并从这一刻计时,其余保持;不是本窗口发的(手机 / TUI / 网页版)同样给等待反馈
        commitWait(reduceWait(waitRef.current, { type: 'started', task, now: Date.now() }));
        if (isEchoOf(task, sentRef.current)) setQueuedId(null); // 排队的那条真正开始了
        setItems((prev) => (findEcho(prev, task) === undefined ? [...prev, { kind: 'user', id: env.eventId, text: task }] : prev));
      }
    } else if (env.kind === 'tool.started') {
      const p = env.payload as { name?: string; argsPreview?: string };
      if (inView) {
        contentArrived();
        setItems((prev) => appendItem(prev, { kind: 'tool', id: env.eventId, name: String(p.name ?? ''), argsPreview: String(p.argsPreview ?? ''), startedAt: env.occurredAt }, Date.now()));
      }
    } else if (env.kind === 'tool.completed') {
      const p = env.payload as { name?: string; outputPreview?: string; isError?: boolean };
      if (inView) setItems((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0; i--) {
          const it = next[i]!;
          if (it.kind === 'tool' && it.name === String(p.name ?? '') && it.outputPreview === undefined) {
            next[i] = { ...it, outputPreview: String(p.outputPreview ?? ''), isError: p.isError === true, completedAt: env.occurredAt };
            break;
          }
        }
        return next;
      });
    } else if (env.kind === 'approval.required') {
      const p = env.payload as { approvalId?: string; tool?: string; argsPreview?: string; risk?: string };
      const card: Item = {
        kind: 'approval', id: env.eventId,
        approvalId: String(p.approvalId ?? ''),
        tool: String(p.tool ?? ''),
        argsPreview: String(p.argsPreview ?? ''),
        risk: String(p.risk ?? ''),
      };
      const list = pendingApprovals.current.get(env.sessionId);
      if (list === undefined) pendingApprovals.current.set(env.sessionId, [card]); else list.push(card);
      if (env.sessionId === activeRef.current) {
        setRunStatus('waiting_approval');
        contentArrived();
        setItems((prev) => appendItem(prev, card, Date.now()));
      } else {
        // 别的会话在等批准:不混进当前视图,Toast 带「查看」动作跳到那个会话(审批卡随会话加载补上)
        const T = LRef.current.toast;
        toastRef.current({
          text: T.approval(card.tool), kind: 'warning',
          action: { label: T.viewSession, onClick: () => { void openSessionRef.current(env.sessionId); } },
        });
      }
    } else if (env.kind === 'artifact.created') {
      const a = (env.payload as { artifact?: { relPath?: string; title?: string; kind?: string } }).artifact;
      if (a !== undefined && inView) {
        contentArrived();
        setItems((prev) => appendItem(prev, { kind: 'artifact', id: env.eventId, relPath: String(a.relPath ?? ''), title: String(a.title ?? a.relPath ?? '') }, Date.now()));
      }
    } else if (env.kind === 'run.completed') {
      setRunStatus('completed');
      setStreaming('');
      const p = env.payload as { text?: string; turns?: number; toolUses?: number; usage?: { promptTokens?: number; completionTokens?: number } };
      const tokens = p.usage !== undefined ? (p.usage.promptTokens ?? 0) + (p.usage.completionTokens ?? 0) : null;
      // turnsum 存结构化值,渲染时按当前语言格式化(切语言即时生效)
      if (inView) {
        runEnded();
        const done: Item[] = [
          { kind: 'assistant', id: env.eventId, text: String(p.text ?? '') },
          { kind: 'turnsum', id: `${env.eventId}-sum`, turns: p.turns ?? 0, tools: p.toolUses ?? 0, tokens },
        ];
        setItems((prev) => [...appendItem(prev, done[0]!, Date.now()), done[1]!]);
      }
      pendingApprovals.current.delete(env.sessionId);
      renameLedgerRef.current?.runEnded(env.sessionId, env.occurredAt);
    } else if (env.kind === 'run.failed') {
      setRunStatus('failed');
      setStreaming('');
      const p = (env.payload as { error?: { code?: string; message?: string } }).error;
      const code = String(p?.code ?? 'UNKNOWN');
      const message = String(p?.message ?? '');
      // 用户刚点过停止:内核怎么措辞不可知,以界面的动作为准 → 「已停止」
      const stop = stopRequested.current;
      const stopped = stop !== null && stop.sessionId === env.sessionId && Date.now() - stop.at <= STOP_GRACE_MS
        && classifyFailure(message, code) !== 'stopped';
      // DoD:错误 UI 中 sessionId/runId 可追踪(恢复/导出不静默分叉);同一运行里接连到来的失败由 appendFailure 合成一张卡
      if (inView) {
        runEnded();
        setItems((prev) => appendFailure(prev, { id: env.eventId, sessionId: env.sessionId, runId: env.runId, failures: [{ code, message }], ...(stopped ? { stopped: true } : {}) }, Date.now()));
      }
      pendingApprovals.current.delete(env.sessionId);
      renameLedgerRef.current?.runEnded(env.sessionId, env.occurredAt);
    }
  }, [commitWait, cancelQueueFallback, contentArrived, runEnded]);

  useEffect(() => {
    if (bridge === undefined) return;
    const b = bridge; // 闭包内的判空收窄(TS 不跨 async 回调)
    // mount 快照兜底:host-state 的 ready 广播可能早于本页订阅(打包版 cjs
    // host 冷启动快于 React mount,广播即丢,hostState 永远停在 'stopped' ——
    // 引导层/Files/Diff/Evidence 全部空转)。get-state 快照带权威 hostState。
    void b.getState().then((s) => {
      setState(s);
      setHostState(s.hostState);
    });
    const offState = b.onHostState((s, info) => {
      setHostState(s);
      setHostInfo(info);
      if (s !== 'ready') setModelKnown(false);
      // 每次就绪都重拉快照:mount 时拉的那份 hostVersion/hostPort 还是 null
      // (host 尚未起),不重拉就永远显示 "runtime ? · 127.0.0.1:?"。
      if (s === 'ready') {
        void b.getState().then(setState);
        void refreshSessions();
      }
    });
    const offEvents = bridge.onEventBatches((batch) => {
      for (const env of batch) applyEnvelope(env);
    });
    // 高频流块:当前会话的 text delta 拼接;line 帧进 Logs 面板;
    // reasoning 增量(模型的思考)进独立的思考块,与正文分开存、分开渲染
    const offChunks = bridge.onStreamChunks((c) => {
      if (c.kind === 'approval') {
        // 审批在别处(命令行 / 另一个窗口)被决定:只动同一个会话还在等的那张卡,别的会话的不动
        const done = parseApprovalDone(c.chunk);
        if (done === null) return;
        const list = pendingApprovals.current.get(c.sessionId);
        if (list !== undefined) pendingApprovals.current.set(c.sessionId, [...decideApprovalCard(list, done)]);
        if (c.sessionId === activeRef.current) {
          setItems((prev) => {
            const next = decideApprovalCard(prev, done);
            return next === prev ? prev : [...next];
          });
        }
        return;
      }
      if (c.sessionId === activeRef.current && c.chunk !== '' && c.kind === 'text') {
        setStreaming((prev) => (prev + c.chunk).slice(-40_000));
        contentArrived();
        setItems((prev) => closeThinking(prev, Date.now())); // 正文开始:思考块到此结束
      } else if (c.sessionId === activeRef.current && c.chunk !== '' && c.kind === 'reasoning') {
        contentArrived();
        setItems((prev) => appendThinking(prev, c.chunk, Date.now()));
      } else if (c.kind === 'line' && c.chunk !== '') {
        setLogs((prev) => [...prev.slice(-199), { sessionId: c.sessionId, text: c.chunk }]);
      }
    });
    return () => { offState(); offEvents(); offChunks(); };
  }, [applyEnvelope, contentArrived]);

  // 应用内更新(任务 13-C):后台静默下载 → 工具栏更新胶囊"重启更新";失败可重试;
  // 不出现"打开下载页"类入口(主路径永远是应用内一键安装)。
  useEffect(() => {
    if (bridge === undefined) return;
    return bridge.onUpdateState((st) => setUpdate(st));
  }, []);

  // v5.1 首启:未完成过向导且未被测试环境抑制 → 自动全屏弹出(一次)
  useEffect(() => {
    if (bridge === undefined) return;
    void bridge.getWizard().then((r) => {
      if ('done' in r && r.done !== true && r.suppressed !== true) setWizardOpen(true);
    });
  }, []);

  const refreshSessions = useCallback(async (cur: string | null = null): Promise<void> => {
    if (bridge === undefined) return;
    const r = await bridge.sessions();
    if ('sessions' in r && Array.isArray(r.sessions)) {
      // 待补存的改名在这里对账:对上了内核记录的那一行先按待补存的名字显示
      const pendingTitles = renameLedgerRef.current?.titlesFor(r.sessions) ?? new Map<string, string>();
      const overlay = titleOverlay.current;
      const mapped: SessionRow[] = r.sessions.map((s) => ({ id: s.id, title: listedTitle(s, pendingTitles, overlay), task: s.task, outcome: s.outcome, turns: s.turns, toolUses: s.toolUses, updatedAt: s.updatedAt, cwd: s.cwd }));
      setSessions((prev) => (cur === null ? mapped : [...prev, ...mapped.filter((m) => !prev.some((p) => p.id === m.id))]));
      setCursor('nextCursor' in r && typeof r.nextCursor === 'string' ? r.nextCursor : null);
    }
  }, []);

  useEffect(() => {
    if (hostState === 'ready') void refreshSessions(null);
  }, [hostState, refreshSessions]);

  /** 运行中注入(03 §六:输入在长任务时仍可用;非幂等动作由用户显式触发)。 */
  const inject = useCallback(async () => {
    if (bridge === undefined || draft.trim() === '' || activeSession === '') return;
    const text = draft;
    setDraft('');
    await bridge.inject(text, activeSession);
    setItems((prev) => [...prev, { kind: 'user', id: `inj-${Date.now()}`, text: `${text}${L.composer.injectedSuffix}` }]);
  }, [draft, activeSession, L]);

  /** 会话导出(runtime 同源 builder;文件写入只在 main 的保存对话框后)。 */
  const exportSession = useCallback(async (id: string): Promise<void> => {
    if (bridge === undefined) return;
    const r = await bridge.exportSession(id, L.exportDialog.title);
    if ('ok' in r && r.ok === true && r.path !== undefined) toast({ text: L.sidebar.exported(r.path), kind: 'success' });
    else if ('canceled' in r && r.canceled === true) { /* 用户取消 */ }
    else if ('error' in r) toast({ text: L.sidebar.exportFailed(r.error), kind: 'error' });
  }, [L, toast]);

  // runtime 连接(fake 时引导/徽章;真实入口信息)
  const [runtimeDismissed, setRuntimeDismissed] = useState(false);
  const [runtimeBusy, setRuntimeBusy] = useState(false);

  const pickRuntime = useCallback(async (): Promise<void> => {
    if (bridge === undefined) return;
    setRuntimeBusy(true);
    const r = await bridge.browseRuntime(L.runtimeDialog.title);
    if ('ok' in r && r.ok === true && r.entry !== undefined) {
      await bridge.setRuntime(r.entry); // 热切换:main 停旧 host 按新入口拉起
      setRuntimeDismissed(true);
      void bridge.getState().then(setState);
    }
    setRuntimeBusy(false);
  }, [L]);

  const resetRuntimeAuto = useCallback(async (): Promise<void> => {
    if (bridge === undefined) return;
    setRuntimeBusy(true);
    await bridge.setRuntime(''); // 清除覆盖 → 回到自动发现
    void bridge.getState().then(setState);
    setRuntimeBusy(false);
  }, []);

  /** 审批模式(权威在 runtime;切换显式且即时生效)。 */
  useEffect(() => {
    if (bridge === undefined || hostState !== 'ready') return;
    void bridge.approvalGet().then((r) => {
      if ('settings' in r && r.settings?.approval === 'auto') setApprovalMode('auto');
      else setApprovalMode('ask');
    });
  }, [hostState]);

  const switchApproval = useCallback(async (mode: 'ask' | 'auto') => {
    if (bridge === undefined) return;
    await bridge.approvalSet(mode);
    setApprovalMode(mode);
  }, []);

  const setEnterBehavior = useCallback((sends: boolean): void => {
    setEnterSends(sends);
    try { window.localStorage.setItem('hmh.enterSends', sends ? 'send' : 'newline'); } catch { /* 私有模式 */ }
  }, []);

  /** Provider 设置(03 §七:key 只显示 hasKey/末四位;保存直写 runtime,不回显)。 */
  const refreshProviders = useCallback(async () => {
    if (bridge === undefined) return;
    const r = await bridge.providers();
    if ('providersDetail' in r && Array.isArray(r.providersDetail)) {
      setProviders(r.providersDetail);
      setCurrentModel(typeof r.model === 'string' ? r.model : '');
      setModelKnown(true);
    }
    if ('chatProvider' in r && typeof r.chatProvider === 'string') setChatProvider(r.chatProvider);
    if ('busySessions' in r && Array.isArray(r.busySessions)) setBusySessions(new Set(r.busySessions));
  }, []);

  /** 模型切换(runtime POST /api/model:切 chat 路由,config 即时生效)。 */
  const switchModel = useCallback(async (name: string): Promise<void> => {
    if (bridge === undefined) return;
    const r = await bridge.modelSet(name);
    if ('ok' in r && r.ok === true) {
      void refreshProviders();
      toast({ text: L.topbar.modelSwitched(r.model ?? name), kind: 'success', durationMs: 2_500 });
    } else if ('error' in r) {
      toast({ text: L.topbar.modelSwitchFailed(r.error), kind: 'error' });
    }
  }, [refreshProviders, L, toast]);

  /** 设置 › 模型服务 › 保存 Provider:此前没有可用模型时顺手选用它,已有的选择不动。 */
  const saveProvider = useCallback(async () => {
    if (bridge === undefined) return;
    const input = providerInputOf(providerSetup);
    if (input === null) {
      setProviderHint(L.settings.required);
      return;
    }
    const { name, baseUrl, model, apiKey } = input;
    const r = await saveProviderThenSelect(bridge, apiKey === '' ? { name, baseUrl, model } : { name, baseUrl, model, apiKey });
    if (!r.ok) {
      setProviderHint(L.settings.saveFailed(r.error));
      return;
    }
    setProviderHint(providerSavedHint(L.settings, r));
    // 表单清空(密钥不留在内存里的表单上)、设置页收回成「添加模型服务」按钮
    dispatchProviderSetup({ type: 'reset' });
    setProviderAdding(false);
    void refreshProviders();
  }, [providerSetup, refreshProviders, L]);

  /** 会话归档/删除(runtime:archive/trash,可恢复)。 */
  const sessionOp = useCallback(async (id: string, op: SessionOp): Promise<void> => {
    if (bridge === undefined) return;
    const r = await bridge.sessionOp(id, op);
    if ('ok' in r && r.ok === true) {
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeSession === id) { setActiveSession(''); setItems([]); leaveSession(); }
      toast({ text: op === 'archive' ? L.sidebar.archived(id) : L.sidebar.deleted(id), kind: 'success' });
    } else if ('error' in r) {
      toast({ text: r.error, kind: 'error' });
    }
  }, [activeSession, L, toast, leaveSession]);

  const commitRename = useCallback(async (id: string, raw: string): Promise<void> => {
    setRenamingId(null);
    const title = raw.trim().slice(0, 120);
    const cur = sessions.find((s) => s.id === id);
    if (bridge === undefined || cur === undefined || title === '' || title === cur.title) return;
    // 先上屏(optimistic),runtime 拒绝时回滚
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title } : s)));
    setOverlay(id, title);
    const r = await bridge.sessionRename(id, title);
    const ok = 'ok' in r && r.ok === true;
    const notFound = !ok && 'code' in r && r.code === 'NOT_FOUND';
    if (notFound) renameLedgerRef.current?.put(id, title, cur.cwd);
    else if (ok) { renameLedgerRef.current?.delete(id); setOverlay(id, null); }
    else {
      renameLedgerRef.current?.delete(id);
      setOverlay(id, null);
      setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: cur.title } : s)));
    }
    const saved = ok || notFound;
    toast({
      text: saved ? L.sidebar.renamed(title) : L.sidebar.renameFailed('error' in r ? r.error : ''),
      kind: saved ? 'success' : 'error',
      durationMs: 2_500,
    });
  }, [sessions, L, setOverlay, toast]);

  /** 工作区(03 §六:runtime 单选 cwd;Files 面板顶部选择器)。 */
  const refreshWorkspaces = useCallback(async () => {
    if (bridge === undefined) return;
    const r = await bridge.workspaces();
    if ('items' in r) setWorkspaces({ current: r.current, items: r.items });
  }, []);

  /** 切到某个工作区。成了先把列表换成切换后的,再清文件数据 ——「文件」页签重新开始列时才知道新的根在哪。 */
  const useWorkspace = useCallback(async (id: string) => {
    if (bridge === undefined) return;
    const r = await bridge.workspaceUse(id);
    if ('ok' in r && r.ok === true) {
      await refreshWorkspaces();
      setFsData(null);
    }
  }, [refreshWorkspaces]);

  /** 历史会话:加载 runtime 的 transcript 预览(最后 80 条)+ 该会话尚未处理的审批卡。 */
  const openSession = useCallback(async (id: string): Promise<void> => {
    setActiveSession(id);
    setItems([]);
    setStreaming('');
    setRunStatus(null);
    leaveSession(); // 上一个会话的等待占位 / 排队标记不带过来
    setDrawerOpen(false); // 窄窗抽屉模式下选完会话即收起,把工作区让出来
    // 打开时自动展开其所属工作区组(收起状态里删掉该 cwd)
    const cwd = sessions.find((s) => s.id === id)?.cwd ?? '';
    if (cwd !== '') {
      setCollapsedGroups((prev) => {
        if (!prev.has(cwd)) return prev;
        const next = new Set(prev);
        next.delete(cwd);
        try { window.localStorage.setItem('hmh.collapsedWs', JSON.stringify([...next])); } catch { /* 私有模式 */ }
        return next;
      });
    }
    if (bridge === undefined) return;
    const r = await bridge.sessionPreview(id);
    const loaded: Item[] = [];
    if ('messages' in r && Array.isArray(r.messages)) {
      for (const m of r.messages) {
        if (m.role === 'user') loaded.push({ kind: 'user', id: `h-u-${loaded.length}`, text: m.text });
        else if (m.role === 'assistant') loaded.push({ kind: 'assistant', id: `h-a-${loaded.length}`, text: m.text });
      }
    }
    setItems([...loaded.slice(-40), ...(pendingApprovals.current.get(id) ?? [])]);
  }, [sessions, leaveSession]);
  openSessionRef.current = openSession;

  /** 新建一个本地会话并切过去(回它的 id)。Ctrl+N、工具栏的「新建会话」、空状态里的按钮、空状态下直接发送,走的都是这一个。 */
  const newSession = useCallback((): string => {
    const id = `web-${Date.now().toString(36)}`;
    const ws = workspaces;
    const cwd = ws !== null ? (ws.items.find((w) => w.id === ws.current)?.path ?? '') : '';
    setSessions((prev) => [{ id, title: L.sidebar.newSessionTitle, task: '', outcome: '', turns: 0, toolUses: 0, updatedAt: new Date().toISOString(), cwd }, ...prev]);
    setActiveSession(id);
    setItems([]);
    setStreaming('');
    setRunStatus(null);
    leaveSession();
    setDrawerOpen(false); // 窄窗抽屉模式下新建即收起
    return id;
  }, [L, workspaces, leaveSession]);

  /* ---- 工作区管理(2026-10-11 对标 DSH:左栏工作区栏 + 新建会话选工作区) ----
     hmharness 语义:工作区是 runtime 级单选 cwd(/api/workspaces/use),
     切换影响后续任务;任务运行中切换会被 runtime 409 拒绝,UI 如实转达。 */
  const switchWorkspace = useCallback(async (id: string): Promise<boolean> => {
    if (bridge === undefined) return false;
    const r = await bridge.workspaceUse(id);
    if ('ok' in r && r.ok === true) {
      await refreshWorkspaces(); // 先换列表,再清文件数据(同 useWorkspace)
      setFsData(null); // Files 面板跟随新工作区根
      return true;
    }
    if ('error' in r) toast({ text: L.sidebar.wsAddFailed(errorText(r.error)), kind: 'error' });
    return false;
  }, [refreshWorkspaces, L, toast]);

  /** 在指定工作区新建会话(先切换 runtime cwd 再建)。 */
  const newSessionIn = useCallback(async (wsId: string): Promise<void> => {
    setWsMenuState(null);
    const cur = workspaces?.current;
    if (wsId !== cur) await switchWorkspace(wsId);
    newSession();
  }, [workspaces, switchWorkspace, newSession]);

  /** 菜单里的"添加工作区":原生目录选择 → 注册 → 自动切换。 */
  const addWorkspaceBrowse = useCallback(async (): Promise<void> => {
    if (bridge === undefined) return;
    const picked = await bridge.pickDirectory(L.dirDialog.title);
    if (!('ok' in picked) || picked.ok !== true || picked.path === undefined) return;
    const path = picked.path;
    const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    const r = await bridge.workspaceAdd(name, path);
    if ('ok' in r && r.ok === true) {
      const list = await bridge.workspaces();
      if ('items' in list) {
        setWorkspaces({ current: list.current, items: list.items });
        const hit = list.items.find((w) => w.path.toLowerCase() === path.toLowerCase());
        if (hit !== undefined) await switchWorkspace(hit.id);
      }
    } else if ('error' in r) {
      toast({ text: L.sidebar.wsAddFailed(errorText(r.error)), kind: 'error' });
    }
  }, [L, switchWorkspace, toast]);

  /** 检查器「文件」页签里的「添加工作区(绝对路径)」:回车 → 注册 → 成功提示,并选中新加的这个(与「浏览…」选目录之后一样)。
   *  认不认得出按路径比(sameWorkspacePath);认不出就只提示。失败提示照旧。 */
  const addWorkspace = useCallback(async () => {
    if (bridge === undefined || wsAddPath.trim() === '') return;
    const path = wsAddPath.trim();
    const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    const r = await bridge.workspaceAdd(name, path);
    if ('ok' in r && r.ok === true) {
      setWsAddPath('');
      // 答复里带着新列表;没带的主机再拉一次
      const list = r.items !== undefined && r.current !== undefined ? { current: r.current, items: r.items } : await bridge.workspaces();
      if ('items' in list) {
        setWorkspaces({ current: list.current, items: list.items });
        toast({ text: L.dock.addWsDone(name), kind: 'success' });
        const hit = list.items.find((w) => sameWorkspacePath(w.path, path));
        if (hit !== undefined) await switchWorkspace(hit.id);
      }
      return;
    }
    if ('error' in r) toast({ text: L.dock.addWsFailed(errorText(r.error)), kind: 'error' });
  }, [wsAddPath, L, toast, switchWorkspace]);

  /** 从列表移除工作区(POL3;只动列表:磁盘上的文件与归在它下面的会话都不删,想再用再添加一次,所以不设确认框)。流程在 workspace-remove.ts。 */
  const removeWorkspace = useCallback((id: string): Promise<void> => {
    const b = bridge;
    if (b === undefined) return Promise.resolve();
    return removeWorkspaceWith({
      remove: (wid) => b.workspaceDelete(wid),
      nameOf: (wid) => workspaces?.items.find((w) => w.id === wid)?.name ?? wid,
      show: setWorkspaces,
      reload: refreshWorkspaces,
      toast: (text, kind) => toast({ text, kind }),
      dock: L.dock,
    }, id);
  }, [workspaces, L, toast, refreshWorkspaces]);

  /** 工作区菜单(单一实例):选择工作区 = 在该工作区新建会话;每行行尾 = 移除;末项 = 添加工作区。 */
  const wsMenu = useMemo<WsMenuApi>(() => ({
    where: wsMenuState?.where ?? null,
    anchor: wsMenuState?.anchor ?? null,
    keyboard: wsMenuState?.keyboard ?? false,
    // 打开就重拉一次列表:别处(手机 / TUI / 网页版 / 输入框)刚加的、刚移除的立刻看得到
    open: (where, el, keyboard) => {
      if (el === null) return;
      void refreshWorkspaces();
      setWsMenuState({ where, anchor: boxOf(el.getBoundingClientRect()), keyboard });
    },
    close: () => setWsMenuState(null),
  }), [wsMenuState, refreshWorkspaces]);
  const wsEntries = useMemo<MenuEntry[]>(() => [
    { kind: 'label', label: L.sidebar.pickWsFirst },
    ...(workspaces?.items ?? []).map((w) => mi({
      label: w.name,
      icon: w.id === workspaces?.current ? 'folder-open' : 'folder',
      checked: w.id === workspaces?.current,
      // 路径放得下整个显示,放不下只显示所在位置的结尾(截在文字这一层,不交给省略号 —— 省略号砍的是结尾,一列工作区就分不出谁是谁)
      meta: whereOfPath(w.path),
      onSelect: () => { void newSessionIn(w.id); },
      remove: wsRemoveControl(L.dock, w.name, w.id === workspaces?.current, () => { void removeWorkspace(w.id); }),
    })),
    sep(),
    mi({ label: L.sidebar.wsAdd, icon: 'plus', onSelect: () => { wsMenu.close(); void addWorkspaceBrowse(); } }),
  ], [workspaces, L, newSessionIn, addWorkspaceBrowse, wsMenu, removeWorkspace]);

  // ---- 设置 / 快捷键 / 命令面板:三者互斥(同批打开时后者替换前者) ----
  const openSettings = useCallback((tab: SettingsTab = 'general'): void => {
    setCmdOpen(false);
    setShortcutsOpen(false);
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);
  /** 配置表单的密钥框每加一拿到焦点一次(KEY5:从「去配置」横幅进来时)。 */
  const [providerFocusKey, setProviderFocusKey] = useState(0);
  /** 表单摆出来时什么都没选 → 默认选中第一张免费卡片,焦点放在密钥框(「去配置」横幅与设置里的「添加模型服务」同一个规矩);已经选了服务商就保留原来的。 */
  const startProviderSetup = useCallback((): void => {
    if (providerSetup.pickedId === null) dispatchProviderSetup({ type: 'pick', id: freePresets()[0]?.id ?? 'zhipu', via: 'free' });
    setProviderFocusKey((n) => n + 1);
  }, [providerSetup.pickedId]);
  // 「还没有配置模型服务 · 去配置」(KEY5):进来就是「免费开始」
  const openFreeSetup = useCallback((): void => {
    startProviderSetup();
    openSettings('providers');
  }, [startProviderSetup, openSettings]);
  // 设置 › 模型服务 ›「添加模型服务」:展开表单(经包过的 setProviderAdding —— 它顺手收掉上一次保存的提示)
  const addProvider = useCallback((): void => {
    startProviderSetup();
    setProviderAdding(true);
  }, [startProviderSetup]);
  const openShortcuts = useCallback((): void => {
    setCmdOpen(false);
    setSettingsOpen(false);
    setShortcutsOpen(true);
  }, []);
  const openCmdk = useCallback((): void => {
    setSettingsOpen(false);
    setShortcutsOpen(false);
    setCmdOpen(true);
  }, []);

  /** 保存的运行时入口失效、主进程已自动改道:同一条改道记录只提示一次。
   *  停留 8s(比默认长:启动时用户未必正看着窗口);漏看了仍能在设置「内核」里看到。 */
  const fallbackNotified = useRef('');
  useEffect(() => {
    const fb = state?.runtimeFallback;
    if (fb == null) return;
    const key = `${fb.stale}\n${fb.entry}\n${fb.kind}`;
    if (fallbackNotified.current === key) return;
    fallbackNotified.current = key;
    toast({
      text: runtimeFallbackToast(L, fb),
      kind: 'warning',
      durationMs: 8_000,
      action: { label: L.runtimeFallback.settingsAction, onClick: () => openSettings('kernel') },
    });
  }, [state, L, toast, openSettings]);

  /** 「关于」里的检查更新 / ⋯ 菜单「检查更新…」:结果以 Toast 反馈(发现新版本即后台下载)。 */
  const checkUpdate = useCallback(async (): Promise<void> => {
    if (bridge === undefined || checkingUpdate) return;
    setCheckingUpdate(true);
    const r = await bridge.checkUpdate();
    setCheckingUpdate(false);
    // UpdateStateDto 自己也有 error 字段:失败形态靠 code 区分
    if ('code' in r) { toast({ text: L.settings.checkFailed(r.error), kind: 'error' }); return; }
    if (r.downloaded) { toast({ text: L.update.ready(r.latest ?? '?'), kind: 'success' }); return; }
    if (r.error !== '') { toast({ text: L.settings.checkFailed(r.error), kind: 'error' }); return; }
    toast({ text: r.latest !== null ? L.update.downloading(r.latest) : L.settings.upToDate(r.currentVersion), kind: 'info' });
  }, [checkingUpdate, L, toast]);

  /** 「手动安装」/「打开安装包所在位置」(UPD1):在资源管理器里选中已下载的安装包;安装包已经不在了就说一声。 */
  const revealUpdate = useCallback(async (): Promise<void> => {
    if (bridge === undefined) return;
    const r = await bridge.revealUpdate();
    if (!('ok' in r)) toast({ text: L.update.revealFailed, kind: 'error' });
  }, [L, toast]);

  // 菜单动作(Alt 呼出的原生应用菜单 / 托盘 → 主题/面板/语言;文件→新建)
  useEffect(() => {
    if (bridge === undefined) return;
    const off = bridge.onMenuAction((action) => {
      if (action === 'new-session') newSession();
      else if (action === 'shortcuts') openShortcuts();
      else if (action === 'open-settings') openSettings();
      else if (action === 'open-remote') { setDockOpen(true); setDockTab('remote'); }
      else if (action === 'theme-dark') setTheme('dark');
      else if (action === 'theme-light') setTheme('light');
      else if (action === 'locale-zh') setLocale('zh');
      else if (action === 'locale-en') setLocale('en');
      else if (action === 'toggle-locale') setLocale(locale === 'zh' ? 'en' : 'zh');
      else if (action === 'toggle-sidebar') toggleSidebar();
      // 应用菜单「检查更新…」在已下载时:与胶囊同一个确认卡(UPD1)
      else if (action === 'update-apply') setUpdateConfirming(true);
    });
    return off;
  }, [locale, newSession, openShortcuts, openSettings, setTheme, setLocale, toggleSidebar]);

  // Esc 层级(蓝本 §8):window 捕获阶段唯一的 Esc 处理器——关掉最后打开的一层并截停事件;
  // 没有任何浮层时才落到下面冒泡阶段的兜底(清空搜索框)。
  useEffect(() => {
    const onEscape = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      if (closeTopLayer()) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, []);
  // 窄窗抽屉与 @ 附件选择器也是 Esc 层级里的一层
  useEscapeLayer(narrow && drawerOpen, () => setDrawerOpen(false));
  const closeAtt = useCallback((): void => { setAttOpen(false); setAttResults([]); }, []);
  useEscapeLayer(attOpen, closeAtt);

  // 全局快捷键(蓝本 §8):Ctrl+K 命令面板 / Ctrl+N 新会话 / Ctrl+, 设置 / Ctrl+/ 快捷键帮助 /
  // Ctrl+B 侧栏 / Ctrl+Alt+I 检查器 / Ctrl+F 聚焦会话搜索;向导或窗内面板打开时不抢这些键
  const modal = settingsOpen || cmdOpen || shortcutsOpen || wizardOpen || updateConfirmOpen;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        // 走到这里的 Esc 没有关掉任何浮层:焦点在搜索框内 → 清空(已是空的 → 失焦)
        const field = searchRef.current;
        if (field === null || document.activeElement !== field) return;
        e.preventDefault();
        if (field.value !== '') setSearch(''); else field.blur();
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (e.altKey) {
        if (k === 'i' && !e.shiftKey) { e.preventDefault(); if (!modal) { closeAllLayers(); setDockOpen((v) => !v); } }
        return;
      }
      if (e.shiftKey) {
        if (k === 'p') { e.preventDefault(); if (!modal) openSettings(); }
        return;
      }
      if (k === 'k') { e.preventDefault(); if (cmdOpen) setCmdOpen(false); else openCmdk(); }
      else if (k === ',') { e.preventDefault(); if (settingsOpen) setSettingsOpen(false); else openSettings(); }
      else if (k === '/') { e.preventDefault(); if (shortcutsOpen) setShortcutsOpen(false); else openShortcuts(); }
      else if (k === 'n') { e.preventDefault(); if (!modal) { closeAllLayers(); newSession(); } }
      else if (k === 'b') { e.preventDefault(); if (!modal) { closeAllLayers(); if (narrow) setDrawerOpen(!sidebarVisible); else toggleSidebar(); } }
      else if (k === 'f') {
        e.preventDefault();
        if (modal) return;
        closeAllLayers();
        if (!sidebarVisible && narrow) setDrawerOpen(true); else if (!sidebarVisible) toggleSidebar();
        window.setTimeout(() => { searchRef.current?.focus(); searchRef.current?.select(); }, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, cmdOpen, settingsOpen, shortcutsOpen, narrow, sidebarVisible, toggleSidebar, newSession, openSettings, openShortcuts, openCmdk]);

  /** @ 附件搜索(runtime 授权路径来源)。 */
  const searchFiles = useCallback(async (q: string) => {
    if (bridge === undefined || q.trim() === '') { setAttResults([]); return; }
    const r = await bridge.fsSearch(q.trim());
    if ('results' in r) setAttResults(r.results.slice(0, 12));
  }, []);

  /** 图片附件:粘贴/拖放/上传的图片读成 dataUrl(runtime vision 协议)。
   *  类型白名单 PNG/JPEG/WebP、单张 ≤6MB、总数 ≤3(与 runtime 合同一致)。 */
  const addImageFiles = useCallback(async (files: File[]): Promise<string> => {
    const errs: string[] = [];
    for (const f of files) {
      const okType = f.type === 'image/png' || f.type === 'image/jpeg' || f.type === 'image/webp';
      if (!okType) { errs.push(L.composer.imgWrongType); continue; }
      if (f.size > 6 * 1024 * 1024) { errs.push(L.composer.imgTooLarge); continue; }
      if (images.length >= 3) { errs.push(L.composer.imgLimit); break; }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = (): void => resolve(String(fr.result));
        fr.onerror = (): void => reject(fr.error);
        fr.readAsDataURL(f);
      }).catch(() => '');
      if (dataUrl === '' || !dataUrl.startsWith('data:image/')) { errs.push(L.composer.imgWrongType); continue; }
      setImages((prev) => (prev.length >= 3 ? prev : [...prev, { name: f.name || `image-${prev.length + 1}.png`, dataUrl }]));
    }
    return errs[0] ?? '';
  }, [images.length, L]);

  /** 拖放文件:非图片(有磁盘路径)→ attachments;图片无路径 → images。 */
  const addDroppedFiles = useCallback((files: File[]): void => {
    const withPath = files.filter((f) => {
      const p = (f as File & { path?: string }).path;
      return typeof p === 'string' && p !== '';
    });
    if (withPath.length > 0) {
      setAttachments((prev) => {
        const next = [...prev];
        for (const f of withPath) {
          const p = (f as File & { path?: string }).path ?? '';
          if (!next.some((a) => a.path === p)) next.push({ rel: f.name || p.split(/[\\/]/).pop() || p, path: p });
        }
        return next.slice(0, 10);
      });
    }
    const noPath = files.filter((f) => (f as File & { path?: string }).path === undefined);
    if (noPath.length > 0) void addImageFiles(noPath).then((err) => { if (err !== '') toast({ text: err, kind: 'error' }); });
  }, [addImageFiles, toast]);

  /** 📎 上传本地文件(原生多选对话框;runtime 要求路径在工作区内)。 */
  const uploadFiles = useCallback(async (): Promise<void> => {
    if (bridge === undefined) return;
    const r = await bridge.pickFiles(L.filesDialog.title);
    if ('ok' in r && r.ok === true && Array.isArray(r.paths)) {
      setAttachments((prev) => {
        const next = [...prev];
        for (const p of r.paths ?? []) {
          if (!next.some((a) => a.path === p)) next.push({ rel: p.split(/[\\/]/).pop() ?? p, path: p });
        }
        return next.slice(0, 10);
      });
    }
  }, [L]);

  /** 「+」→ 选择文件夹:系统目录选择器 → 注册为工作区(不切换当前工作区)。 */
  const pickFolderAsWorkspace = useCallback(async (): Promise<void> => {
    if (bridge === undefined) return;
    const r = await bridge.pickDirectory(L.dirDialog.title);
    if (!('ok' in r) || r.ok !== true || r.path === undefined) return;
    const path = r.path;
    const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    const a = await bridge.workspaceAdd(name, path);
    if ('ok' in a && a.ok === true) {
      void refreshWorkspaces();
      toast({ text: L.composer.folderAdded(name), kind: 'success' });
    } else if ('error' in a) {
      toast({ text: L.sidebar.wsAddFailed(errorText(a.error)), kind: 'error' });
    }
  }, [L, toast, refreshWorkspaces]);

  const togglePin = useCallback((id: string): void => {
    setPinned((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      try { window.localStorage.setItem('hmh.pinned', JSON.stringify([...next])); } catch { /* 私有模式 */ }
      return next;
    });
  }, []);

  /** 当前没有可用的对话模型:发送被拦住(不发请求、不进运行态、草稿保留),输入框下方提示去配置。 */
  const noModel = needsModelSetup({ known: modelKnown, model: currentModel });

  const send = useCallback(async () => {
    if (bridge === undefined || draft.trim() === '' || noModel) return;
    // 没有会话(空状态)就直接打字发送:先新建会话(与 Ctrl+N、空状态里的按钮是同一个函数),再把这一条发到新会话里
    const sid = activeSession !== '' ? activeSession : newSession();
    const text = draft;
    const atts = attachments.map((a) => a.path);
    const imgs = images;
    setDraft('');
    setAttachments([]);
    setImages([]);
    setRunStatus('running');
    sentRef.current = text; // 去重键:run.started 回流时识别同一条消息
    // 发送后立刻进入等待:助手占位 + 状态文字,直到第一段内容到来
    const uid = `local-${Date.now()}`;
    cancelQueueFallback();
    commitWait(reduceWait(null, { type: 'sent', text, now: Date.now() }));
    setQueuedId(null);
    const imgNames = imgs.map((im) => `@${im.name}`).join(' ');
    setItems((prev) => [...prev, { kind: 'user', id: uid, sent: text, text: `${imgNames !== '' ? `${imgNames}\n` : ''}${attachments.length > 0 ? `${attachments.map((a) => `@${a.rel}`).join(' ')}\n` : ''}${text}` }]);
    const r = await bridge.sendTask(text, sid, 'ask', atts, imgs);
    if ('ok' in r && r.ok !== true) {
      const reason = 'code' in r && r.code !== 'SEND_FAILED' ? ` [${String(r.code)}]` : '';
      commitWait(null);
      setItems((prev) => appendFailure(prev, { id: `send-${Date.now()}`, sessionId: sid, runId: L.errors.noRun, failures: [{ code: 'SEND_FAILED', message: `${L.errors.sendFailed}${reason}` }] }, Date.now()));
      setRunStatus(null);
    } else if (isQueuedReply(r)) {
      // 会话还在运行:内核把这条任务排了队,轮到它开始(run.started)之前显示「排队中」
      commitWait(reduceWait(waitRef.current, { type: 'queued' }));
      setQueuedId(uid);
    }
  }, [draft, activeSession, newSession, attachments, images, L, noModel, cancelQueueFallback, commitWait]);

  const approve = useCallback(async (granted: boolean) => {
    if (bridge === undefined || activeSession === '') return;
    setApprovalBusy(true);
    pendingApprovals.current.delete(activeSession);
    await bridge.approve(granted, activeSession);
    setTimeout(() => setApprovalBusy(false), 400);
  }, [activeSession]);

  const interrupt = useCallback(async () => {
    if (bridge === undefined || activeSession === '') return;
    stopRequested.current = { sessionId: activeSession, at: Date.now() };
    // 用户点了停止:等待占位与排队标记立刻撤下,正在进行的思考块到此结束
    cancelQueueFallback();
    commitWait(null);
    setQueuedId(null);
    setItems((prev) => closeThinking(prev, Date.now()));
    await bridge.interrupt(activeSession);
    setRunStatus(null);
  }, [activeSession, cancelQueueFallback, commitWait]);

  /* ---- M4:Files 面板 ---- */
  /** 列一个目录;内核没列出它(目录已经不在了等)回 false,界面保持原样。 */
  const loadFs = useCallback(async (path: string): Promise<boolean> => {
    if (bridge === undefined) return false;
    setFsPreview(null);
    const r = await bridge.fsList(path);
    if (!('dirs' in r)) return false;
    setFsData(r);
    setFsPath(r.path);
    return true;
  }, []);

  /** 「文件」页签重新开始列的地方(POL2):当前工作区的根目录 —— 空路径列的是文件系统根(盘符 / /),得自己一层层点进工作区。
   *  没有工作区,或内核列不了那个目录(工作区的目录已经不在了),才退回列文件系统根;页签不停在「加载中」。 */
  const loadFsStart = useCallback(async (): Promise<void> => {
    if (bridge === undefined) return;
    let ws = workspaces;
    if (ws === null) {
      const r = await bridge.workspaces();
      if ('items' in r) { ws = { current: r.current, items: r.items }; setWorkspaces(ws); }
    }
    const root = fsStartPath(ws);
    if (!(root !== '' && (await loadFs(root)))) await loadFs('');
  }, [bridge, workspaces, loadFs]);

  const previewFile = useCallback(async (path: string) => {
    if (bridge === undefined) return;
    const r = await bridge.fsRead(path);
    if ('text' in r && r.text !== undefined) {
      setFsPreview({ name: r.rel ?? path, text: r.text, binary: false });
    } else if ('binary' in r && r.binary === true) {
      setFsPreview({ name: r.rel ?? path, text: L.dock.binary, binary: true });
    }
  }, [L]);

  // 手机远程控制(7788 web 守护;用户显式启动)
  const [remoteWeb, setRemoteWeb] = useState<RemoteWebDto | null>(null);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const refreshRemoteWeb = useCallback(async () => {
    if (bridge === undefined) return;
    const r = await bridge.remoteWebStatus();
    if ('up' in r) setRemoteWeb(r);
  }, []);
  const startRemoteWeb = useCallback(async () => {
    if (bridge === undefined) return;
    setRemoteBusy(true);
    const r = await bridge.remoteWebStart();
    if ('ok' in r && r.ok === true) { void refreshRemoteWeb(); }
    else if ('error' in r) toast({ text: r.error, kind: 'error' });
    setRemoteBusy(false);
  }, [refreshRemoteWeb, toast]);
  const stopRemoteWeb = useCallback(async () => {
    if (bridge === undefined) return;
    setRemoteBusy(true);
    await bridge.remoteWebStop();
    void refreshRemoteWeb();
    setRemoteBusy(false);
  }, [refreshRemoteWeb]);
  const setRemoteAutostart = useCallback(async (enabled: boolean) => {
    if (bridge === undefined) return;
    setRemoteBusy(true);
    const r = await bridge.remoteWebAutostart(enabled);
    if ('error' in r) toast({ text: r.error, kind: 'error' });
    void refreshRemoteWeb();
    setRemoteBusy(false);
  }, [refreshRemoteWeb, toast]);

  /* ---- M5:Evidence 面板 ---- */
  const loadCog = useCallback(async () => {
    if (bridge === undefined) return;
    const r = await bridge.cognitive();
    if (!('error' in r)) setCog(r);
  }, []);

  /** Diff 面板(M4):只读 git 变更(会话 cwd)。 */
  const loadDiff = useCallback(async () => {
    if (bridge === undefined) return;
    const r = await bridge.diff(activeSession);
    if (!('error' in r)) setDiff(r);
  }, [activeSession]);

  useEffect(() => {
    // 没有正在浏览的路径时(切到这一页签 / 切换工作区 / 添加工作区之后)从当前工作区的根目录开始列
    if (dockTab === 'files' && fsData === null && hostState === 'ready') void loadFsStart();
    if (dockTab === 'evidence' && cog === null && hostState === 'ready') void loadCog();
    if (dockTab === 'diff' && hostState === 'ready') void loadDiff();
    if (dockTab === 'remote') void refreshRemoteWeb();
  }, [dockTab, hostState, fsData, cog, loadFsStart, loadCog, loadDiff, refreshRemoteWeb]);

  useEffect(() => {
    if (hostState === 'ready') void refreshProviders(); // 模型弹出按钮 + 首跑引导数据
    // 工作区列表:工具栏标题(无会话时 = 工作区名)、侧栏工作区行与分组排序都依赖它,就绪即拉
    if (hostState === 'ready') void refreshWorkspaces();
  }, [hostState, refreshProviders, refreshWorkspaces]);

  const commands = useMemo<Command[]>(() => [
    { id: 'new-session', group: 'session', label: L.cmdk.newSession, icon: 'new-session', shortcut: 'Ctrl+N', run: newSession },
    { id: 'stop', group: 'session', label: L.cmdk.stopTask, icon: 'stop', run: () => { void interrupt(); } },
    { id: 'toggle-sidebar', group: 'view', label: L.cmdk.toggleSidebar, icon: 'sidebar', shortcut: 'Ctrl+B', run: toggleSidebar },
    { id: 'toggle-inspector', group: 'view', label: L.cmdk.toggleInspector, icon: 'inspector', shortcut: 'Ctrl+Alt+I', run: () => setDockOpen((v) => !v) },
    { id: 'open-settings', group: 'view', label: L.cmdk.openSettings, icon: 'settings', shortcut: 'Ctrl+,', run: () => openSettings() },
    { id: 'open-shortcuts', group: 'view', label: L.cmdk.openShortcuts, icon: 'keyboard', shortcut: 'Ctrl+/', run: openShortcuts },
    ...DOCK_TABS.map((t): Command => ({ id: `tab:${t.value}`, group: 'inspector', label: L.cmdk.ctx(L.dock[t.label]), icon: t.icon, run: () => { setDockOpen(true); setDockTab(t.value); } })),
  ], [L, newSession, interrupt, toggleSidebar, openSettings, openShortcuts]);

  const busy = runStatus === 'running' || runStatus === 'waiting_approval' || runStatus === 'planning' || runStatus === 'verifying';

  /** 会话按工作区分组(2026-10-11:组头可展开/收起)。当前工作区组置顶,
   *  其余按组内最新活动排序;组内收藏优先;支持文本搜索与状态过滤。 */
  const sessionGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = sessions.filter((s) => {
      if (q !== '' && !s.id.toLowerCase().includes(q) && !s.title.toLowerCase().includes(q) && !s.task.toLowerCase().includes(q)) return false;
      if (statusFilter === 'running') return busySessions.has(s.id);
      if (statusFilter === 'ok') return s.outcome === 'ok';
      if (statusFilter === 'failed') return s.outcome === 'failed';
      return true;
    });
    const map = new Map<string, SessionRow[]>();
    for (const s of filtered) {
      const key = s.cwd || '';
      const arr = map.get(key);
      if (arr === undefined) map.set(key, [s]); else arr.push(s);
    }
    const curWsPath = workspaces?.items.find((w) => w.id === workspaces.current)?.path ?? '';
    const list = [...map.entries()].map(([cwd, items]) => ({
      cwd,
      name: cwd === '' ? L.sidebar.noWs : (cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd),
      items: [...items].sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id))),
    }));
    list.sort((a, b) => {
      const aCur = a.cwd === curWsPath ? 1 : 0;
      const bCur = b.cwd === curWsPath ? 1 : 0;
      if (aCur !== bCur) return bCur - aCur;
      return (b.items[0]?.updatedAt ?? '').localeCompare(a.items[0]?.updatedAt ?? '');
    });
    return list;
  }, [sessions, search, statusFilter, busySessions, pinned, workspaces, L]);
  const statusLabel = useCallback((s: string): string => {
    switch (s) {
      case 'planning': return L.status.planning;
      case 'running': return L.status.running;
      case 'waiting_approval': return L.status.waitingApproval;
      case 'verifying': return L.status.verifying;
      case 'recovering': return L.status.recovering;
      case 'completed': return L.status.completed;
      case 'failed': return L.status.failed;
      case 'cancelled': return L.status.cancelled;
      case 'idle': return L.status.idle;
      case 'ready': return L.status.connected;
      case 'stopped': return L.status.stopped;
      case 'starting': return L.status.starting;
      case 'restarting': return L.status.restarting;
      default: return s;
    }
  }, [L]);

  const hostBadge = useMemo(() => {
    const connected = hostState === 'ready';
    const label = connected ? L.status.connected : statusLabel(hostState);
    return {
      label,
      connected,
      detail: connected ? L.topbar.runtimeDetail(state?.hostVersion ?? '?', state?.hostPort ?? '?') : (hostInfo.lastError ?? ''),
    };
  }, [state, hostState, hostInfo, L, statusLabel]);

  /** 工具栏标题 = 当前会话标题(无会话时 = 当前工作区名);不以应用名作标题([HIG]Toolbars)。 */
  const currentWs = workspaces?.items.find((w) => w.id === workspaces.current);
  const activeRow = sessions.find((s) => s.id === activeSession);
  const toolbarTitle = activeRow !== undefined
    ? (activeRow.title !== '' ? activeRow.title : activeRow.task.slice(0, 40) || activeRow.id)
    : (currentWs?.name ?? (workspaces === null ? L.dock.loading : L.toolbar.noWorkspace));
  const titleDetail = [toolbarTitle, activeRow?.cwd].filter(Boolean).join(' · ');
  const runLabel = runStatus === null ? null : statusLabel(runStatus);
  const startRename = useCallback((id: string): void => {
    if (!sidebarVisible) { if (narrow) setDrawerOpen(true); else setSidebarCollapsed(false); }
    setRenamingId(id);
  }, [sidebarVisible, narrow]);

  return (
    <div className="app-root">
      {wizardOpen && <SetupWizard L={L} locale={locale} hostState={hostState} providerSetup={providerSetup} dispatchProviderSetup={dispatchProviderSetup}
        onClose={() => { setWizardOpen(false); dispatchProviderSetup({ type: 'reset' }); }} onProviderSaved={() => { void refreshProviders(); }} />}
      {/* 统一工具栏(蓝本 §5.8):全宽 52px 玻璃,贯穿侧栏与检查器之上;右侧 150px 留给原生窗口控制 */}
      <Toolbar
        L={L}
        narrow={narrow}
        sidebarVisible={sidebarVisible}
        toggleSidebar={toggleSidebar}
        workspaces={workspaces}
        newSession={newSession}
        wsMenu={wsMenu}
        wsEntries={wsEntries}
        heading={toolbarTitle}
        headingTip={titleDetail}
        activeSession={activeSession}
        renameActive={() => startRename(activeSession)}
        exportActive={() => { void exportSession(activeSession); }}
        archiveActive={() => { void sessionOp(activeSession, 'archive'); }}
        demoMode={state?.mode === 'fake'}
        reopenGuide={() => setRuntimeDismissed(false)}
        noProvider={providers.length === 0 && hostState === 'ready' && state?.mode === 'real'}
        host={{ connected: hostBadge.connected, label: hostBadge.label, tip: L.toolbar.hostTip(hostBadge.label, hostBadge.detail) }}
        scrolled={streamEdge.top}
        busy={busy}
        runStatus={runStatus}
        runLabel={runLabel}
        stop={() => { void interrupt(); }}
        autoApprove={approvalMode === 'auto'}
        providers={providers}
        currentModel={currentModel}
        chatProvider={chatProvider}
        switchModel={(name) => { void switchModel(name); }}
        dockOpen={dockOpen}
        toggleDock={() => setDockOpen((v) => !v)}
        openSettings={() => openSettings()}
        openProviderSettings={() => openSettings('providers')}
        openShortcuts={openShortcuts}
        openRemote={() => { setDockOpen(true); setDockTab('remote'); }}
        openAbout={() => openSettings('about')}
        locale={locale}
        setLocale={setLocale}
        update={update}
        updateDismissed={updateDismissed}
        dismissUpdate={() => setUpdateDismissed(true)}
        applyUpdate={() => setUpdateConfirming(true)}
        retryUpdate={() => { if (bridge !== undefined) void bridge.applyUpdate(); }}
        revealUpdate={() => { void revealUpdate(); }}
        checkUpdate={() => { void checkUpdate(); }}
      />
      <div className={`app-shell${sidebarCollapsed && !narrow ? ' no-sidebar' : ''}${narrow && drawerOpen ? ' drawer-open' : ''}`}>
        {narrow && drawerOpen && <div className="sidebar-scrim" aria-hidden="true" onClick={() => setDrawerOpen(false)} />}
        {state !== null && state.mode === 'fake' && hostState === 'ready' && !runtimeDismissed && (
          <div className="runtime-guide" role="dialog" aria-label={L.guide.dialogAria}>
            <div className="runtime-guide-card">
              <div className="runtime-guide-title">{L.guide.title}</div>
              <p className="runtime-guide-text">{L.guide.text}</p>
              <div className="runtime-guide-actions">
                <button type="button" className="btn primary" disabled={runtimeBusy} onClick={() => void pickRuntime()}>{L.guide.pick}</button>
                <button type="button" className="btn ghost" disabled={runtimeBusy} onClick={() => setRuntimeDismissed(true)}>{L.guide.dismiss}</button>
              </div>
              <details className="runtime-guide-details" data-testid="runtime-guide-details">
                <summary>{L.guide.details}</summary>
                <p>{L.guide.detailsText}</p>
              </details>
            </div>
          </div>
        )}
        <Sidebar
          L={L}
          ariaHidden={narrow && !drawerOpen}
          search={search}
          setSearch={setSearch}
          searchRef={searchRef}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          workspaces={workspaces}
          wsMenu={wsMenu}
          wsEntries={wsEntries}
          groups={sessionGroups}
          collapsed={collapsedGroups}
          toggleGroup={toggleGroup}
          total={sessions.length}
          activeId={activeSession}
          open={(id) => { void openSession(id); }}
          pinned={pinned}
          togglePin={togglePin}
          exportSession={(id) => { void exportSession(id); }}
          sessionOp={(id, op) => { void sessionOp(id, op); }}
          renamingId={renamingId}
          startRename={startRename}
          commitRename={(id, title) => { void commitRename(id, title); }}
          cancelRename={() => setRenamingId(null)}
          busy={busySessions}
          hasMore={cursor !== null}
          loadMore={() => { if (cursor !== null) void refreshSessions(cursor); }}
        />

        <main className="workspace" aria-label={L.nav.workspace}>
          <ChatStream
            L={L}
            items={items}
            streaming={streaming}
            wait={wait}
            queuedId={queuedId}
            activeSession={activeSession}
            approvalBusy={approvalBusy}
            approve={(granted) => { void approve(granted); }}
            onNewSession={newSession}
            onEdge={setStreamEdge}
            onSetupModel={() => openSettings('providers')}
            sidebarIsDrawer={narrow}
          />

          <Composer
            L={L}
            activeSession={activeSession}
            busy={busy}
            scrolled={streamEdge.bottom}
            noModel={noModel}
            setupModel={openFreeSetup}
            draft={draft}
            setDraft={setDraft}
            enterSends={enterSends}
            send={() => { void send(); }}
            inject={() => { void inject(); }}
            attachments={attachments}
            images={images}
            removeAttachment={(path) => setAttachments((prev) => prev.filter((x) => x.path !== path))}
            removeImage={(i) => setImages((prev) => prev.filter((_, j) => j !== i))}
            pasteFiles={(files) => { void addImageFiles(files).then((err) => { if (err !== '') toast({ text: err, kind: 'error' }); }); }}
            dragOver={dragOver}
            dragOverChange={setDragOver}
            dropFiles={addDroppedFiles}
            picker={{
              open: attOpen, query: attQuery, results: attResults,
              openIt: () => setAttOpen(true), close: closeAtt,
              queryChange: (q) => { setAttQuery(q); void searchFiles(q); },
              pick: (f) => {
                setAttachments((prev) => (prev.some((a) => a.path === f.path) ? prev : [...prev, f]));
                closeAtt();
                setAttQuery('');
              },
            }}
            upload={() => { void uploadFiles(); }}
            pickFolder={() => { void pickFolderAsWorkspace(); }}
          >
            {activeSession !== '' && draft.trim().startsWith('/repo') && (
              <RepoSlashPanel
                L={L}
                wsPath={workspaces !== null ? (workspaces.items.find((w) => w.id === workspaces.current)?.path ?? '') : ''}
                onOpenPanel={() => { setDockOpen(true); setDockTab('repos'); }}
              />
            )}
          </Composer>
        </main>

        {dockOpen && (
          <Inspector
            L={L}
            tab={dockTab}
            setTab={setDockTab}
            state={state}
            hostLabel={hostBadge.label}
            sessionCount={sessions.length}
            activeSession={activeSession}
            runLabel={runLabel ?? L.status.idle}
            hostReady={hostState === 'ready'}
            files={{
              workspaces,
              useWorkspace: (id) => { void useWorkspace(id); },
              wsAddPath,
              setWsAddPath,
              addWorkspace: () => { void addWorkspace(); },
              removeWorkspace: (id) => { void removeWorkspace(id); },
              reloadWorkspaces: () => { void refreshWorkspaces(); },
              browse: () => {
                if (bridge === undefined) return;
                void bridge.pickDirectory(L.dirDialog.title).then((r) => {
                  if ('ok' in r && r.ok === true && r.path !== undefined) setWsAddPath(r.path);
                });
              },
              load: (path) => { void loadFs(path); },
              path: fsPath,
              data: fsData,
              preview: fsPreview,
              openFile: (path) => { void previewFile(path); },
            }}
            diff={diff}
            cog={cog}
            logs={logs}
            remote={{
              web: remoteWeb,
              busy: remoteBusy,
              start: () => { void startRemoteWeb(); },
              stop: () => { void stopRemoteWeb(); },
              setAutostart: (on) => { void setRemoteAutostart(on); },
            }}
            onAskAgent={(t) => setDraft(t)}
            onCloned={() => { void refreshWorkspaces(); }}
          />
        )}
      </div>
      <SettingsPanel
        L={L}
        open={settingsOpen}
        tab={settingsTab}
        setTab={setSettingsTab}
        close={() => setSettingsOpen(false)}
        locale={locale}
        setLocale={setLocale}
        enterSends={enterSends}
        setEnterBehavior={setEnterBehavior}
        reduceMotion={reduceMotion}
        setReduceMotion={setReduceMotion}
        material={material}
        setReduceTransparency={(on) => { if (bridge !== undefined) void bridge.setReduceTransparency(on); }}
        theme={theme}
        setTheme={setTheme}
        state={state}
        runtimeBusy={runtimeBusy}
        pickRuntime={() => { void pickRuntime(); }}
        resetRuntimeAuto={() => { void resetRuntimeAuto(); }}
        rerunWizard={() => { setSettingsOpen(false); setWizardOpen(true); }}
        approvalMode={approvalMode}
        switchApproval={(m) => { void switchApproval(m); }}
        providers={providers}
        providerSetup={providerSetup}
        dispatchProviderSetup={dispatchProviderSetup}
        providerAdding={providerAdding}
        addProvider={addProvider}
        saveProvider={() => { void saveProvider(); }}
        providerHint={providerHint}
        providerFocusKey={providerFocusKey}
        appVersion={state?.appVersion ?? ''}
        checkingUpdate={checkingUpdate}
        checkUpdate={() => { void checkUpdate(); }}
      />
      <CommandPalette L={L} open={cmdOpen} onClose={() => setCmdOpen(false)} commands={commands} />
      <ShortcutsPanel L={L} open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <UpdateConfirm
        L={L.update}
        version={update?.latest ?? ''}
        open={updateConfirmOpen}
        onLater={() => setUpdateConfirming(false)}
        onManual={() => { setUpdateConfirming(false); void revealUpdate(); }}
        onConfirm={() => { setUpdateConfirming(false); if (bridge !== undefined) void bridge.applyUpdate(); }}
      />
    </div>
  );
}
