import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvalTarget, clipMiddle, approvalArgsPreview, isDangerousTool } from './approval-rows.ts';

// ---- 棒 O2-c: 审批卡派生(蓝本 §5.11 alert 式; 事件只有 name/args, 目标须如实派生) ----

test('目标:path 优先于 command; 只认非空字符串', () => {
  assert.equal(approvalTarget({ path: 'a.txt', command: 'dir' }), 'a.txt');
  assert.equal(approvalTarget({ command: 'dir' }), 'dir');
  assert.equal(approvalTarget({ path: '', command: 'ls' }), 'ls');
  assert.equal(approvalTarget({ path: 123, command: 'ls' }), 'ls');
  assert.equal(approvalTarget({ path: '   ', command: '  ' }), '');
});

test('目标:非对象一律未提供, 不抛错', () => {
  assert.equal(approvalTarget(null), '');
  assert.equal(approvalTarget(undefined), '');
  assert.equal(approvalTarget('str'), '');
  assert.equal(approvalTarget(42), '');
  assert.equal(approvalTarget(['a', 'b']), '');
  assert.equal(approvalTarget({}), '');
});

test('目标:不读未知键(不伪造目标)', () => {
  assert.equal(approvalTarget({ foo: 'x', bar: 'y' }), '');
  assert.equal(approvalTarget({ sessionId: 'sess-1' }), 'sess-1');
});

test('clipMiddle:短串原样; 长串保头保尾且总长不超限', () => {
  const s = 'G:\\hmh-desktop\\apps\\ohos\\entry\\src\\main\\ets\\pages\\WorkspacePane.ets';
  assert.equal(clipMiddle(s.slice(0, 10), 40), s.slice(0, 10));
  const c = clipMiddle(s, 24);
  assert.ok(c.length <= 24, 'len ' + c.length);
  assert.ok(c.startsWith('G:\\hmh-des'));
  assert.ok(c.endsWith('Pane.ets'));
  assert.ok(c.indexOf('…') > 0);
  assert.equal(clipMiddle('abcdef', 0), 'abcdef'); // max<4 视为不限
});

test('参数预览:缩进 2 JSON; 超长截断带省略号; 不可序列化/空为空串', () => {
  assert.equal(approvalArgsPreview({ a: 1 }), '{\n  "a": 1\n}');
  const long = { data: 'x'.repeat(50) };
  const p = approvalArgsPreview(long, 30);
  assert.ok(p.length === 31 && p.endsWith('…'));
  assert.equal(approvalArgsPreview(null), '');
  const cyc: Record<string, unknown> = {};
  cyc['self'] = cyc;
  assert.equal(approvalArgsPreview(cyc), '');
  assert.equal(approvalArgsPreview('plain'), 'plain');
});

test('isDangerousTool:命令/删除类为高风险(大小写不敏感)', () => {
  assert.ok(isDangerousTool('run_command'));
  assert.ok(isDangerousTool('Bash_Exec'));
  assert.ok(isDangerousTool('delete_file'));
  assert.ok(!isDangerousTool('read_file'));
  assert.ok(!isDangerousTool(''));
  assert.ok(!isDangerousTool(undefined as unknown as string));
});
