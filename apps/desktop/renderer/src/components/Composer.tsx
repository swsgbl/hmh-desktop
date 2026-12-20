/**
 * 输入区(蓝本 §5.12,浮动输入卡):不透明 elevated 卡片(圆角 18、四周内缩 16、shadow-sm;聚焦 = shadow-lg + 焦点环)、
 * 左下圆形「+」附件菜单(@ 引用 / 上传文件 / 选择文件夹)、多行输入自增高 44→200、右下圆形 prominent 发送钮、
 * 卡片下缘 footnote、附件 chip / 图片缩略图、拖放覆盖层。纯渲染:数据与动作全部来自 App。
 * 运行中不设「停止」钮(停止在工具栏):此时发送钮 =「注入运行中任务」,与既有交互一致。
 * 没有可用的对话模型时,footnote 换成一行提示 +「去配置」(发送被拦住不发请求)。
 */
import { useCallback, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react';
import type { Strings } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Menu, mi, useMenuTrigger, type MenuEntry } from '../ui/Menu.tsx';
import { boxOf, type Box } from '../ui/position.ts';
import { Tip } from '../ui/Tooltip.tsx';

export interface AttFile { rel: string; path: string }
export interface AttImage { name: string; dataUrl: string }

export interface ComposerProps {
  L: Strings;
  activeSession: string;
  busy: boolean;
  /** 会话流下方还有内容(用户上滚了):输入区上沿出现发丝线。 */
  scrolled: boolean;
  draft: string;
  setDraft: (v: string) => void;
  enterSends: boolean;
  send: () => void;
  inject: () => void;
  attachments: ReadonlyArray<AttFile>;
  images: ReadonlyArray<AttImage>;
  removeAttachment: (path: string) => void;
  removeImage: (index: number) => void;
  pasteFiles: (files: File[]) => void;
  dragOver: boolean;
  dragOverChange: (on: boolean) => void;
  dropFiles: (files: File[]) => void;
  picker: {
    open: boolean; query: string; results: ReadonlyArray<AttFile>;
    openIt: () => void; close: () => void; queryChange: (q: string) => void; pick: (f: AttFile) => void;
  };
  upload: () => void;
  pickFolder: () => void;
  /** 当前没有可用的对话模型:卡片下方常驻一行提示 +「去配置」(顶替 footnote);发送在 App 里被拦住,不发请求。 */
  noModel: boolean;
  setupModel: () => void;
  /** 输入以 /repo 开头时出现的仓库面板(挂在卡片上方)。 */
  children?: ReactNode | undefined;
}

