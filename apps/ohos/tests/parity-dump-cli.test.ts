/**
 * LOC-5 parity 命令行入口 —— 跨平台锁单测。
 * parity-dump.mjs / parity-map.mjs / scripts/parity-diff.mjs 文件末尾「是不是被当命令行直接运行」的判定,
 * 以前写成 `import.meta.url === 'file:///' + argv[1].replace(/\\/g, '/')`: 只在 Windows 路径下成立, 在 POSIX 路径下
 * (深开鸿虚拟机 / macOS / Linux 的 `/data/…` 或 `./x.mjs`)永远不相等 → 主流程不触发, 退出 0 且什么都不做
 * (parity-diff 尤其危险: 无输出 + 退出 0 = 静默假通过)。LOC-4 在虚拟机里对 parity-map 发现, LOC-5 对 parity-diff 复现。
 *
 * 判定本体是纯函数 apps/ohos/scripts/lib/is-main.mjs 的 isMain(argv1, moduleUrl)(LOC-5C 抽出), 可以直接喂 POSIX 形状的
 * 输入, 所以「POSIX 路径下入口不触发」在 Windows 主机上也量得出来。本文件锁:
 *   (a) 三份脚本都经 isMain 判定: 不许再出现旧写法, 也不许绕开 isMain 自己拿 import.meta.url 作相等比较;
 *   (b) isMain 的规则, 一个输入一条测试(POSIX 绝对路径 / Windows 绝对路径 / 本机真实路径 / 相对路径 / 没有 argv[1]);
 *   (c) 冒烟: 真起子进程按相对路径跑 CLI 必须有输出 —— 只证明入口在本机(Windows)还通, 不守那个 bug。
 *
 * 突变对照的原始结果(把判定改回旧的 Windows 专用写法 `file:///${argv[1]}`, 只跑本文件):
 * - 抽出 isMain 之前(2026-12-10 21:49 / 21:51 两次, 分别只改坏 parity-map.mjs / parity-diff.mjs, 结果相同; 原始输出
 *   .hm-tmp/loc5c/round1{a,b}-broken.txt):
 *     ✖ 不再用 `file:///${argv[1]}` 的 Windows 专用比较                         ← 源码断言, 红
 *     ✖ 入口判定先把 argv[1] 绝对化(path.resolve), 再与自身比较               ← 源码断言, 红
 *     ✔ 按相对路径跑 parity-map.mjs <dump> light, 主流程必须触发并输出 JSON      ← 冒烟, 仍绿
 *     ✔ 按相对路径跑 parity-diff.mjs 必须打印 DIFF 汇总行(无输出 = 静默假通过)    ← 冒烟, 仍绿
 *     ℹ tests 4   ℹ pass 2   ℹ fail 2
 *   冒烟两条仍绿的原因: Node 启动时把 process.argv[1] 补成了绝对路径, 在 Windows 上旧写法拼出来的
 *   'file:///G:/…' 恰好等于 import.meta.url, 主流程照常触发。所以起子进程的冒烟在 Windows 上区分不出新旧写法,
 *   对那个 bug 没有判别力; 有判别力的是源码断言与 (b) 的纯函数断言。
 * - 抽出 isMain 之后(2026-12-10 本轮; 每个突变体都是 改坏 → 只跑本文件 → 按字节恢复并核对 sha256 → 再跑 20/20 绿;
 *   原始输出留在本机 .hm-tmp/loc5c/r2-mut-<突变体>-broken.txt, 不入库):
 *     isMain 本体改回旧写法(任务书要求的那个对照):
 *       ✖ LOC-5C isMain: POSIX 绝对路径, 同一个文件 → true                   actual: false   expected: true
 *       ✖ LOC-5C isMain: UNC → true                                        actual: false   expected: true
 *       ✖ LOC-5C isMain: 以 '//' 开头的按 UNC 算, 不当 POSIX 绝对路径 → true    actual: false   expected: true
 *       ✖ LOC-5C isMain: 相对路径 './x.mjs' 即 <cwd>/x.mjs → true              actual: false   expected: true
 *       ℹ tests 20   ℹ pass 16   ℹ fail 4   ← 两条冒烟仍绿(旧写法在 Windows 上照常触发); 源码断言也绿(调用式没动)
 *     三份脚本各自绕开 isMain、把旧写法内联回去(parity-map.mjs / parity-diff.mjs / parity-dump.mjs 各一次, 结果相同):
 *       ✖ … 不再用 `file:///${argv[1]}` 的 Windows 专用比较   AssertionError: <那份文件>: 不许用 file:/// 拼接比较(POSIX 路径下不成立)
 *       ✖ … 三份脚本都经 isMain(process.argv[1], import.meta.url) 判定, …   AssertionError: <那份文件> 入口判定
 *       ℹ tests 20   ℹ pass 18   ℹ fail 2
 *     其余突变体: isMain 一律 true → 红 5 条(全是期望 false 的); 一律 false → 红 11 条(含两条冒烟);
 *     不切占位盘符 → 红「POSIX 绝对路径, 同一个文件」; 把 '//' 也当 POSIX 绝对路径 → 红「以 '//' 开头的按 UNC 算」;
 *     去掉「argv1 不是字符串 → false」→ 红「没有 argv[1]」; 相对路径一律 false → 红「相对路径 './x.mjs'」;
 *     引入路径写错 → 红「从 … 引入 isMain」(parity-dump.mjs 没有冒烟, 只有这一条能抓到);
 *     调用式不动、块里另起一处直接比较 import.meta.url → 红「不许绕开 isMain 直接比较 import.meta.url」。
 *     下面 15 条输入每条都至少被一个突变体杀掉; 「对照组」那条量的是旧写法本身, 不随产品代码变。
 *   没量到的: POSIX 主机上的行为(本机只有 Windows; 那边以 '/' 开头的路径直接走 pathToFileURL)。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';
import { isMain } from '../scripts/lib/is-main.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const read = (rel: string) => readFileSync(join(repoRoot, rel), 'utf8');
const WIN32 = process.platform === 'win32';

/** [脚本, 它引入 isMain 用的相对路径] */
const SCRIPTS: ReadonlyArray<readonly [string, string]> = [
  ['apps/ohos/scripts/parity-dump.mjs', './lib/is-main.mjs'],
  ['apps/ohos/scripts/parity-map.mjs', './lib/is-main.mjs'],
  ['scripts/parity-diff.mjs', '../apps/ohos/scripts/lib/is-main.mjs'],
];
const POSIX_DIR = '/data/local/home/x/apps/ohos/scripts';
const POSIX_URL = `file://${POSIX_DIR}/parity-map.mjs`;
/** Node 给 import.meta.url 的就是 pathToFileURL(绝对路径).href */
const fileUrl = (abs: string) => pathToFileURL(abs).href;

