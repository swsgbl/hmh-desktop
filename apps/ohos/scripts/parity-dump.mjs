#!/usr/bin/env node
/**
 * parity-dump.mjs — 对深开鸿设备**当前画面**做结构导出(uitest dumpLayout → parity-map → evidence/parity/)。
 *
 * 用法: node apps/ohos/scripts/parity-dump.mjs <界面> <light|dark> [--en] [--size <宽x高>] [--shot]
 *   输出 evidence/parity/ohos-<界面>-<主题>[-en].json,并打印 ≤ 40 行摘要(每个区域几项 + 前几项的名字)。
 *   --size <宽x高>  期望的 viewport(p-root 尺寸),默认 1160x696;不符时退出码 2 并提示用 hmhWin 重开。
 *   --shot          导出后自己截图(snapshot_display → file recv),按 p-root 裁成内容区,
 *                   存 evidence/parity/<界面>-<主题>-ohos.jpeg(1160x696 的成品图);原始整屏只留 .hm-tmp/。
 *   --solid         拍之前把「减少透明度」打开(浮层走不透明档),拍完恢复设备原值。
 *                   切换走 app 自己的链路: aa start --ps hmhSolid 1|0 → AppStore.saveReduceTransparency
 *                   → Th.setReduceTransparency(与设置页开关同一条路,不另写材质判断)。原值从 prefs 的
 *                   reduceTransparency 键读出(键不存在 = false),只读这一个键。
 *   --panel <name>  拍之前弹出浮层 palette|shortcuts|toast(aa start --ps hmhPanel, O3-17 取证通道),
 *                   等 ≥ 800ms 再导出/截图;与 --solid 同用时顺序 = 先切档、再弹面板。
 *   界面怎么打开由调用方负责(本脚本不导航、不点);原始 dump 落 .hm-tmp/parity-<界面>-<主题>.json。
 *   目标设备: 环境变量 HMH_HDC_TARGET(默认 192.168.161.137:10178,与 v7-baseline.mjs 同机)。
 *   导出(单测用): parseSize / checkViewport。
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parityMap } from './parity-map.mjs';
import { decodeJpeg, encodeJpeg, cropRgb } from './jpeg-lite.mjs';
import { isMain } from './lib/is-main.mjs';

const SELF = fileURLToPath(import.meta.url);

/** `1160x696` → { w, h }; 其它格式 → null。 */
export function parseSize(s) {
  const m = /^(\d+)x(\d+)$/.exec(String(s || ''));
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

/** viewport 校验: 返回 null = 通过; 否则返回给人看的提示(含重开窗口的命令)。 */
export function checkViewport(actual, expect, target = '192.168.161.137:10178') {
  if (actual.w === expect.w && actual.h === expect.h) return null;
  return [
    `parity-dump: viewport ${actual.w}x${actual.h} ≠ ${expect.w}x${expect.h}(p-root 尺寸, 窗口记忆变了)。`,
    `  重开窗口: hdc -t ${target} shell aa start -a EntryAbility -b com.hmh.ohos --ps hmhUrl <url> --ps hmhToken <token> --ps hmhWin ${expect.w}x${expect.h}`,
    '  或显式接受其它尺寸: --size <宽x高>',
  ].join('\n');
}

const BOUNDS_RE = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/;
const WH_RE = /\[(-?\d+),(-?\d+),(-?\d+),(-?\d+)\]/;
/** `"[x1,y1][x2,y2]"`(ArkUI dumpLayout 的 bounds)或 `"[x,y,w,h]"` → [x, y, w, h];其它格式 → null。 */
export function parseBounds(s) {
  const t = String(s || '');
  const m = BOUNDS_RE.exec(t);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]) - Number(m[1]), Number(m[4]) - Number(m[2])];
  const q = WH_RE.exec(t);
  return q ? [Number(q[1]), Number(q[2]), Number(q[3]), Number(q[4])] : null;
}

/** 侧栏 = p-root 左侧 SIDEBAR_W 内、搜索行以下(y ≥ 根顶 + SIDEBAR_TOP)的区域。 */
export const SIDEBAR_W = 270;
export const SIDEBAR_TOP = 120;

