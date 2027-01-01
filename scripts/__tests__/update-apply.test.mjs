/** UPD1:启动安装程序的几个纯函数(apps/desktop/electron/main/update-apply.ts)。
 *  安装参数的规矩 / 「是不是所有用户的安装」的判断 / 真的启动得了(替身一律是 cmd.exe 的副本,绝不碰真安装器)。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { INSTALL_GUID, buildInstallArgs, isPerMachineInstall, launchFailureCode, launchInstaller, uiverifyMarkerPath, uiverifyStandInArgs } from '../../apps/desktop/electron/main/update-apply.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TMP = join(tmpdir(), `hmh-upd1-test-${process.pid}`);
/** os.tmpdir() 下一个带空格的子目录,里面放替身(cmd.exe 的副本,改名成像安装包)。每个用例自己建、自己删。 */
async function withStandIn(fn) {
  const dir = join(TMP, 'dir with space');
  mkdirSync(dir, { recursive: true });
  const standIn = join(dir, 'HMH-Desktop-Setup-0.0.0.test.exe');
  copyFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), standIn);
  try { return await fn({ dir, standIn, marker: join(dir, 'marker.txt') }); }
  finally { rmSync(TMP, { recursive: true, force: true }); }
}
/** 等替身退出(它十来毫秒就退,所以先看是不是已经退了),免得目录删不掉;最多等 5 秒。 */
const exitOf = (child) => new Promise((r) => {
  if (child.exitCode !== null) { r(); return; }
  child.once('exit', () => r());
  setTimeout(r, 5_000).unref();
});
const waitForFile = async (file) => { const until = Date.now() + 5_000; while (!existsSync(file) && Date.now() < until) await sleep(50); return existsSync(file); };
/** marker 的文字。cmd.exe 的副本把 echo 重定向到文件时,写出来的编码随启动它的进程变(node 下是 ANSI;Electron 应用起来之后是 UTF-16LE、不带 BOM)—— 两种都认,免得换台机器假红。 */
const markerText = (file) => { const raw = readFileSync(file); return (raw.includes(0) ? raw.toString('utf16le') : raw.toString('utf8')).trim(); };
/** 以前那种接法(只把 child 的 spawn / error 事件接成 Promise):阴性对照与「不存在的路径」都用它。 */
const settled = (child) => new Promise((resolve, reject) => { child.once('spawn', () => resolve()); child.once('error', reject); });

/* ---------- 1. buildInstallArgs:参数顺序、/D= 在最后、值不带引号、/allusers 只在 perMachine 时出现 ---------- */
const DIRS = [
  ['no spaces', 'C:\\Apps\\HMH', '/D=C:\\Apps\\HMH'],
  ['Program Files (a space in it)', 'C:\\Program Files\\HMH Desktop', '/D=C:\\Program Files\\HMH Desktop'],
  ['a trailing backslash', 'C:\\Apps\\HMH\\', '/D=C:\\Apps\\HMH\\'],
];
for (const [label, dir, last] of DIRS) {
  for (const perMachine of [true, false]) {
    test(`buildInstallArgs:${label}, perMachine=${perMachine}`, () => {
      assert.deepEqual(buildInstallArgs(dir, perMachine), ['/S', '--updated', ...(perMachine ? ['/allusers'] : []), last]);
    });
  }
}
test('buildInstallArgs: no argument is ever quoted (NSIS takes /D= as the rest of the command line)', () => {
  for (const [, dir] of DIRS) for (const perMachine of [true, false]) {
    assert.equal(buildInstallArgs(dir, perMachine).some((a) => a.includes('"')), false, `${dir} perMachine=${perMachine}`);
  }
});

