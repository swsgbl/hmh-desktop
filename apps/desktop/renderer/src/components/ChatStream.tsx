/**
 * 聊天流(中栏,蓝本 §5.11):用户气泡 / 助手回答 / 思考块 / 工具行与步骤组 / 审批卡 / 交付物 / 回合汇总 /
 * 错误卡 / 等待占位。纯渲染——数据与审批动作全部来自 App;审批的权威在 runtime,UI 只转述与转发。
 * 滚动:贴底跟随;用户上滚后不再跟随,底部居中出现玻璃胶囊「有新内容」,点击回到底部。
 * 滚动边缘(顶部 / 底部是否还有内容)经 onEdge 报给 App 画发丝线。
 */
import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { Strings } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { copyText } from '../ui/clipboard.ts';
import { useToast } from '../ui/Toast.tsx';
import type { WaitState } from '../run-feedback.ts';
import { emptyBodyNoSession } from '../narrow-copy.ts';
import { BOTTOM_SLACK, lightsNewContent, resizeFollows } from '../stream-follow.ts';
import { ApprovalCard } from './stream/ApprovalCard.tsx';
import { ErrorCard } from './stream/ErrorCard.tsx';
import { ThinkingBlock } from './stream/ThinkingBlock.tsx';
import { WaitIndicator } from './stream/WaitIndicator.tsx';
import { renderBlocks } from './stream/markdown.tsx';
import { ToolRows } from './stream/ToolRows.tsx';
import type { Item, ToolItem, UserItem } from './stream/types.ts';

export type { Item } from './stream/types.ts';

export interface StreamEdges { top: boolean; bottom: boolean }

type Decide = (id: string, granted: boolean) => void;
type SetupModel = (() => void) | undefined;

/** 用户气泡;内核把这条任务排了队时(queuedId 认得它),气泡下方加一行「排队中」。 */
function UserBubble({ it, queued, S, copy }: { it: UserItem; queued: boolean; S: Strings['stream']; copy: (text: string, done: string) => void }): ReactElement {
  const bubble = <article className="turn user">{renderBlocks(it.text, false, null, copy, S)}</article>;
  if (!queued) return bubble;
  return (
    <div className="turn user-queued" data-testid="user-queued">
      {bubble}
      <span className="turn-queued-tag">{S.queuedTag}</span>
    </div>
  );
}

function renderItem(it: Item, view: { queuedId: string | null }, decide: Decide, approvalBusy: boolean, L: Strings, decided: Record<string, boolean>, copy: (text: string, done: string) => void, setupModel: SetupModel): ReactNode {
  const S = L.stream;
  switch (it.kind) {
    case 'user':
      return <UserBubble key={it.id} it={it} queued={it.id === view.queuedId} S={S} copy={copy} />;
    case 'assistant':
      return <article key={it.id} className="turn assistant">{renderBlocks(it.text, true, null, copy, S)}</article>;
    case 'thinking':
      return <ThinkingBlock key={it.id} it={it} S={S} />;
    case 'tool':
      return null; // 连续的工具条目由 ToolRows 统一渲染(合并成"N 个步骤")
    case 'approval':
      return <ApprovalCard key={it.id} L={L} it={it} busy={approvalBusy} decided={decided[it.id] ?? it.decided ?? null} approve={(granted) => decide(it.id, granted)} />;
    case 'artifact':
      return (
        <div key={it.id} className="artifact-card" aria-label={S.artifactAria}>
          <span className="artifact-icon"><Icon name="file-check" /></span>
          <span className="artifact-title">{it.title}</span>
          <span className="artifact-hint">{S.artifactHint}</span>
        </div>
      );
    case 'turnsum':
      return <div key={it.id} className="turn-sum" aria-label={S.turnSumAria}>{S.turnSum(it.turns, it.tools, it.tokens)}</div>;
    case 'error':
      return (
        <article key={it.id} className="turn system" data-testid="error-card">
          <ErrorCard it={it} S={S} goSetup={L.composer.goSetup} setupModel={setupModel} />
          <div className="err-meta">{S.errMeta(it.sessionId, it.runId)}</div>
        </article>
      );
  }
}

/** 连续的工具条目交给 ToolRows(合并成"N 个步骤");其余条目逐个渲染。 */
function renderItems(items: ReadonlyArray<Item>, view: { queuedId: string | null }, decide: Decide, approvalBusy: boolean, L: Strings, decided: Record<string, boolean>, copy: (text: string, done: string) => void, setupModel: SetupModel): ReactNode[] {
  const out: ReactNode[] = [];
  let tools: ToolItem[] = [];
  const flush = (): void => {
    if (tools.length > 0) out.push(<ToolRows key={`tools-${tools[0]!.id}`} tools={tools} S={L.stream} />);
    tools = [];
  };
  for (const it of items) {
    if (it.kind === 'tool') { tools.push(it); continue; }
    flush();
    out.push(renderItem(it, view, decide, approvalBusy, L, decided, copy, setupModel));
  }
  flush();
  return out;
}

