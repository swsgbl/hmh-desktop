/**
 * 应用内更新的最后一步:启动安装程序(UPD1)。
 * 只依赖 node,不引 electron —— 单测(scripts/__tests__/update-apply.test.mjs)直接 import。
 * 参数与权限的规矩来自 electron-builder 的 NSIS 脚本(app-builder-lib/templates/nsis/,26.15.3 读过):
 *   multiUser.nsh:/D 必须是最后一个参数、值不加引号(含空格也不加);
 *   allowOnlyOneInstallerInstance.nsh:带 --updated 时应用还在运行就先等它自己退出(约 1 秒)再动手,不带就立刻杀;
 *   installer.nsi + assistedInstaller.nsh:静默安装 + 所有用户的安装 → 安装器自己申请管理员权限(要带 /allusers)。
 */
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { dirname, join } from 'node:path';

/** electron-builder 给安装器的登记号:NsisTarget.js 里 `UUID.v5(appId, 50e065bc-3134-11e6-9bab-38c9862bdaf3)`,
 *  appId = apps/desktop/electron-builder.yml 的 `dev.hmh.desktop`。安装器把它写进
 *  `Software\<GUID>\InstallLocation` 与 `Software\Microsoft\Windows\CurrentVersion\Uninstall\<GUID>`(HKLM = 所有用户,HKCU = 仅当前用户)。 */
export const INSTALL_GUID = '1bff16e0-8609-5e79-b1fc-2522577a0b05';
const INSTALL_KEY = `HKLM\\Software\\${INSTALL_GUID}`;
const UNINSTALL_KEY = `HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${INSTALL_GUID}`;

export function buildInstallArgs(installDir: string, perMachine: boolean): string[] {
  return ['/S', '--updated', ...(perMachine ? ['/allusers'] : []), `/D=${installDir}`];
}

/** `reg query` 的原样结果(status null + stdout null = reg 本身没跑起来;错误文字随系统语言变,不要拿它判断)。 */
export interface RegQueryResult { status: number | null; stdout: string | null; stderr?: string | null; error?: Error | null }
export type RegQueryRunner = (args: string[]) => RegQueryResult;

const regQuery: RegQueryRunner = (args) => spawnSync('reg', args, { encoding: 'utf8', windowsHide: true, timeout: 5000 });
const INSTALL_LOCATION = /^[ \t]*InstallLocation[ \t]+REG_[A-Z_]+[ \t]+(.*)$/m;
const sameDir = (a: string, b: string): boolean => {
  const norm = (s: string): string => s.replace(/\\+$/, '').toLowerCase();
  return a !== '' && b !== '' && norm(a) === norm(b);
};
const query = (run: RegQueryRunner, args: string[]): RegQueryResult => {
  try { return run(args); } catch { return { status: null, stdout: null }; }
};

/** 安装目录是不是「所有用户的安装」。登记里写着这一份的目录 → 是;写着别的目录 → 不是(那是另一处的所有用户安装),
 *  卸载项在也不算;找不到、reg 不可用、出错、值为空 → 才去看卸载项(有 = 是),否则 false(安装器按「仅当前用户」装)。
 *  reg 的报错文字随系统语言变,所以只认退出码。 */
export function isPerMachineInstall(installDir: string, run: RegQueryRunner = regQuery): boolean {
  const located = INSTALL_LOCATION.exec(String(query(run, ['query', INSTALL_KEY, '/v', 'InstallLocation']).stdout ?? ''));
  const registered = located === null ? '' : (located[1] ?? '').trim();
  if (registered !== '') return sameDir(registered, installDir.trim());
  return query(run, ['query', UNINSTALL_KEY]).status === 0;
}

export type SpawnLike = (file: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

const INSTALLER_SPAWN: SpawnOptions = { detached: true, stdio: 'ignore', windowsHide: true, shell: false, windowsVerbatimArguments: true };

/** 启动安装程序:可执行文件只给路径(带空格也不要紧),参数数组原样交给安装器(windowsVerbatimArguments:不加引号、不改写,
 *  `/D=` 的值就靠它保持原样)。spawned 在进程创建成功时 resolve,创建失败时 reject(错误带 code)。
 *  旧写法把 `"路径" /S /D=…` 整条当成第一个参数 —— 那是「可执行文件名」,进程根本没被创建(ENOENT)。 */
export function launchInstaller(spawnLike: SpawnLike, installerPath: string, args: readonly string[]): { child: ChildProcess; spawned: Promise<void> } {
  const child = spawnLike(installerPath, [...args], INSTALLER_SPAWN);
  return { child, spawned: new Promise<void>((resolve, reject) => { child.once('spawn', () => resolve()); child.once('error', reject); }) };
}

/** 启动失败的原因:spawn 错误的 code(ENOENT / EACCES …);没有 code 就用错误的文字。 */
export function launchFailureCode(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code !== '' ? code : String(err).slice(0, 80);
}

/** 验收替身(HMH_DESKTOP_UIVERIFY_INSTALLER)是 cmd.exe 的副本,只认得 /c:命令行前面加一段,让替身把「ok + 它后面收到的参数」
 *  写进 marker;真实的安装参数原样跟在后面 —— marker 里看得到安装器本来会收到什么。追加写:启动了几次,marker 里就有几份。 */
export function uiverifyMarkerPath(installer: string): string {
  return join(dirname(installer), 'uiverify-installer-marker.txt');
}
export function uiverifyStandInArgs(installer: string, installArgs: readonly string[]): string[] {
  return ['/c', `echo ok>>"${uiverifyMarkerPath(installer)}"`, ...installArgs];
}
