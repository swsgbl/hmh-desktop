/**
 * 检查器(右栏,蓝本 §5.10):页头(高 40,玻璃)= 图标页签条(7 个图标按钮,选中 = accent-fill 胶囊);
 * 主体 = 分组底 + 内嵌分组单元格(白、圆角 10、组内行间发丝线):键 callout 12 secondary 在左,
 * 值 body 13 在右;路径 / ID 用 mono + 省略 + 点击复制。宽 360(min 320 / max 420)。
 * 页签名走 tooltip 与 aria-label / role=tab(断言看 aria-selected,不再依赖文字)。
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ForgePanel } from '../ForgePanel.tsx';
import type { BridgeState, DiffDto, FsListDto, WorkspaceDto } from '../bridge.ts';
import type { Strings } from '../i18n.ts';
import { Icon, type IconName } from '../icons.tsx';
import { wsRemoveControl } from '../workspace-remove.ts';
import { PopupButton } from '../ui/Menu.tsx';
import { IconTabs } from '../ui/controls.tsx';
import { useToast } from '../ui/Toast.tsx';
import { Tip } from '../ui/Tooltip.tsx';

export type DockTab = 'overview' | 'files' | 'diff' | 'evidence' | 'logs' | 'remote' | 'repos';
export type DockTabLabel = 'tabOverview' | 'tabFiles' | 'tabDiff' | 'tabEvidence' | 'tabLogs' | 'tabRemote' | 'tabRepos';
/** 7 页签的顺序与图标(命令面板的"上下文:…"命令同源)。 */
export const DOCK_TABS: ReadonlyArray<{ value: DockTab; label: DockTabLabel; icon: IconName; filled?: boolean }> = [
  { value: 'overview', label: 'tabOverview', icon: 'gauge' },
  { value: 'files', label: 'tabFiles', icon: 'folder-open', filled: true },
  { value: 'diff', label: 'tabDiff', icon: 'file-diff' },
  { value: 'evidence', label: 'tabEvidence', icon: 'flask' },
  { value: 'logs', label: 'tabLogs', icon: 'scroll-text' },
  { value: 'remote', label: 'tabRemote', icon: 'smartphone' },
  { value: 'repos', label: 'tabRepos', icon: 'git-fork' },
];

export interface RemoteWebDto { up: boolean; version: string; lanIp: string; port: number; available: boolean; autostart: boolean }
export interface FsPreview { name: string; text: string; binary: boolean }

export interface InspectorProps {
  L: Strings;
  tab: DockTab;
  setTab: (t: DockTab) => void;
  state: BridgeState | null;
  hostLabel: string;
  sessionCount: number;
  activeSession: string;
  runLabel: string;
  hostReady: boolean;
  files: {
    workspaces: { current: string; items: WorkspaceDto[] } | null;
    useWorkspace: (id: string) => void;
    wsAddPath: string;
    setWsAddPath: (v: string) => void;
    addWorkspace: () => void;
    removeWorkspace: (id: string) => void;
    /** 「文件」页签的工作区弹出钮每次打开前重拉一次列表(POL3)。 */
    reloadWorkspaces: () => void;
    browse: () => void;
    load: (path: string) => void;
    path: string;
    data: FsListDto | null;
    preview: FsPreview | null;
    openFile: (path: string) => void;
  };
  diff: DiffDto | null;
  cog: Record<string, unknown> | null;
  logs: ReadonlyArray<{ sessionId: string; text: string }>;
  remote: { web: RemoteWebDto | null; busy: boolean; start: () => void; stop: () => void; setAutostart: (on: boolean) => void };
  onAskAgent: (text: string) => void;
  onCloned: () => void;
}

/** 分组单元格:白色圆角容器,行间发丝线;可选分组标题(在单元格上方)。 */
function Group({ heading, children, className }: { heading?: ReactNode; children: ReactNode; className?: string }): ReactElement {
  return (
    <div className={`dock-group${className !== undefined ? ` ${className}` : ''}`}>
      {heading !== undefined && <div className="dock-group-title">{heading}</div>}
      <div className="dock-cell">{children}</div>
    </div>
  );
}

