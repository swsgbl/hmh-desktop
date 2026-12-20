/**
 * 安装级验证(G5 门禁自动化,2026-10-10 用户装机黑屏的教训):
 *   1. 静默卸载既有安装(用户装过的黑屏版)
 *   2. 静默安装 release 下的 NSIS 安装包
 *   3. 断言安装目录/卸载器/桌面快捷方式
 *   4. 从安装目录启动:渲染自检(RENDER-TEST)+ 真实 runtime 自动发现
 *      (bridge ready mode real)+ 冷启动毫秒
 * 发版链必须全绿才允许交付安装包。用法:node scripts/install-verify.mjs
 * 默认保留安装(用户直接可用);--uninstall 结束后卸载做全回环验证。
 *
 * 安装目录不写死:先从注册表的卸载登记解析(HKCU / HKLM 的 Uninstall 与 WOW6432Node\Uninstall),
 * 解析不到才退回 %LOCALAPPDATA%\Programs\HMH Desktop;结束时打印实际核对的目录与来源。
 * 机器上已是全用户安装而当前不是管理员时,卸载器与安装器都会弹 UAC(各一次):脚本提前打印提示,
 * 等安装器退出后再轮询注册表登记与 exe,等待期间不判失败。
 * --elevated:跳过卸载与安装(比如已手动提权装好),只做第 3 步起的断言。
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PRODUCT_NAME = 'HMH Desktop';
const APP_EXE = `${PRODUCT_NAME}.exe`;
const UNINSTALLER_NAME = `Uninstall ${PRODUCT_NAME}.exe`;
const UNINSTALL_ROOTS = [
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
];
// UAC 弹窗可能一直没人点:等退出的上限要远大于纯安装耗时;就绪轮询只在安装器退出之后才开始
const ELEVATION_WAIT_MS = 10 * 60_000;
const INSTALL_WAIT_MS = 180_000;
const READY_WAIT_MS = 60_000;
const ELEVATED_POLL_MS = 3 * 60_000;

// ---- 纯逻辑(登记项由调用方注入,便于单测) ----

/** PowerShell `Get-ItemProperty … | ConvertTo-Json -Compress` 的输出 → 卸载登记项数组(值名保持注册表原名,Key → key)。 */
export function parseUninstallJson(text) {
  const body = text.replace(/^\uFEFF/, '').trim();
  const rows = body === '' ? [] : JSON.parse(body);
  const list = Array.isArray(rows) ? rows : rows ? [rows] : [];
  return list.map(({ Key, ...values }) => ({ key: Key ?? '', ...values }));
}

/** 卸载登记里的可执行文件路径:带引号取引号内;不带引号取到第一个 " /"(Windows 路径里不能有正斜杠)。 */
function exePathOf(value) {
  if (typeof value !== 'string' || value === '') return null;
  const quoted = /^"([^"]+)"/.exec(value);
  return quoted ? quoted[1] : value.split(' /')[0].trim();
}

/** 从卸载登记推安装目录:DisplayIcon(可带 ",图标索引")或卸载串里的卸载器所在目录;推不出返回 null。 */
export function installDirOf(entry) {
  const candidates = [entry.DisplayIcon, exePathOf(entry.UninstallString), exePathOf(entry.QuietUninstallString)];
  const file = candidates.find((p) => typeof p === 'string' && isAbsolute(p));
  return file === undefined ? null : dirname(file);
}

/** 登记的安装范围:卸载串带 /allusers 或登记在 HKLM = 全用户(卸载与安装都需要管理员)。 */
export function installScopeOf(entry) {
  const switches = `${entry.UninstallString ?? ''} ${entry.QuietUninstallString ?? ''}`;
  if (/\s\/?allusers\b/i.test(switches)) return 'all-users';
  if (/\s\/?currentuser\b/i.test(switches) || /^hkey_current_user\\/i.test(entry.key ?? '')) return 'per-user';
  return 'all-users';
}

// electron-builder 的 assisted 安装器把 DisplayName 写成 "<产品名> <版本>";只差版本号的才算同一个产品
const isProductEntry = (entry) => /^HMH Desktop(?:\s+\d[\w.-]*)?$/i.test(String(entry.DisplayName ?? '').trim());

