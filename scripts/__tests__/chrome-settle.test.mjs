/**
 * 「窗口控制条 vs 工具栏」取色的稳定性判定、遮挡判定与结果归类(apps/desktop/electron/main/chrome-settle.ts,纯函数)。
 * 红过的读数(2026-12-18 21:44 监督者 / NARROW2B):同一帧里工具栏中段 #1a1a1a、右缘 #2e2e2e(或反过来)。
 * 这一步报的读数是两个差值:工具栏对控制条、工具栏对右侧预留空白。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPTURE_MIN_COLORS, SETTLE_MAX_FRAMES, captureShowsWindow, chromeDeltas, frameDistance, judgeChrome, occludersOf, parseTopWindows, patchesOnScreen, settledIndex, settle, windowsAbove,
} from '../../apps/desktop/electron/main/chrome-settle.ts';

const rgb = (n) => ({ r: n, g: n, b: n });
/** 一帧:三块灰度(工具栏中段 / 右侧预留空白 / 控制条),后两块不写就与中段同值。 */
const frame = (toolbar, gap = toolbar, strip = gap) => ({ toolbar: rgb(toolbar), gap: rgb(gap), strip: rgb(strip) });
/** 一直在变的 n 帧:两个差值在 0 与 20√3 之间来回。 */
const jitter = (n) => Array.from({ length: n }, (_, i) => (i % 2 ? frame(20, 60, 60) : frame(20)));
/** 控制条那一块只有红通道差 diff(对控制条的差值 = diff,可以是小数;对预留空白 = 0)。 */
const stripGap = (diff) => ({ toolbar: rgb(0), gap: rgb(0), strip: { r: diff, g: 0, b: 0 } });
/** 预留空白那一块只有红通道差 diff(对预留空白的差值 = diff;对控制条 = 0)。 */
const gapGap = (diff) => ({ toolbar: rgb(0), gap: { r: diff, g: 0, b: 0 }, strip: rgb(0) });
const win = (hwnd, pid, title, x, y, width, height) => ({ hwnd, pid, title, rect: { x, y, width, height } });
const PATCH = { x: 100, y: 10, width: 40, height: 9 };

test('settle:三帧读数相同 → 稳定,用到 3 帧,取中间那帧', () => {
  const s = settle([stripGap(2), stripGap(2), stripGap(2)]);
  assert.equal(s.kind, 'settled');
  assert.equal(s.frames, 3);
  assert.deepEqual(s.reading, stripGap(2));
});

test('settle:三块的绝对色一起在变、两个差值不变 → 读数就是稳的', () => {
  const s = settle([frame(26), frame(40), frame(30)]);
  assert.equal(s.kind, 'settled');
  assert.deepEqual(s.reading, frame(40));
});

test('settle:头两帧读数在变、后三帧不变 → 稳定,用到 5 帧,取第 4 帧', () => {
  const s = settle([jitter(2)[0], jitter(2)[1], stripGap(6), stripGap(6), stripGap(6)]);
  assert.equal(s.kind, 'settled');
  assert.equal(s.frames, 5);
  assert.deepEqual(s.reading, stripGap(6));
});

test('settle:三帧读数都在容差内但互不相同 → 取的是中间那一帧的读数', () => {
  assert.deepEqual(settle([stripGap(1), stripGap(2), stripGap(1)]).reading, stripGap(2));
});

test('settle:六帧一直在变 → 仪器不稳', () => {
  assert.deepEqual(settle(jitter(SETTLE_MAX_FRAMES)), { kind: 'unstable' });
});

test('settle:只有最后两帧不变 → 仪器不稳', () => {
  assert.deepEqual(settle([...jitter(4), stripGap(6), stripGap(6)]), { kind: 'unstable' });
});

test('settle:对控制条的差值在变、对预留空白的不变 → 也算在变', () => {
  assert.deepEqual(settle([gapGap(0), stripGap(20), gapGap(0), stripGap(20), gapGap(0), stripGap(20)]), { kind: 'unstable' });
});

test('settle:两帧读数相差恰好 1.5(容差上)→ 稳定', () => {
  assert.equal(settle([stripGap(0), stripGap(1.5), stripGap(0)]).kind, 'settled');
});

test('settle:相邻两帧各差 1.5、首尾差 3 → 这一段不算', () => {
  assert.deepEqual(settle([stripGap(0), stripGap(1.5), stripGap(3)]), { kind: 'unstable' });
});