/** 键值行:键 callout 12 secondary 在左,值 body 13 在右。 */
function Row({ k, v }: { k: ReactNode; v: ReactNode }): ReactElement {
  return (
    <div className="dock-row">
      <span className="dock-k">{k}</span>
      {typeof v === 'string' || typeof v === 'number' ? <span className="dock-v">{v}</span> : v}
    </div>
  );
}

/** mono 值:省略 + 点击复制(路径 / ID / 地址)。 */
function MonoValue({ text, L }: { text: string; L: Strings['dock'] }): ReactElement {
  const { toast } = useToast();
  const copy = (): void => {
    navigator.clipboard.writeText(text).then(
      () => toast({ text: L.copied(text), kind: 'success', durationMs: 2_500 }),
      () => toast({ text: L.copyFailed, kind: 'error' }),
    );
  };
  return (
    <Tip label={`${L.copyTip} · ${text}`}>
      <button type="button" className="dock-v mono copyable" data-testid="copy-value" onClick={copy}>{text}</button>
    </Tip>
  );
}

const num = (v: unknown, L: Strings['dock']): string => (typeof v === 'number' && Number.isFinite(v) ? String(v) : L.noData);
const sub = (o: Record<string, unknown>, key: string): Record<string, unknown> | undefined => {
  const s = o[key];
  return typeof s === 'object' && s !== null ? s as Record<string, unknown> : undefined;
};

export function Inspector(p: InspectorProps): ReactElement {
  const D = p.L.dock;
  const tabs = DOCK_TABS.map((t) => ({ value: t.value, label: D[t.label], icon: t.icon, filled: t.filled }));
  // 滚动边缘发丝线:主体上滚后页签条下沿才出分隔线;换页签回到顶部
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { if (bodyRef.current !== null) bodyRef.current.scrollTop = 0; setScrolled(false); }, [p.tab]);
  return (
    <aside className="dock" aria-label={p.L.nav.dock} data-testid="inspector">
      <div className={`dock-tabs${scrolled ? ' scrolled' : ''}`}>
        <IconTabs tabs={tabs} value={p.tab} onChange={p.setTab} ariaLabel={D.tabsAria} itemClassName="dock-tab" />
      </div>
      <div className="dock-body" ref={bodyRef} data-testid="dock-body" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 1)}>
        {p.tab === 'overview' && <OverviewPane p={p} />}
        {p.tab === 'files' && <FilesPane p={p} />}
        {p.tab === 'diff' && <DiffPane p={p} />}
        {p.tab === 'evidence' && <EvidencePane p={p} />}
        {p.tab === 'logs' && <LogsPane p={p} />}
        {p.tab === 'remote' && <RemotePane p={p} />}
        {p.tab === 'repos' && <ForgePanel L={p.L} onAskAgent={p.onAskAgent} onCloned={p.onCloned} />}
      </div>
    </aside>
  );
}

function OverviewPane({ p }: { p: InspectorProps }): ReactElement {
  const D = p.L.dock;
  return (
    <>
      <Group heading={D.groupRuntime}>
        <Row k={D.hostState} v={p.hostLabel} />
        <Row k={D.runtimeVersion} v={p.state?.hostVersion ?? D.noData} />
        <Row k={D.mode} v={p.state?.mode ?? D.none} />
      </Group>
      <Group heading={D.groupSession}>
        <Row k={D.sessionCount} v={p.sessionCount} />
        <Row k={D.currentSession} v={p.activeSession === '' ? <span className="dock-v">{D.none}</span> : <MonoValue text={p.activeSession} L={D} />} />
        <Row k={D.runState} v={p.runLabel} />
      </Group>
      <div className="dock-note">{D.overviewNote}</div>
    </>
  );
}