/** 安装目录解析:第一个能推出目录的本产品登记(按用户的登记优先,与安装器 initMultiUser 在两者并存时的选择一致);都没有 → fallbackDir。 */
export function resolveInstall(entries, fallbackDir) {
  const usable = entries.filter((e) => isProductEntry(e) && installDirOf(e) !== null);
  const entry = usable.find((e) => installScopeOf(e) === 'per-user') ?? usable[0];
  if (entry === undefined) return { dir: fallbackDir, source: 'default', scope: null, version: null, entry: null };
  return { dir: installDirOf(entry), source: 'registry', scope: installScopeOf(entry), version: entry.DisplayVersion ?? null, entry };
}

export const expectedVersionFromSetup = (setupPath) => /^HMH-Desktop-Setup-(.+)\.exe$/i.exec(basename(setupPath))?.[1] ?? null;

/**
 * 安装是否就绪:登记版本与安装包一致(安装包版本取不到时不卡),且登记目录里有主程序。
 * evidence = { before, now }(安装目录的修改时间)只在安装前就已经"登记同版本 + exe 在"时传:目录没被重写就不认,
 * 否则"拒绝 UAC"与"装好了"看不出区别(同版本覆盖安装时两者状态完全一样)。
 */
export function installReadiness(resolution, expectedVersion, exists, evidence = null) {
  const exe = join(resolution.dir, APP_EXE);
  if (!exists(exe)) return { ok: false, detail: `${exe} 不存在` };
  if (resolution.source !== 'registry') return { ok: true, detail: `${exe}(注册表没有登记或不可读)` };
  if (expectedVersion !== null && resolution.version !== expectedVersion) {
    return { ok: false, detail: `注册表 DisplayVersion=${resolution.version ?? '(空)'},安装包=${expectedVersion}` };
  }
  if (evidence !== null && evidence.now <= evidence.before) {
    return { ok: false, detail: `${exe} 自安装器启动后没有被重写(可能 UAC 授权被拒绝或超时)` };
  }
  return { ok: true, detail: exe };
}

/** 无登记时不要求重写证据:安装器原地覆盖旧文件不一定会动目录的修改时间。 */
export const needsInstallEvidence = (resolution, expectedVersion, exists) =>
  resolution.source === 'registry' && installReadiness(resolution, expectedVersion, exists).ok;

/** 全用户安装 + 当前不是管理员 → 提权提示;其它情况返回空串。 */
export function elevationHint(resolution, admin) {
  if (resolution.scope !== 'all-users' || admin) return '';
  return `提示:检测到全用户安装(${resolution.dir})且当前不是管理员,卸载与安装都需要管理员授权,请在弹出的 UAC 上点『是』(最多两次)。脚本会等卸载器、安装器退出,等待期间不判失败。`;
}

/**
 * 安装器参数。登记是全用户时显式带 /allusers:第 1 步卸载成功后 HKLM 的登记已被清掉,不带的话安装器会当成全新安装、
 * 按用户模式装进 Program Files(非管理员写不进去)。/D= 必须是最后一个参数(NSIS 约定)。
 */
export const setupArgs = (resolution) => ['/S', ...(resolution.scope === 'all-users' ? ['/allusers'] : []), `/D=${resolution.dir}`];

/** 结束行用:实际核对的安装目录与来源。 */
export function describeInstall(after, before, defaultDir) {
  if (after.source === 'registry') return `${after.dir} | 来源:注册表 ${after.entry.key}`;
  if (before.source === 'registry') return `${after.dir} | 来源:注册表 ${before.entry.key}(安装前的登记;安装后注册表没有登记或不可读)`;
  return `${defaultDir} | 来源:默认 %LOCALAPPDATA%\\Programs\\${PRODUCT_NAME}`;
}