test('settle:第一段首尾差 3 不算,后面三帧不变才算', () => {
  const s = settle([stripGap(0), stripGap(1.5), stripGap(3), stripGap(10), stripGap(10), stripGap(10)]);
  assert.equal(s.kind, 'settled');
  assert.equal(s.frames, 6, '用到第 6 帧(第一段的 3 帧不算)');
  assert.deepEqual(s.reading, stripGap(10));
});

test('settle:到第 6 帧才稳下来 → 超出上限,仪器不稳', () => {
  assert.deepEqual(settle([...jitter(5), stripGap(6), stripGap(6), stripGap(6)]), { kind: 'unstable' });
});

test('settle:一帧都没有 → 仪器不稳', () => {
  assert.deepEqual(settle([]), { kind: 'unstable' });
});

test('settle:读数稳、但中段与右缘差着 20 → 仍算稳定(差多少是这一步断言的事)', () => {
  const s = settle([frame(26, 46, 46), frame(26, 46, 46), frame(26, 46, 46)]);
  assert.equal(s.kind, 'settled');
  assert.deepEqual(chromeDeltas(s.reading), { deltaStrip: Math.sqrt(1200), deltaGap: Math.sqrt(1200) });
});

test('frameDistance:两个差值都相同 → 0', () => {
  assert.equal(frameDistance(frame(26, 46, 46), frame(40, 60, 60)), 0);
});

test('frameDistance:对控制条的差值差了 12 → 12', () => {
  assert.equal(frameDistance(stripGap(4), stripGap(16)), 12);
});

test('frameDistance:两个差值各差 3 / 9 → 取大的 9', () => {
  assert.equal(frameDistance(stripGap(0), { toolbar: rgb(0), gap: { r: 9, g: 0, b: 0 }, strip: { r: 3, g: 0, b: 0 } }), 9);
});

test('chromeDeltas:中段 26、右缘 46 → 与控制条、与预留空白都差 √1200', () => {
  assert.deepEqual(chromeDeltas(frame(26, 46, 46)), { deltaStrip: Math.sqrt(1200), deltaGap: Math.sqrt(1200) });
});

test('captureShowsWindow:整张只有 1 种颜色(2026-12-19 08:12 第三遍带向导那张:只剩底色 #141414)→ 不是本窗口', () => {
  assert.equal(captureShowsWindow(1), false);
});

test('captureShowsWindow:15 种 → 不算;16 种(门槛上)→ 算', () => {
  assert.equal(captureShowsWindow(15), false);
  assert.equal(captureShowsWindow(CAPTURE_MIN_COLORS), true);
});

test('captureShowsWindow:真实窗口的截图(几百种)→ 是本窗口', () => {
  assert.equal(captureShowsWindow(223), true);
});

test('occludersOf:没有窗口 → 空', () => {
  assert.deepEqual(occludersOf([], [PATCH]), []);
});

test('occludersOf:窗口压在取样块上 → 列出它的标题', () => {
  assert.deepEqual(occludersOf([win('1', 7, '终端', 90, 0, 300, 200)], [PATCH]), ['终端']);
});

test('occludersOf:窗口与截图区相交、但没碰到取样块 → 不算', () => {
  assert.deepEqual(occludersOf([win('1', 7, '终端', 0, 200, 1280, 600)], [PATCH]), []);
});

test('occludersOf:只贴着取样块的边(没有重叠面积)→ 不算', () => {
  assert.deepEqual(occludersOf([win('1', 7, '终端', 140, 0, 200, 100), win('2', 8, '浏览器', 0, 0, 300, 10)], [PATCH]), []);
});

test('occludersOf:两个同名窗口都压上来 → 标题只列一次', () => {
  assert.deepEqual(occludersOf([win('1', 7, '记事本', 100, 10, 5, 5), win('2', 7, '记事本', 120, 12, 5, 5)], [PATCH]), ['记事本']);
});

test('windowsAbove:只取 z 序在本窗口之上的', () => {
  const list = [win('11', 9, '上面'), win('22', 7, '本窗口'), win('33', 9, '下面')];
  assert.deepEqual(windowsAbove(list, '22', 7).map((w) => w.title), ['上面']);
});

