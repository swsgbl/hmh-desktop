/** 安装级验证(install-verify)的纯逻辑单测。
 *  被测:scripts/install-verify.mjs 导出的纯函数(注册表解析 / 安装目录 / 就绪判断 / 提权提示)。
 *  注册表数据全部注入,形态照抄 2026-12-04 本机实测(全用户安装,DisplayName 带版本号);不读真实注册表、不起安装器。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import {
  parseUninstallJson, installDirOf, installScopeOf, resolveInstall, expectedVersionFromSetup,
  installReadiness, needsInstallEvidence, elevationHint, setupArgs, describeInstall, isEntryPoint,
} from '../install-verify.mjs';

const HKLM = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const WOW6432 = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const HKCU = 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const KEY = `${HKLM}\\1bff16e0-8609-5e79-b1fc-2522577a0b05`;
const PF = 'C:\\Program Files\\HMH Desktop';
const USER_DIR = 'C:\\Users\\u\\AppData\\Local\\Programs\\HMH Desktop';
const DEFAULT_DIR = USER_DIR;
const EXE = join(PF, 'HMH Desktop.exe');

// 2026-12-04 本机实测登记项(逐字):全用户安装
const ALL_USERS = {
  Key: KEY,
  DisplayName: 'HMH Desktop 0.2.12',
  DisplayVersion: '0.2.12',
  DisplayIcon: `${PF}\\HMH Desktop.exe,0`,
  UninstallString: `"${PF}\\Uninstall HMH Desktop.exe" /allusers`,
  QuietUninstallString: `"${PF}\\Uninstall HMH Desktop.exe" /allusers /S`,
  InstallLocation: null,
};
/** 照 PowerShell `ConvertTo-Json` 的输出造一条登记(JSON 文本 → 解析器 → 登记项)。 */
const entry = (over = {}) => parseUninstallJson(JSON.stringify([{ ...ALL_USERS, ...over }]))[0];
const perUser = (over = {}) => entry({
  Key: `${HKCU}\\1bff16e0-8609-5e79-b1fc-2522577a0b05`,
  DisplayName: 'HMH Desktop 0.2.11', DisplayVersion: '0.2.11',
  DisplayIcon: `${USER_DIR}\\HMH Desktop.exe,0`,
  UninstallString: `"${USER_DIR}\\Uninstall HMH Desktop.exe" /currentuser`,
  QuietUninstallString: `"${USER_DIR}\\Uninstall HMH Desktop.exe" /currentuser /S`,
  ...over,
});
const noSwitches = { UninstallString: undefined, QuietUninstallString: undefined };

test('parseUninstallJson:PowerShell 的输出(数组 / 单个对象 / 带 BOM / 空)→ 登记项数组', () => {
  const [e] = parseUninstallJson(JSON.stringify([ALL_USERS]));
  assert.equal(e.key, KEY);
  assert.equal(e.DisplayName, 'HMH Desktop 0.2.12');
  assert.equal(e.DisplayIcon, ALL_USERS.DisplayIcon);
  assert.equal(e.UninstallString, ALL_USERS.UninstallString);
  assert.equal(parseUninstallJson(JSON.stringify(ALL_USERS)).length, 1); // 只有一条命中时 ConvertTo-Json 给的是单个对象
  assert.equal(parseUninstallJson(`\uFEFF${JSON.stringify([ALL_USERS])}`).length, 1);
  assert.deepEqual(parseUninstallJson('\uFEFF  \r\n'), []); // 没有命中时 PowerShell 不输出内容
});

test('resolveInstall:全用户安装的登记项 → 安装目录取自注册表(C:\\Program Files),不再是 LOCALAPPDATA 默认值', () => {
  const r = resolveInstall([entry()], DEFAULT_DIR);
  assert.deepEqual(
    { dir: r.dir, source: r.source, scope: r.scope, version: r.version },
    { dir: PF, source: 'registry', scope: 'all-users', version: '0.2.12' },
  );
  // 只登记了卸载串、没有 DisplayIcon(或 DisplayIcon 是相对路径)也能推出目录
  assert.equal(resolveInstall([entry({ DisplayIcon: 'HMH Desktop.exe,0' })], DEFAULT_DIR).dir, PF);
  assert.equal(resolveInstall([entry({ DisplayIcon: undefined })], DEFAULT_DIR).dir, PF);
  assert.equal(resolveInstall([entry({ DisplayIcon: undefined, UninstallString: undefined })], DEFAULT_DIR).dir, PF);
});

test('resolveInstall:注册表里没有登记(或路径推不出来)→ 退回 %LOCALAPPDATA% 默认目录', () => {
  assert.deepEqual(resolveInstall([], DEFAULT_DIR), { dir: DEFAULT_DIR, source: 'default', scope: null, version: null, entry: null });
  const unusable = entry({ DisplayIcon: undefined, ...noSwitches });
  assert.equal(resolveInstall([unusable], DEFAULT_DIR).source, 'default');
});