/* ---------- 2. isPerMachineInstall:假 run 返回 reg query 的原样输出 ---------- */
const KEY = `HKLM\\Software\\${INSTALL_GUID}`;
const UNINSTALL = `HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${INSTALL_GUID}`;
const FOUND = (value) => ({ status: 0, stdout: `\r\n${KEY}\r\n    InstallLocation    REG_SZ    ${value}\r\n\r\n`, stderr: '' });
const UNINSTALL_THERE = { status: 0, stdout: `\r\n${UNINSTALL}\r\n    DisplayName    REG_SZ    HMH Desktop 0.2.12\r\n    UninstallString    REG_SZ    "C:\\Program Files\\HMH Desktop\\Uninstall HMH Desktop.exe" /allusers\r\n\r\n`, stderr: '' };
const NOT_FOUND = { status: 1, stdout: '', stderr: 'ERROR: The system was unable to find the specified registry key or value.\r\n' };
const byKey = (table) => (args) => {
  const hit = table.find(([key]) => args[1] === key);
  return hit === undefined ? NOT_FOUND : hit[1];
};
const PER_MACHINE = [
  ['the value is the install directory', byKey([[KEY, FOUND('C:\\Program Files\\HMH Desktop')]]), 'C:\\Program Files\\HMH Desktop', true],
  ['the value is the install directory, upper case and a trailing backslash', byKey([[KEY, FOUND('c:\\program files\\hmh desktop\\')]]), 'C:\\Program Files\\HMH Desktop', true],
  ['the install directory is upper case and has a trailing backslash', byKey([[KEY, FOUND('C:\\Program Files\\HMH Desktop')]]), 'C:\\PROGRAM FILES\\HMH DESKTOP\\', true],
  // POL1 12:登记着别的目录 = 另一处所有用户安装的那一份,不是这一份 —— 卸载项在也不算
  ['the value is another directory, but the uninstall entry is there', byKey([[KEY, FOUND('C:\\Program Files\\Other')], [UNINSTALL, UNINSTALL_THERE]]), 'C:\\Program Files\\HMH Desktop', false],
  ['the value is another directory and there is no uninstall entry', byKey([[KEY, FOUND('C:\\Users\\u\\AppData\\Local\\Programs\\HMH Desktop')]]), 'C:\\Program Files\\HMH Desktop', false],
  ['the value cannot be read (ERROR: …)', byKey([]), 'C:\\Program Files\\HMH Desktop', false],
  ['the value cannot be read (the key is missing), but the uninstall entry is there', byKey([[UNINSTALL, UNINSTALL_THERE]]), 'C:\\Program Files\\HMH Desktop', true],
  ['the value is not a path that can be compared (empty data), no uninstall entry', byKey([[KEY, { status: 0, stdout: `\r\n${KEY}\r\n    InstallLocation    REG_SZ    \r\n\r\n`, stderr: '' }]]), 'C:\\Program Files\\HMH Desktop', false],
  ['the value is empty, but the uninstall entry is there', byKey([[KEY, { status: 0, stdout: `\r\n${KEY}\r\n    InstallLocation    REG_SZ    \r\n\r\n`, stderr: '' }], [UNINSTALL, UNINSTALL_THERE]]), 'C:\\Program Files\\HMH Desktop', true],
  ['run throws', () => { throw new Error('spawnSync reg ENOENT'); }, 'C:\\Program Files\\HMH Desktop', false],
  ['reg is not there (what spawnSync returns: status null, stdout null)', () => ({ status: null, stdout: null, stderr: null, error: { code: 'ENOENT', errno: -4058, syscall: 'spawnSync reg', path: 'reg' } }), 'C:\\Program Files\\HMH Desktop', false],
  ['reg is not there (the real spawnSync on a program that does not exist)', (args) => spawnSync('hmh-no-such-reg-for-this-test', args, { encoding: 'utf8', windowsHide: true }), 'C:\\Program Files\\HMH Desktop', false],
];
for (const [label, run, dir, expected] of PER_MACHINE) {
  test(`isPerMachineInstall:${label}`, () => {
    assert.equal(isPerMachineInstall(dir, run), expected);
  });
}
test('isPerMachineInstall: asks for the two HKLM keys of the installer and nothing else', () => {
  const asked = [];
  isPerMachineInstall('C:\\Program Files\\HMH Desktop', (args) => { asked.push(args); return NOT_FOUND; });
  assert.deepEqual(asked, [['query', KEY, '/v', 'InstallLocation'], ['query', UNINSTALL]]);
});
test('isPerMachineInstall: the value is another directory → the uninstall entry is not even looked at', () => {
  const asked = [];
  const run = (args) => { asked.push(args[1]); return args[1] === KEY ? FOUND('D:\\Apps\\HMH Desktop') : UNINSTALL_THERE; };
  assert.equal(isPerMachineInstall('C:\\Program Files\\HMH Desktop', run), false);
  assert.deepEqual(asked, [KEY]);
});
test('isPerMachineInstall: the value is empty → the uninstall entry is looked at and decides', () => {
  const asked = [];
  const run = (args) => { asked.push(args[1]); return args[1] === KEY ? { status: 0, stdout: `\r\n${KEY}\r\n    InstallLocation    REG_SZ    \r\n\r\n`, stderr: '' } : UNINSTALL_THERE; };
  assert.equal(isPerMachineInstall('C:\\Program Files\\HMH Desktop', run), true);
  assert.deepEqual(asked, [KEY, UNINSTALL]);
});
test('INSTALL_GUID is the one electron-builder derives from appId dev.hmh.desktop', () => {
  assert.equal(INSTALL_GUID, '1bff16e0-8609-5e79-b1fc-2522577a0b05');
});