function FilesPane({ p }: { p: InspectorProps }): ReactElement {
  const D = p.L.dock;
  const f = p.files;
  const ws = f.workspaces;
  const empty = f.data !== null && f.data.dirs.length === 0 && (f.data.files ?? []).length === 0;
  return (
    <>
      {ws !== null && (
        <div className="ws-picker">
          <Group heading={D.groupWorkspace}>
            <Row k={D.workspace} v={<PopupButton ariaLabel={D.wsSelectAria} tip={D.wsPickerTip} value={ws.current} onOpen={f.reloadWorkspaces} options={ws.items.map((w) => ({ value: w.id, label: w.name, remove: wsRemoveControl(D, w.name, w.id === ws.current, () => f.removeWorkspace(w.id)) }))} onChange={(id) => f.useWorkspace(id)} testId="ws-select" />} />
            <div className="ws-add-row">
              <input className="text-field ws-add" placeholder={D.addWsPh} value={f.wsAddPath} onChange={(e) => f.setWsAddPath(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); f.addWorkspace(); } }} aria-label={D.addWsAria} />
              <Tip label={D.browseAria}>
                <button type="button" className="btn sm" aria-label={D.browseAria} onClick={f.browse}><Icon name="folder-plus" />{D.browse}</button>
              </Tip>
            </div>
          </Group>
        </div>
      )}
      <Group heading={D.tabFiles} className="fs-browser">
        <div className="fs-crumbs">
          <span className="fs-path">{f.path === '' ? D.wsRoot : f.path}</span>
          <Tip label={D.parent}>
            <button type="button" className="btn ghost sm fs-up" onClick={() => f.load(f.data?.parent ?? '')} disabled={f.data === null || f.data.parent === ''} aria-label={D.parent}><Icon name="arrow-up" size={12} />{D.parent}</button>
          </Tip>
        </div>
        <div className="fs-list" data-testid="fs-list">
          {(f.data?.dirs ?? []).map((d) => (
            <button key={d.path} type="button" className="fs-row dir" onClick={() => f.load(d.path)}><Icon name="folder" className="hmh-icon-flow" />{d.name}</button>
          ))}
          {(f.data?.files ?? []).map((fl) => (
            <button key={fl.path} type="button" className="fs-row" onClick={() => f.openFile(fl.path)}><Icon name="file" className="hmh-icon-flow" />{fl.name}</button>
          ))}
          {empty && <div className="empty-hint">{D.emptyDir}</div>}
          {f.data === null && <div className="empty-hint">{p.hostReady ? D.loading : D.hostNotConnected}</div>}
        </div>
      </Group>
      {f.preview !== null && (
        <Group className="fs-preview">
          <div className="fs-preview-head">{D.previewHead(f.preview.name)}</div>
          <pre className="tool-io out">{f.preview.text}</pre>
        </Group>
      )}
    </>
  );
}

function DiffPane({ p }: { p: InspectorProps }): ReactElement {
  const D = p.L.dock;
  const d = p.diff;
  return (
    <Group heading={D.groupChanges} className="diff-pane">
      {d === null && <div className="empty-hint">{p.hostReady ? D.loading : D.hostNotConnected}</div>}
      {d !== null && !d.git && <div className="empty-hint">{D.notGit(d.cwd)}</div>}
      {d !== null && d.git && (
        <>
          <div className="fs-preview-head">{D.gitChanges(d.cwd, d.changed.length)}</div>
          <div className="fs-list" data-testid="diff-list">
            {d.changed.map((c) => {
              // 状态不靠颜色单独编码:字母 + tooltip + 文字标签(颜色外双通道)
              const del = c.state.includes('D');
              const add = !del && (c.state.includes('A') || c.state.includes('?'));
              const st = del ? 'del' : add ? 'add' : 'mod';
              const stateLabel = del ? D.diffStateDel : add ? D.diffStateAdd : D.diffStateMod;
              return (
                <div key={c.path} className="diff-row">
                  <Tip label={`${stateLabel} (${c.state || 'M'})`}>
                    <span className={`diff-state ${st}`} data-testid="diff-state" role="img" aria-label={`${stateLabel} (${c.state || 'M'})`}>{c.state || 'M'}</span>
                  </Tip>
                  <span className={`diff-state-label ${st}`}>{stateLabel}</span>
                  <span className="diff-path">{c.path}</span>
                </div>
              );
            })}
            {d.changed.length === 0 && <div className="empty-hint">{D.noChanges}</div>}
          </div>
          {d.stat !== '' && <pre className="tool-io out">{d.stat}</pre>}
        </>
      )}
    </Group>
  );
}

