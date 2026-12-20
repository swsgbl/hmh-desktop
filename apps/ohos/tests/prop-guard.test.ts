import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeArr, hasChips, isPicked, needsHairline, rawLength, safeStr, canSend } from './prop-guard.ts';

test('prop-guard: @Prop 数组在 update 周期读成 undefined → 修前直读 .length 必抛(复现 fix1b 崩溃)', () => {
  assert.throws(() => rawLength(undefined), /Cannot read properties of undefined|length/);
  assert.throws(() => rawLength(null), /Cannot read properties of null|length/);
});

test('prop-guard: undefined / null → 空数组, If 分支为 false, 不抛', () => {
  assert.deepEqual(safeArr(undefined), []);
  assert.deepEqual(safeArr(null), []);
  assert.equal(hasChips(undefined), false);
  assert.equal(hasChips(null), false);
  assert.equal(hasChips([]), false);
});

test('prop-guard: 正常数组语义不变(与 Windows Composer.tsx:125 attachments.length > 0 一致)', () => {
  const a = ['docs/a.md', 'src/b.ts'];
  assert.equal(hasChips(a), true);
  assert.equal(hasChips(['x']), true);
  assert.equal(isPicked(a, 'src/b.ts'), true);
  assert.equal(isPicked(a, 'nope.md'), false);
  assert.equal(isPicked(undefined, 'src/b.ts'), false, 'undefined 时 indexOf 也不得抛');
});

test('prop-guard: LogsCell 发丝线判定 — 空数组不需要, undefined 不抛, 末行不需要', () => {
  assert.equal(needsHairline(undefined, 0), false);
  assert.equal(needsHairline([], 0), false);
  assert.equal(needsHairline(['l1'], 0), false);
  assert.equal(needsHairline(['l1', 'l2'], 0), true);
  assert.equal(needsHairline(['l1', 'l2'], 1), false);
});

test('prop-guard: safeArr 返回原引用(不复制), 保证 ForEach key 稳定', () => {
  const a = ['x'];
  assert.equal(safeArr(a), a);
});

test('prop-guard: 字符串 @Prop 读成 undefined → 修前 .trim() 必抛(复现装机后 Row 165 崩溃); 父侧 canSend 守卫后不抛且为 false', () => {
  assert.throws(() => (undefined as unknown as string).trim(), /Cannot read properties of undefined/);
  assert.equal(safeStr(undefined), '');
  assert.equal(safeStr(null), '');
  assert.equal(safeStr('  ab  '), '  ab  ', '不改写内容, 只守卫');
  assert.equal(canSend(undefined, false), false, 'input undefined 时发送钮不点亮');
  assert.equal(canSend('   ', false), false, '空白不可发送');
  assert.equal(canSend('hi', true), false, 'sending 中不可发送');
  assert.equal(canSend('hi', false), true, '正常可发送(Windows canSend = input.trim() !== "" && !sending)');
});

test('prop-guard: canSend 由父侧(WorkspacePane, 持有 @State input)计算后以 @Prop 传入 Composer', () => {
  // 实测(fix2-btn.cjs): Composer.build 内 .opacity(this.canSend()) 读 @Prop input 在 KaihongOS 上恒得 undefined
  // → 发送钮三态(空/输入后/发一条后)像素完全一致 mean 219.5 = 恒 0.35 暗; 上提到父侧后与 Windows Composer.tsx:95 一致。
  // 此处锁定: 父侧计算的输入序列, 与 Windows disabled={!canSend} 语义逐项一致。
  const seq = ['', 'a', 'ab', '   ', 'x'].map((i) => canSend(i, false));
  assert.deepEqual(seq, [false, true, true, false, true]);
});
