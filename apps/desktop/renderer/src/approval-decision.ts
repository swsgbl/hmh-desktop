/**
 * 审批在别处(命令行、另一个窗口)被批准或拒绝之后,内核广播的 approvalDone 帧:还在等的那张卡置成已决定。
 * 内核的结果帧不带 approvalId,只有工具名;超时那一发是 granted:false + timeout:true。
 * 规则与深开鸿 LOC-F3x 的 decideApproval 一致:approvalId 优先,再按工具名取最后一张还在等的,都对不上取最后一张还在等的。
 * 纯逻辑,不起界面;单测见 scripts/__tests__/ui-approval-decision.test.mjs。
 */
import type { Item } from './components/stream/types.ts';

export type ApprovalDone = { name: string; granted: boolean; timeout: boolean; approvalId?: string };

type Waiting = { approvalId: string; tool: string; decided?: boolean };

type ApprovalItem = Extract<Item, { kind: 'approval' }>;

/** 从主进程转来的流块(kind: approval;chunk 是内核负载的 JSON)解出结果;认不出的返回 null。 */
export function parseApprovalDone(chunk: string): ApprovalDone | null {
  let raw: unknown;
  try { raw = JSON.parse(chunk); } catch { return null; }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.granted !== 'boolean') return null;
  const done: ApprovalDone = { name: typeof d.name === 'string' ? d.name : '', granted: d.granted, timeout: d.timeout === true };
  if (typeof d.approvalId === 'string' && d.approvalId !== '') done.approvalId = d.approvalId;
  return done;
}

/** 结果帧对应哪张还在等的卡;这里没有还在等的卡时返回 null。 */
export function matchApprovalCard<T extends Waiting>(cards: ReadonlyArray<T>, done: ApprovalDone): T | null {
  const waiting = cards.filter((c) => c.decided === undefined);
  if (done.approvalId !== undefined) {
    const byId = waiting.find((c) => c.approvalId === done.approvalId);
    if (byId !== undefined) return byId;
  }
  return waiting.filter((c) => c.tool === done.name).pop() ?? waiting.pop() ?? null;
}

/** 把结果帧对应的那张审批卡标成已决定(新数组),其余条目原样;没有还在等的卡时返回原数组(不触发重渲染)。 */
export function decideApprovalCard(items: ReadonlyArray<Item>, done: ApprovalDone): ReadonlyArray<Item> {
  const isApproval = (it: Item): it is ApprovalItem => it.kind === 'approval';
  const target = matchApprovalCard(items.filter(isApproval), done);
  if (target === null) return items;
  return items.map((it) => (it === target ? { ...it, decided: done.granted } : it));
}
