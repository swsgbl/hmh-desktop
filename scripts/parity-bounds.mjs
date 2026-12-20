#!/usr/bin/env node
/**
 * parity-bounds.mjs — 按 (role, name) 对齐两端结构导出的条目,离线比坐标与尺寸(对照表 §0「②顺序与位置 ④尺寸与 token」)。
 *
 * 用法: node scripts/parity-bounds.mjs <界面>-<主题> [容差=4]
 *       node scripts/parity-bounds.mjs --all [容差=4]
 * 环境: EVIDENCE_DIR(默认 evidence/parity)、OHOS_JSON(单界面时覆盖深开鸿文件路径)。
 *
 * 规则:
 * - 文件: <界面>-<主题>-windows.json ↔ ohos-<界面>-<主题>.json;深开鸿导出常带全窗口、Windows 只导目标区域,
 *   因此只遍历 Windows 有的区域;深开鸿多的区域不算差异。
 * - 对齐: 按 (role, name) 出现顺序贪心配对(结构 diff 为 0 时逐项对应);没对上的条目跳过(由 parity-diff 负责)。
 * - 只比 x / y;按钮类(button / tab / menuitem / textbox / switch / option / combobox)再比 w / h ——
 *   Text 节点的宽高不比:ArkUI 的 Text 是撑满的容器,宽高是噪声。
 * - 豁免(EXEMPT,每条正则对整行差异文本匹配):D-1 工具栏右组整体偏移(系统标题栏占位)、深开鸿多 2 个预置会话造成的侧栏会话行 Δy(FIX-33: 组标题与会话行 x/宽/高真比)。
 *   main 的取证状态已对齐(parity-dump --open 点侧栏会话, 与 Windows seedStream 后 capture 同状态), toolbar 标题组 / stream 真比。
 * - 输出: 每条超差项一行 + 每界面一行汇总;--all 时把全文写进 evidence/parity/parity-bounds-report.txt。
 * - 转出(DEFERRED): FIX-31 起为空 —— 设置 6 页 + 向导 6 步已按 Windows 对齐(FIX-26 分段组 / FIX-31 页签起点·行距·开关右缘·
 *   对话框外框·向导底部钮与说明文本), 整页转出摘掉; 确属平台差异的改为 EXEMPT 逐条登记(字宽 / 文案行数 / 不可达基准帧)。
 * - 退出码: 有未豁免的超差项 = 1,否则 0。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 要比 w/h 的角色 */
export const SIZE_ROLES = new Set(['button', 'tab', 'menuitem', 'textbox', 'switch', 'option', 'combobox']);

/**
 * 豁免清单:正则 + 理由。整行差异文本(不含前导空格)命中即豁免。
 * D-1(工具栏右组整体偏移)按几何条件豁免:toolbar 区域里 x ≥ TOOLBAR_RIGHT_X 且 |Δx| > TOOLBAR_SHIFT 的按钮,
 * 原因是系统标题栏占位把右组整体推右(更多 +140 / 设置 +152 / 收起上下文 +164 / 模型 +176)。
 */
