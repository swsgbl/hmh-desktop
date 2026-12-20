/**
 * 主进程转发内核流块时的解析(electron/main/stream-chunk.ts)。
 * 「真实内核」一栏的帧是从隔离的真实内核(hmh 0.23.61 desktop-host,2026-12-10 实测)的 /api/events 逐字抄下来的,
 * 原文见 evidence/apple-design/wreal1-kernel-errors.txt。之前主进程只读 d.k(fake host 的形状),
 * 真实内核的思考增量会被当成正文、reset 也传不过去。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSseChunk } from '../../packages/host-adapter/src/client.ts';
import { streamChunkPayload } from '../../apps/desktop/electron/main/stream-chunk.ts';

const one = (raw) => { const f = parseSseChunk(raw); assert.equal(f.length, 1, raw); return f[0]; };

// 逐字抄自真实内核的帧
const REAL = {
  reasoning: 'id: 128\nevent: delta\ndata: {"kind":"reasoning","chunk":"The user sent a message. ","sessionId":"wdrv1-real2-reason"}\n\n',
  text: 'id: 155\nevent: delta\ndata: {"kind":"text","chunk":"This ","sessionId":"wdrv1-real2-reason"}\n\n',
  reset: 'id: 160\nevent: delta\ndata: {"kind":"reset","chunk":"","sessionId":"wdrv1-real2-cut"}\n\n',
  line: 'id: 126\nevent: line\ndata: {"text":"  [prompt] system: 8686 chars (~2172 tokens) · no AGENTS.md","sessionId":"wdrv1-real2-reason"}\n\n',
};

test('真实内核:思考增量按 kind 识别成 reasoning(不是正文)', () => {
  assert.deepEqual(streamChunkPayload(one(REAL.reasoning)), { sessionId: 'wdrv1-real2-reason', kind: 'reasoning', chunk: 'The user sent a message. ' });
});

test('真实内核:正文增量是 text;字段顺序不同不影响', () => {
  assert.deepEqual(streamChunkPayload(one(REAL.text)), { sessionId: 'wdrv1-real2-reason', kind: 'text', chunk: 'This ' });
});

test('真实内核:上一次尝试中途断了的 reset 原样传下去(以前被当成正文,kind 丢了)', () => {
  assert.deepEqual(streamChunkPayload(one(REAL.reset)), { sessionId: 'wdrv1-real2-cut', kind: 'reset', chunk: '' });
});

test('真实内核:line 帧进日志面板', () => {
  assert.deepEqual(streamChunkPayload(one(REAL.line)), { sessionId: 'wdrv1-real2-reason', kind: 'line', chunk: '  [prompt] system: 8686 chars (~2172 tokens) · no AGENTS.md' });
});

test('fake host 的形状(字段叫 k)照旧认;真实形状优先', () => {
  const fake = (k, chunk = 'x') => one(`event: delta\ndata: ${JSON.stringify({ sessionId: 's-1', k, chunk })}\n\n`);
  assert.equal(streamChunkPayload(fake('reasoning')).kind, 'reasoning');
  assert.equal(streamChunkPayload(fake('text')).kind, 'text');
  assert.equal(streamChunkPayload(fake('reset', '')).kind, 'reset');
  assert.equal(streamChunkPayload(fake('tool')).kind, 'tool', 'an unknown kind is passed through, as before');
  const both = one('event: delta\ndata: {"sessionId":"s-1","k":"text","kind":"reasoning","chunk":"y"}\n\n');
  assert.deepEqual(streamChunkPayload(both), { sessionId: 's-1', kind: 'reasoning', chunk: 'y' });
});

test('缺字段与坏帧:没有 kind/k 的 delta 当正文;非对象、非 JSON、非流块事件返回 null', () => {
  assert.deepEqual(streamChunkPayload(one('event: delta\ndata: {"sessionId":"s-1","chunk":"a"}\n\n')), { sessionId: 's-1', kind: 'text', chunk: 'a' });
  assert.deepEqual(streamChunkPayload(one('event: delta\ndata: {"chunk":7}\n\n')), { sessionId: '', kind: 'text', chunk: '7' });
  assert.equal(streamChunkPayload(one('event: delta\ndata: not json\n\n')), null);
  assert.equal(streamChunkPayload(one('event: delta\ndata: null\n\n')), null);
  assert.equal(streamChunkPayload(one('event: delta\ndata: [1]\n\n')), null);
  assert.equal(streamChunkPayload(one('event: hmh\ndata: {"kind":"run.started"}\n\n')), null);
  assert.equal(streamChunkPayload(one('event: delta\ndata: {"kind":"","k":""}\n\n')).kind, 'text', 'empty strings do not count as a kind');
});

/* ---------- NARROW4:审批在别处被批准 / 拒绝 / 超时之后,内核广播的结果帧 event: approvalDone ----------
   负载形状抄自内核源码 G:/hmharness/packages/web/src/server.ts 578 / 588 行的 broadcast(name / args / granted / sessionId;超时 = granted:false + timeout:true),
   不是从流上抓下来的帧。内核不为它发信封(event: hmh 的调用点里没有它),所以主进程把它转成 kind: approval 的流块。 */

test('approvalDone:批准 → kind: approval 的流块(chunk = {name, granted} 的 JSON;sessionId 单独放)', () => {
  const raw = 'event: approvalDone\ndata: {"name":"write_file","args":{"path":"out.txt","content":"hi"},"granted":true,"sessionId":"n4-ap"}\n\n';
  assert.deepEqual(streamChunkPayload(one(raw)), { sessionId: 'n4-ap', kind: 'approval', chunk: '{"name":"write_file","granted":true}' });
});

test('approvalDone:超时那一发 → granted:false + timeout:true', () => {
  const raw = 'event: approvalDone\ndata: {"name":"write_file","granted":false,"timeout":true,"sessionId":"n4-ap"}\n\n';
  assert.deepEqual(streamChunkPayload(one(raw)), { sessionId: 'n4-ap', kind: 'approval', chunk: '{"name":"write_file","granted":false,"timeout":true}' });
});

test('approvalDone:负载里带了 approvalId 就原样带过去', () => {
  const raw = 'event: approvalDone\ndata: {"name":"write_file","granted":false,"approvalId":"ap-7","sessionId":"n4-ap"}\n\n';
  assert.equal(streamChunkPayload(one(raw)).chunk, '{"name":"write_file","granted":false,"approvalId":"ap-7"}');
});

test('approvalDone:坏帧(不是 JSON / 不是对象 / granted 不是布尔)→ null;别的原始事件照旧不转', () => {
  assert.equal(streamChunkPayload(one('event: approvalDone\ndata: not json\n\n')), null);
  assert.equal(streamChunkPayload(one('event: approvalDone\ndata: [1]\n\n')), null);
  assert.equal(streamChunkPayload(one('event: approvalDone\ndata: {"name":"write_file","granted":"true","sessionId":"n4-ap"}\n\n')), null);
  assert.equal(streamChunkPayload(one('event: toolResult\ndata: {"name":"write_file","granted":true,"sessionId":"n4-ap"}\n\n')), null);
  assert.equal(streamChunkPayload(one('event: hmh\ndata: {"kind":"run.started"}\n\n')), null);
});
