#!/usr/bin/env node
/**
 * parity-diff.mjs — 比较两份双端结构对照表(Windows vs 深开鸿),输出差异清单。
 *
 * 用法: node scripts/parity-diff.mjs <windows.json> <ohos.json> [--known evidence/parity/known-diff.txt]
 *
 * 规则(对照表 docs/prompts/parity-matrix-v7.md §3):
 * - Windows 有、深开鸿没有的区域 → 「缺失区域」;深开鸿有、Windows 没有的区域只列出,不算差异。
 * - 两边都有的区域逐项比:用 role 序列做最长公共子序列(LCS)对齐 ——
 *   对上了但名字不同 = 名称不符;Windows 侧没对上 = 缺失;深开鸿侧没对上 = 多余;
 *   同 (role, name) 一边缺一边多的一对 = 顺序不符。
 * - 每条差异一行:`[<界面>-<主题>] <区域> <类别> <role> 「<Windows 名>」→「<深开鸿 名>」`。
 * - --known 文件每行一条正则(对整行差异文本匹配),命中的归到「已登记」单独列出;空行与 # 开头是注释;
 *   正则后面用 `# 理由` 写明为什么登记(行内 # 之后的部分不算正则)。
 * - 最后一行汇总 `DIFF <界面>: 缺失 n / 多余 n / 顺序 n / 名称 n / 已登记 n`;四项之和 > 0 退出码 1,否则 0。
 * <界面>-<主题> 从文件名取(`win-<界面>-<主题>.json` 或 `<界面>-<主题>-windows.json`),都取不到就用 platform。
 */
import fs from 'node:fs';
import path from 'node:path';
import { isMain } from '../apps/ohos/scripts/lib/is-main.mjs';

/** LCS 对齐:返回 { pairs:[[wi,oi]], winLeft:[wi], ohosLeft:[oi] }(按下标)。 */
export function alignByRole(winItems, ohosItems) {
  const n = winItems.length, m = ohosItems.length;
  // dp[i][j] = LCS 长度 of win[i..] / ohos[j..]
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i][j] = winItems[i].role === ohosItems[j].role ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const pairs = []; const usedW = new Set(), usedO = new Set();
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (winItems[i].role === ohosItems[j].role) { pairs.push([i, j]); usedW.add(i); usedO.add(j); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  const winLeft = winItems.map((_, k) => k).filter((k) => !usedW.has(k));
  const ohosLeft = ohosItems.map((_, k) => k).filter((k) => !usedO.has(k));
  return { pairs, winLeft, ohosLeft };
}

/** 单个区域比较 → 差异行数组(未考虑 --known)。 */
export function diffRegion(tag, region, winItems, ohosItems) {
  const out = [];
  const { pairs, winLeft, ohosLeft } = alignByRole(winItems, ohosItems);
  for (const [wi, oi] of pairs) {
    const w = winItems[wi], o = ohosItems[oi];
    if (collapse(w.name) !== collapse(o.name)) out.push({ kind: '名称', role: w.role, win: w.name, ohos: o.name });
  }
  // 同 (role, name) 一边缺一边多 → 顺序不符
  const key = (it) => it.role + '\u0000' + collapse(it.name);
  const ohosPool = new Map(); for (const k of ohosLeft) { const kk = key(ohosItems[k]); if (!ohosPool.has(kk)) ohosPool.set(kk, []); ohosPool.get(kk).push(k); }
  const winUsed = new Set(), ohosUsed = new Set();
  for (const wi of winLeft) {
    const k = ohosPool.get(key(winItems[wi]))?.shift();
    if (k !== undefined) { winUsed.add(wi); ohosUsed.add(k); out.push({ kind: '顺序', role: winItems[wi].role, win: winItems[wi].name, ohos: winItems[wi].name }); }
  }
  for (const wi of winLeft) if (!winUsed.has(wi)) out.push({ kind: '缺失', role: winItems[wi].role, win: winItems[wi].name, ohos: '' });
  for (const oi of ohosLeft) if (!ohosUsed.has(oi)) out.push({ kind: '多余', role: ohosItems[oi].role, win: '', ohos: ohosItems[oi].name });
  return out.map((d) => ({ line: `[${tag}] ${region} ${d.kind} ${d.role} 「${d.win}」→「${d.ohos}」`, ...d }));
}

