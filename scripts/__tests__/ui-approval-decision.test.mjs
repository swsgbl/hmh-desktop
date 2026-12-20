/**
 * NARROW4:审批在别处(命令行、另一个窗口)被批准或拒绝之后,内核的 approvalDone 帧把还在等的那张卡置成已决定。
 * 纯逻辑 + 静态渲染(react-dom/server,不起 Electron、不连内核)。
 * 规则的出处:renderer/src/approval-decision.ts(解帧、对卡)、components/stream/ApprovalCard.tsx(结果行)、ChatStream.tsx(把卡上的决定交给审批卡)。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseApprovalDone, matchApprovalCard, decideApprovalCard } from '../../apps/desktop/renderer/src/approval-decision.ts';
import { ApprovalCard } from '../../apps/desktop/renderer/src/components/stream/ApprovalCard.tsx';
import { ChatStream } from '../../apps/desktop/renderer/src/components/ChatStream.tsx';
import { ToastHost } from '../../apps/desktop/renderer/src/ui/Toast.tsx';
import { stringsFor } from '../../apps/desktop/renderer/src/i18n.ts';

const card = (id, tool, extra = {}) => ({ kind: 'approval', id, approvalId: `ap-${id}`, tool, argsPreview: '', risk: '', ...extra });
const grant = (name) => ({ name, granted: true, timeout: false });
const L = stringsFor('zh');
const buttons = (html) => (html.match(/<button/g) ?? []).length;
const renderCard = (it, decided) => renderToStaticMarkup(h(ApprovalCard, { L, it, busy: false, decided, approve: () => {} }));
const renderStream = (items) => renderToStaticMarkup(h(ToastHost, null, h(ChatStream, { L, items, streaming: '', wait: null, queuedId: null, activeSession: 's-1', approvalBusy: false, approve: () => {}, onNewSession: () => {} })));

/* ---------- 解帧 ---------- */

test('解帧:内核的 approvalDone(批准)→ granted:true', () => {
  assert.deepEqual(parseApprovalDone('{"name":"write_file","granted":true,"sessionId":"s-1"}'), { name: 'write_file', granted: true, timeout: false });
});

test('解帧:内核的 approvalDone(拒绝)→ granted:false', () => {
  assert.deepEqual(parseApprovalDone('{"name":"write_file","granted":false,"sessionId":"s-1"}'), { name: 'write_file', granted: false, timeout: false });
});

test('解帧:超时那一发 = 拒绝 + timeout:true', () => {
  assert.deepEqual(parseApprovalDone('{"name":"write_file","granted":false,"timeout":true,"sessionId":"s-1"}'), { name: 'write_file', granted: false, timeout: true });
});

test('解帧:帧里带了 approvalId 就留下', () => {
  assert.deepEqual(parseApprovalDone('{"name":"write_file","granted":true,"approvalId":"ap-7"}'), { name: 'write_file', granted: true, timeout: false, approvalId: 'ap-7' });
});

test('解帧:不是 JSON → null', () => {
  assert.equal(parseApprovalDone('not json'), null);
});

test('解帧:不是对象 → null', () => {
  assert.equal(parseApprovalDone('[1]'), null);
  assert.equal(parseApprovalDone('null'), null);
});

test('解帧:granted 不是布尔 → null(不猜)', () => {
  assert.equal(parseApprovalDone('{"name":"write_file"}'), null);
  assert.equal(parseApprovalDone('{"name":"write_file","granted":"true"}'), null);
});

/* ---------- 对卡:结果帧对应哪一张 ---------- */

test('对卡:按工具名对上时取最后一张还在等的', () => {
  const a = card('a', 'write_file'), b = card('b', 'read_file'), c = card('c', 'write_file');
  assert.equal(matchApprovalCard([a, b, c], grant('write_file')), c);
});

test('对卡:按工具名对不上 → 回退到最后一张还在等的', () => {
  const a = card('a', 'write_file'), b = card('b', 'read_file');
  assert.equal(matchApprovalCard([a, b], grant('exec')), b);
});

test('对卡:帧里有 approvalId → 按它对(不是最后一张)', () => {
  const a = card('a', 'write_file'), b = card('b', 'write_file');
  assert.equal(matchApprovalCard([a, b], { name: 'write_file', granted: true, timeout: false, approvalId: 'ap-a' }), a);
});