/**
 * 在原始 dumpLayout 里找侧栏的会话行(标题 Text 含 nameFragment 的那个),返回 { title, bounds } 或 null。
 * 只认 Text 节点:ArkUI 的会话行是自定义组件,没有可点的 role 节点;标题在行内左上,点标题中心即命中整行
 * (SessionRowItem 整行可点)。工作区行 / 组头的 Text 不带日期后缀,调用方用名字片段区分即可。
 */
export function findSidebarSession(raw, nameFragment) {
  let root = null;
  const hits = [];
  (function walk(x) {
    const a = x.attributes || {};
    if (a.id === 'p-root' && !root) root = parseBounds(a.bounds);
    for (const c of x.children || []) walk(c);
    const b = parseBounds(a.bounds);
    if (!a.text || !root || !b) return;
    if (b[0] < root[0] || b[0] + b[2] > root[0] + SIDEBAR_W) return;
    if (b[1] < root[1] + SIDEBAR_TOP) return;
    if (!String(a.text).includes(nameFragment)) return;
    hits.push({ title: String(a.text), bounds: b });
  })(raw);
  if (hits.length === 0) return null;
  // 多行命中(片段太短)时取最靠上的一行 = 最近活跃
  hits.sort((p, q) => p.bounds[1] - q.bounds[1]);
  return hits[0];
}

/** 会话流是否已是「打开的会话」态:stream 区域有条目且不含空态标题「开始新会话 / Start new session」。 */
export function isOpenState(doc) {
  const names = (doc.regions ?? []).filter((r) => r.id === 'stream').flatMap((r) => (r.items ?? []).map((it) => String(it.name || '')));
  return names.length > 0 && !names.some((n) => /开始新会话|Start new session/.test(n));
}