export const TOOLBAR_RIGHT_X = 700;
export const TOOLBAR_SHIFT = 40;
export const EXEMPT = [
  // O3-17: stream 只在两端打开的会话不同(条目名序列不一致, 如 demo 空态 3 项对 Windows 9 项)时豁免;
  //   同一会话(名序列一致)时必须真比 —— 由 parityBounds 按名字序列判定后传 item.streamMismatch
  { re: /^region=stream /, reason: '两端打开的会话不同(数据差异)', when: (item) => item?.streamMismatch === true },
  // FIX-33: 侧栏会话列表已顶对齐(组标题 [6,130,252,24] = Windows [6,130,252,24])。旧的两条整行豁免(「N 个会话」组头 +
  //   「新会话 / 演示 / demo」行)把「列表居中、组头低 221px」的真缺陷盖住了, 摘掉:
  //   - 组标题「N 个会话」: 两端同位, 真比, 不豁免;
  //   - 会话行: 深开鸿演示态仍比 Windows 种子多 2 个预置会话(待用户定夺), 同名行按最近活跃被推到不同 y → **只豁免 Δy**;
  //     x / 宽 / 高必须真比(FIX-29/FIX-33 后行按钮 [16,·,190,28] = Windows)。搜索框 / 过滤钮 / 工作区行 demo-workspace 照常真比。
  { re: /^region=sidebar \[button\] (新会话|演示|demo|New session|Demo)\s(?![^\n]*\d+ 个会话)(?![^\n]*\d+ sessions?)/, reason: '深开鸿多 2 个预置会话, 同一会话行被推到不同位置(数据差异; x/宽/高已真比, 仅 Δy 豁免)', when: sessionRowShiftOnly },
  { re: /^region=inspector-overview .*\] (已连接|未连接|运行中|空闲|已完成|失败|demo|web-|hmai)/, reason: '运行时 / 会话数值不同(数据差异)' },
  // FIX-31(设置 6 页, 摘掉整页转出后逐条登记; 页签起点 / 行距 / 开关右缘 / 对话框外框已对齐, 0 超差):
  //   内核页「演示(假数据)」是 Windows .badge 右浮的 inline 文本(右对齐贴内容), ArkUI Text 是撑满容器居中 —— 两端右缘一致(854), Δx 只是文字宽差
  { re: /^region=settings-kernel \[text\] 演示\(假数据\) /, reason: '内核页演示徽章: Windows inline 右浮贴内容 vs ArkUI Text 容器居中(右缘两端一致 854, 字宽差)' },
  //   Provider 页已存密钥掩码「密钥 ····1234」: 等宽字体字宽差(Windows Inter 与深开鸿随包 JetBrains Mono 度量不同, 右缘一致)
  { re: /^region=settings-providers \[text\] 密钥 ····\d+ /, reason: '密钥掩码等宽字宽差(字体度量平台差, 右缘一致)' },
  //   关于页字体许可折叠行「Lucide(ISC License)」: 上方 Inter 许可正文在深开鸿多一行(行高 1.6 对 1.5) → 下方行整体 Δy-5
  { re: /^region=settings-about \[button\] (Lucide|JetBrains Mono|Inter)\(/, reason: '关于页许可折叠行: 上方许可正文行高平台差(1.5 对 1.6)致下方行 Δy-5' },
  // FIX-31(向导 6 步): 卡片在遮罩里垂直居中(margin auto), 内容高度随两端文案行数 / 基准帧形态不同 → 整卡平移;
  //   卡内相对布局已对齐(底部钮相对卡底恒 28, Δx ≤ 1, Δw ≤ 1, Δh 0)。x 与尺寸在容差内的条目 = 纯平移, 豁免; 其余真比。
  { re: /^region=wizard /, reason: '向导卡垂直居中: 内容高度差(文案行数 / 不可达基准帧)致整卡平移; 卡内布局与尺寸已对齐', when: wizardShiftOnly },
];

/** FIX-31: 向导条目是否「纯垂直平移」—— x 与宽高都在容差内, 只有 Δy 超差(卡居中致整卡平移)。 */
export function wizardShiftOnly(item) {
  const d = item?.d;
  if (!d || !item?.w) return false;
  const size = SIZE_ROLES.has(item.w.role);
  return Math.abs(d.dx) <= 4 && (!size || (Math.abs(d.dw) <= 4 && Math.abs(d.dh) <= 4));
}

/** FIX-33: 侧栏会话行是否「纯垂直平移」—— x / 宽 / 高都在容差内, 只有 Δy 超差(预置会话数不同致同名行落到不同 y)。 */
export function sessionRowShiftOnly(item) {
  return wizardShiftOnly(item);
}

/** text 角色: y 一致且 |Δx| ≥ TEXT_X_FAR = 两端对齐方式不同(Windows inline 居中 vs ArkUI 通栏 Text 居中), 视觉一致 → 豁免;
 *  |Δx| 小于它的是真实留白差, 不豁免。 */
export const TEXT_X_FAR = 20;
export const TEXT_Y_TOL = 4;
/** 命令面板 / 快捷键面板: Windows .cmdk-results overflow-y:auto 的经典滚动条在测量时占 ~5px(选项 541 对面板 560-12=548 的差),
 *  ArkUI scrollBar(Auto) 不占位 → 选项 / 组的 Δw +5 是滚动条占位, 不是尺寸差(面板宽两端同为 560)。 */
export const SCROLLBAR_W = 6;
export const SCROLLBAR_REGIONS = /^(palette|shortcuts)$/;

/** 已转出的界面(<界面>-<主题>): FIX-31 起为空(设置 6 页 + 向导 6 步已摘掉; 见 EXEMPT 与 exemptReason 的逐条登记)。 */
export const DEFERRED = [];

/** 界面是否在转出清单 → 命中的条目, 否则 null。 */
export function deferredOf(surface) {
  return DEFERRED.find((d) => d.re.test(surface)) ?? null;
}

const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const key = (it) => `${it.role}\u0000${collapse(it.name)}`;