export function Composer(p: ComposerProps): ReactElement {
  const C = p.L.composer;
  const busy = p.busy;
  const addRef = useRef<HTMLButtonElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const [anchor, setAnchor] = useState<Box | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const openMenu = (kb: boolean): void => {
    if (addRef.current === null) return;
    setKeyboard(kb);
    setAnchor(boxOf(addRef.current.getBoundingClientRect()));
  };
  const closeMenu = useCallback((): void => setAnchor(null), []);
  const trigger = useMenuTrigger(anchor !== null, openMenu, closeMenu);
  // 顺序固定(蓝本 §5.12;深开鸿版照搬):@ 引用文件 / 上传文件 / 选择文件夹。原独立按钮的 aria-label 经 ariaLabel 保留。
  const entries = useMemo<MenuEntry[]>(() => [
    mi({ label: C.attachMenu, icon: 'at-sign', ariaLabel: C.attachAria, onSelect: p.picker.openIt }),
    mi({ label: C.uploadMenu, icon: 'paperclip', ariaLabel: C.uploadAria, onSelect: p.upload }),
    mi({ label: C.folderMenu, icon: 'folder-plus', ariaLabel: C.folderAria, onSelect: p.pickFolder }),
  ], [C, p.picker.openIt, p.upload, p.pickFolder]);

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>): void => {
    const files = [...e.clipboardData.files];
    if (files.length === 0) return;
    e.preventDefault();
    p.pasteFiles(files);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key !== 'Enter') return;
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey;
    const withCtrl = e.ctrlKey || e.metaKey;
    if (busy ? plain || withCtrl : (p.enterSends ? plain : withCtrl)) {
      e.preventDefault();
      if (busy) p.inject(); else p.send();
    }
  };
  const onDragOver = (e: DragEvent<HTMLElement>): void => { e.preventDefault(); if (!p.dragOver) p.dragOverChange(true); };
  // relatedTarget = 指针正移入的元素;移出输入区(或移出窗口,null)才收起覆盖层
  const onDragLeave = (e: DragEvent<HTMLElement>): void => {
    if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) p.dragOverChange(false);
  };
  const onDrop = (e: DragEvent<HTMLElement>): void => {
    e.preventDefault();
    p.dragOverChange(false);
    p.dropFiles([...e.dataTransfer.files]);
  };
  const pick = (f: AttFile): void => { p.picker.pick(f); taRef.current?.focus(); };
  const hint = busy ? C.hintBusy : (p.enterSends ? C.hintEnterSend : C.hintCtrlEnter);
  const actLabel = busy ? C.inject : C.send;
  const canSend = p.draft.trim() !== '' && p.activeSession !== '';

  return (
    <footer
      className={`composer${p.dragOver ? ' dragover' : ''}${p.scrolled ? ' is-scrolled' : ''}`}
      data-testid="composer"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {p.children}
      <div className="composer-card" data-testid="composer-card">
        {p.picker.open && (
          <div className="att-picker" role="dialog" aria-label={C.attachAriaDialog}>
            <input
              autoFocus
              className="session-search"
              placeholder={C.attachSearchPh}
              value={p.picker.query}
              onChange={(e) => p.picker.queryChange(e.target.value)}
              aria-label={C.attachSearchAria}
            />
            <div className="att-results">
              {p.picker.results.map((f) => (
                <button type="button" key={f.path} className="fs-row" onClick={() => pick(f)}><Icon name="file" className="hmh-icon-flow" />{f.rel}</button>
              ))}
              {p.picker.query !== '' && p.picker.results.length === 0 && <div className="empty-hint">{C.attachEmpty}</div>}
            </div>
          </div>
        )}
        {(p.attachments.length > 0 || p.images.length > 0) && (
          <div className="att-chips">
            {p.attachments.map((a) => (
              <span key={a.path} className="att-chip">
                <Icon name="file" />{a.rel}
                <button type="button" aria-label={C.removeAttachAria(a.rel)} onClick={() => p.removeAttachment(a.path)}><Icon name="x" /></button>
              </span>
            ))}
            {p.images.map((im, i) => (
              <span key={im.dataUrl.slice(-64)} className="att-chip img" aria-label={C.pasteImageAria(i + 1)}>
                <img src={im.dataUrl} alt={im.name} className="att-thumb" />
                <button type="button" aria-label={C.removeImageAria(i + 1)} onClick={() => p.removeImage(i)}><Icon name="x" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="composer-row">
          <Tip label={C.addAria}>
            <button ref={addRef} type="button" className="composer-add" data-testid="composer-add" aria-label={C.addAria} disabled={p.activeSession === ''} {...trigger}>
              <Icon name="plus" />
            </button>
          </Tip>
          <textarea
            ref={taRef}
            value={p.draft}
            placeholder={p.activeSession === ''
              ? C.phNoSession
              : busy
                ? C.phBusy
                : p.enterSends
                  ? C.phEnterSend
                  : C.phCtrlEnter}
            disabled={p.activeSession === ''}
            onChange={(e) => p.setDraft(e.target.value)}
            onPaste={onPaste}
            onKeyDown={onKeyDown}
            rows={1}
            aria-label={C.inputAria}
          />
          <Tip label={actLabel}>
            <button type="button" className="composer-send" data-testid="composer-send" aria-label={actLabel} disabled={!canSend} onClick={() => (busy ? p.inject() : p.send())}>
              <Icon name="arrow-up" />
            </button>
          </Tip>
        </div>
        {p.dragOver && (
          <div className="drop-overlay" aria-live="polite"><Icon name="paperclip" size={20} /><span>{C.dropHint}</span></div>
        )}
      </div>
      {p.noModel ? (
        <div className="composer-alert" role="status" data-testid="composer-no-model">
          <Icon name="triangle-alert" size={12} />
          <span>{C.noModel}</span>
          <button type="button" className="btn sm" data-testid="composer-setup-model" onClick={p.setupModel}>{C.goSetup}</button>
        </div>
      ) : (
        <div className="composer-hint" data-testid="composer-hint">{hint}</div>
      )}
      {anchor !== null && (
        <Menu
          entries={entries}
          anchor={anchor}
          side="top"
          onClose={closeMenu}
          initialActive={keyboard}
          returnFocusTo={() => addRef.current}
          label={C.addAria}
          testId="composer-menu"
        />
      )}
    </footer>
  );
}