test('resolveInstall:DisplayName = 产品名 + 可选版本号才算;相近的名字不认', () => {
  for (const name of ['HMH Desktop', 'HMH Desktop 0.2.12', 'HMH Desktop 0.3.0-beta.1', 'hmh desktop 0.2.12']) {
    assert.equal(resolveInstall([entry({ DisplayName: name })], DEFAULT_DIR).source, 'registry', name);
  }
  for (const name of ['HMH Desktop Helper', 'HMH Desktop2', 'Uninstall HMH Desktop', 'Visual Studio']) {
    assert.equal(resolveInstall([entry({ DisplayName: name })], DEFAULT_DIR).source, 'default', name);
  }
});

test('installDirOf:DisplayIcon(带图标索引)取所在目录;退而取卸载器所在目录;相对路径不用', () => {
  assert.equal(installDirOf({ DisplayIcon: `${PF}\\HMH Desktop.exe,0` }), PF);
  assert.equal(installDirOf({ DisplayIcon: `${PF}\\uninstallerIcon.ico` }), PF);
  assert.equal(installDirOf({ QuietUninstallString: `"D:\\Apps\\HMH\\Uninstall HMH Desktop.exe" /currentuser /S` }), 'D:\\Apps\\HMH');
  assert.equal(installDirOf({ UninstallString: 'C:\\Apps\\HMH\\Uninstall.exe /S' }), 'C:\\Apps\\HMH'); // 不带引号:到第一个 " /" 为止
  assert.equal(installDirOf({ DisplayIcon: 'HMH Desktop.exe,0' }), null);
  assert.equal(installDirOf({}), null);
});

test('installScopeOf:卸载串带 /allusers 或登记在 HKLM → 全用户;/currentuser 或登记在 HKCU → 按用户', () => {
  assert.equal(installScopeOf(entry()), 'all-users');
  assert.equal(installScopeOf(entry({ Key: `${HKCU}\\x` })), 'all-users'); // 卸载串带 /allusers 就算全用户,不看登记在哪个 hive
  assert.equal(installScopeOf(perUser({ Key: `${HKLM}\\x` })), 'per-user'); // /currentuser 同理
  assert.equal(installScopeOf(entry({ Key: `${WOW6432}\\x`, ...noSwitches })), 'all-users'); // 不带模式开关的登记:看它在哪个 hive
  assert.equal(installScopeOf(perUser()), 'per-user');
  assert.equal(installScopeOf(perUser({ Key: `${HKCU}\\x`, ...noSwitches })), 'per-user');
});

test('resolveInstall:按用户与全用户的登记并存时取按用户(安装器 initMultiUser 在这种情况下也按用户装)', () => {
  const r = resolveInstall([entry(), perUser()], DEFAULT_DIR);
  assert.equal(r.dir, USER_DIR);
  assert.equal(r.scope, 'per-user');
});

test('expectedVersionFromSetup:从安装包文件名取版本;兜底文件名取不到返回 null', () => {
  assert.equal(expectedVersionFromSetup('G:\\r\\release\\HMH-Desktop-Setup-0.2.12.exe'), '0.2.12');
  assert.equal(expectedVersionFromSetup('G:\\r\\release\\HMH-Desktop-Setup-0.3.0-beta.1.exe'), '0.3.0-beta.1');
  assert.equal(expectedVersionFromSetup('G:\\r\\release\\HMH-Desktop-Setup.exe'), null);
});

test('installReadiness:exe 不在、登记版本与安装包不符 → 未就绪;就绪时给出 exe 路径', () => {
  const r = resolveInstall([entry()], DEFAULT_DIR);
  const old = resolveInstall([entry({ DisplayName: 'HMH Desktop 0.2.11', DisplayVersion: '0.2.11' })], DEFAULT_DIR);
  assert.deepEqual(installReadiness(r, '0.2.12', () => false), { ok: false, detail: `${EXE} 不存在` });
  const stale = installReadiness(old, '0.2.12', (p) => p === EXE);
  assert.equal(stale.ok, false);
  assert.match(stale.detail, /0\.2\.11/);
  assert.match(stale.detail, /0\.2\.12/);
  assert.deepEqual(installReadiness(r, '0.2.12', (p) => p === EXE), { ok: true, detail: EXE });
  assert.deepEqual(installReadiness(r, null, (p) => p === EXE), { ok: true, detail: EXE }); // 安装包版本取不到时不卡版本
});