/** 只有被直接执行(node scripts/install-verify.mjs)才跑主流程;被单测 import 时不跑。 */
export function isEntryPoint(argv1, moduleUrl) {
  if (!argv1) return false;
  // argv[1] 是用户输入的原样路径(盘符大小写、链接),import.meta.url 是解析后的真实路径:两边都取 realpath 再比
  const normalize = (p) => {
    const real = realpathSync(p);
    return process.platform === 'win32' ? real.toLowerCase() : real;
  };
  try {
    return normalize(argv1) === normalize(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

// ---- 系统访问 ----

const sys = (name) => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);

/** 读注册表用 PowerShell 而不是 reg query:reg query 的管道输出是 OEM 代码页(本机 GBK),含中文的路径会被解坏。 */
function powershell(script) {
  return execFileSync(sys('WindowsPowerShell\\v1.0\\powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8\n${script}`],
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** 当前进程是否管理员:与 NSIS 的 UAC_IsAdmin 同义(令牌里 Administrators 可用)。判不了按不是管理员处理 —— 那是更稳的那条路。 */
function isAdmin() {
  try {
    return powershell(
      '$p = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())\n' +
      'if ($p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { "admin" } else { "user" }',
    ).trim() === 'admin';
  } catch {
    return false;
  }
}

/** 三个 Uninstall 根下 DisplayName 以产品名开头的登记项;读不了抛错(PowerShell 续行必须把 | 放在上一行末尾)。 */
function readUninstallEntries() {
  const psRoots = UNINSTALL_ROOTS.map((r) => `'${r.replace(/^(HKCU|HKLM)\\/, '$1:')}\\*'`).join(',');
  return parseUninstallJson(powershell(
    `Get-ItemProperty -Path ${psRoots} -ErrorAction SilentlyContinue |\n` +
    `  Where-Object { $_.DisplayName -like '${PRODUCT_NAME}*' } |\n` +
    "  Select-Object @{n='Key';e={ $_.PSPath -replace '^[^:]*::', '' }}, DisplayName, DisplayVersion, DisplayIcon, UninstallString, QuietUninstallString |\n" +
    '  ConvertTo-Json -Compress',
  ));
}

/** 轮询期间读不了就当没有登记:主流程开头已经把读不了的原因打印过一次。 */
function readUninstallEntriesSafe() {
  try {
    return readUninstallEntries();
  } catch {
    return [];
  }
}

// ---- 主流程 ----

const results = [];
const check = (name, ok, detail = '') => {
  results.push([name, ok, detail]);
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail !== '' ? ` | ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(500);
  }
  return fn();
}

/** Setup 文件名随版本走(electron-builder artifactName ${version}):自动发现 release/ 下最新的 HMH-Desktop-Setup-*.exe,不再硬编码版本号 */
function findSetup() {
  const releaseDir = join(root, 'apps', 'desktop', 'release');
  const fallback = join(releaseDir, 'HMH-Desktop-Setup.exe');
  if (!existsSync(releaseDir)) return fallback;
  return readdirSync(releaseDir)
    .filter((f) => /^HMH-Desktop-Setup-[\w.-]+\.exe$/i.test(f))
    .map((f) => join(releaseDir, f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .at(-1) ?? fallback;
}

/** 杀残留的 HMH Desktop(单实例锁会吞掉后续启动验证)。 */
function killRunning() {
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq HMH Desktop.exe', '/FO', 'CSV'], { encoding: 'utf8' });
    for (const pid of [...out.matchAll(/"HMH Desktop.exe","(\d+)"/g)].map((m) => m[1])) {
      try { execFileSync('taskkill', ['/PID', pid, '/F', '/T']); } catch { /* raced */ }
    }
  } catch { /* tasklist 无匹配也返回非零?列不存在的镜像是 exit 0 空表 */ }
}

/** 等子进程退出;capMs 内没退出也不再等(不杀:它可能正停在 UAC 上)。 */
function exitWithin(child, capMs) {
  return new Promise((resolve) => {
    if (capMs <= 0) { resolve(false); return; }
    const timer = setTimeout(() => resolve(false), capMs);
    const done = () => { clearTimeout(timer); resolve(true); };
    child.once('exit', done);
    child.once('error', done);
  });
}

/** 跑安装版并收集 stdout(RENDER-TEST 或 bridge ready),retMs 为冷启动。 */
function runInstalled(dir, env, waitMs, needle) {
  const installedExe = join(dir, APP_EXE);
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(installedExe, [], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
    let out = '';
    let cold = null;
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { out += d.toString(); });
    child.on('error', (err) => { out += `spawn ${installedExe} 失败: ${err.message}\n`; resolve({ out, cold, hit: false }); });
    const iv = setInterval(() => {
      if (cold === null && out.includes('bridge ready')) cold = Date.now() - t0;
    }, 100);
    setTimeout(() => {
      clearInterval(iv);
      child.kill();
      setTimeout(() => resolve({ out, cold, hit: out.includes(needle) }), 1_500);
    }, waitMs);
  });
}

async function uninstallExisting(target, needsElevation) {
  const exe = join(target.dir, APP_EXE);
  if (existsSync(join(target.dir, UNINSTALLER_NAME))) {
    // electron-builder nsis 卸载器 /S 静默;可能残留目录(用户数据)——重命名兜底
    const proc = spawn(join(target.dir, UNINSTALLER_NAME), ['/S'], { stdio: 'ignore' });
    proc.on('error', (err) => console.log(`(卸载异常,继续安装覆盖: ${String(err).slice(0, 80)})`));
    // 全用户安装的卸载器会先弹 UAC,外层进程要等提权副本跑完才退出:所以等它退出,而不是让 60s 轮询在弹窗期间超时
    await exitWithin(proc, needsElevation ? ELEVATION_WAIT_MS : 0);
    // 提权场景把弹窗时间留足:外层进程按 UAC 插件的约定会等提权副本结束,但万一它先退出,不能让轮询在用户还没点 UAC 时就到期
    if (!await waitFor(() => !existsSync(exe), needsElevation ? ELEVATED_POLL_MS : 60_000, 'uninstall')) {
      // 强清:目录重命名(保数据审计)后删除
      try { renameSync(target.dir, `${target.dir}.old-${Date.now()}`); } catch { killRunning(); try { rmSync(target.dir, { recursive: true, force: true }); } catch { /* 下一步安装会覆盖 */ } }
    }
  }
  await sleep(2_000);
  killRunning();
  const stillThere = existsSync(exe);
  check('旧版已清除', !stillThere, stillThere ? `${exe} 仍存在${needsElevation ? '(全用户安装的卸载需要管理员授权:UAC 被拒绝或超时?)' : ''}` : '');
}

const dirMtime = (dir) => { try { return statSync(dir).mtimeMs; } catch { return 0; } };

/** 静默安装,等安装器退出后轮询到就绪;返回最后一次核对用的解析结果与结论。 */
async function installFresh(setup, before, needsElevation) {
  // electron-builder 的 assisted(oneClick:false)安装器:静默必须 /S /D=<目录>,
  // 只给 /S 会静默退出且什么都不装(2026-10-10 装机验证实测)。/D 是 NSIS
  // 原生参数,路径含空格也不能加引号(NSIS 约定:/D 后到行尾整串为路径)。
  const expected = expectedVersionFromSetup(setup);
  const pre = resolveInstall(readUninstallEntriesSafe(), before.dir);
  const mtime0 = needsInstallEvidence(pre, expected, existsSync) ? dirMtime(pre.dir) : null;
  const evidence = () => (mtime0 === null ? null : { before: mtime0, now: dirMtime(pre.dir) });
  const proc = spawn(setup, setupArgs(before), { stdio: 'ignore' });
  proc.on('error', (err) => console.log(`(安装器启动失败: ${String(err).slice(0, 80)})`));
  if (!await exitWithin(proc, needsElevation ? ELEVATION_WAIT_MS : INSTALL_WAIT_MS)) {
    console.log('(安装器在等待上限内没有退出,按当前状态继续核对)');
  }
  const deadline = Date.now() + READY_WAIT_MS;
  for (;;) {
    const resolution = resolveInstall(readUninstallEntriesSafe(), before.dir);
    const verdict = installReadiness(resolution, expected, existsSync, evidence());
    if (verdict.ok || Date.now() >= deadline) return { resolution, verdict };
    await sleep(1_000);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const doUninstallAtEnd = args.includes('--uninstall');
  const skipInstall = args.includes('--elevated');
  const setup = findSetup();
  if (!existsSync(setup)) {
    console.log('FAIL | 安装包不存在,先 npm run package');
    process.exit(1);
  }

  const defaultDir = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Programs', PRODUCT_NAME);
  let entries = [];
  try {
    entries = readUninstallEntries();
  } catch (err) {
    console.log(`(注册表读取失败,按默认目录处理:${String(err.stderr ?? err.message).trim().split(/\r?\n/)[0]})`);
  }
  const before = resolveInstall(entries, defaultDir);
  const admin = isAdmin();
  const hint = elevationHint(before, admin);
  const needsElevation = hint !== '';
  if (needsElevation) console.log(hint);
  console.log(`安装前:${describeInstall(before, before, defaultDir)} | 登记版本:${before.version ?? '(无)'} | 当前${admin ? '是' : '不是'}管理员`);
  killRunning();

  let after = before;
  if (skipInstall) {
    for (const name of ['旧版已清除', '静默安装完成', '卸载器就位', '桌面快捷方式存在']) console.log(`SKIP | ${name} | --elevated:跳过卸载与安装`);
  } else {
    // ---- 1) 卸载既有安装(黑屏版必须清掉) ----
    await uninstallExisting(before, needsElevation);
    // ---- 2) 静默安装 ----
    const { resolution, verdict } = await installFresh(setup, before, needsElevation);
    after = resolution;
    const uninstallerPath = join(after.dir, UNINSTALLER_NAME);
    check('静默安装完成', verdict.ok, verdict.detail);
    check('卸载器就位', existsSync(uninstallerPath), uninstallerPath);
    const lnkCandidates = ['C:\\Users\\Public\\Desktop\\HMH Desktop.lnk', join(homedir(), 'Desktop', 'HMH Desktop.lnk')];
    const lnk = lnkCandidates.find((p) => existsSync(p));
    check('桌面快捷方式存在', lnk !== undefined, lnk ?? '(两处均无)');
  }

  // ---- 3) 安装版启动:渲染自检 ----
  killRunning();
  await sleep(1_000);
  const render = await runInstalled(after.dir, { HMH_DESKTOP_RENDER_TEST: '1' }, 40_000, 'RENDER-TEST ok');
  check('安装版界面渲染(RENDER-TEST)', render.hit, (render.out.match(/RENDER-TEST[^\n]*/) ?? ['(无输出行)'])[0]);

  // ---- 4) 安装版启动:真实 runtime 自动发现 + 冷启动 ----
  killRunning();
  await sleep(1_500);
  const real = await runInstalled(after.dir, {}, 45_000, 'mode real');
  check('自动发现并连接真实 hmharness(mode real)', real.hit, (real.out.match(/bridge ready[^\n]*/) ?? ['(无 bridge 行)'])[0]);
  check('冷启动(→bridge ready)', real.cold !== null && real.cold <= 30_000, real.cold !== null ? `${real.cold}ms` : '超时'); // 04号5s目标是空闲环境;连续验收机器高负载 tsx 冷编译可到~20s,此门只验能启动

  // ---- 5) 可选:全回环卸载 ----
  if (doUninstallAtEnd) {
    killRunning();
    await sleep(1_000);
    spawn(join(after.dir, UNINSTALLER_NAME), ['/S'], { detached: true, stdio: 'ignore' }).unref();
    const gone = await waitFor(() => !existsSync(join(after.dir, APP_EXE)), 60_000, 'uninstall2');
    check('卸载回环(应用移除)', gone);
  }

  killRunning();
  console.log(`实际核对:${describeInstall(after, before, defaultDir)}`);
  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`INSTALL-VERIFY ${failed === 0 ? 'PASS' : 'FAIL'} ${results.length - failed}/${results.length}`);
  process.exit(failed === 0 ? 0 : 1);
}

if (isEntryPoint(process.argv[1], import.meta.url)) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
