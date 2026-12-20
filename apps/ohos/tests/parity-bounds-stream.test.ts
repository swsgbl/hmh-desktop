import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareBounds, exemptReason } from '../../../scripts/parity-bounds.mjs';

const mk = (region: string, role: string, name: string, wb: number[], ob: number[]) => {
  const d = compareBounds(wb, ob, role, 4);
  return { line: `region=${region} [${role}] ${name}  win [${wb}] ohos [${ob}] Δx${d?.dx} Δy${d?.dy} Δw${d?.dw} Δh${d?.dh}`, item: { w: { role, name, bounds: wb }, o: { role, name, bounds: ob }, region, d } };
};

test('O3-17 豁免: 会话流用户气泡 Text 外框含 pad(字形右缘一致 → 豁免; 右缘偏 / 位置偏 / 非气泡 → 报)', () => {
  const { line, item } = mk('stream', 'text', '给代码块加一个拷贝按钮', [597, 81, 165, 19], [582, 72, 194, 38]);
  assert.ok(exemptReason(line, item).includes('用户气泡'));
  // 右缘偏 6 → 报
  const far = mk('stream', 'text', '给代码块加一个拷贝按钮', [597, 81, 165, 19], [588, 72, 194, 38]);
  assert.equal(exemptReason(far.line, far.item), '');
  // Δy -14(超出 pad 范围)→ 报
  const low = mk('stream', 'text', '给代码块加一个拷贝按钮', [597, 81, 165, 19], [582, 67, 194, 38]);
  assert.equal(exemptReason(low.line, low.item), '');
  // 其它区域同样的外框 → 不走这条
  const other = mk('composer', 'text', '给代码块加一个拷贝按钮', [597, 81, 165, 19], [582, 72, 194, 38]);
  assert.equal(exemptReason(other.line, other.item), '');
});

test('O3-17 豁免: 工具卡宽随 mono 字体度量(位置一致且 Δw -20..-1 → 豁免; 位置偏 / 更宽 / 宽差 > 20 / 普通按钮 → 报)', () => {
  const { line, item } = mk('stream', 'button', 'read_file 1ms', [288, 122, 170, 30], [288, 122, 156, 30]);
  assert.ok(exemptReason(line, item).includes('mono 字体'));
  const moved = mk('stream', 'button', 'read_file 1ms', [288, 122, 170, 30], [288, 130, 156, 30]);
  assert.equal(exemptReason(moved.line, moved.item), '');
  const tooNarrow = mk('stream', 'button', 'read_file 1ms', [288, 122, 170, 30], [288, 122, 140, 30]);
  assert.equal(exemptReason(tooNarrow.line, tooNarrow.item), '');
  const wider = mk('stream', 'button', 'read_file 1ms', [288, 122, 170, 30], [288, 122, 180, 30]);
  assert.equal(exemptReason(wider.line, wider.item), '');
  // 同区域普通按钮(拷贝代码)宽差仍报
  const btn = mk('stream', 'button', '拷贝代码', [746, 304, 24, 24], [746, 304, 20, 24]);
  assert.equal(exemptReason(btn.line, btn.item), '');
});