test('windowsAbove:本窗口之上、同进程的辅助窗不算', () => {
  const list = [win('11', 7, '引导窗'), win('12', 9, '终端'), win('22', 7, '本窗口')];
  assert.deepEqual(windowsAbove(list, '22', 7).map((w) => w.title), ['终端']);
});

test('windowsAbove:本窗口不在列表里 → null(无从判断)', () => {
  assert.equal(windowsAbove([win('11', 7, '别的')], '22', 7), null);
});

test('parseTopWindows:一行一个窗口;认不出的行跳过;标题里的竖线已换成斜杠', () => {
  const w = parseTopWindows('12345|777|10|-20|1280|800|终端 - claude\r\n\r\nnot a line\n9|8|0|0|1|1|a/b\r\n');
  assert.deepEqual(w, [
    { hwnd: '12345', pid: 777, title: '终端 - claude', rect: { x: 10, y: -20, width: 1280, height: 800 } },
    { hwnd: '9', pid: 8, title: 'a/b', rect: { x: 0, y: 0, width: 1, height: 1 } },
  ]);
});

test('parseTopWindows:空输出 → 空数组', () => {
  assert.deepEqual(parseTopWindows(''), []);
});

test('patchesOnScreen:原点 + 按比例取整', () => {
  assert.deepEqual(patchesOnScreen([{ x: 512, y: 4, width: 40, height: 9 }], { x: 100, y: 50, width: 2560, height: 1600 }, 2), [{ x: 1124, y: 58, width: 80, height: 18 }]);
});

const pass = { kind: 'pass', detail: 'ok' };
const fail = { kind: 'fail', detail: 'deltaStrip=34.6' };
const unstable = { kind: 'unstable', detail: 'frames=6' };
const occluded = { kind: 'occluded', detail: 'windows=["终端"]' };

test('judgeChrome:第一次就过 → pass', () => {
  assert.deepEqual(judgeChrome(pass, 1, false), { kind: 'pass', detail: 'ok' });
});

test('judgeChrome:第一次没过 + 失焦过 → 环境:失焦,要重试', () => {
  const v = judgeChrome(fail, 1, true);
  assert.equal(v.kind, 'env');
  assert.equal(v.env, '失焦');
  assert.equal(v.retry, true);
  assert.match(v.detail, /deltaStrip=34\.6/);
});

test('judgeChrome:第一次没过 + 没失焦 → 红', () => {
  assert.deepEqual(judgeChrome(fail, 1, false), { kind: 'fail', detail: 'deltaStrip=34.6' });
});

test('judgeChrome:第一次读数不稳 + 失焦过 → 也是失焦重试', () => {
  assert.equal(judgeChrome(unstable, 1, true).retry, true);
});

test('judgeChrome:第二次没过、又失焦了 → 红(重试仍红才算红)', () => {
  assert.deepEqual(judgeChrome(fail, 2, true), { kind: 'fail', detail: '重试仍红 deltaStrip=34.6' });
});

test('judgeChrome:第二次过了 → pass', () => {
  assert.deepEqual(judgeChrome(pass, 2, false), { kind: 'pass', detail: 'ok' });
});

test('judgeChrome:第一次读数不稳、没失焦 → 环境:仪器不稳,不重试', () => {
  assert.deepEqual(judgeChrome(unstable, 1, false), { kind: 'env', env: '仪器不稳', retry: false, detail: '环境:仪器不稳 frames=6' });
});

test('judgeChrome:第一次被挡、没失焦 → 环境:被某窗口挡住,不重试', () => {
  assert.deepEqual(judgeChrome(occluded, 1, false), { kind: 'env', env: '被某窗口挡住', retry: false, detail: '环境:被某窗口挡住 windows=["终端"]' });
});

test('judgeChrome:第二次读数不稳 → 环境:仪器不稳', () => {
  assert.equal(judgeChrome(unstable, 2, false).env, '仪器不稳');
});

test('judgeChrome:第二次被挡 → 环境:被某窗口挡住', () => {
  assert.equal(judgeChrome(occluded, 2, false).env, '被某窗口挡住');
});

test('settledIndex:通用形式对别的数据也成立(相邻差 ≤ 2 的连续三帧)', () => {
  assert.equal(settledIndex([0, 50, 10, 11, 12, 13], (a, b) => Math.abs(a - b), 3, 2), 2);
  assert.equal(settledIndex([0, 1, 4, 5, 8], (a, b) => Math.abs(a - b), 3, 2), null);
});
