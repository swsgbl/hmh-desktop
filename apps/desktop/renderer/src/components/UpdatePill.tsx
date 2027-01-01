/**
 * 更新胶囊 + 浮层(蓝本 §5.8 ⑥;替换原内容区顶部的整行横幅)。
 * 三态:下载中(进度环)→ 点开看进度;就绪("重启更新")→ 点开看详情,「重启更新」先弹确认卡(UpdateConfirm),
 * 确认了才启动安装程序;失败 → 点开看错误明细并重试;其中「安装程序没启动起来」(UPD1)给的是「再试一次」与「打开安装包所在位置」。
 * 检查中 / 无更新时不出现。data-testid="update-banner"
 * 保留原横幅的测试语义。主路径永远是应用内一键安装,不出现"打开下载页"类入口。
 */
import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import type { UpdateStateDto } from '../bridge.ts';
import type { Strings } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { useMenuTrigger } from '../ui/Menu.tsx';
import { Popover } from '../ui/Popover.tsx';
import { boxOf, type Box } from '../ui/position.ts';
import { Tip } from '../ui/Tooltip.tsx';

/** 字节 / 速度格式化(112147199 → "107.0 MB";速度 → "2.1 MB/s")。 */
export function fmtBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)} KB`;
  return `${n} B`;
}

export type UpdatePhase = 'none' | 'downloading' | 'ready' | 'error';
export function updatePhase(u: UpdateStateDto): UpdatePhase {
  if (u.progress !== null) return 'downloading';
  if (u.downloaded) return 'ready';
  if (u.error !== '') return 'error';
  return 'none';
}

/** 失败态里的一种:安装程序没启动起来(主进程 launchError 非空)。这时浮层给的是「再试一次」与「打开安装包所在位置」,不是「重试检查」。 */
export function launchFailed(u: UpdateStateDto | null): u is UpdateStateDto & { launchError: string } {
  return u !== null && typeof u.launchError === 'string' && u.launchError !== '';
}
/** 启动失败的原因说成人话,错误码留在括号里。 */
export function launchReason(L: Strings['update'], code: string): string {
  if (code === 'ENOENT') return L.reasonMissing(code);
  if (code === 'EACCES' || code === 'EPERM') return L.reasonDenied(code);
  return code;
}

function ProgressRing({ pct }: { pct: number }): ReactElement {
  const r = 5.5;
  const c = 2 * Math.PI * r;
  return (
    <svg className="update-ring" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r={r} fill="none" stroke="var(--hmh-accent-fill)" strokeWidth="2" />
      <circle cx="7" cy="7" r={r} fill="none" stroke="var(--hmh-accent)" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(Math.min(100, Math.max(0, pct)) / 100) * c} ${c}`} transform="rotate(-90 7 7)" />
    </svg>
  );
}

/** merged = 窗口窄、尾随区放不下,胶囊并进了 ⋯ 菜单(Toolbar 按断点决定):胶囊不渲染,⋯ 菜单里那一项点开来是同一个浮层,
 *  浮层挂在 ⋯ 钮(fallbackAnchor)下面,关上后焦点也回 ⋯ 钮;openRequest 每加一,浮层打开一次(⋯ 菜单里那一项的动作)。 */