/* ---------- 3. 真启动(这次事故的回归):路径带空格的替身,真的被创建并跑起来 ---------- */
test('launchInstaller: spawned resolves once the process has been created', () => withStandIn(async ({ standIn, marker }) => {
  const { child, spawned } = launchInstaller(spawn, standIn, ['/c', `echo ok>"${marker}"`]);
  await spawned;
  await exitOf(child);
}));
test('launchInstaller: the marker file appears within 5 seconds', () => withStandIn(async ({ standIn, marker }) => {
  const { child } = launchInstaller(spawn, standIn, ['/c', `echo ok>"${marker}"`]);
  try { assert.equal(await waitForFile(marker), true); } finally { await exitOf(child); }
}));
test('launchInstaller: the marker says ok', () => withStandIn(async ({ standIn, marker }) => {
  const { child } = launchInstaller(spawn, standIn, ['/c', `echo ok>"${marker}"`]);
  try { await waitForFile(marker); assert.equal(markerText(marker), 'ok'); } finally { await exitOf(child); }
}));

/* ---------- 4. 阴性对照:旧写法(整条命令行当第一个参数)→ ENOENT,marker 不出现 ---------- */
const OLD_OPTIONS = { detached: true, stdio: 'ignore', windowsHide: true, shell: false, windowsVerbatimArguments: true };
test('the old form (the whole command line as the executable): spawned rejects with ENOENT', () => withStandIn(async ({ standIn, marker }) => {
  const old = spawn(`"${standIn}" /c echo ok>"${marker}"`, OLD_OPTIONS);
  await assert.rejects(settled(old), (err) => err.code === 'ENOENT');
}));
test('the old form: no marker is written', () => withStandIn(async ({ standIn, marker }) => {
  const old = spawn(`"${standIn}" /c echo ok>"${marker}"`, OLD_OPTIONS);
  await settled(old).catch(() => undefined);
  await sleep(1_500);
  assert.equal(existsSync(marker), false);
}));

/* ---------- 5. 安装包路径不存在 → reject(ENOENT),不抛未捕获异常 ---------- */
test('launchInstaller: a missing installer path rejects with ENOENT', () => withStandIn(async ({ dir }) => {
  const { spawned } = launchInstaller(spawn, join(dir, 'no-such-installer.exe'), ['/S']);
  await assert.rejects(spawned, (err) => err.code === 'ENOENT');
}));
test('launchInstaller: a missing installer path does not throw on the call itself', () => withStandIn(async ({ dir }) => {
  const { child, spawned } = launchInstaller(spawn, join(dir, 'no-such-installer.exe'), ['/S']);
  assert.equal(typeof child.once, 'function');
  await assert.rejects(spawned);
}));