test('installReadiness:注册表没有登记(或读不到)时只认 exe,并在结果里注明', () => {
  const r = resolveInstall([], DEFAULT_DIR);
  const localExe = join(DEFAULT_DIR, 'HMH Desktop.exe');
  const ok = installReadiness(r, '0.2.12', (p) => p === localExe);
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /注册表/);
  assert.equal(installReadiness(r, '0.2.12', () => false).ok, false);
});

test('installReadiness:安装前就是"已登记同版本 + exe 在"时,目录没被重写就不算装好(拒绝 UAC 与装好看不出区别)', () => {
  const r = resolveInstall([entry()], DEFAULT_DIR);
  const exists = (p) => p === EXE;
  const unchanged = installReadiness(r, '0.2.12', exists, { before: 1_000, now: 1_000 });
  assert.equal(unchanged.ok, false);
  assert.match(unchanged.detail, /UAC/);
  assert.equal(installReadiness(r, '0.2.12', exists, { before: 1_000, now: 1_000.5 }).ok, true);
});

test('needsInstallEvidence:只有"注册表已登记同版本且 exe 在"才要重写证据', () => {
  const r = resolveInstall([entry()], DEFAULT_DIR);
  assert.equal(needsInstallEvidence(r, '0.2.12', (p) => p === EXE), true);
  assert.equal(needsInstallEvidence(r, '0.2.13', (p) => p === EXE), false); // 旧版本还在:登记版本一变就能分辨
  assert.equal(needsInstallEvidence(r, '0.2.12', () => false), false); // 旧版已卸掉:exe 出现就是新装的
  assert.equal(needsInstallEvidence(resolveInstall([], DEFAULT_DIR), '0.2.12', () => true), false); // 无登记:原地覆盖不一定改目录时间
});

test('elevationHint:只有"全用户安装 + 当前不是管理员"才提示,提示里点明要在 UAC 上点『是』', () => {
  const all = resolveInstall([entry()], DEFAULT_DIR);
  const hint = elevationHint(all, false);
  assert.match(hint, /需要管理员授权,请在弹出的 UAC 上点『是』/);
  assert.ok(hint.includes(PF));
  assert.equal(elevationHint(all, true), '');
  assert.equal(elevationHint(resolveInstall([perUser()], DEFAULT_DIR), false), '');
  assert.equal(elevationHint(resolveInstall([], DEFAULT_DIR), false), '');
});

test('setupArgs:登记是全用户时带上 /allusers(上一步卸载已清掉 HKLM 登记,不带的话安装器会按用户模式装);/D= 永远在最后', () => {
  assert.deepEqual(setupArgs(resolveInstall([entry()], DEFAULT_DIR)), ['/S', '/allusers', `/D=${PF}`]);
  assert.deepEqual(setupArgs(resolveInstall([perUser()], DEFAULT_DIR)), ['/S', `/D=${USER_DIR}`]);
  assert.deepEqual(setupArgs(resolveInstall([], DEFAULT_DIR)), ['/S', `/D=${DEFAULT_DIR}`]);
});

test('describeInstall:结束行写出实际核对的目录与来源(注册表 key / 默认目录)', () => {
  const all = resolveInstall([entry()], DEFAULT_DIR);
  const fromRegistry = describeInstall(all, all, DEFAULT_DIR);
  assert.ok(fromRegistry.includes(PF) && fromRegistry.includes(KEY) && fromRegistry.includes('注册表'), fromRegistry);
  const none = resolveInstall([], DEFAULT_DIR);
  const byDefault = describeInstall(none, none, DEFAULT_DIR);
  assert.ok(byDefault.includes(DEFAULT_DIR) && byDefault.includes('默认'), byDefault);
  const stale = describeInstall(resolveInstall([], all.dir), all, DEFAULT_DIR); // 安装后注册表里读不到登记:目录沿用安装前登记的那个
  assert.ok(stale.includes(PF) && stale.includes('注册表'), stale);
});

test('isEntryPoint:直接执行 = true;被测试器 import、其它文件、不存在的路径 = false', () => {
  const here = fileURLToPath(import.meta.url);
  assert.equal(isEntryPoint(here, import.meta.url), true);
  assert.equal(isEntryPoint(fileURLToPath(new URL('../install-verify.mjs', import.meta.url)), import.meta.url), false);
  assert.equal(isEntryPoint('', import.meta.url), false);
  assert.equal(isEntryPoint(join(dirname(here), 'no-such-file.xyz'), import.meta.url), false);
  if (process.platform === 'win32') { // 盘符大小写按输入原样留在 argv[1] 里,而 import.meta.url 是解析后的真实路径
    const otherCase = here.replace(/^[a-z]/i, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
    assert.notEqual(otherCase, here);
    assert.equal(isEntryPoint(otherCase, import.meta.url), true);
  }
  assert.equal(isEntryPoint(here, pathToFileURL(join(dirname(here), 'install-verify.mjs')).href), false);
});
