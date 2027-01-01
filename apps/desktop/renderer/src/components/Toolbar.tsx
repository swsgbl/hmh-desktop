/**
 * 统一工具栏(蓝本 §5.8):全宽 52px 玻璃,贯穿侧栏与检查器之上;整条 drag 区,按钮 no-drag;
 * 右侧 150px 留给原生窗口控制。
 *   [侧栏开关] [＋ 新建会话 ▾]  会话标题 ▾  ········  [状态组] [模型 ▾] [检查器] [设置] [⋯] [更新胶囊]
 * 菜单全部自绘(ui/Menu),原生 title= 提示全部换成 ui/Tooltip;技术细节(runtime 版本 / 端口)
 * 只进 tooltip 与读屏文本,不上主栏。
 */
import { useCallback, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { ProviderDetailDto, UpdateStateDto, WorkspaceDto } from '../bridge.ts';
import type { Locale, Strings } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Menu, mi, sep, useMenuTrigger, type MenuEntry } from '../ui/Menu.tsx';
import { boxOf, type Box } from '../ui/position.ts';
import { Tip } from '../ui/Tooltip.tsx';
import { moreButtonName } from '../narrow-copy.ts';
import { UpdatePill, launchFailed, launchReason, updatePhase } from './UpdatePill.tsx';

/** 尾随区放不下时并进 ⋯ 菜单(NARROW3)。窗口最窄、状态最满时按先后把入口并进去,直到放得下为止:① 更新胶囊 ② 检查器钮;
 *  侧栏钮、新建钮、运行状态胶囊(含停止钮)、模型弹出按钮、设置钮、⋯ 钮永远留在工具栏上。
 *  断点都是窗口宽(px,与 window.innerWidth 比,不用屏幕宽),按尾随区里还有别的什么分档 —— 运行中(状态胶囊 + 停止钮)、自动批准徽标、
 *  未连接(状态文字,或运行中那一档留下的红点);分档名带 Off 的是未连接。数字是量出来的:uiverify-main-narrow.ts 的 overflowScan,
 *  中文、英文各量「从哪个宽度起不再伸进窗口控制区」,取两种语言都要并的那一档。0 = 最窄的 560 也放得下,并不进去。 */
type Level = 'neither' | 'run' | 'auto' | 'both';
type FullLevel = Level | `${Level}Off`;
const MERGE_AT: Record<'update' | 'inspector', Record<FullLevel, number>> = {
  update: { neither: 0, run: 584, auto: 600, both: 624, neitherOff: 621, runOff: 600, autoOff: 742, bothOff: 640 },
  inspector: { neither: 0, run: 0, auto: 566, both: 594, neitherOff: 587, runOff: 570, autoOff: 627, bothOff: 610 },
};
/** 未连接时的状态文字:两项都并进去了还放不下,文字收起、红点留下(第三步;0 = 用不着)。运行中那一档另由 RUNNING_TIGHT 管。 */
const TEXT_AT: Record<FullLevel, number> = { neither: 0, run: 0, auto: 0, both: 0, neitherOff: 0, runOff: 0, autoOff: 579, bothOff: 0 };
/** 运行中且窗口宽窄于这个数:标题区与连接状态点让给运行状态(app.css 同一档)。未连接时那一档不留状态文字,只留红点。 */
const RUNNING_TIGHT = 900;

/** 窗口宽,随 resize 更新。 */
function useViewportWidth(): number {
  return useSyncExternalStore(
    (notify) => { window.addEventListener('resize', notify); return () => window.removeEventListener('resize', notify); },
    () => window.innerWidth,
    () => 1440,
  );
}

/** 工作区菜单(工具栏"新建会话 ▾"与侧栏"工作区"行共用一个实例,锚点决定挂在谁下面)。 */
export interface WsMenuApi {
  where: 'toolbar' | 'sidebar' | null;
  anchor: Box | null;
  keyboard: boolean;
  open: (where: 'toolbar' | 'sidebar', el: HTMLElement | null, keyboard: boolean) => void;
  close: () => void;
}