export function ChatStream({ L, items, streaming, wait, queuedId, activeSession, approvalBusy, approve, onNewSession, onEdge, onSetupModel, sidebarIsDrawer }: {
  L: Strings;
  items: ReadonlyArray<Item>;
  streaming: string;
  /** 发出之后、第一段内容之前的等待(助手占位 + 状态文字);null = 不显示。 */
  wait: WaitState | null;
  /** 内核排队中的那条用户消息(气泡下方标「排队中」)。 */
  queuedId: string | null;
  activeSession: string;
  approvalBusy: boolean;
  approve: (granted: boolean) => void;
  onNewSession: () => void;
  /** 滚动边缘变化(顶部 / 底部之外还有内容)——App 据此画工具栏下沿与输入区上沿的发丝线。 */
  onEdge?: ((edge: StreamEdges) => void) | undefined;
  /** 错误卡里的「去配置」(打开设置 › 模型服务);不传则错误卡只给文字说明。 */
  onSetupModel?: (() => void) | undefined;
  /** 窗口宽 ≤ 820:侧栏已收成抽屉(从左上角的按钮打开),空状态副标题不再说「从左侧选择」。 */
  sidebarIsDrawer?: boolean | undefined;
}): ReactElement {
  const { toast } = useToast();
  // 已决定的审批卡换成结果行(runtime 的审批是一次性的,按钮留着只会被再点一次)
  const [decided, setDecided] = useState<Record<string, boolean>>({});
  const decide = useCallback((id: string, granted: boolean): void => {
    setDecided((d: Record<string, boolean>) => ({ ...d, [id]: granted }));
    approve(granted);
  }, [approve]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  /** 最近一次程序滚动的落点:它回流成的 scroll 事件不算用户滚动。
   *  流式输出时上一帧的滚动事件会在新内容上屏之后、本帧跟随之前到达——不区分的话会把自己判成"已滚离底部"。 */
  const programmatic = useRef(-1);
  const [unread, setUnread] = useState(false);
  const [edges, setEdges] = useState<StreamEdges>({ top: false, bottom: false });
  const onEdgeRef = useRef(onEdge);
  onEdgeRef.current = onEdge;

  const copy = useCallback((text: string, done: string): void => {
    void copyText(text).then((ok) => toast({ text: ok ? done : L.dock.copyFailed, kind: ok ? 'success' : 'error', durationMs: 2_500 }));
  }, [toast, L]);

  /** 读当前滚动位置:更新贴底标记、未读胶囊与边缘状态。 */
  const measure = useCallback((): void => {
    const el = scrollRef.current;
    if (el === null) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_SLACK;
    stick.current = atBottom;
    if (atBottom) setUnread(false);
    setEdges((prev) => {
      const next = { top: el.scrollTop > 1, bottom: !atBottom };
      return prev.top === next.top && prev.bottom === next.bottom ? prev : next;
    });
  }, []);

  /** 程序滚到底,并按落点刷新状态。 */
  const pinToBottom = useCallback((): void => {
    const el = scrollRef.current;
    if (el === null) return;
    el.scrollTop = el.scrollHeight;
    programmatic.current = el.scrollTop;
    measure();
  }, [measure]);

  /** scroll 事件:自己刚滚出来的那一帧(位置 = 落点)不算用户滚动。 */
  const onScroll = useCallback((): void => {
    const el = scrollRef.current;
    if (el === null) return;
    if (el.scrollTop === programmatic.current) return;
    programmatic.current = -1;
    measure();
  }, [measure]);

  // 新内容:贴底就跟着到底;用户已上滚则只亮「有新内容」(占位出现 / 撤下、「排队中」标记也算版面变化)
  useEffect(() => {
    if (lightsNewContent(stick.current)) setUnread(true); else pinToBottom();
  }, [items, streaming, wait, queuedId, pinToBottom]);

  // 换会话 / 新建会话:回到贴底
  useEffect(() => { pinToBottom(); }, [activeSession, pinToBottom]);

  // 视口尺寸变化(窗口缩放 / 检查器收展 / 输入区长高):原来贴底就跟着到底 —— 跑完那一帧消息流变高、新内容同时上屏,
  // 只重新量的话离底距离越过阈值,会被当成「已滚离」
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const el2 = scrollRef.current;
      if (el2 !== null && resizeFollows(stick.current, el2.scrollHeight - el2.scrollTop - el2.clientHeight)) pinToBottom(); else measure();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, pinToBottom]);

  useEffect(() => { onEdgeRef.current?.(edges); }, [edges]);

  const empty = items.length === 0 && streaming === '' && wait === null;
  const cursor = <span className="cursor" aria-hidden="true" />;
  const view = { queuedId };
  return (
    <div className="stream-wrap">
      <div className="stream" ref={scrollRef} onScroll={onScroll} aria-live="polite">
        <div className={`stream-col${empty ? ' is-empty' : ''}`}>
          {empty && (
            <div className="stream-empty" data-testid="stream-empty">
              <Icon name="new-session" size={44} className="stream-empty-icon" />
              <div className="stream-empty-title">{activeSession === '' ? L.stream.emptyTitleNoSession : L.stream.emptyTitleWithSession}</div>
              <p className="stream-empty-text">{activeSession === '' ? emptyBodyNoSession(L.stream, sidebarIsDrawer === true) : L.stream.emptyBodyWithSession}</p>
              {activeSession === '' && <button type="button" className="btn primary" onClick={onNewSession}>{L.stream.newSession}</button>}
            </div>
          )}
          {renderItems(items, view, decide, approvalBusy, L, decided, copy, onSetupModel)}
          {streaming !== '' && (
            <article className="turn streaming assistant">{renderBlocks(streaming, true, cursor, copy, L.stream)}</article>
          )}
          {wait !== null && <WaitIndicator wait={wait} S={L.stream} />}
        </div>
      </div>
      {unread && (
        <button type="button" className="stream-unread" data-testid="stream-unread" onClick={pinToBottom}>
          <Icon name="chevron-down" size={12} />{L.stream.newContent}
        </button>
      )}
    </div>
  );
}