/** 按 (role, name) 出现顺序贪心配对 → [{ w, o, wi, oi }](按下标)。 */
export function alignItems(winItems, ohosItems) {
  const used = new Set();
  const pairs = [];
  for (let wi = 0; wi < winItems.length; wi++) {
    const k = key(winItems[wi]);
    const oi = ohosItems.findIndex((it, i) => !used.has(i) && key(it) === k);
    if (oi < 0) continue;
    used.add(oi);
    pairs.push({ w: winItems[wi], o: ohosItems[oi], wi, oi });
  }
  return pairs;
}

/** 单项比较 → null(在容差内)或 { dx, dy, dw, dh, fields }。 */
export function compareBounds(wb, ob, role, tol) {
  const dx = ob[0] - wb[0];
  const dy = ob[1] - wb[1];
  const size = SIZE_ROLES.has(role);
  const dw = size ? ob[2] - wb[2] : 0;
  const dh = size ? ob[3] - wb[3] : 0;
  if (Math.abs(dx) <= tol && Math.abs(dy) <= tol && Math.abs(dw) <= tol && Math.abs(dh) <= tol) return null;
  return { dx, dy, dw, dh, fields: size ? 'xywh' : 'xy' };
}

/** 一行差异文本(豁免正则匹配的就是这一行,不含前导空格)。 */
export function formatDiff(region, item, d) {
  const name = collapse(item.w.name).slice(0, 20);
  let s = `region=${region} [${item.w.role}] ${name}  win ${JSON.stringify(item.w.bounds)} ohos ${JSON.stringify(item.o.bounds)}`;
  s += ` Δx${d.dx} Δy${d.dy}`;
  if (d.fields === 'xywh') s += ` Δw${d.dw} Δh${d.dh}`;
  return s;
}

