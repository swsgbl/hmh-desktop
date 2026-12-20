/**
 * 发消息之后到第一段内容之前的反馈(WFB1):等待占位、排队、思考块的状态判定。
 * 只放判定,不碰 DOM、不碰 React;App 按这里的纯函数改会话流,ChatStream 只负责画。
 * 深开鸿版照这份规则实现(状态机与文案表见 .hm-tmp/brief-apple-wfb1.md)。
 */
import type { Item } from './components/stream/types.ts';

/* ---- 等待占位 ---- */

/** 等了这么久还没来第一段内容,状态文字从「正在连接模型…」换成「模型响应较慢,已等待 N 秒…」。 */
export const SLOW_AFTER_MS = 5_000;
/** 排队中收到运行结束之后,再等这么久任务还没开始,就当内核没排上:撤下占位与「排队中」标记。 */
export const QUEUE_FALLBACK_MS = 3_000;
/** 用户点了停止之后这么久内的运行失败,都按「已停止」说(内核的停止措辞不可知)。 */
export const STOP_GRACE_MS = 15_000;

export interface WaitState {
  /** 发送原文:内核回显的 task 以它结尾,据此认出是同一条。 */
  text: string;
  /** 内核把这条任务排了队(POST /api/task 返回 queued:true):轮到它开始之前不计时。 */
  queued: boolean;
  /** 开始等的时刻;排队中的任务在 run.started 到达时才起算。 */
  since: number;
}

export type WaitPhase = 'queued' | 'connecting' | 'slow';

export type WaitAction =
  /** 用户点了发送(界面立刻进入等待)。 */
  | { type: 'sent'; text: string; now: number }
  /** 内核答复这条任务在排队。 */
  | { type: 'queued' }
  /** 一个运行开始了(本窗口发的,或手机 / TUI / 网页版在同一会话里发起的)。 */
  | { type: 'started'; task: string; now: number }
  /** 第一段内容到了:正文、思考、工具活动、审批,任一都算。 */
  | { type: 'content' }
  /** 运行结束:排队中的任务还在等前一个运行让位,保持不动(由调用方设兜底定时器)。 */
  | { type: 'ended' }
  /** 换会话、用户点了停止、排队的任务始终没开始。 */
  | { type: 'reset' };

export function reduceWait(wait: WaitState | null, action: WaitAction): WaitState | null {
  switch (action.type) {
    case 'sent': return { text: action.text, queued: false, since: action.now };
    case 'queued': return wait === null ? null : { ...wait, queued: true };
    case 'started': {
      if (wait !== null && isEchoOf(action.task, wait.text)) return wait.queued ? { ...wait, queued: false, since: action.now } : wait;
      return { text: action.task, queued: false, since: action.now };
    }
    case 'content': return null;
    case 'ended': return wait !== null && wait.queued ? wait : null;
    case 'reset': return null;
  }
}

/** 占位此刻的状态与已等待秒数。 */
export function waitLabel(wait: Pick<WaitState, 'queued' | 'since'>, now: number): { phase: WaitPhase; seconds: number } {
  const phase: WaitPhase = wait.queued ? 'queued' : now - wait.since >= SLOW_AFTER_MS ? 'slow' : 'connecting';
  return { phase, seconds: elapsedSeconds(wait.since, now) };
}

/** 已等待的整秒数(不小于 0)。 */
export function elapsedSeconds(since: number, now: number): number {
  return Math.max(0, Math.floor((now - since) / 1_000));
}

/** 内核回显的 task 是不是这一条(附件 / 图片任务由内核加了前缀,所以认"以原文结尾")。 */
export function isEchoOf(task: string, text: string): boolean {
  return text !== '' && task.endsWith(text);
}

/** POST /api/task 的答复里内核是否声明这条任务在排队。 */
export function isQueuedReply(reply: unknown): boolean {
  return (reply as { queued?: unknown } | null | undefined)?.queued === true;
}

/** run.started 回流时找自己刚发的那条用户消息:从末尾往前,第一条本窗口发的消息与 task 对得上就是它。 */
export function findEcho(items: ReadonlyArray<Item>, task: string): Item | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!;
    if (it.kind !== 'user' || it.sent === undefined) continue;
    return isEchoOf(task, it.sent) ? it : undefined;
  }
  return undefined;
}

/* ---- 思考块 ---- */

/** 思考文本的保留上限(与正文同一量级:只留最近的,免得长思考拖慢渲染)。 */
const THINKING_CAP = 40_000;

/** 思考增量:接在末尾那块还在进行的思考上;末尾不是(或已经结束)就另起一块。 */
export function appendThinking(items: ReadonlyArray<Item>, chunk: string, now: number): Item[] {
  const last = items[items.length - 1];
  if (last?.kind === 'thinking' && last.endedAt === undefined) {
    return [...items.slice(0, -1), { ...last, text: (last.text + chunk).slice(-THINKING_CAP) }];
  }
  return [...items, { kind: 'thinking', id: `think-${now.toString(36)}-${items.length}`, text: chunk, startedAt: now }];
}

/** 末尾那块还在进行的思考到此结束(正文、工具、审批、运行结束都算);没有就不动,原数组原样返回。 */
export function closeThinking(items: Item[], now: number): Item[] {
  const last = items[items.length - 1];
  if (last?.kind !== 'thinking' || last.endedAt !== undefined) return items;
  return [...items.slice(0, -1), { ...last, endedAt: now }];
}

/** 往会话流里加一条非思考的条目:先把末尾那块还在进行的思考收尾,思考永远排在它之后的正文上方。 */
export function appendItem(items: Item[], item: Item, now: number): Item[] {
  return [...closeThinking(items, now), item];
}

/** 折叠成一行时的预览:最新一行思考;超过 max 个字就留末尾(最新的部分),前面加省略号。 */
export function thinkingPreview(text: string, max = 80): string {
  const line = text.split('\n').map((l) => l.trim()).filter((l) => l !== '').pop() ?? '';
  const chars = Array.from(line);
  return chars.length <= max ? line : `…${chars.slice(chars.length - max).join('')}`;
}

/** 「思考了 N 秒」的 N:不足 1 秒按 1 秒算。 */
export function thinkingSeconds(startedAt: number, endedAt: number | undefined, now: number): number {
  return Math.max(1, Math.round(((endedAt ?? now) - startedAt) / 1_000));
}