export interface ToolbarProps {
  L: Strings;
  narrow: boolean;
  sidebarVisible: boolean;
  toggleSidebar: () => void;
  workspaces: { current: string; items: WorkspaceDto[] } | null;
  newSession: () => void;
  wsMenu: WsMenuApi;
  /** 工作区菜单的条目(与侧栏共用同一份)。 */
  wsEntries: MenuEntry[];
  /** 窗口标题区 = 当前会话名(无会话时 = 当前工作区名)。 */
  heading: string;
  headingTip: string;
  activeSession: string;
  renameActive: () => void;
  exportActive: () => void;
  archiveActive: () => void;
  demoMode: boolean;
  reopenGuide: () => void;
  noProvider: boolean;
  host: { connected: boolean; label: string; tip: string };
  /** 会话流已上滚(顶部之外还有内容):工具栏下沿才出滚动边缘发丝线。 */
  scrolled?: boolean | undefined;
  busy: boolean;
  /** 运行态键(planning / running / waiting_approval / …),决定状态胶囊的颜色 token。 */
  runStatus: string | null;
  runLabel: string | null;
  stop: () => void;
  autoApprove: boolean;
  providers: ProviderDetailDto[];
  currentModel: string;
  chatProvider: string;
  switchModel: (name: string) => void;
  dockOpen: boolean;
  toggleDock: () => void;
  openSettings: () => void;
  /** 直接打开设置的「模型服务」页(未配置 Provider 的提示胶囊用)。 */
  openProviderSettings: () => void;
  openShortcuts: () => void;
  openRemote: () => void;
  openAbout: () => void;
  locale: Locale;
  setLocale: (l: Locale) => void;
  update: UpdateStateDto | null;
  updateDismissed: boolean;
  dismissUpdate: () => void;
  /** 「重启更新」:先弹确认卡(UPD1)。 */
  applyUpdate: () => void;
  /** 安装程序没启动起来时的「再试一次」:直接再启动。 */
  retryUpdate: () => void;
  /** 「打开安装包所在位置」。 */
  revealUpdate: () => void;
  checkUpdate: () => void;
}

interface MenuState { anchor: Box; keyboard: boolean }

/** 一处菜单的开关:锚点在打开那一刻定格(窗口滚动 / 缩放时菜单直接关,不追随)。 */
function useSnapMenu(): [MenuState | null, (el: HTMLElement | null, keyboard: boolean) => void, () => void] {
  const [state, setState] = useState<MenuState | null>(null);
  const close = useCallback((): void => setState(null), []);
  return [state, (el, keyboard) => setState(el === null ? null : { anchor: boxOf(el.getBoundingClientRect()), keyboard }), close];
}

