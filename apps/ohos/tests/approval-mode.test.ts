import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvalOf, isApprovalMode, nextApproval, approvalAckOk } from './approval-mode.ts';

// FIX-3 B10: 验证机 /api/state 实测形状(settings.approval 嵌套, 顶层无 approval)
test('approvalOf: settings.approval 嵌套(真实内核形状)', () => {
  assert.equal(approvalOf({ settings: { approval: 'auto' } }), 'auto');
  assert.equal(approvalOf({ settings: { approval: 'ask' } }), 'ask');
});

test('approvalOf: 顶层 approval 兜底(旧契约)', () => {
  assert.equal(approvalOf({ approval: 'auto' }), 'auto');
  assert.equal(approvalOf({ approval: 'ask' }), 'ask');
});

test('approvalOf: settings 优先于顶层', () => {
  assert.equal(approvalOf({ approval: 'auto', settings: { approval: 'ask' } }), 'ask');
  assert.equal(approvalOf({ approval: 'ask', settings: { approval: 'auto' } }), 'auto');
});

test('approvalOf: 缺失 / 错型 / 非法值 → ask(安全默认)', () => {
  assert.equal(approvalOf({}), 'ask');
  assert.equal(approvalOf({ settings: {} }), 'ask');
  assert.equal(approvalOf({ settings: null, approval: undefined }), 'ask');
  assert.equal(approvalOf({ settings: { approval: 'yolo' } }), 'ask');
  assert.equal(approvalOf({ settings: { approval: 1 } }), 'ask');
  assert.equal(approvalOf(null), 'ask');
  assert.equal(approvalOf('auto'), 'ask');
  assert.equal(approvalOf(undefined), 'ask');
  assert.equal(approvalOf([1, 2]), 'ask');
});

test('isApprovalMode: 只认 ask/auto', () => {
  assert.equal(isApprovalMode('auto'), true);
  assert.equal(isApprovalMode('ask'), true);
  assert.equal(isApprovalMode(''), false);
  assert.equal(isApprovalMode(undefined), false);
});

// O3-10 F: 徽章切换 = ask ↔ auto 二态互切; 未知值按安全侧(ask)处理
test('nextApproval: ask ↔ auto 二态互切', () => {
  assert.equal(nextApproval('auto'), 'ask');
  assert.equal(nextApproval('ask'), 'auto');
  assert.equal(nextApproval(''), 'ask');
  assert.equal(nextApproval(undefined), 'ask');
  assert.equal(nextApproval('yolo'), 'ask');
});

// O3-10 F: POST /api/config 确认成功才翻本地(内核不可达 / ok:false / 错型 → 不切)
test('approvalAckOk: 只认 { ok: true }', () => {
  assert.equal(approvalAckOk({ ok: true }), true);
  assert.equal(approvalAckOk({ ok: false }), false);
  assert.equal(approvalAckOk({}), false);
  assert.equal(approvalAckOk({ ok: 'true' }), false);
  assert.equal(approvalAckOk(null), false);
  assert.equal(approvalAckOk(undefined), false);
  assert.equal(approvalAckOk(true), false);
});
