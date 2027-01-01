/**
 * 「重启并安装更新」确认卡(UPD1;蓝本 §3 L4:sheet = 不透明 + 窗口级阴影,遮罩用 scrim-strong)。
 * 浮层里的「重启更新」、⋯ 菜单与应用菜单里那一项都先到这里;确认了才真正启动安装程序。
 * 第二个按钮「手动安装」= 在资源管理器里选中已下载的安装包(杀毒软件拦截、权限被拒时的出路)。
 */
import { useRef, type ReactElement } from 'react';
import type { Strings } from '../i18n.ts';
import { trapTab, useDialogFocus } from '../ui/dialog.ts';
import { useEscapeLayer } from '../ui/layers.ts';

export function UpdateConfirm({ L, version, open, onLater, onManual, onConfirm }: {
  L: Strings['update']; version: string; open: boolean; onLater: () => void; onManual: () => void; onConfirm: () => void;
}): ReactElement | null {
  const ref = useRef<HTMLDivElement>(null);
  // 焦点落在卡片自己身上,不落在「重启并安装」上:随手按一下回车不该就把应用重启了
  useDialogFocus(ref, open);
  useEscapeLayer(open, onLater);
  if (!open) return null;
  return (
    <div className="update-confirm-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onLater(); }}>
      <div ref={ref} className="update-confirm" role="alertdialog" aria-modal="true" aria-labelledby="update-confirm-title" data-testid="update-confirm" tabIndex={-1} onMouseDown={(e) => e.stopPropagation()} onKeyDown={trapTab}>
        <div className="update-confirm-title" id="update-confirm-title">{L.confirmTitle(version)}</div>
        <p className="update-confirm-text">{L.confirmNote}</p>
        <div className="update-confirm-actions">
          <button type="button" className="btn ghost update-confirm-later" onClick={onLater}>{L.later}</button>
          <button type="button" className="btn update-confirm-manual" onClick={onManual}>{L.manualInstall}</button>
          <button type="button" className="btn primary update-confirm-restart" onClick={onConfirm}>{L.confirmGo}</button>
        </div>
      </div>
    </div>
  );
}