function EvidencePane({ p }: { p: InspectorProps }): ReactElement {
  const D = p.L.dock;
  const c = p.cog;
  const v = (pick: (o: Record<string, unknown>) => unknown): string => (c === null ? D.loading : num(pick(c), D));
  return (
    <>
      <Group heading={D.groupMemory} className="evidence-pane">
        <Row k={D.memoryLayers} v={v((o) => sub(o, 'memory')?.layers)} />
        <Row k={D.memoryEntries} v={v((o) => sub(o, 'memory')?.entries)} />
        <Row k={D.trajectories} v={v((o) => o.trajectories)} />
        <Row k={D.auditEvents} v={v((o) => o.auditEvents)} />
        <Row k={D.worldModelVer} v={v((o) => sub(o, 'worldModel')?.version)} />
        <Row k={D.wmBrier} v={v((o) => sub(o, 'worldModel')?.brier)} />
        <Row k={D.calibPreds} v={v((o) => sub(o, 'calibration')?.predictions)} />
        <Row k={D.calibReli} v={v((o) => sub(o, 'calibration')?.reliability)} />
      </Group>
      <div className="dock-note">{D.evidenceNote}</div>
    </>
  );
}

function LogsPane({ p }: { p: InspectorProps }): ReactElement {
  const D = p.L.dock;
  return (
    <Group heading={D.groupLogs} className="logs-pane">
      <div className="fs-preview-head">{D.logsHead}</div>
      <div className="logs-list">
        {p.logs.map((l, i) => (
          <div key={`${i}-${l.text.slice(0, 20)}`} className="log-row">
            <span className="log-sid">{l.sessionId.slice(0, 10)}</span>
            <span className="log-text">{l.text}</span>
          </div>
        ))}
        {p.logs.length === 0 && <div className="empty-hint">{D.logsEmpty}</div>}
      </div>
    </Group>
  );
}

function RemotePane({ p }: { p: InspectorProps }): ReactElement {
  const D = p.L.dock;
  const r = p.remote;
  const w = r.web;
  const url = w !== null && w.up ? `http://${w.lanIp || '127.0.0.1'}:${w.port}` : '';
  return (
    <>
      <Group heading={D.remoteTitle}>
        <Row k={D.hostState} v={w === null ? D.loading : w.up ? D.remoteRunning(w.version) : D.remoteStopped} />
        <Row k={D.remoteAutostart} v={w === null ? D.loading : w.autostart ? D.remoteAutostartOn : D.remoteAutostartOff} />
        {url !== '' && <Row k={D.remoteLanUrl('')} v={<MonoValue text={url} L={D} />} />}
        <div className="remote-actions">
          {w === null || w.up ? (
            <Tip label={D.remoteStopNote} disabled={r.busy}>
              <button type="button" className="btn" disabled={r.busy || w === null} onClick={r.stop}>{r.busy ? D.loading : D.remoteStop}</button>
            </Tip>
          ) : (
            <Tip label={w.available ? D.remoteAutostartHint : D.remoteNoRuntime}>
              <button type="button" className="btn primary" disabled={r.busy || !w.available} onClick={r.start}>{r.busy ? D.loading : D.remoteStart}</button>
            </Tip>
          )}
          {w !== null && (w.autostart ? (
            <button type="button" className="btn ghost" disabled={r.busy} onClick={() => r.setAutostart(false)}>{D.remoteAutostartDisable}</button>
          ) : (
            <Tip label={w.available ? D.remoteAutostartHint : D.remoteNoRuntime}>
              <button type="button" className="btn ghost" disabled={r.busy || !w.available} onClick={() => r.setAutostart(true)}>{D.remoteAutostartEnable}</button>
            </Tip>
          ))}
        </div>
      </Group>
      <div className="dock-note">{D.remoteSteps}</div>
      <div className="dock-note">{D.remoteAutostartHint}</div>
      <div className="dock-note">{D.remoteStopNote}</div>
      <div className="dock-note">{D.remoteSecurityNote}</div>
    </>
  );
}