export function UpdatePill({ L, update, dismissed, onDismiss, onApply, onRetry, onReveal, onTryAgain, merged = false, fallbackAnchor = null, openRequest = 0 }: {
  L: Strings['update']; update: UpdateStateDto | null; dismissed: boolean; onDismiss: () => void;
  /** 浮层里的「重启更新」:先弹确认卡,确认了才启动安装程序(UPD1)。 */
  onApply: () => void; onRetry: () => void;
  /** 「打开安装包所在位置」(杀毒软件拦截、权限被拒时的出路)。 */
  onReveal: () => void;
  /** 安装程序没启动起来时的「再试一次」:已经确认过一次,直接再启动。 */
  onTryAgain: () => void;
  merged?: boolean; fallbackAnchor?: RefObject<HTMLElement | null> | null; openRequest?: number;
}): ReactElement | null {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<Box | null>(null);
  const close = useCallback((): void => setAnchor(null), []);
  const anchorOf = useCallback((): Box | null => {
    const own = merged ? null : triggerRef.current;
    const el = own ?? fallbackAnchor?.current ?? null;
    return el === null ? null : boxOf(el.getBoundingClientRect());
  }, [merged, fallbackAnchor]);
  const openMenu = useCallback((keyboard: boolean): void => {
    setAnchor(anchorOf());
    void keyboard;
  }, [anchorOf]);
  const seen = useRef(openRequest);
  useEffect(() => {
    if (openRequest <= seen.current) return;
    seen.current = openRequest;
    setAnchor(anchorOf());
  }, [openRequest, anchorOf]);
  const trigger = useMenuTrigger(anchor !== null, openMenu, close);
  const phase = update === null || dismissed ? 'none' : updatePhase(update);
  if (phase === 'none' || update === null) return null;
  const home = (): HTMLButtonElement | HTMLElement | null => (merged ? fallbackAnchor?.current ?? null : triggerRef.current);
  const v = update.latest ?? '?';
  const pct = update.progress !== null && update.progress.total > 0 ? (update.progress.received / update.progress.total) * 100 : 0;
  const failedCode = launchFailed(update) ? update.launchError : '';
  const failed = failedCode !== '';
  const why = launchReason(L, failedCode);
  const tip = phase === 'downloading' ? L.pillDownloadingTip(v) : phase === 'ready' ? L.pillReadyTip(v) : failed ? L.launchFailed(why) : L.pillErrorTip;
  const text = phase === 'downloading' ? L.pillDownloading : phase === 'ready' ? L.pillReady : failed ? L.pillLaunchFailed : L.pillError;
  return (
    <>
      {!merged && (
        <Tip label={tip}>
          <button ref={triggerRef} type="button" className={`update-pill ${phase}`} data-testid="update-banner" aria-label={tip} {...trigger}>
            {phase === 'downloading' && <ProgressRing pct={pct} />}
            {phase === 'ready' && <Icon name="download" size={12} />}
            {phase === 'error' && <Icon name="triangle-alert" size={12} />}
            <span>{text}</span>
          </button>
        </Tip>
      )}
      {anchor !== null && (
        <Popover anchor={anchor} onClose={close} label={L.detailsAria} testId="update-popover" className="update-popover" returnFocusTo={home}>
          {phase === 'downloading' && (
            <>
              <div className="update-text" role="status">{L.downloading(v)}</div>
              {update.progress !== null && (
                <>
                  <div className="update-progress-text">{L.progress(fmtBytes(update.progress.received), fmtBytes(update.progress.total), `${fmtBytes(update.progress.speedBps)}/s`)}</div>
                  <span className="update-bar" aria-hidden="true"><span className="update-bar-fill" style={{ width: `${pct}%` }} /></span>
                </>
              )}
            </>
          )}
          {phase === 'ready' && (
            <>
              <div className="update-text">{L.ready(v)}</div>
              <div className="update-hint">{L.readyHint}</div>
              {update.notes !== '' && <div className="update-notes">{update.notes}</div>}
              <div className="update-actions">
                <button type="button" className="btn ghost sm update-later" onClick={onDismiss}>{L.later}</button>
                <button type="button" className="btn primary sm update-restart" onClick={() => { close(); onApply(); }}>{L.restart}</button>
              </div>
            </>
          )}
          {phase === 'error' && failed && (
            <>
              <div className="update-text update-error-text">{L.launchFailed(why)}</div>
              <div className="update-hint">{L.launchFailedHint}</div>
              <div className="update-actions">
                <button type="button" className="btn ghost sm update-dismiss" aria-label={L.dismiss} onClick={onDismiss}><Icon name="x" size={12} />{L.closeAria}</button>
                <button type="button" className="btn sm update-reveal" onClick={() => { close(); onReveal(); }}>{L.reveal}</button>
                <button type="button" className="btn primary sm update-try-again" onClick={() => { close(); onTryAgain(); }}>{L.tryAgain}</button>
              </div>
            </>
          )}
          {phase === 'error' && !failed && (
            <>
              <div className="update-text update-error-text">{L.checkFailed}:{update.error}</div>
              <div className="update-actions">
                <button type="button" className="btn ghost sm update-dismiss" aria-label={L.dismiss} onClick={onDismiss}><Icon name="x" size={12} />{L.closeAria}</button>
                <button type="button" className="btn sm update-retry" onClick={() => { close(); onRetry(); }}>{L.retry}</button>
              </div>
            </>
          )}
          {update.channel !== '' && <div className="update-channel">{L.via(update.channel)}</div>}
        </Popover>
      )}
    </>
  );
}