test('LOC-5 CLI 入口: parity-dump / parity-map / parity-diff 不再用 `file:///${argv[1]}` 的 Windows 专用比较', () => {
  for (const [rel] of SCRIPTS) {
    const src = read(rel);
    assert.doesNotMatch(src, /import\.meta\.url === `file:\/\/\/\$\{process\.argv\[1\]/, `${rel}: 不许用 file:/// 拼接比较(POSIX 路径下不成立)`);
  }
});

test('LOC-5 CLI 入口: 三份脚本都经 isMain(process.argv[1], import.meta.url) 判定, 不自己拿 import.meta.url 作相等比较', () => {
  for (const [rel, from] of SCRIPTS) {
    const src = read(rel);
    assert.ok(src.includes(`import { isMain } from '${from}';`), `${rel} 从 ${from} 引入 isMain`);
    assert.match(src, /^if \(isMain\(process\.argv\[1\], import\.meta\.url\)\)/m, `${rel} 入口判定`);
    assert.doesNotMatch(src, /[!=]==\s*import\.meta\.url\b|import\.meta\.url\s*[!=]==/, `${rel}: 不许绕开 isMain 直接比较 import.meta.url`);
  }
});

test('LOC-5C isMain 对照组: 旧写法(`file:///${argv[1]}` 去反斜杠)对 POSIX 输入是 false, 对 Windows 输入是 true', () => {
  // 照抄 LOC-5 之前的判定: import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`
  const oldIsMain = (argv1: string, moduleUrl: string) => moduleUrl === `file:///${argv1.replace(/\\/g, '/')}`;
  // 下面 IS_MAIN_CASES 的第一条: 旧写法拼出 'file:////data/…', 多一个斜杠, 永远不相等 —— 那组输入对那个 bug 有判别力
  assert.equal(oldIsMain(`${POSIX_DIR}/parity-map.mjs`, POSIX_URL), false);
  // 旧写法在 Windows 路径下恰好成立: 这就是 (c) 的冒烟在 Windows 上区分不出新旧写法的原因
  assert.equal(oldIsMain('G:\\x\\y.mjs', 'file:///G:/x/y.mjs'), true);
});

type IsMainCase = readonly [argv1: string | undefined, moduleUrl: string, want: boolean, note: string, winOnly: boolean];
const ANY_HOST = false as const;
const WIN_ONLY = true as const;
/** [argv[1], import.meta.url, 期望, 说明, 是否只在 Windows 主机上有意义] */
const IS_MAIN_CASES: ReadonlyArray<IsMainCase> = [
  // POSIX 绝对路径: 与主机平台无关, 在 Windows 上跑也要算得出 file:///data/…
  [`${POSIX_DIR}/parity-map.mjs`, POSIX_URL, true, 'POSIX 绝对路径, 同一个文件', ANY_HOST],
  ['/data/local/home/x/tools/recheck.mjs', POSIX_URL, false, 'POSIX, 别的入口把这个模块 import 进去', ANY_HOST],
  [`${POSIX_DIR}/parity-dump.mjs`, POSIX_URL, false, 'POSIX, 同目录的别的文件', ANY_HOST],
  // Windows 绝对路径
  ['G:\\x\\y.mjs', 'file:///G:/x/y.mjs', true, 'Windows 盘符路径', WIN_ONLY],
  ['G:/x/y.mjs', 'file:///G:/x/y.mjs', true, 'Windows 盘符路径, 正斜杠写法', WIN_ONLY],
  ['\\\\server\\share\\x\\y.mjs', 'file://server/share/x/y.mjs', true, 'UNC', WIN_ONLY],
  ['//server/share/x/y.mjs', 'file://server/share/x/y.mjs', true, "以 '//' 开头的按 UNC 算, 不当 POSIX 绝对路径", WIN_ONLY],
  ['G:\\x\\other.mjs', 'file:///G:/x/y.mjs', false, 'Windows, 别的文件', WIN_ONLY],
  // 本机真实路径: Node 启动时给 process.argv[1] 的就是这样的绝对路径
  [resolve(repoRoot, SCRIPTS[0][0]), fileUrl(resolve(repoRoot, SCRIPTS[0][0])), true, '本机真实路径 parity-dump.mjs', ANY_HOST],
  [resolve(repoRoot, SCRIPTS[1][0]), fileUrl(resolve(repoRoot, SCRIPTS[1][0])), true, '本机真实路径 parity-map.mjs', ANY_HOST],
  [resolve(repoRoot, SCRIPTS[2][0]), fileUrl(resolve(repoRoot, SCRIPTS[2][0])), true, '本机真实路径 scripts/parity-diff.mjs', ANY_HOST],
  [resolve(repoRoot, 'apps/ohos/tests/parity.test.ts'), fileUrl(resolve(repoRoot, SCRIPTS[1][0])), false, '本机真实路径, parity.test.ts import parity-map.mjs', ANY_HOST],
  // 相对路径: 按当前工作目录补成绝对路径再比
  ['./x.mjs', fileUrl(resolve('x.mjs')), true, "相对路径 './x.mjs' 即 <cwd>/x.mjs", ANY_HOST],
  ['./sub/x.mjs', fileUrl(resolve('x.mjs')), false, '相对路径指向别的文件', ANY_HOST],
  // 没有 argv[1]
  [undefined, POSIX_URL, false, '没有 argv[1](node -e / node - 读 stdin)', ANY_HOST],
];

for (const [argv1, moduleUrl, want, note, winOnly] of IS_MAIN_CASES) {
  test(`LOC-5C isMain: ${note} → ${want}`, { skip: winOnly && !WIN32 && 'Windows 形状的路径只在 Windows 主机上是绝对路径, 别的主机会把它当成相对路径' }, () => {
    assert.equal(isMain(argv1, moduleUrl), want, `isMain(${JSON.stringify(argv1)}, ${moduleUrl})`);
  });
}

test('LOC-5C isMain: 冒烟 —— 按相对路径跑 parity-map.mjs <dump> light 出 JSON(Windows 上新旧写法都过, 不守 POSIX 入口 bug)', () => {
  // 只要 p-root 一个节点: 不连设备、不读 evidence; 空 regions 也是合法文档。
  const tmpDir = join(repoRoot, '.hm-tmp');
  const dumpFile = join(tmpDir, 'loc5-cli-empty.json');
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(dumpFile, JSON.stringify({ attributes: { id: 'p-root', bounds: '[0,0][1160,696]' }, children: [] }));
  try {
    // 相对路径(不带 ./): 等价于在仓库根跑 `node apps/ohos/scripts/parity-map.mjs …`
    const rel = relative(repoRoot, join(repoRoot, 'apps/ohos/scripts/parity-map.mjs'));
    const r = spawnSync(process.execPath, [rel, dumpFile, 'light'], { encoding: 'utf8', cwd: repoRoot });
    assert.equal(r.status, 0, `exit ${r.status}: ${r.stderr}`);
    const out = JSON.parse(r.stdout);
    assert.equal(out.platform, 'ohos');
    assert.equal(out.theme, 'light');
    assert.deepEqual(out.viewport, { w: 1160, h: 696 });
    assert.deepEqual(out.regions, []);
    assert.deepEqual(out.rootBounds, [0, 0]);
  } finally {
    rmSync(dumpFile, { force: true });
  }
});

test('LOC-5C isMain: 冒烟 —— 按相对路径跑 parity-diff.mjs 打印 DIFF 汇总行(无输出 = 静默假通过; Windows 上新旧写法都过, 不守 POSIX 入口 bug)', () => {
  const tmpDir = join(repoRoot, '.hm-tmp');
  const win = join(tmpDir, 'loc5-cli-win.json');
  const ohos = join(tmpDir, 'ohos-loc5-cli-light.json');
  mkdirSync(tmpDir, { recursive: true });
  const region = (id: string, items: { role: string; name: string }[]) => ({ platform: 'x', theme: 'light', viewport: { w: 1, h: 1 }, regions: [{ id, items: items.map((it) => ({ ...it, bounds: [0, 0, 1, 1] })) }] });
  writeFileSync(win, JSON.stringify(region('toolbar', [{ role: 'button', name: '设置' }, { role: 'button', name: '更多' }])));
  writeFileSync(ohos, JSON.stringify(region('toolbar', [{ role: 'button', name: '设置' }, { role: 'button', name: '更多(多余)' }])));
  try {
    const rel = relative(repoRoot, join(repoRoot, 'scripts/parity-diff.mjs'));
    const r = spawnSync(process.execPath, [rel, win, ohos], { encoding: 'utf8', cwd: repoRoot });
    assert.equal(r.status, 1, `有未登记差异时退出码应为 1; stdout=${r.stdout} stderr=${r.stderr}`);
    assert.match(r.stdout, /^\[loc5-cli-light\] toolbar 名称 button 「更多」→「更多\(多余\)」$/m, '差异行');
    assert.match(r.stdout, /^DIFF loc5-cli-light: 缺失 0 \/ 多余 0 \/ 顺序 0 \/ 名称 1 \/ 已登记 0$/m, '汇总行');
    // 入口没触发时这里是空串 + 退出 0 —— 正是本单测要防的静默假通过
    assert.notEqual(r.stdout.trim(), '', 'parity-diff 不许无输出');
  } finally {
    rmSync(win, { force: true });
    rmSync(ohos, { force: true });
  }
});