const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** 解析 --known 文件:返回 [{ re: RegExp, reason: string }]。 */
export function parseKnown(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const hash = line.indexOf(' #');
    const body = (hash >= 0 ? line.slice(0, hash) : line).trim();
    const reason = hash >= 0 ? line.slice(hash + 2).trim() : '';
    try { out.push({ re: new RegExp(body), reason }); } catch { /* 坏正则:忽略,让差异照常报出 */ }
  }
  return out;
}

/** 从文件名取「<界面>-<主题>」: `win-<界面>-<主题>.json`、`<界面>-<主题>-windows.json`、`ohos-<界面>-<主题>[-en].json` 都认;取不到返回 ''。 */
export function surfaceTag(...fileNames) {
  for (const f of fileNames) {
    const base = path.basename(String(f || ''));
    const m = /^(?:win-(.+)|(.+?)-windows|ohos-(.+?)(?:-en)?)\.json$/.exec(base);
    if (m) return m[1] || m[2] || m[3];
  }
  return '';
}

/** 完整比较 → { lines, known, summary, exitCode }。 */
export function parityDiff(winDoc, ohosDoc, knownText = '', tagOverride = '') {
  const tag = tagOverride || surfaceTag(winDoc?.fileName, ohosDoc?.fileName)
    || `${winDoc?.platform ?? 'win'}-vs-${ohosDoc?.platform ?? 'ohos'}`;
  const known = parseKnown(knownText);
  const lines = []; const knownLines = []; const extraRegions = []; const active = [];
  const winRegions = Array.isArray(winDoc?.regions) ? winDoc.regions : [];
  const ohosRegions = Array.isArray(ohosDoc?.regions) ? ohosDoc.regions : [];
  const ohosById = new Map(ohosRegions.map((r) => [r.id, r]));
  const winIds = new Set(winRegions.map((r) => r.id));
  for (const r of ohosRegions) if (!winIds.has(r.id)) extraRegions.push(r.id);
  for (const wr of winRegions) {
    const or = ohosById.get(wr.id);
    if (!or) { lines.push({ line: `[${tag}] ${wr.id} 缺失区域 — 「${wr.items.length} 项」→「(无)」`, kind: '缺失', role: '', win: `${wr.items.length} 项`, ohos: '' }); continue; }
    for (const d of diffRegion(tag, wr.id, wr.items || [], or.items || [])) (lines).push(d);
  }
  for (const d of lines) { const hit = known.find((k) => k.re.test(d.line)); if (hit) knownLines.push({ ...d, reason: hit.reason }); else active.push(d); }
  const count = (k) => active.filter((d) => d.kind === k).length;
  const summary = `DIFF ${tag}: 缺失 ${count('缺失')} / 多余 ${count('多余')} / 顺序 ${count('顺序')} / 名称 ${count('名称')} / 已登记 ${knownLines.length}`;
  const exitCode = active.length > 0 ? 1 : 0;
  return { tag, lines: active, known: knownLines, extraRegions, summary, exitCode };
}

// 命令行入口判定要跨平台: 旧写法 `file:///${argv[1]}` 只在 Windows 路径下成立, POSIX 路径下不触发主流程
// (退出 0 且无输出 = 静默假通过; LOC-5 在深开鸿虚拟机里发现, 与 parity-map.mjs 同一个 bug)。规则与原因都在 apps/ohos/scripts/lib/is-main.mjs。
if (isMain(process.argv[1], import.meta.url)) {
  const [wf, of, ...rest] = process.argv.slice(2);
  if (!wf || !of) { console.error('usage: node scripts/parity-diff.mjs <windows.json> <ohos.json> [--known <file>]'); process.exit(2); }
  const winDoc = JSON.parse(fs.readFileSync(wf, 'utf8')); winDoc.fileName = path.basename(wf);
  const ohosDoc = JSON.parse(fs.readFileSync(of, 'utf8')); ohosDoc.fileName = path.basename(of);
  const ki = rest.indexOf('--known');
  const knownText = ki >= 0 && rest[ki + 1] && fs.existsSync(rest[ki + 1]) ? fs.readFileSync(rest[ki + 1], 'utf8') : '';
  const r = parityDiff(winDoc, ohosDoc, knownText);
  for (const d of r.lines) console.log(d.line);
  if (r.known.length) { console.log('--- 已登记 ---'); for (const d of r.known) console.log(`${d.line}   # ${d.reason}`); }
  if (r.extraRegions.length) console.log(`--- 深开鸿多出的区域(不算差异): ${r.extraRegions.join(', ')} ---`);
  console.log(r.summary);
  process.exit(r.exitCode);
}
