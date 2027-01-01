// LOC-F3t 主界面窄窗:工具栏按窗口宽让位(基准 = Windows components/Toolbar.tsx 的 MERGE_AT / TEXT_AT / RUNNING_TIGHT 与 app.css 的四档断点)。
//   改前(取证机, 2026-12-18, 包 82b86abe / 63a82cf8):工具栏根节点把宽度钉在第一次量到的值上, 窗口变窄时它比父容器宽、被居中 → 两头被裁:
//   1005 宽侧栏钮与 ⋯ 没了, 560 宽整条是空的。根宽度跟着窗口走之后(探针包):标题区让到 0, 再往后就是尾部的 ⋯ 被裁 —— 模型钮嵌在
//   状态行里不收缩。另外本系统 win.setWindowLimits 与 win.on('windowRectChange') 都回 801:应用层的 560×600 下限与窗口矩形记忆从未执行。
//   做法:规矩与数字放在 model/ToolbarYield.ets(纯函数);Toolbar.ets 照它收起 / 并进 ⋯, 标题区常驻、有下限, 模型钮的上限 = 余量;
//   Index.ets 的 ⋯ 菜单在检查器钮并进去时多一项;EntryAbility 从内容区的尺寸变化记忆窗口矩形、把小于 560×600 的窗口拉回。
// 被测:tests/toolbar-yield-ets.ts 是 model/ToolbarYield.ets 的原样拷贝(第一条测试按字节绑定);Toolbar / Index / EntryAbility / WinEnv
//   里包着它的那几个方法取出原文、转译后在假对象上真跑;写法用源码钉。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { runBusy } from './toolbar-biz-ets.ts';
import {
  MERGE_AT_INSPECTOR, TEXT_AT, RUNNING_TIGHT, TIER_LABEL, TIER_TITLE_OFF, TIER_BADGE_DOT,
  MODEL_MIN, MODEL_MAX_NARROW, MODEL_MAX_WIDE, TITLE_MIN, BADGE_MIN, TITLE_GROUP_MIN, TITLE_GROUP_BADGE_MIN,
  yieldLevel, inspectorMerged, runningTight, hostLabelShown, titleGroupShown, titleShown, badgeDot, modelMaxW, modelRoom, titleMin,
} from './toolbar-yield-ets.ts';

type Level = 'neither' | 'run' | 'auto' | 'both' | 'neitherOff' | 'runOff' | 'autoOff' | 'bothOff';
const LEVELS: Level[] = ['neither', 'run', 'auto', 'both', 'neitherOff', 'runOff', 'autoOff', 'bothOff'];

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const tb = lf(join(etsDir, 'components', 'Toolbar.ets'));
const idx = lf(join(etsDir, 'pages', 'Index.ets'));
const ea = lf(join(etsDir, 'entryability', 'EntryAbility.ets'));
const env = lf(join(etsDir, 'model', 'WinEnv.ets'));
const hits = (src: string, s: string): number => src.split(s).length - 1;
const TS = { compilerOptions: { target: ts.ScriptTarget.ES2020 } };