async function main() {
  const TARGET = process.env.HMH_HDC_TARGET || '192.168.161.137:10178';
  const argv = process.argv.slice(2);
  const sizeFlag = argv.indexOf('--size');
  const EXPECT = sizeFlag >= 0 ? parseSize(argv[sizeFlag + 1]) : { w: 1160, h: 696 };
  if (!EXPECT) { console.error('parity-dump: --size expects <宽x高>, e.g. --size 1170x712'); process.exit(2); }
  const DO_SHOT = argv.includes('--shot');
const solidWaitFlag = argv.indexOf('--solid-wait');
const SOLID_WAIT = solidWaitFlag >= 0 ? Number(argv[solidWaitFlag + 1]) : 2500;
const PANEL_WAIT = 1000;   // 面板弹出后等 ≥ 800ms 再拍(FIX-25 任务书)

/** 预期的早退: 在 --solid 的 try 里抛出, 让 finally 先恢复设备原值, 再按 code 退出 */
class ParityExit extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
  const openFlag = argv.indexOf('--open');
  const OPEN = openFlag >= 0 ? String(argv[openFlag + 1] || '') : '';
  if (openFlag >= 0 && !OPEN) { console.error('parity-dump: --open expects <名字片段>, e.g. --open "新会话 2026-12-04"'); process.exit(2); }
  const openWaitFlag = argv.indexOf('--open-wait');
  const OPEN_WAIT = openWaitFlag >= 0 ? Number(argv[openWaitFlag + 1]) : 900;
  const SOLID = argv.includes('--solid');
const panelFlag = argv.indexOf('--panel');
const PANEL = panelFlag >= 0 ? String(argv[panelFlag + 1] || '') : '';
if (panelFlag >= 0 && !['palette', 'shortcuts', 'toast'].includes(PANEL)) { console.error('parity-dump: --panel expects palette|shortcuts|toast'); process.exit(2); }
const consumed = new Set(['--size', '--shot', '--open', '--open-wait', '--solid', '--solid-wait', '--panel']);
  if (sizeFlag >= 0) consumed.add(sizeFlag + 1);
  if (openFlag >= 0) consumed.add(openFlag + 1);
  if (openWaitFlag >= 0) consumed.add(openWaitFlag + 1);
  if (solidWaitFlag >= 0) consumed.add(solidWaitFlag + 1);
  if (panelFlag >= 0) consumed.add(panelFlag + 1);
  const rest = argv.filter((a, i) => !consumed.has(a) && !consumed.has(i));
  const [surface, themeArg, ...rest2] = rest;
  if (!surface || !themeArg) { console.error('usage: node apps/ohos/scripts/parity-dump.mjs <surface> <light|dark> [--en] [--size <WxH>] [--shot] [--solid]'); process.exit(2); }
  const theme = themeArg === 'dark' ? 'dark' : 'light';
  const locale = rest2.includes('--en') ? 'en' : 'zh';
  const ROOT = path.resolve(path.dirname(SELF), '..', '..', '..');
  const REMOTE = '/data/local/tmp/parity.json';
  const REMOTE_SHOT = '/data/local/tmp/parity-shot.jpeg';
  const tag = `${surface}-${theme}${locale === 'en' ? '-en' : ''}`;
  const RAW = path.join(ROOT, '.hm-tmp', `parity-${tag}.json`);
  const OUT = path.join(ROOT, 'evidence', 'parity', `ohos-${tag}.json`);
  const SHOT_RAW = path.join(ROOT, '.hm-tmp', `parity-${tag}-screen.jpeg`);
  const SHOT_OUT = path.join(ROOT, 'evidence', 'parity', `${tag}-ohos.jpeg`);

  const hdc = (args) => execSync(`hdc -t ${TARGET} ${args}`, { encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  // file recv 在 node 子进程里可能静默不落地 → 落地后校验文件存在(2026-12-04 实测)。
  const hdcRecv = (remote, local) => {
    hdc(`file recv ${remote} "${local}"`);
    if (!fs.existsSync(local) || fs.statSync(local).size < 200) throw new Error(`parity-dump: file recv ${remote} did not land (${local})`);
  };
  const dumpTo = (remote, local) => {
    hdc(`shell uitest dumpLayout -p ${remote}`);
    hdcRecv(remote, local);
    const text = fs.readFileSync(local, 'utf8');
    if (text.length < 200) throw new Error(`parity-dump: dump too small (${text.length} bytes) — device not connected / app not in foreground?`);
    return JSON.parse(text);
  };
  fs.mkdirSync(path.join(ROOT, '.hm-tmp'), { recursive: true });

  // --solid: 拍之前把「减少透明度」打开, 拍完恢复原值(FIX-25)。只读 prefs 里的 reduceTransparency 一个键。
  const PREFS = '/data/app/el2/100/base/com.hmh.desktop.ohos/haps/entry/preferences/hmh_store';
  const BUNDLE = 'com.hmh.desktop.ohos';
  const readSolid = () => {
    // 不用 2>/dev/null: execSync 走 cmd.exe, `2>` 会被当成重定向(2026-12-05 实测)
    let xml = '';
    try { xml = hdc(`shell cat ${PREFS}`); } catch { xml = ''; }
    const m = /<bool key="reduceTransparency" value="(true|false)"\/>/.exec(xml);
    return m ? m[1] === 'true' : false;   // 键不存在 = 默认 false(玻璃档)
  };
  const unlock = () => hdc('shell uinput -T -c 640 646');
  const relaunch = (solid, extra = '') => {
    unlock();
    // 不带 hmhWin: 热启带 1160x696 会让 p-root 变 1170x712(窗口记忆已由冷启配方定好, 热启保留)
    hdc(`shell aa start -a EntryAbility -b ${BUNDLE} --ps hmhSolid ${solid ? '1' : '0'}${extra}`);
  };
  let solidBefore = null;
  let pendingExit = null;
  if (SOLID) {
    solidBefore = readSolid();
    console.log(`solid: device reduceTransparency was ${solidBefore} → applying solid tier via hmhSolid 1`);
    relaunch(true, PANEL ? ` --ps hmhPanel ${PANEL}` : '');
    await new Promise((r) => setTimeout(r, SOLID_WAIT + (PANEL ? PANEL_WAIT : 0)));
    console.log(`panel: "${PANEL}" opened on top of solid tier, waited ${SOLID_WAIT + PANEL_WAIT}ms`);
  } else if (PANEL) {
    // 不切档只弹面板: 原值不动(热启保留当前档位)
    unlock();
    hdc(`shell aa start -a EntryAbility -b ${BUNDLE} --ps hmhPanel ${PANEL}`);
    await new Promise((r) => setTimeout(r, PANEL_WAIT));
    console.log(`panel: "${PANEL}" opened (tier untouched), waited ${PANEL_WAIT}ms`);
  }
  try {
  // --open: 先导一次找侧栏会话行, 点它的标题中心(整行可点), 等回放后再正式导出
  if (openFlag >= 0) {
    const probe = dumpTo(REMOTE, path.join(ROOT, '.hm-tmp', `parity-${tag}-probe.json`));
    const row = findSidebarSession(probe, OPEN);
    if (!row) { throw new ParityExit(3, `parity-dump: --open "${OPEN}": 侧栏没有这一行(演示模式未启动? 用 o317-demo.mjs start 或 aa start --ps hmhDemo 1)`); }
    const cx = row.bounds[0] + Math.min(row.bounds[2], 40) / 2;
    const cy = row.bounds[1] + row.bounds[3] / 2;
    hdc(`shell uitest uiInput click ${Math.round(cx)} ${Math.round(cy)}`);
    await new Promise((r) => setTimeout(r, OPEN_WAIT));
    console.log(`open: "${row.title.slice(0, 24)}" @ ${JSON.stringify(row.bounds)} → click ${Math.round(cx)},${Math.round(cy)}, wait ${OPEN_WAIT}ms`);
  }

  const raw = dumpTo(REMOTE, RAW);
  const doc = parityMap(raw, { theme, locale });
  if (openFlag >= 0 && !isOpenState(doc)) { throw new ParityExit(3, `parity-dump: --open "${OPEN}" 点后仍是空态(回放未完成? 试 --open-wait 1500)`); }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 2) + '\n');

  // ---- 摘要(≤ 40 行) ----
  const bad = checkViewport(doc.viewport, EXPECT, TARGET);
  const lines = [];
  lines.push(`# ${path.relative(ROOT, OUT)}  theme=${doc.theme} locale=${locale} viewport=${doc.viewport.w}x${doc.viewport.h}${bad ? `  (✗ expected ${EXPECT.w}x${EXPECT.h})` : ''}`);
  for (const r of doc.regions) {
    const head = r.items.slice(0, 6).map((it) => `${it.role}:${JSON.stringify(it.name.length > 18 ? it.name.slice(0, 18) + '…' : it.name)}`).join('  ');
    lines.push(`[${r.id}] ${r.items.length} 项  ${head}${r.items.length > 6 ? '  …' : ''}`);
  }
  if (doc.regions.length === 0) lines.push('(no p-* regions found on screen)');
  console.log(lines.slice(0, 40).join('\n'));
  if (bad) { throw new ParityExit(2, bad); }

  if (DO_SHOT) {
    hdc(`shell snapshot_display -f ${REMOTE_SHOT}`);
    hdcRecv(REMOTE_SHOT, SHOT_RAW);
    const img = decodeJpeg(fs.readFileSync(SHOT_RAW));
    const [ox, oy] = doc.rootBounds || [0, 0];
    const crop = cropRgb(img, ox, oy, doc.viewport.w, doc.viewport.h);
    fs.writeFileSync(SHOT_OUT, Buffer.from(encodeJpeg(crop, 92)));
    console.log(`shot: ${img.width}x${img.height} → crop @${ox},${oy} ${crop.width}x${crop.height} → ${path.relative(ROOT, SHOT_OUT)}`);
  }
  } catch (e) {
    if (!(e instanceof ParityExit)) { throw e; }
    // 预期的早退(viewport 不符 / --open 失败): 先让 finally 恢复设备, 再按原退出码退出
    pendingExit = e;
  } finally {
    if (SOLID) {
      // 恢复设备原值(同一条 saveReduceTransparency 链路), 再复读 prefs 确认
      relaunch(solidBefore);
      await new Promise((r) => setTimeout(r, SOLID_WAIT));
      const after = readSolid();
      console.log(`solid: restored reduceTransparency=${after} (was ${solidBefore})${after === solidBefore ? '' : '  ✗ MISMATCH'}`);
      if (after !== solidBefore) { process.exitCode = 4; }
    }
  }
  if (pendingExit) {
    console.error(pendingExit.message);
    process.exit(pendingExit.code);
  }
}

if (isMain(process.argv[1], import.meta.url)) main().catch((e) => { console.error(e?.message || e); process.exit(1); });
