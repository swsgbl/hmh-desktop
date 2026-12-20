/**
 * 内核的流块帧(event: delta / line / approvalDone)→ 发给界面的载荷。纯函数,单测见 scripts/__tests__/stream-chunk.test.mjs。
 *
 * 真实内核(2026-12-10 实测,hmh 0.23.61 desktop-host)的 delta 是 {kind, chunk, sessionId},
 * kind = text | reasoning | reset(reset = 上一次尝试中途断了,丢掉已流的半截);fake host 写的是 {sessionId, k, chunk}。
 * 两种形状都认,真实形状优先 —— 只认 k 会把真实内核的思考增量当成正文。
 *
 * approvalDone 是审批在别处(命令行 / 另一个窗口)被批准、拒绝或超时之后内核广播的结果帧:内核不为它发信封,
 * 这里转成 kind: approval 的流块,chunk 是 {name, granted, timeout?, approvalId?} 的 JSON(内核的不带 approvalId)。
 */
export interface StreamChunkPayload {
  sessionId: string;
  kind: 'text' | 'reasoning' | 'reset' | 'line' | 'approval';
  chunk: string;
}

export function approvalDoneChunk(frame: { data: string }): StreamChunkPayload | null {
  let parsed: unknown;
  try { parsed = JSON.parse(frame.data); } catch { return null; }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const d = parsed as Record<string, unknown>;
  if (typeof d.granted !== 'boolean') return null;
  const body: { name: string; granted: boolean; timeout?: boolean; approvalId?: string } = { name: String(d.name ?? ''), granted: d.granted };
  if (d.timeout === true) body.timeout = true;
  if (typeof d.approvalId === 'string' && d.approvalId !== '') body.approvalId = d.approvalId;
  return { sessionId: String(d.sessionId ?? ''), kind: 'approval', chunk: JSON.stringify(body) };
}

export function streamChunkPayload(frame: { event: string; data: string }): StreamChunkPayload | null {
  if (frame.event === 'approvalDone') return approvalDoneChunk(frame);
  if (frame.event !== 'delta' && frame.event !== 'line') return null;
  let parsed: unknown;
  try { parsed = JSON.parse(frame.data); } catch { return null; }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const d = parsed as Record<string, unknown>;
  const named = [d.kind, d.k].find((v) => typeof v === 'string' && v !== '');
  const kind = frame.event === 'line' ? 'line' : typeof named === 'string' ? named : 'text';
  return { sessionId: String(d.sessionId ?? ''), kind: kind as StreamChunkPayload['kind'], chunk: String((frame.event === 'line' ? d.text : d.chunk) ?? '') };
}