/* ---------- 6. launchInstaller 交给 spawn 的东西:可执行文件只给路径,参数数组原样,选项就是那六项 ---------- */
const fakeChild = () => Object.assign(new EventEmitter(), { unref() { return this; } });
test('launchInstaller: hands spawn the installer path alone, the args as given and the six fixed options', () => {
  const calls = [];
  const args = ['/S', '--updated', '/D=C:\\Program Files\\HMH Desktop'];
  const { spawned } = launchInstaller((file, a, options) => { calls.push({ file, a, options }); return fakeChild(); }, 'C:\\Users\\u\\AppData\\Local\\Temp\\HMH-Desktop-Setup-0.2.19.exe', args);
  assert.deepEqual(calls, [{ file: 'C:\\Users\\u\\AppData\\Local\\Temp\\HMH-Desktop-Setup-0.2.19.exe', a: args, options: { detached: true, stdio: 'ignore', windowsHide: true, shell: false, windowsVerbatimArguments: true } }]);
  void spawned;
});
test('launchInstaller: spawned rejects with the error spawn reported (its code is kept)', async () => {
  const child = fakeChild();
  const { spawned } = launchInstaller(() => child, 'x.exe', ['/S']);
  child.emit('error', Object.assign(new Error('spawn x.exe EACCES'), { code: 'EACCES' }));
  await assert.rejects(spawned, (err) => err.code === 'EACCES');
});

/* ---------- 7. 启动失败时给用户看的原因 ---------- */
test('launchFailureCode: keeps the code of a spawn error', () => {
  assert.equal(launchFailureCode(Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' })), 'ENOENT');
});
test('launchFailureCode: an error without a code is shown as its text, cut to 80 characters', () => {
  assert.equal(launchFailureCode(new Error('x'.repeat(200))), `Error: ${'x'.repeat(73)}`);
});

/* ---------- 8. 验收替身的命令行:cmd.exe 的副本只认 /c,marker 里看得到它后面收到的真实参数(追加写:启动了几次,marker 里就有几份) ---------- */
test('uiverifyStandInArgs: /c + the echo line first, then the install args exactly as built', () => {
  const standIn = 'C:\\Users\\u\\AppData\\Local\\Temp\\hmh standin\\HMH-Desktop-Setup-0.0.0.test.exe';
  const real = buildInstallArgs('C:\\Program Files\\HMH Desktop', true);
  assert.deepEqual(uiverifyStandInArgs(standIn, real), ['/c', `echo ok>>"${uiverifyMarkerPath(standIn)}"`, ...real]);
});
test('uiverifyMarkerPath: a fixed name next to the stand-in', () => {
  assert.equal(uiverifyMarkerPath('C:\\t\\s dir\\HMH-Desktop-Setup-0.0.0.test.exe'), 'C:\\t\\s dir\\uiverify-installer-marker.txt');
});
test('uiverifyStandInArgs: launched for real, the marker shows ok and the install args that reached the stand-in', () => withStandIn(async ({ standIn }) => {
  const { child } = launchInstaller(spawn, standIn, uiverifyStandInArgs(standIn, buildInstallArgs('C:\\Apps\\HMH Desktop', true)));
  try {
    assert.equal(await waitForFile(uiverifyMarkerPath(standIn)), true);
    assert.equal(markerText(uiverifyMarkerPath(standIn)), `ok /S --updated /allusers /D=C:\\Apps\\HMH Desktop`);
  } finally { await exitOf(child); }
}));
test('the stand-in directory is removed after each case', () => {
  assert.equal(existsSync(TMP), false);
});
