// LOC-F3a 回归:侧栏会话时间按本地时区显示(Windows ui-run-feedback.test.mjs 里 formatLocalTime 三例的深开鸿对应)。
// 深开鸿版读的是进程 / 系统的本地时区(没有 Windows 那个只给测试用的 timeZone 参数),所以这里把本进程的时区固定下来再比。
// 另有「绑定」测试:tests/local-time.ts 与 model/LocalTime.ets 一字不差;SessionList.ets 与它的测试副本 rowTime 的函数文本相同、都从 LocalTime 引入。
process.env.TZ = 'Asia/Shanghai';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatLocalTime } from './local-time.ts';
import { rowTime } from './session-list.ts';

const here = dirname(fileURLToPath(import.meta.url));
const modelDir = join(here, '..', 'entry', 'src', 'main', 'ets', 'model');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

test('formatLocalTime:ISO 时刻按本机时区显示(UTC+8);时区变了显示跟着变(纽约跨日)', () => {
  const iso = '2026-12-09T02:41:00.000Z';
  assert.equal(new Date(iso).getTimezoneOffset(), -480, '仪器自检:本进程时区应当是 UTC+8,否则下面写死的期望值不作数');
  assert.equal(formatLocalTime(iso), '2026-12-09 10:41');
  assert.notEqual(formatLocalTime(iso), iso.slice(0, 16).replace('T', ' '), '不再是截 ISO 前几位(那是 UTC)');
  process.env.TZ = 'America/New_York';
  try {
    assert.equal(new Date(iso).getTimezoneOffset(), 300, '仪器自检:时区应当已切到纽约');
    assert.equal(formatLocalTime(iso), '2026-12-08 21:41');
  } finally {
    process.env.TZ = 'Asia/Shanghai';
  }
});

test('formatLocalTime:午夜是 00 不是 24;年月日时分都补零;跨日跟着本地日期走', () => {
  assert.equal(formatLocalTime('2026-01-02T16:05:00.000Z'), '2026-01-03 00:05');
  assert.equal(formatLocalTime('2026-01-02T00:05:00.000Z'), '2026-01-02 08:05');
});

test('formatLocalTime:与本机 Date 的本地字段逐项一致(几个不同季节、不同精度的时刻)', () => {
  for (const iso of ['2026-06-15T12:34:56.789Z', '2026-12-31T23:59:59Z', '2026-02-28T18:00:00.000Z', '2026-03-01T03:00:00+02:00']) {
    const d = new Date(iso);
    const pad = (n: number): string => String(n).padStart(2, '0');
    const want = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    assert.equal(formatLocalTime(iso), want, iso);
  }
});

test('formatLocalTime:解析不了的时间串退回"截前 16 位"的旧显示,不抛错', () => {
  assert.equal(formatLocalTime('not-a-time'), 'not-a-time');
  assert.equal(formatLocalTime(''), '');
  assert.equal(formatLocalTime('2026-1-4T9:5'), '2026-1-4 9:5');
});

test('formatLocalTime:没有时区后缀、用空格隔开的本地时间串照原样显示', () => {
  assert.equal(formatLocalTime('2026-12-04 08:50:12'), '2026-12-04 08:50');
});

test('侧栏行时间 rowTime 走的是本地时间(此前直接截 ISO 前 16 位,显示的是 UTC)', () => {
  assert.equal(rowTime('2026-12-09T02:41:00.000Z'), '2026-12-09 10:41');
  assert.equal(rowTime(''), '');
  assert.equal(rowTime('2026-1-4T9:5'), '2026-1-4 9:5');
  assert.equal(rowTime('2026-12-04 08:50:12'), '2026-12-04 08:50');
});

/* ---------- 绑定 ---------- */

test('绑定:tests/local-time.ts 与 model/LocalTime.ets 一字不差', () => {
  assert.equal(lf(join(here, 'local-time.ts')), lf(join(modelDir, 'LocalTime.ets')));
});

test('绑定:SessionList.ets 与 tests/session-list.ts 的 rowTime 文本相同,且都从 LocalTime 引入 formatLocalTime', () => {
  const re = /export function rowTime\(updatedAt: string\): string \{[\s\S]*?\n\}/;
  const ets = lf(join(modelDir, 'SessionList.ets'));
  const ts = lf(join(here, 'session-list.ts'));
  const a = re.exec(ets);
  const b = re.exec(ts);
  assert.ok(a !== null && b !== null, '两边都找得到 rowTime');
  assert.equal(a[0].replace(/;/g, ''), b[0].replace(/;/g, ''), '函数文本相同(测试副本带分号, 比的时候去掉)');
  assert.ok(ets.includes("import { formatLocalTime } from './LocalTime'"), 'SessionList.ets 要引入 formatLocalTime');
  assert.ok(ts.includes("from './local-time.ts'"), '测试副本要引入 formatLocalTime');
  assert.ok(/return formatLocalTime\(updatedAt\)/.test(a[0]), 'rowTime 应当直接返回 formatLocalTime 的结果');
});