/** 豁免判定(先几何条件 D-1,再正则清单)→ 理由字符串或 ''。item = { w:{ role, bounds }, o:{ bounds } }。 */
export function exemptReason(line, item) {
  const dxa = item ? item.o.bounds[0] - item.w.bounds[0] : 0;
  if (item && /^region=toolbar /.test(line) && item.w.role === 'button'
    && item.w.bounds[0] >= TOOLBAR_RIGHT_X && Math.abs(dxa) > TOOLBAR_SHIFT) {
    return `D-1 工具栏右组整体偏移(系统标题栏占位, Δx${dxa})`;
  }
  // O3-17: 挂在工具栏右组按钮下的菜单(更多 / 模型 / 输入区)随按钮一起右移 → 同为 D-1; 纵向 / 宽高仍须在容差内
  if (item && item.d && /^region=menu-/.test(line) && Math.abs(dxa) > TOOLBAR_SHIFT
    && Math.abs(item.d.dy) <= 4 && Math.abs(item.d.dw) <= 4 && Math.abs(item.d.dh) <= 4) {
    return `D-1 菜单随工具栏右组按钮整体偏移(系统标题栏占位, Δx${dxa})`;
  }
  // O3-17: 会话行菜单位置 = 触点(Windows onContextMenu e.clientX/Y)。KaihongOS uinput 右键不触发 ArkUI onMouse(平台约束),
  //   自动化只能长按取证, 触点与 Windows 导出的右键点不同 → x/y 不比, 宽高仍须在容差内(项间距 22/22/33/22 已核)
  if (item && /^region=menu-session /.test(line) && item.d && Math.abs(item.d.dw) <= 4 && Math.abs(item.d.dh) <= 4) {
    return '会话菜单位置由触点决定(右键自动化不可用, 长按取证; 尺寸/项距已比)';
  }
  for (const e of EXEMPT) if (e.re.test(line) && (!e.when || e.when(item))) return e.reason;
  // O3-17 等监督者定: ArkUI TextArea 内部比浏览器 textarea 多 3px 内缩(实测 x 327 对 324, w 410 对 416; 两端 + / 发送钮坐标一致)
  if (item && item.w.role === 'textbox' && /任务输入|Task input/.test(collapse(item.w.name)) && Math.abs(item.o.bounds[0] - item.w.bounds[0]) <= 4
    && Math.abs(item.o.bounds[1] - item.w.bounds[1]) <= 4 && Math.abs(item.o.bounds[2] - item.w.bounds[2]) <= 8) {
    return 'ArkUI TextArea 内部 3px 内缩(系统控件固有, 等监督者定)';
  }
  // O3-17 等监督者定: 检查器总览 Text 带 padding 时 dump 报外框(像素实测文字起点一致, 会话 3 断点)
  if (item && /^region=inspector-overview \[text\] /.test(line) && Math.abs(item.o.bounds[1] - item.w.bounds[1]) <= 4
    && Math.abs(item.o.bounds[0] - item.w.bounds[0]) <= 8) {
    return 'ArkUI Text dump 外框含内边距(像素实测文字起点一致, Δx-5)';
  }
  if (item && item.d && SCROLLBAR_REGIONS.test(item.region || '') && item.w.role === 'text' && Math.abs(item.d.dy) <= 4
    && Math.abs(item.d.dx) > 0 && Math.abs(item.d.dx) <= 12) {
    return `ArkUI Text 的 dump 外框含内边距(≤12), 像素实测文字起点一致(Δx${item.d.dx} Δy${item.d.dy}) —— 口径差`;
  }
  if (item && item.d && SCROLLBAR_REGIONS.test(item.region || '') && item.w.role === 'group' && Math.abs(item.d.dy) > 0) {
    return 'ArkUI 组容器无 role 节点, group 条目即标题 Text(Windows role=group 含整组) —— 口径差, 组内选项已逐条比';
  }
  if (item && item.d && SCROLLBAR_REGIONS.test(item.region || '') && item.w.role === 'option' && item.d.dh < 0 && item.d.dh >= -10
    && Math.abs(item.d.dx) <= 4 && Math.abs(item.d.dy) <= 4 && Math.abs(item.d.dw) <= SCROLLBAR_W) {
    return `结果区底缘被面板 max-height 60vh 裁切(两端同样裁, dump 报裁后高 Δh${item.d.dh}) —— 口径差`;
  }
  if (item && item.d && SCROLLBAR_REGIONS.test(item.region || '') && item.w.role !== 'text'
    && Math.abs(item.d.dx) <= 4 && Math.abs(item.d.dy) <= 4 && Math.abs(item.d.dh) <= 4 && Math.abs(item.d.dw) > 0 && Math.abs(item.d.dw) <= SCROLLBAR_W) {
    return `Windows 结果区滚动条占位(Δw${item.d.dw}), 面板宽同为 560`;
  }
  if (item && item.w.role === 'text' && Math.abs(item.o.bounds[1] - item.w.bounds[1]) <= TEXT_Y_TOL
    && Math.abs(item.o.bounds[0] - item.w.bounds[0]) >= TEXT_X_FAR) {
    return 'text 角色仅 y 对齐即可(x 差 ≥ 20 = 两端对齐方式不同, 视觉一致)';
  }
  // O3-17 等监督者定: 会话流用户气泡 = Text 外框含 pad 8×8 且右对齐(Windows 量字形框; 字形右缘 = ohos 盒右缘 - 14, 两端一致)
  if (item && /^region=stream \[text\] /.test(line) && item.d && item.o.bounds[2] > item.w.bounds[2]
    && Math.abs(((item.o.bounds[0] + item.o.bounds[2]) - 14) - (item.w.bounds[0] + item.w.bounds[2])) <= 4
    && item.d.dy < 0 && item.d.dy >= -12 && item.d.dx < 0 && item.d.dx >= -20) {
    return '用户气泡 Text 外框含 pad 8×8(Windows 导出量字形框; 字形右缘一致) —— 口径差';
  }
  // O3-17 等监督者定: 工具卡贴合内容, 宽随 mono 字体度量(KaihongOS 无 JetBrains/Cascadia Mono, 12 字符窄 14px); 位置一致
  if (item && /^region=stream \[button\] \S+ (?:\d+ms|\d+(\.\d+)?s|完成|失败|执行中)/.test(line) && item.d
    && item.d.dx === 0 && item.d.dy === 0 && item.d.dh === 0 && item.d.dw < 0 && item.d.dw >= -20) {
    return `工具卡宽随 mono 字体度量(KaihongOS 无 JetBrains/Cascadia Mono; 位置一致 Δw${item.d.dw}) —— 平台字体约束, 等监督者定`;
  }
  return '';
}