test('对卡:帧里的 approvalId 对不上任何一张 → 仍按工具名', () => {
  const a = card('a', 'write_file'), b = card('b', 'write_file');
  assert.equal(matchApprovalCard([a, b], { name: 'write_file', granted: true, timeout: false, approvalId: 'ap-zzz' }), b);
});

test('对卡:已决定的卡不再被结果帧选中(同名)', () => {
  const a = card('a', 'write_file', { decided: true }), b = card('b', 'write_file');
  assert.equal(matchApprovalCard([a, b], grant('write_file')), b);
});

test('对卡:已决定的卡不再被结果帧选中(回退也跳过它)', () => {
  const a = card('a', 'write_file', { decided: false }), b = card('b', 'read_file');
  assert.equal(matchApprovalCard([a, b], grant('exec')), b);
});

test('对卡:全部已决定 → 不对任何卡', () => {
  assert.equal(matchApprovalCard([card('a', 'write_file', { decided: true })], grant('write_file')), null);
  assert.equal(matchApprovalCard([], grant('write_file')), null);
});

/* ---------- 会话流:置卡 ---------- */

test('会话流:批准 → 那张卡 decided:true,其余条目保持原对象,原卡不被改动', () => {
  const u = { kind: 'user', id: 'u', text: 'x' };
  const a = card('a', 'write_file');
  const t = { kind: 'tool', id: 't', name: 'read_file', argsPreview: '' };
  const out = decideApprovalCard([u, a, t], grant('write_file'));
  assert.equal(out[0], u);
  assert.equal(out[2], t);
  assert.equal(out[1].decided, true);
  assert.equal(out[1].tool, 'write_file');
  assert.equal(a.decided, undefined);
});

test('会话流:拒绝 / 超时 → 那张卡 decided:false', () => {
  const out = decideApprovalCard([card('a', 'write_file')], { name: 'write_file', granted: false, timeout: true });
  assert.equal(out[0].decided, false);
});

test('会话流:没有还在等的卡 → 返回原数组', () => {
  const items = Object.freeze([{ kind: 'user', id: 'u', text: 'x' }, card('a', 'write_file', { decided: true })]);
  assert.equal(decideApprovalCard(items, grant('write_file')), items);
});

test('会话流:没有审批卡 → 返回原数组', () => {
  const items = Object.freeze([{ kind: 'user', id: 'u', text: 'x' }]);
  assert.equal(decideApprovalCard(items, grant('write_file')), items);
});

/* ---------- 渲染:已决定的卡没有钮 ---------- */

test('审批卡:还在等 → 批准 / 拒绝两个钮', () => {
  const html = renderCard(card('a', 'write_file'), null);
  assert.equal(buttons(html), 2);
  assert.ok(!html.includes('approval-decided'));
});

test('审批卡:已批准 → 结果行 granted,没有钮', () => {
  const html = renderCard(card('a', 'write_file'), true);
  assert.equal(buttons(html), 0);
  assert.ok(html.includes('data-decision="granted"'));
});

test('审批卡:已拒绝 → 结果行 rejected,没有钮', () => {
  const html = renderCard(card('a', 'write_file'), false);
  assert.equal(buttons(html), 0);
  assert.ok(html.includes('data-decision="rejected"'));
});

test('会话流:在别处批准过的卡(卡上 decided:true)渲染成结果行,没有钮', () => {
  const html = renderStream([card('a', 'write_file', { decided: true })]);
  assert.equal(buttons(html), 0);
  assert.ok(html.includes('data-decision="granted"'));
});

test('会话流:在别处拒绝过的卡(卡上 decided:false)渲染成结果行 rejected,没有钮', () => {
  const html = renderStream([card('a', 'write_file', { decided: false })]);
  assert.equal(buttons(html), 0);
  assert.ok(html.includes('data-decision="rejected"'));
});

test('会话流:还在等的卡(卡上没有 decided)渲染出批准 / 拒绝钮', () => {
  const html = renderStream([card('a', 'write_file')]);
  assert.equal(buttons(html), 2);
  assert.ok(!html.includes('approval-decided'));
});