export function Toolbar(p: ToolbarProps): ReactElement {
  const { L } = p;
  const sidebarTip = p.narrow
    ? (p.sidebarVisible ? L.topbar.closeSidebarDrawer : L.topbar.openSidebarDrawer)
    : (p.sidebarVisible ? L.topbar.collapseSidebar : L.topbar.expandSidebar);
  const inspectorTip = p.dockOpen ? L.topbar.collapseDock : L.topbar.expandDock;
  const wsd = p.workspaces;
  const currentWs = wsd === null ? undefined : wsd.items.find((w) => w.id === wsd.current);
  const wsOpen = p.wsMenu.where === 'toolbar';

  const [doc, openDoc, closeDoc] = useSnapMenu();
  const docRef = useRef<HTMLButtonElement>(null);
  const docTrigger = useMenuTrigger(doc !== null, (kb) => openDoc(docRef.current, kb), closeDoc);

  const wsRef = useRef<HTMLButtonElement>(null);
  const wsTrigger = useMenuTrigger(wsOpen, (kb) => p.wsMenu.open('toolbar', wsRef.current, kb), p.wsMenu.close);

  const [model, openModel, closeModel] = useSnapMenu();
  const modelRef = useRef<HTMLButtonElement>(null);
  const modelTrigger = useMenuTrigger(model !== null, (kb) => openModel(modelRef.current, kb), closeModel);

  const [more, openMore, closeMore] = useSnapMenu();
  const moreRef = useRef<HTMLButtonElement>(null);
  const moreTrigger = useMenuTrigger(more !== null, (kb) => openMore(moreRef.current, kb), closeMore);

  // 尾随区放不下时并进 ⋯ 菜单:先看尾随区里有什么,再按窗口宽比断点
  const vw = useViewportWidth();
  const updateShown = p.update !== null && !p.updateDismissed && updatePhase(p.update) !== 'none';
  const level: Level = p.busy ? (p.autoApprove ? 'both' : 'run') : (p.autoApprove ? 'auto' : 'neither');
  const fullLevel = (p.host.connected ? level : `${level}Off`) as FullLevel;
  const merged = {
    update: updateShown && vw < MERGE_AT.update[fullLevel],
    inspector: vw < MERGE_AT.inspector[fullLevel],
  };
  // 未连接:状态文字照旧显示;放不下才收(红点留下)—— 运行中那一档(标题区与连接点都让出去了),或两项都并进 ⋯ 之后仍放不下的那一档
  const hostLabelShown = !p.host.connected && !(p.busy && vw < RUNNING_TIGHT) && vw >= TEXT_AT[fullLevel];
  const [updateRequest, setUpdateRequest] = useState(0);
  const updateFailed = launchFailed(p.update);
  const updateEntry = p.update === null ? null : (() => {
    const phase = updatePhase(p.update);
    if (phase === 'downloading') return { label: L.update.pillDownloading, icon: 'download' as const };
    if (phase === 'ready') return { label: L.update.pillReady, icon: 'refresh' as const };
    // 没能启动安装程序(UPD1):菜单里把原因写全,胶囊上只放一句、原因在提示里
    if (launchFailed(p.update)) return { label: L.update.launchFailed(launchReason(L.update, p.update.launchError)), icon: 'triangle-alert' as const };
    return { label: L.update.checkFailed, icon: 'triangle-alert' as const };
  })();

  const docEntries: MenuEntry[] = [
    mi({ label: L.sidebar.renameTitle, icon: 'pencil', onSelect: p.renameActive }),
    mi({ label: L.sidebar.exportTitle, icon: 'download', onSelect: p.exportActive }),
    sep(),
    mi({ label: L.sidebar.archiveTitle, icon: 'archive', onSelect: p.archiveActive }),
  ];
  const moreEntries: MenuEntry[] = [
    mi({ label: L.menu.newSession, icon: 'new-session', shortcut: 'Ctrl+N', onSelect: p.newSession }),
    mi({ label: L.menu.settings, icon: 'settings', shortcut: 'Ctrl+,', onSelect: p.openSettings }),
    mi({ label: L.menu.shortcuts, icon: 'keyboard', shortcut: 'Ctrl+/', onSelect: p.openShortcuts }),
    // 并进 ⋯ 的检查器钮:与工具栏上那个钮同一条文案、同一个动作;窄窗的 ⋯ 菜单里才有
    ...(merged.inspector ? [mi({ label: inspectorTip, icon: 'inspector', shortcut: 'Ctrl+Alt+I', onSelect: p.toggleDock })] : []),
    sep(),
    mi({ label: L.menu.remote, icon: 'smartphone', onSelect: p.openRemote }),
    mi({
      label: L.menu.language, icon: 'languages',
      children: [
        mi({ label: '中文', checked: p.locale === 'zh', onSelect: () => p.setLocale('zh') }),
        mi({ label: 'English', checked: p.locale === 'en', onSelect: () => p.setLocale('en') }),
      ],
    }),
    sep(),
    // 并进 ⋯ 的更新胶囊,或胶囊没能启动安装程序:一项带着当前状态(下载更新 / 重启更新 / 没能启动安装程序:原因),点了与胶囊同一个动作 —— 打开详情浮层;
    // 其余时候顶替原来那一项(「重启并安装更新」/「检查更新…」),免得菜单里有两项更新
    updateEntry !== null && (merged.update || updateFailed)
      ? mi({ label: updateEntry.label, icon: updateEntry.icon, onSelect: () => setUpdateRequest((n) => n + 1) })
      : p.update?.downloaded === true
        ? mi({ label: L.menu.restartUpdate(p.update.latest ?? '?'), icon: 'refresh', onSelect: p.applyUpdate })
        : mi({ label: L.menu.checkUpdate, icon: 'refresh', onSelect: p.checkUpdate }),
    mi({ label: L.menu.about, icon: 'info', onSelect: p.openAbout }),
    sep(),
    mi({ label: L.menu.quit, icon: 'log-out', onSelect: () => window.close() }),
  ];
  const modelEntries: MenuEntry[] = p.providers.map((pr) => mi({
    label: pr.model,
    checked: pr.name === p.chatProvider,
    meta: `${pr.name}${pr.hasKey ? '' : ' · no key'}`,
    onSelect: () => p.switchModel(pr.name),
  }));

  return (
    <header className={`titlebar${p.scrolled === true ? ' scrolled' : ''}`} aria-label={L.toolbar.ariaLabel} data-host={p.host.connected ? 'on' : 'off'} data-merged-update={merged.update ? 'true' : 'false'} data-merged-inspector={merged.inspector ? 'true' : 'false'}>
      <Tip label={sidebarTip}>
        <button type="button" className="icon-btn" aria-label={sidebarTip} aria-expanded={p.sidebarVisible} onClick={p.toggleSidebar}>
          <Icon name={p.sidebarVisible ? 'sidebar-open' : 'sidebar'} />
        </button>
      </Tip>
      <div className="new-session-group">
        <Tip label={currentWs !== undefined ? L.sidebar.newInWs(currentWs.name) : L.sidebar.newSession}>
          <button type="button" className="new-session" aria-label={L.sidebar.newSession} onClick={p.newSession}>
            <Icon name="new-session" />
            <span className="new-session-label">{L.sidebar.newSession}</span>
          </button>
        </Tip>
        <Tip label={L.sidebar.pickWsFirst} disabled={p.workspaces === null}>
          <button type="button" ref={wsRef} className="icon-btn new-session-menu" aria-label={L.sidebar.pickWsFirst} disabled={p.workspaces === null} data-testid="ws-menu-btn" {...wsTrigger}>
            <Icon name="chevron-down" size={12} />
          </button>
        </Tip>
      </div>
      <div className="toolbar-title-group">
        <Tip label={p.headingTip} disabled={p.headingTip === ''}>
          <span className="toolbar-title">{p.heading}</span>
        </Tip>
        <Tip label={L.toolbar.docMenuTitle} disabled={p.activeSession === ''}>
          <button type="button" ref={docRef} className="doc-menu-btn" aria-label={L.toolbar.docMenuAria} disabled={p.activeSession === ''} data-testid="doc-menu-btn" {...docTrigger}>
            <Icon name="chevron-down" size={12} />
          </button>
        </Tip>
        {p.demoMode && (
          <Tip label={L.topbar.demoBadgeTitle}>
            <button type="button" className="guide-pill" onClick={p.reopenGuide}>{L.topbar.demoBadge}</button>
          </Tip>
        )}
        {p.noProvider && (
          <Tip label={L.topbar.noProvider}>
            <button type="button" className="guide-pill warn" onClick={p.openProviderSettings}>{L.topbar.noProvider}</button>
          </Tip>
        )}
      </div>
      <span className="titlebar-spacer" aria-hidden="true" />
      <div className="toolbar-trailing">
        <div className="toolbar-group toolbar-status">
          <Tip label={p.host.tip}>
            <span className={`host-dot ${p.host.connected ? 'on' : 'off'}`} role="img" aria-label={p.host.tip} />
          </Tip>
          {hostLabelShown && <span className="host-label">{p.host.label}</span>}
          {p.busy && p.runStatus !== null && p.runLabel !== null && (
            <span className={`status-chip status-${p.runStatus}`} data-testid="run-chip"><span className="dot" aria-hidden="true" />{p.runLabel}</span>
          )}
          {p.busy && (
            <Tip label={L.topbar.stop}>
              <button type="button" className="btn stop-btn" aria-label={L.topbar.stop} onClick={p.stop}>
                <Icon name="stop" size={12} /><span className="stop-label">{L.topbar.stop}</span>
              </button>
            </Tip>
          )}
          {p.autoApprove && (
            <Tip label={L.topbar.approvalAutoBadge}>
              <button type="button" className="icon-btn approval-badge" aria-label={L.topbar.approvalAutoBadge} onClick={p.openSettings}><Icon name="shield-alert" /></button>
            </Tip>
          )}
        </div>
        {/* 只有一个 Provider 时也能选:按钮可点,菜单就一项。没有当前模型时显示占位并照常可点。 */}
        {p.providers.length > 0 && (
          <Tip label={L.topbar.modelMenuTitle}>
            <button type="button" ref={modelRef} className="topbar-model as-button" aria-label={L.topbar.modelMenuAria} data-testid="model-picker" {...modelTrigger}>
              <Icon name="model" size={16} /><span className="model-name">{p.currentModel !== '' ? p.currentModel : L.topbar.modelUnset}</span><Icon name="chevrons-up-down" size={12} />
            </button>
          </Tip>
        )}
        {!merged.inspector && (
          <Tip label={inspectorTip}>
            <button type="button" className="icon-btn" aria-label={inspectorTip} aria-expanded={p.dockOpen} data-testid="inspector-toggle" onClick={p.toggleDock}><Icon name="inspector" /></button>
          </Tip>
        )}
        <Tip label={L.topbar.settingsAria}>
          <button type="button" className="icon-btn" aria-label={L.topbar.settingsAria} data-testid="settings-btn" onClick={p.openSettings}><Icon name="settings" /></button>
        </Tip>
        <Tip label={L.toolbar.moreTitle}>
          <button type="button" ref={moreRef} className="icon-btn" aria-label={moreButtonName(L.toolbar, merged.update)} data-testid="more-menu-btn" {...moreTrigger}>
            <Icon name="more" />
            {merged.update && <span className="more-dot" data-testid="more-dot" aria-hidden="true" />}
          </button>
        </Tip>
        <UpdatePill L={L.update} update={p.update} dismissed={p.updateDismissed} onDismiss={p.dismissUpdate} onApply={p.applyUpdate} onRetry={p.checkUpdate} onReveal={p.revealUpdate} onTryAgain={p.retryUpdate} merged={merged.update} fallbackAnchor={moreRef} openRequest={updateRequest} />
      </div>
      {doc !== null && (
        <Menu entries={docEntries} anchor={doc.anchor} label={L.toolbar.docMenuAria} testId="doc-menu" onClose={closeDoc} initialActive={doc.keyboard} returnFocusTo={() => docRef.current} />
      )}
      {wsOpen && p.wsMenu.anchor !== null && (
        <Menu entries={p.wsEntries} anchor={p.wsMenu.anchor} label={L.sidebar.wsMenuAria} testId="ws-menu" minWidth={264} onClose={p.wsMenu.close} initialActive={p.wsMenu.keyboard} returnFocusTo={() => wsRef.current} />
      )}
      {model !== null && (
        <Menu entries={modelEntries} anchor={model.anchor} align="end" label={L.topbar.modelMenuAria} testId="model-menu" minWidth={260} onClose={closeModel} initialActive={model.keyboard} returnFocusTo={() => modelRef.current} />
      )}
      {more !== null && (
        <Menu entries={moreEntries} anchor={more.anchor} align="end" label={L.toolbar.moreAria} testId="more-menu" onClose={closeMore} initialActive={more.keyboard} returnFocusTo={() => moreRef.current} />
      )}
    </header>
  );
}