/** 完整比较 → { tag, diffs:[{ line, region, reason }], same, total, ok }。 */
export function parityBounds(winDoc, ohosDoc, tol = 4, tagOverride = '') {
  const tag = tagOverride || winDoc?.fileName?.replace(/-windows\.json$/, '').replace(/^win-/, '') || 'surface';
  const diffs = [];
  let same = 0;
  let total = 0;
  const ohosById = new Map((ohosDoc?.regions ?? []).map((r) => [r.id, r]));
  /** O3-17: 区域两端条目名序列是否不同(stream 空态 3 项对 Windows 9 项 = 数据差异; 同一会话则必须真比)。 */
  const namesOf = (items) => (items || []).map((i) => collapse(i?.name || '')).join('\u0001');
  const regionMismatch = new Map();
  for (const wr of winDoc?.regions ?? []) {
    const or = ohosById.get(wr.id);
    regionMismatch.set(wr.id, !or || namesOf(wr.items) !== namesOf(or.items));
  }
  for (const wr of winDoc?.regions ?? []) {
    const or = ohosById.get(wr.id);
    if (!or) { diffs.push({ line: `region=${wr.id} 深开鸿缺此区域`, region: wr.id, reason: '' }); continue; }
    for (const p of alignItems(wr.items || [], or.items || [])) {
      total++;
      const d = compareBounds(p.w.bounds, p.o.bounds, p.w.role, tol);
      if (!d) { same++; continue; }
      const line = formatDiff(wr.id, p, d);
      const item = { w: p.w, o: p.o, region: wr.id, d, streamMismatch: regionMismatch.get(wr.id) };
      diffs.push({ line, region: wr.id, reason: exemptReason(line, item) });
    }
  }
  return { tag, diffs, same, total, ok: diffs.every((d) => d.reason) };
}

/** 汇总行。 */
export function summaryLine(r) {
  const ex = r.diffs.filter((d) => d.reason).length;
  const bad = r.diffs.length - ex;
  const d = deferredOf(r.tag);
  const verdict = r.ok ? 'PASS' : d ? `FAIL(已转 ${d.to})` : 'FAIL';
  return `BOUNDS ${r.tag}: ${r.same}/${r.total} 在 ±容差内, 超差 ${bad}${ex ? ` (豁免 ${ex})` : ''} → ${verdict}`;
}

export function listSurfaces(dir) {
  return fs.readdirSync(dir)
    .filter((f) => f.startsWith('ohos-') && f.endsWith('.json'))
    .map((f) => f.slice(5, -5))
    .filter((s) => fs.existsSync(path.join(dir, `${s}-windows.json`)))
    .sort();
}

function runSurface(dir, surface, tol) {
  const wp = path.join(dir, `${surface}-windows.json`);
  const op = process.env.OHOS_JSON ?? path.join(dir, `ohos-${surface}.json`);
  if (!fs.existsSync(wp)) return { tag: surface, diffs: [{ line: 'no windows file', region: '', reason: '' }], same: 0, total: 0, ok: false };
  if (!fs.existsSync(op)) return { tag: surface, diffs: [{ line: 'no ohos file', region: '', reason: '' }], same: 0, total: 0, ok: false };
  const winDoc = JSON.parse(fs.readFileSync(wp, 'utf8'));
  winDoc.fileName = path.basename(wp);
  const ohosDoc = JSON.parse(fs.readFileSync(op, 'utf8'));
  return parityBounds(winDoc, ohosDoc, tol, surface);
}

function printResult(r, max = 60) {
  console.log(summaryLine(r));
  for (const d of r.diffs.slice(0, max)) console.log(`  ${d.line}${d.reason ? `   # 豁免: ${d.reason}` : ''}`);
  if (r.diffs.length > max) console.log(`  … 还有 ${r.diffs.length - max} 条`);
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const args = process.argv.slice(2).filter((a) => !/^\d+$/.test(a));
  const tol = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 4);
  const dir = process.env.EVIDENCE_DIR ?? 'evidence/parity';
  if (args[0] === '--all') {
    const lines = [];
    let fails = 0;
    for (const s of listSurfaces(dir)) {
      const r = runSurface(dir, s, tol);
      if (!r.ok && !deferredOf(s)) fails++;
      lines.push(summaryLine(r));
      for (const d of r.diffs) lines.push(`  ${d.line}${d.reason ? `   # 豁免: ${d.reason}` : ''}`);
      lines.push('');
    }
    const deferred = listSurfaces(dir).filter((s) => deferredOf(s)).length;
    lines.push(`# parity-bounds --all 容差 ${tol}px · ${new Date().toISOString()} · ${fails} 个界面 FAIL${deferred ? `(${deferred} 个界面已转 FIX-26, 不计入)` : ''}`);
    const text = lines.join('\n');
    fs.writeFileSync(path.join(dir, 'parity-bounds-report.txt'), text);
    console.log(text);
    process.exit(fails ? 1 : 0);
  }
  if (!args[0]) { console.error('usage: node scripts/parity-bounds.mjs <界面>-<主题> [容差=4] | --all [容差=4]'); process.exit(2); }
  const r = runSurface(dir, args[0], tol);
  printResult(r);
  process.exit(r.ok || deferredOf(r.tag) ? 0 : 1);
}