function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
/** 从 head(恰好一次)起到与它配平的 } 为止的原文 */
function braces(src: string, head: string, file: string): string {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `${file} 缺 ${head}`);
  assert.equal(src.indexOf(head, at + 1), -1, `${file} 里 ${head} 不止一个`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    const ch = src[i];
    const nx = src[i + 1];
    if (ch === '/' && nx === '/') { i = src.indexOf('\n', i); continue; }
    if (ch === '/' && nx === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { i = skipString(src, i, ch); continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
  }
  throw new Error(`${file} 的 ${head} 没有配平`);
}
/** 几个方法的原文拼成一个类, 转译后用给定的自由变量求值 */
const classOf = (src: string, heads: string[], file: string, lib: Record<string, unknown>): new () => any => {
  const js = ts.transpileModule(`class T {\n${heads.map((h) => braces(src, h, file).slice(1)).join('\n')}\n}`, TS).outputText;
  return new Function(...Object.keys(lib), `${js}\nreturn T;`)(...Object.values(lib)) as new () => any;
};

// ---------- 纯函数 ----------
test('绑定:tests/toolbar-yield-ets.ts 是 model/ToolbarYield.ets 的原样拷贝(一个字都不差)', () => {
  assert.equal(lf(join(here, 'toolbar-yield-ets.ts')), lf(join(etsDir, 'model', 'ToolbarYield.ets')), '拷贝与源码不一致(改了 ToolbarYield.ets 就重新拷一份)');
});

test('yieldLevel:运行中 × 自动批准 × 已连接,八个档位', () => {
  assert.equal(yieldLevel(false, false, true), 'neither');
  assert.equal(yieldLevel(true, false, true), 'run');
  assert.equal(yieldLevel(false, true, true), 'auto');
  assert.equal(yieldLevel(true, true, true), 'both');
  assert.equal(yieldLevel(false, false, false), 'neitherOff');
  assert.equal(yieldLevel(true, false, false), 'runOff');
  assert.equal(yieldLevel(false, true, false), 'autoOff');
  assert.equal(yieldLevel(true, true, false), 'bothOff');
});

test('inspectorMerged:每一档在断点处翻转;断点是 0 的档位从不并(数字照 Windows)', () => {
  const want: Record<Level, number> = { neither: 0, run: 0, auto: 566, both: 594, neitherOff: 587, runOff: 570, autoOff: 627, bothOff: 610 };
  assert.deepEqual(MERGE_AT_INSPECTOR, want);
  for (const l of LEVELS) {
    const at = MERGE_AT_INSPECTOR[l];
    if (at === 0) {
      for (const vw of [320, 559, 560, 900, 1400]) assert.equal(inspectorMerged(vw, l), false, `${l} @ ${vw}`);
    } else {
      assert.equal(inspectorMerged(at - 1, l), true, `${l}:窄于断点并进去`);
      assert.equal(inspectorMerged(at, l), false, `${l}:到断点就放回工具栏`);
    }
  }
});

test('hostLabelShown:已连接没有文字;运行中收紧时不出;其余按本档断点(只有 autoOff 的 579)', () => {
  const want: Record<Level, number> = { neither: 0, run: 0, auto: 0, both: 0, neitherOff: 0, runOff: 0, autoOff: 579, bothOff: 0 };
  assert.deepEqual(TEXT_AT, want);
  assert.equal(hostLabelShown(1200, false, true, 'neither'), false);
  assert.equal(hostLabelShown(578, false, false, 'autoOff'), false, 'autoOff 窄于 579:文字收起、红点留下');
  assert.equal(hostLabelShown(579, false, false, 'autoOff'), true);
  assert.equal(hostLabelShown(1200, false, false, 'neitherOff'), true, '未连接的空闲档:文字照旧');
  assert.equal(hostLabelShown(899, true, false, 'runOff'), false, '运行中收紧:未连接时那一档不留状态文字, 只留红点');
  assert.equal(hostLabelShown(900, true, false, 'runOff'), true, '到 900 不再收紧');
});

test('四档断点:1100 只留图标 / 900 运行中收紧、模型钮最宽 172 / 800 徽标圆点 / 710 标题与 ▾ 收起', () => {
  assert.equal(TIER_LABEL, 1100);
  assert.equal(RUNNING_TIGHT, 900);
  assert.equal(TIER_BADGE_DOT, 800);
  assert.equal(TIER_TITLE_OFF, 710);
  assert.equal(runningTight(899, true), true);
  assert.equal(runningTight(900, true), false);
  assert.equal(runningTight(500, false), false, '不运行就不收紧');
  assert.equal(titleGroupShown(899, true, true), false, '运行中收紧:徽标也不显示');
  assert.equal(titleGroupShown(900, true, false), true);
  assert.equal(titleGroupShown(709, false, false), false, '小于 710 且没有徽标');
  assert.equal(titleGroupShown(709, false, true), true, '小于 710 带徽标:留徽标');
  assert.equal(titleShown(899, true), false);
  assert.equal(titleShown(709, false), false);
  assert.equal(titleShown(710, false), true);
  assert.equal(badgeDot(799), true);
  assert.equal(badgeDot(800), false);
  assert.equal(modelMaxW(899), MODEL_MAX_NARROW);
  assert.equal(modelMaxW(900), MODEL_MAX_WIDE);
  assert.equal(MODEL_MAX_NARROW, 172);
  assert.equal(MODEL_MAX_WIDE, 220);
});

test('modelRoom:不窄于 48、不宽于本档上限,之间就是余量', () => {
  assert.equal(MODEL_MIN, 48);
  assert.equal(modelRoom(500, 480), 48, '余量 20 → 还是 48(放不下由断点管, 这里不压到 48 以下)');
  assert.equal(modelRoom(700, 400), 172, '窄窗(900 以下)上限 172');
  assert.equal(modelRoom(1000, 820), 180, '宽窗:余量 180 就给 180');
  assert.equal(modelRoom(1000, 760), 220, '宽窗上限 220');
  assert.equal(modelRoom(1000, 880), 120);
});

test('titleMin:Windows .toolbar-title-group min-width 52, 带徽标 74;小于 710 只剩徽标;收紧时 0', () => {
  assert.equal(TITLE_MIN, 24);
  assert.equal(BADGE_MIN, 22);
  assert.equal(TITLE_GROUP_MIN, 52);
  assert.equal(TITLE_GROUP_BADGE_MIN, 74);
  assert.equal(titleMin(1000, false, false), 52);
  assert.equal(titleMin(1000, false, true), 74);
  assert.equal(titleMin(709, false, true), 22);
  assert.equal(titleMin(709, false, false), 0);
  assert.equal(titleMin(600, true, true), 0, '运行中收紧');
  assert.equal(titleMin(899, true, false), 0);
  assert.equal(titleMin(900, true, false), 52);
});

// ---------- Toolbar.ets 里包着纯函数的那几个方法(原文转译, 在假对象上真跑) ----------
const TB_NAMES = ['vw', 'busy', 'connected', 'level', 'hasBadge', 'inspMerged', 'tight', 'showTitleGroup', 'showTitle', 'showHostDot', 'showHostLabel', 'showModelName', 'titleMinW', 'pillMaxW', 'modelOthers', 'modelRoomW'];
const ToolbarT = classOf(tb, TB_NAMES.map((n) => `\n  private ${n}(`), 'Toolbar.ets', {
  runBusy, yieldLevel, inspectorMerged, runningTight, hostLabelShown, titleGroupShown, titleShown, badgeDot, modelRoom, titleMin, BADGE_MIN, TIER_LABEL, TIER_TITLE_OFF,
});
interface St { vw: number; busy?: boolean; auto?: boolean; off?: boolean; demo?: boolean; noProvider?: boolean; newW?: number; statusW?: number }
/** 一个带着给定状态的 Toolbar(只带那几个判断要读的属性) */
const tbOf = (s: St): any => {
  const o = new ToolbarT();
  o.winW = s.vw;   // 窗口宽只有一份:Index 发布到 AppStorage 'winW' 的(工具栏自己量的 selfW 不要了)
  o.runStatus = s.busy === true ? 'running' : '';
  o.approvalMode = s.auto === true ? 'auto' : 'ask';
  o.hostState = s.off === true ? 'off' : 'ready';
  o.demoMode = s.demo === true;
  o.providerCount = s.noProvider === true ? 0 : 1;
  o.newW = s.newW ?? 54; o.statusW = s.statusW ?? 12;
  return o;
};

test('Toolbar 的判断(原文转译):档位、并进 ⋯、收紧、收起与纯函数一致', () => {
  const idle = tbOf({ vw: 900 });
  assert.equal(idle.level(), 'neither');
  assert.equal(idle.inspMerged(), false, '空闲 + 已连接:从不并');
  assert.equal(idle.tight(), false);
  assert.equal(idle.showTitleGroup(), true);
  assert.equal(idle.showTitle(), true);
  assert.equal(idle.showHostDot(), true);
  assert.equal(idle.showHostLabel(), false, '已连接没有状态文字');
  assert.equal(idle.hasBadge(), false);
  assert.equal(idle.showModelName(), true);
  assert.equal(tbOf({ vw: 560 }).inspMerged(), false, '空闲 + 已连接:最窄的 560 也不并');

  const auto = tbOf({ vw: 560, auto: true });
  assert.equal(auto.level(), 'auto');
  assert.equal(auto.inspMerged(), true, 'auto 小于 566:检查器并进 ⋯');
  assert.equal(tbOf({ vw: 566, auto: true }).inspMerged(), false);

  const autoOff = tbOf({ vw: 560, auto: true, off: true });
  assert.equal(autoOff.level(), 'autoOff');
  assert.equal(autoOff.inspMerged(), true);
  assert.equal(autoOff.showHostDot(), true, '未连接:红点永远留着');
  assert.equal(autoOff.showHostLabel(), false, 'autoOff 小于 579:文字收起');
  assert.equal(tbOf({ vw: 579, auto: true, off: true }).showHostLabel(), true);
  assert.equal(tbOf({ vw: 580, off: true }).inspMerged(), true, 'neitherOff 小于 587');
  assert.equal(tbOf({ vw: 587, off: true }).inspMerged(), false);

  const run = tbOf({ vw: 600, busy: true });
  assert.equal(run.level(), 'run');
  assert.equal(run.tight(), true, '运行中窄于 900:收紧');
  assert.equal(run.showTitleGroup(), false);
  assert.equal(run.showTitle(), false);
  assert.equal(run.showHostDot(), false, '已连接时收紧:连接点让给运行状态(胶囊里已有圆点)');
  assert.equal(tbOf({ vw: 600, busy: true, demo: true }).showTitleGroup(), false, '收紧时徽标也让出');
  const runOff = tbOf({ vw: 600, busy: true, off: true });
  assert.equal(runOff.level(), 'runOff');
  assert.equal(runOff.showHostDot(), true);
  assert.equal(runOff.showHostLabel(), false, '600 宽:收紧, 只留红点');
  assert.equal(tbOf({ vw: 950, busy: true, off: true }).showHostLabel(), true, '900 起运行中的未连接档不收文字(TEXT_AT.runOff = 0)');
  assert.equal(tbOf({ vw: 560, busy: true, off: true }).inspMerged(), true, 'runOff 小于 570');
  assert.equal(tbOf({ vw: 900, busy: true }).tight(), false);

  assert.equal(tbOf({ vw: 709 }).showModelName(), false, '小于 710 模型只留图标');
  assert.equal(tbOf({ vw: 709 }).showTitle(), false);
  assert.equal(tbOf({ vw: 710 }).showTitle(), true);
  assert.equal(tbOf({ vw: 710 }).showModelName(), true);
  assert.equal(tbOf({ vw: 600 }).showTitleGroup(), false, '小于 710 没有徽标:什么都不留');
  assert.equal(tbOf({ vw: 600, demo: true }).hasBadge(), true);
  assert.equal(tbOf({ vw: 600, demo: true }).showTitleGroup(), true, '带徽标:留徽标');
  assert.equal(tbOf({ vw: 600, demo: true }).titleMinW(), 22);
  assert.equal(tbOf({ vw: 600, demo: true }).showTitle(), false, '带徽标、小于 710:标题文字与 ▾ 照样收起');
  assert.equal(tbOf({ vw: 1000, noProvider: true }).hasBadge(), true, '已连接且没有 Provider:徽标');
  assert.equal(tbOf({ vw: 1000, noProvider: true, off: true }).hasBadge(), false, '未连接时没有「未配置模型服务」徽标');
  assert.equal(tbOf({ vw: 1000, noProvider: true }).titleMinW(), 74);
  assert.equal(tbOf({ vw: 1000 }).titleMinW(), 52);
  assert.equal(tbOf({ vw: 560 }).vw(), 560);
  // 徽标的上限(突变对照 M17 头一回活了:把它改成不限, 没有一条测试变红 —— 这里补上)
  assert.equal(tbOf({ vw: 560 }).pillMaxW(), 22, '只留圆点时徽标最宽 22');
  assert.equal(tbOf({ vw: 799 }).pillMaxW(), 22);
  assert.equal(tbOf({ vw: 800 }).pillMaxW(), 10000, '放得下文字时不限(文字带省略号地收)');
  assert.equal(tbOf({ vw: 0 }).vw(), 0, '窗口宽只有一份:Index 还没发布时就是 AppStorage 里的初值, 不再拿工具栏自己量的值顶替');
});

test('Toolbar.modelOthers / modelRoomW(原文转译):别的控件算对了, 560 起每一档都放得下', () => {
  // 空闲 + 已连接 + 有模型, 1160 宽(新建钮带字 114):内边距 18 + 间距 8×7 + 尾随多出的 4×4 + 36 + 114 + 标题区下限 52 + 状态行 12 + 36×3
  const wide = tbOf({ vw: 1160, newW: 114, statusW: 12 });
  assert.equal(wide.modelOthers(), 18 + 56 + 16 + 36 + 114 + 52 + 12 + 36 + 36 + 36);
  assert.equal(wide.modelRoomW(), 220, '余量很大:取宽窗上限');
  // 未连接 + 自动批准, 560 宽:检查器并进 ⋯(627 > 560), 文字收起(579), 小于 710 没有徽标所以标题区 0;新建钮只留图标 54;状态行 = 点 12 + 徽标 4+36 = 52
  const off = tbOf({ vw: 560, auto: true, off: true, newW: 54, statusW: 52 });
  assert.equal(off.modelOthers(), 18 + 48 + 12 + 36 + 54 + 0 + 52 + 0 + 36 + 36);
  assert.equal(off.modelRoomW(), 172, '余量 268 > 窄窗上限 172');
  // 运行中 + 自动批准 + 未连接, 560 宽:收紧(尾随多出的 4 都没有、状态文字收起), 标题区 0, 检查器并进 ⋯(610 > 560),
  //   状态行 = 点 12 + 4+66 + 4+22 + 4+36 = 148
  const both = tbOf({ vw: 560, busy: true, auto: true, off: true, newW: 54, statusW: 148 });
  assert.equal(both.modelOthers(), 18 + 48 + 0 + 36 + 54 + 0 + 148 + 0 + 36 + 36);
  assert.equal(both.modelRoomW(), 172, '余量 184 > 窄窗上限 172');
  // 余量比 48 还小:停在 48(这时才真的放不下)
  assert.equal(tbOf({ vw: 400, busy: true, auto: true, off: true, newW: 54, statusW: 148 }).modelRoomW(), 48);

  // 不变量:窗口宽 560 起, 三样状态 × 有无徽标, 每一档里「别的控件」最多占到窗口宽 − 48(模型钮的下限), 加上模型钮的实际宽度不超过窗口宽
  const statusW = (s: St): number => {
    let w = 12;
    const add = (x: number): void => { w += 4 + x; };
    if (tbOf(s).showHostLabel()) add(36);
    if (s.busy === true) { add(66); add(s.vw >= 1100 ? 56 : 22); }
    if (s.auto === true) add(36);
    return w;
  };
  let checked = 0;
  let least = Number.MAX_SAFE_INTEGER;
  for (let vw = 560; vw <= 1400; vw += 1) {
    for (const busy of [false, true]) for (const auto of [false, true]) for (const off of [false, true]) for (const demo of [false, true]) {
      const s: St = { vw, busy, auto, off, demo, newW: vw >= 1100 ? 114 : 54, statusW: 0 };
      s.statusW = statusW(s);
      const t = tbOf(s);
      const others = t.modelOthers();
      const room = t.modelRoomW();
      assert.equal(room, modelRoom(vw, others), `${vw} ${JSON.stringify(s)}`);
      const model = Math.min(t.showModelName() ? 106 : 48, room);
      assert.ok(others + model <= vw, `${vw} 宽放不下:别的控件 ${others} + 模型钮 ${model} > ${vw}(${JSON.stringify(s)})`);
      least = Math.min(least, vw - others);
      checked += 1;
    }
  }
  assert.equal(checked, 841 * 16);
  assert.equal(least, 174, '最紧的一档(运行中 + 自动批准、已连接, 594 宽 —— 检查器钮刚好放回工具栏)还给模型钮留着 174');
});

test('Toolbar.ets 写法:根宽度跟着窗口走;标题区常驻带下限、里面的内容按档收起;模型钮挂在根 Row 下、上限 = 余量;检查器钮并进 ⋯ 时不显示', () => {
  const imp = "import { YieldFullLevel, yieldLevel, inspectorMerged, runningTight, hostLabelShown, titleGroupShown, titleShown, badgeDot, modelRoom, titleMin, BADGE_MIN, TIER_LABEL, TIER_TITLE_OFF } from '../model/ToolbarYield'\n";
  assert.equal(hits(tb, imp), 1, '引入让位的规矩(含 pillMaxW 用的 BADGE_MIN —— 漏了它设备编译才报:Cannot find name)');
  // 任何一行注释都不以 { 结尾:代码被并进上一行注释时, 宿主机的单测照样全绿(2026-12-19 第一版就是这样, 到设备编译才报 56 条错)
  tb.split('\n').forEach((l, i) => { assert.ok(!(/^\s*\/\//.test(l) && /\{\s*$/.test(l)), `Toolbar.ets 第 ${i + 1} 行是注释、却以 { 结尾: ${l.slice(-60)}`); });
  assert.equal(hits(tb, '\n      if (this.providerCount > 0) {\n'), 1, '模型钮的 if 单独成一行');
  assert.equal(hits(tb, "    .width(this.selfW > 0 ? this.selfW : '100%')\n"), 0, '原先把宽度钉在第一次量到的值上');
  assert.equal(hits(tb, "    .width('100%')   // LOC-F3t"), 1);
  assert.equal(hits(tb, '(this.selfW > 0 ? this.selfW : this.winW) >= 1100'), 0);
  assert.equal(hits(tb, 'selfW'), 0, '工具栏自己量的 selfW 整个不要了:根节点的 onAreaChange 在本系统上永远慢一拍(2026-12-19 探针包日志:三栏区收到 …609 595, 它只收到 …627 609), 拖动停下后也不补');
  assert.equal(hits(tb, '    .onAreaChange((_a: Area)'), 0, '工具栏根节点不再挂 onAreaChange');
  assert.equal(hits(tb, '\n    return this.winW\n'), 1, 'vw() 只认 Index 发布的那一份');
  assert.equal(hits(tb, "@StorageProp('winW') winW: number = 1280"), 1, '订阅 AppStorage 的 winW');
  assert.equal(hits(tb, 'this.vw() >= TIER_LABEL'), 6, '新建钮两处、停止钮两处条件与两处内边距');
  assert.equal(hits(tb, '  @State newW: number = 0'), 1);
  assert.equal(hits(tb, '  @State statusW: number = 0'), 1);
  assert.equal(hits(tb, '.onAreaChange((_o: Area, n: Area) => { this.newW = Number(n.width) })'), 1, '新建钮的实测宽度');
  assert.equal(hits(tb, '.onAreaChange((_o: Area, n: Area) => { this.statusW = Number(n.width) })'), 1, '状态行的实测宽度');
  assert.equal(hits(tb, '.constraintSize({ minWidth: 48, maxWidth: this.modelRoomW() })'), 1, '模型钮:下限 48、上限 = 余量');
  assert.equal(hits(tb, '.constraintSize({ maxWidth: 220 })'), 0);
  assert.equal(hits(tb, '.margin({ left: this.tight() ? 0 : 4 })'), 1, '运行中收紧:尾随区组间距 12 → 8');
  assert.equal(hits(tb, '.constraintSize({ minWidth: this.titleMinW() })'), 1, '标题区的下限(标题区本身不设 visibility:它是唯一的弹性项)');
  assert.equal(hits(tb, '.constraintSize({ minWidth: 24 })'), 1, '标题最窄 24');
  assert.equal(hits(tb, '.visibility(this.showTitle() ? Visibility.Visible : Visibility.None)'), 2, '标题文字与 ▾ 一起收起');
  assert.equal(hits(tb, '.visibility(this.showModelName() ? Visibility.Visible : Visibility.None)'), 1);
  assert.equal(hits(tb, '.visibility(this.showHostDot() ? Visibility.Visible : Visibility.None)'), 1);
  assert.equal(hits(tb, 'if (this.showHostLabel()) {'), 1);
  assert.equal(hits(tb, "if (this.hostState !== 'ready') {"), 0, '状态文字不再只看连没连上');
  assert.equal(hits(tb, 'mergedHide?: boolean'), 1, '图标钮的「并进 ⋯ 时隐藏」开关(只是个常量标记, 判断在 @Builder 里面做)');
  assert.equal(hits(tb, '.visibility(o.mergedHide === true && this.inspMerged() ? Visibility.None : Visibility.Visible)'), 1, '判断写在 @Builder 里面:按值传进来的参数不随状态重算(探针包上量到拖窄之后检查器钮还在)');
  assert.equal(hits(tb, "tip: this.tipInspector(), gap: 4, mergedHide: true })"), 1, '检查器钮并进 ⋯ 时不显示');
  assert.equal(hits(tb, 'this.tight() ? 0 : (o.gap === undefined ? 0 : o.gap)'), 1, '组间距 12 → 8 也在 @Builder 里面算');
  assert.equal(hits(tb, 'gap: this.tight()'), 0, '没有把 tight() 算好再传给 @Builder');
  assert.equal(hits(tb, 'hidden: '), 0);
  assert.equal(hits(tb, 'if (this.demoMode && this.showTitleGroup()) {'), 1, '运行中收紧时徽标也不显示');
  assert.equal(hits(tb, '&& !this.demoMode && this.showTitleGroup()) {'), 1);
  assert.equal(hits(tb, 'fontColor(badgeDot(this.vw()) ? Color.Transparent : o.fg)'), 1, '徽标只留圆点时文字透明');
  assert.equal(hits(tb, '.constraintSize({ minWidth: 22, maxWidth: this.pillMaxW() })'), 1, '徽标最窄 22, 只留圆点时就是 22');
  assert.equal(hits(tb, 'badgeDot(this.vw()) ? 0 : 9'), 2, '只留圆点时没有左右内边距');
  // 模型钮在状态行外面:状态行的 onAreaChange 在前, 模型钮的 id 在后, 中间没有再进一层状态行
  const atStatus = tb.indexOf('.onAreaChange((_o: Area, n: Area) => { this.statusW = Number(n.width) })');
  const atModel = tb.indexOf(".id('tip-' + 'model')");
  assert.ok(atStatus > 0 && atModel > atStatus, '状态行的实测宽度不含模型钮');
  const between = tb.slice(atStatus, atModel);
  assert.equal(hits(between, 'if (this.providerCount > 0) {'), 1);
  assert.equal(hits(between, "Circle({ width: 8, height: 8 })"), 0, '模型钮前面到状态行结束之间没有状态行的内容');
  const statusRow = tb.slice(tb.indexOf('Row({ space: 4 }) {\n        Circle({ width: 8, height: 8 })'), atStatus);
  assert.equal(hits(statusRow, 'tip-' + "' + 'model'"), 0, '状态行里没有模型钮');
});

// ---------- Index.ets ----------
test('Index.inspMerged(原文转译):与 Toolbar 用同一份规矩、同一个窗口宽', () => {
  const store: Record<string, unknown> = {};
  const IndexT = classOf(idx, ['\n  private inspMerged(): boolean {'], 'Index.ets', {
    AppStorage: { get: (k: string) => store[k] }, runBusy, yieldLevel, inspectorMerged,
  });
  const at = (vw: number, runStatus: string, approvalMode: string, hostState: string): boolean => {
    store.runStatus = runStatus; store.approvalMode = approvalMode; store.hostState = hostState;
    const o = new IndexT(); o.winW = vw;
    return o.inspMerged();
  };
  assert.equal(at(560, '', 'ask', 'ready'), false);
  assert.equal(at(560, '', 'auto', 'ready'), true, 'auto 小于 566');
  assert.equal(at(600, '', 'auto', 'ready'), false);
  assert.equal(at(580, '', 'ask', 'off'), true, 'neitherOff 小于 587');
  assert.equal(at(560, 'running', 'auto', 'off'), true, 'bothOff 小于 610');
  assert.equal(at(1200, 'running', 'auto', 'off'), false);
  assert.equal(at(560, 'completed', 'auto', 'ready'), true, '「已完成」不算运行中:仍是 auto 档');
  const src = braces(idx, '\n  private inspMerged(): boolean {', 'Index.ets');
  assert.equal(hits(src, 'inspectorMerged(this.winW, level)'), 1, '窗口宽 = Index 的 winW(三栏区的宽, 与工具栏同宽)');
  assert.equal(hits(src, 'yieldLevel(runBusy('), 1);
});

test('Index.ets 写法:⋯ 菜单在检查器并进去时多一项(同文案、同动作、同快捷键), 点了走 toggle-inspector;内容区尺寸变化通知 EntryAbility', () => {
  // OUPD1 起这一行 import 多了几个名字(GITHUB_REPO / installCommand …);只钉「这两个名字在、来自 ToolbarBiz」
  assert.equal(hits(idx, /import \{[^}]*\btoolbarMenuOwnsPick, runBusy\b[^}]*\} from '\.\.\/model\/ToolbarBiz'\n/), 1);
  assert.equal(hits(idx, "import { YieldFullLevel, yieldLevel, inspectorMerged } from '../model/ToolbarYield'\n"), 1);
  const more = braces(idx, '\n  private moreItems(): MenuItem[] {', 'Index.ets');
  const item = "this.mk('toggle-inspector', this.L(this.dockOpen ? 'tb.collapseDock' : 'tb.expandDock')); i.icon = 'panel-right'; i.shortcut = 'Ctrl+Alt+I'";
  assert.equal(hits(more, item), 1, '并进去的那一项');
  assert.equal(hits(more, "if (this.inspMerged()) {\n      const i = this.mk('toggle-inspector'"), 1, '只在并进去时才有');
  assert.ok(more.indexOf('list.push(a, b, c)\n') >= 0 && more.indexOf('list.push(a, b, c)\n') < more.indexOf('if (this.inspMerged()) {'), '新建 / 设置 / 快捷键先推进去');
  assert.ok(more.indexOf("list.push(this.sep('sep-1'))") > more.indexOf('if (this.inspMerged()) {'), '位置同 Windows:新建 / 设置 / 快捷键之后、分隔线之前');
  assert.equal(hits(idx, "list.push(a, b, c, this.sep('sep-1'))"), 0);
  const runReq = braces(idx, '\n  private runMenuReq(v: string): void {', 'Index.ets');
  assert.equal(hits(runReq, "} else if (v === 'toggle-inspector') {"), 1, '点了与工具栏上那个钮同一个动作');
  assert.ok(/\} else if \(v === 'toggle-inspector'\) \{[^\n]*\n      this\.runCommand\(v\)\n/.test(runReq), '下一行就是 runCommand(v)');
  assert.equal(hits(runReq, 'this.runCommand(v)'), 1);
  assert.equal(hits(idx, "else if (id === 'toggle-inspector') { AppStorage.setOrCreate('dockOpen'"), 1, 'runCommand 里原有那一分支');
  assert.equal(hits(idx, 'WinEnv.contentResized()'), 1, '内容区尺寸变化 → EntryAbility');
  const area = braces(idx, '\n      .onAreaChange((_o: Area, n: Area) => {', 'Index.ets');
  assert.equal(hits(area, 'WinEnv.contentResized()'), 1, '写在根节点三栏区的 onAreaChange 里');
  assert.equal(hits(area, "this.winW = v\n          AppStorage.setOrCreate('winW', v)"), 1, '量到的宽度紧跟着发布到 AppStorage(工具栏的 vw() 只认它;与 inspMerged() 用的 this.winW 是同一个值、同一次变化)');
  assert.equal(hits(idx, "AppStorage.setOrCreate('winW', v)"), 1, '只在这一处发布');
  assert.equal(hits(idx, ".onAreaChange(("), 1, 'Index 里只有这一处 onAreaChange');
});

// ---------- WinEnv.ets ----------
test('WinEnv.contentResized(原文转译):挂了回调就调一次,没挂不抛', () => {
  const js = ts.transpileModule(`class WinEnv {\n  static resizeSink: (() => void) | null = null\n${braces(env, '\n  static contentResized(): void {', 'WinEnv.ets').slice(1)}\n}`, TS).outputText;
  const E = (new Function(`${js}\nreturn WinEnv;`)()) as { resizeSink: (() => void) | null; contentResized: () => void };
  assert.doesNotThrow(() => E.contentResized());
  let n = 0;
  E.resizeSink = () => { n += 1; };
  E.contentResized(); E.contentResized();
  assert.equal(n, 2);
  assert.equal(hits(env, '  static resizeSink: (() => void) | null = null\n'), 1);
  assert.equal(hits(env, '  static readonly frameW: number = 10'), 1, '窗口矩形比 resize() 的入参宽出的量(本系统实测:resize(w) 之后 windowRect.width = w + 10)');
  assert.equal(hits(env, '  static readonly titleBarH: number = 37'), 1, '系统标题栏的高, 在 windowRect 之内(2026-12-19 实测内容区根节点:上沿 = 矩形上沿 + 37)');
});

// ---------- EntryAbility.ets ----------
interface Timer { id: number; ms: number; fn: () => void }
const mkTimers = (): { setTimeout: (fn: () => void, ms: number) => number; clearTimeout: (id: number) => void; run: (ms: number) => void; count: (ms: number) => number } => {
  const list: Timer[] = [];
  let n = 0;
  return {
    setTimeout: (fn, ms) => { n += 1; list.push({ id: n, ms, fn }); return n; },
    clearTimeout: (id) => { const i = list.findIndex((x) => x.id === id); if (i >= 0) list.splice(i, 1); },
    run: (ms) => { for (let k = list.length - 1; k >= 0; k--) { if (list[k].ms === ms) { const x = list.splice(k, 1)[0]; x.fn(); } } },
    count: (ms) => list.filter((x) => x.ms === ms).length,
  };
};
const mkWin = (width: number, height: number): { calls: number[][]; resize: (w: number, h: number) => Promise<void>; getWindowProperties: () => { windowRect: { left: number; top: number; width: number; height: number } } } => {
  const calls: number[][] = [];
  const rect = { left: 0, top: 0, width, height };
  return { calls, resize: (w, h) => { calls.push([w, h]); return Promise.resolve(); }, getWindowProperties: () => ({ windowRect: rect }) };
};
const mkAbility = (debugWin: string, timers: ReturnType<typeof mkTimers>) => {
  const saves: number[][] = [];
  const EaT = classOf(ea, ['\n  private rememberRect(win: window.Window): void {'], 'EntryAbility.ets', {
    WinEnv: { debugWin, minW: 560, minH: 600, decorBarH: 53, frameW: 10, titleBarH: 37 },
    AppStore: { get: () => ({ saveWinRect: (...r: number[]) => { saves.push(r); return { catch: () => {} }; } }) },
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, console: { info: (): void => {}, warn: (): void => {} },
  });
  const a = new EaT();
  a.rectTimer = -1; a.floorTries = 0;
  return { a, saves };
};
/** 调一次 rememberRect 并等 resize 的 then 跑完(假定时器不动) */
const settle = async (a: any, win: ReturnType<typeof mkWin>): Promise<void> => {
  a.rememberRect(win);
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
};
const tick = async (): Promise<void> => { await new Promise<void>((resolve) => { setTimeout(resolve, 0); }); };

test('EntryAbility.rememberRect(原文转译):小于 560×600 就拉回(矩形宽就是内容宽、矩形高减 37 是内容高;入参再减回去),之后每 400ms 再看一次、最多三次;不小时清零', async () => {
  const timers = mkTimers();
  const { a, saves } = mkAbility('', timers);
  const win = mkWin(500, 733);
  await settle(a, win);
  // 2026-12-19 实测(取证机上内容区根节点的边界):内容区 = (windowRect.width, windowRect.height − 37);resize(w, h) 得到的矩形 = (w + 10, h + 53)
  // 所以内容区 (560, 696) 的入参是 (550, 680)。原先按「矩形 − (10, 53)」算内容区、又把内容区原样当入参:最小窗口被卡在 570×616
  assert.deepEqual(win.calls, [[550, 680]], '拉到内容区 560 宽(入参 560 − 10);高不动(内容高 733 − 37 = 696 → 入参 696 − 16 = 680)');
  assert.equal(a.floorTries, 1);
  assert.equal(timers.count(400), 1, '拉回之后 400ms 再看一次');
  timers.run(400);   // 400ms 到了 → 再看一次, 还小 → 再拉
  await tick();
  assert.equal(win.calls.length, 2, '还小就再拉');
  timers.run(400);
  await tick();
  timers.run(400);
  await tick();
  assert.equal(win.calls.length, 4, '一共拉了 1 + 3 次');
  assert.equal(timers.count(400), 0, '到三次就不再排');
  timers.run(400);
  await tick();
  assert.equal(win.calls.length, 4);
  assert.equal(saves.length, 0, '保存是去抖的(600ms)');

  const ok = mkWin(570, 733);
  const b = mkAbility('', mkTimers());
  b.a.floorTries = 2;
  await settle(b.a, ok);
  assert.deepEqual(ok.calls, [], '不小于下限(内容区 570×696):不拉');
  assert.equal(b.a.floorTries, 0, '次数清零');
  assert.equal(b.saves.length, 0);

  const edge = mkWin(565, 640);
  const e = mkAbility('', mkTimers());
  await settle(e.a, edge);
  assert.deepEqual(edge.calls, [], '内容区 565×603:宽在 560–569 之间也够(按旧的「矩形 − 10」会被误判成不够而拉回)');

  const tall = mkWin(1160, 630);
  const c = mkAbility('', mkTimers());
  await settle(c.a, tall);
  assert.deepEqual(tall.calls, [[1150, 584]], '只有高不够:只把高拉到内容区 600(入参 600 − 16 = 584);宽原样是内容区的 1160(入参 1160 − 10 = 1150)');

  const dbg = mkWin(500, 733);
  await settle(mkAbility('1060x688', mkTimers()).a, dbg);
  assert.deepEqual(dbg.calls, [], '调试窗宽模式下不拉');
});

test('EntryAbility.ets 写法:内容区尺寸变化去抖 250ms 后交给 rememberRect;销毁时摘掉', () => {
  assert.equal(hits(ea, '  private resizeTimer: number = -1'), 1);
  assert.equal(hits(ea, '  private floorTries: number = 0'), 1);
  assert.equal(hits(ea, 'WinEnv.resizeSink = (): void => {'), 1);
  assert.equal(hits(ea, '            }, 250)\n'), 1, '去抖 250ms');
  // 启动后的宽限:探针包上没有它时, 启动那一下把系统的默认尺寸(1200×875)记了下来, 下次启动就恢复成它而不是默认的 1150×680
  assert.equal(hits(ea, '  private winReadyAt: number = 0'), 1);
  // 恢复记忆的矩形:resize() 要的是内容区的尺寸, 记住的是窗口帧的(宽多 frameW、高多 decorBarH);原样传回去每次恢复都会长 10×53
  // (探针包上的日志:1249×1026 → 1259×1079 → 1269×1132, 一次启动里恢复了两次、中间又被记了一次)
  assert.equal(hits(ea, 'win.resize(r[2] - WinEnv.frameW, r[3] - WinEnv.decorBarH).then(() => {'), 1);
  assert.equal(hits(ea, 'win.resize(r[2], r[3]).then('), 0);
  assert.equal(hits(ea, 'win.resize(w - WinEnv.frameW, targetH)'), 1, '屏内钳制缩高时, 宽也换成内容区的');
  assert.equal(hits(ea, 'win.resize(w, targetH)'), 0);
  assert.equal(hits(ea, 'this.winReadyAt = Date.now() + 2500'), 1, '主窗口一拿到就开始计(1500ms 后那次屏内钳制过去才开始记)');
  const sinkAt0 = ea.indexOf('WinEnv.resizeSink = (): void => {');
  const sink0 = ea.slice(sinkAt0, ea.indexOf('\n          }\n', sinkAt0));
  assert.equal(hits(sink0, 'if (Date.now() < this.winReadyAt) {'), 1, '宽限之内直接返回');
  assert.ok(sink0.indexOf('if (Date.now() < this.winReadyAt) {') < sink0.indexOf('this.resizeTimer = setTimeout'), '宽限的判断在去抖之前');
  const sinkAt = ea.indexOf('WinEnv.resizeSink = (): void => {');
  const sink = ea.slice(sinkAt, ea.indexOf('\n          }\n', sinkAt));
  assert.equal(hits(sink, 'this.rememberRect(win)'), 1);
  const destroy = braces(ea, '\n  onDestroy(): void {', 'EntryAbility.ets');
  assert.equal(hits(destroy, 'WinEnv.resizeSink = null'), 1);
  assert.equal(hits(destroy, 'clearTimeout(this.resizeTimer)'), 1);
  const rr = braces(ea, '\n  private rememberRect(win: window.Window): void {', 'EntryAbility.ets');
  assert.equal(hits(rr, '\n      const wNow = r0.width\n'), 1, '内容区的宽就是 windowRect 的宽(2026-12-19 实测:三栏区量到的宽度 = windowRect.width;原先按「矩形 − 10」算, 最小窗口被卡在 570)');
  assert.equal(hits(rr, 'const w2 = wNow < WinEnv.minW ? WinEnv.minW : wNow'), 1);
  assert.equal(hits(rr, 'const hNow = r0.height - WinEnv.titleBarH'), 1, '窗口矩形高换成内容高(减的是系统标题栏 37, 不是 53)');
  assert.equal(hits(rr, 'win.resize(w2 - WinEnv.frameW, h2 - (WinEnv.decorBarH - WinEnv.titleBarH)).then(() => {'), 1, '入参 = 内容区 − (frameW, decorBarH − titleBarH)');
  assert.equal(hits(rr, 'if (this.floorTries < 4) {'), 1, '最多三次');
  assert.equal(hits(rr, "win.resize(w2, h2).catch((e: object) => console.warn('min-size resize skipped: '"), 0, '不再是拉一次就不管');
});
