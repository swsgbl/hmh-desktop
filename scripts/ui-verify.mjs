/** UIVERIFY 驱动:启动 Electron(dev 或 win-unpacked),跑逐功能 UI 验收。
 *  用法:node scripts/ui-verify.mjs [--dev|--packaged] [--real|--fake] [--keep]
 *        [--user-data-dir <目录>]   可选:userData 改用这个目录(默认是用户真实的 %APPDATA% 配置目录)
 *        [--runtime <url>]          可选:只在 dev 布局 + --real 下生效,主进程附着到这个地址上已在运行的内核
 *        [--wizard]           fake + 首启安装向导构造步(伪造未配置态→内置→连上)
 *        [--wizard-detect]    real + WZ2(本机真实检测,默认共享页,只跑向导步)
 *        [--wizard-install]   real + WZ3(真实下载安装完整 CLI 到 ~/.hmharness-global)
 *        [--update-real]      任务 13-C 专用:真实更新全流程(FORCE_TAG 强制 →
 *                             atomgit 通道检查 → 后台流式下载 112MB → 就绪横幅;
 *                             不点击安装)。硬超时 20 分钟(慢速下载兜底)。
 *  两个隔离开关不传时,行为与没有它们时完全一样;传了却用不了(如 --runtime 配 --fake)直接报错退出,
 *  不悄悄忽略。默认:dev 布局 + fake 模式。输出 UIVERIFY 行,exit code 即验收结论。 */
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { electronArgsFor, parseDriverArgs, runtimeEnvFor } from './lib/driver-args.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const exeArgIdx = process.argv.indexOf('--exe');
const exeOverride = exeArgIdx >= 0 ? process.argv[exeArgIdx + 1] : '';
const useDev = process.argv.includes('--dev') || (!process.argv.includes('--packaged') && exeOverride === '');
const layout = useDev ? 'dev' : 'packaged';
const mode = process.argv.includes('--real') || process.argv.includes('--wizard-detect') || process.argv.includes('--wizard-install') ? 'real' : 'fake';
const isolation = parseDriverArgs(process.argv.slice(2), { layout, mode });
if (isolation.errors.length > 0) {
  for (const e of isolation.errors) console.error(`UIVERIFY-DRIVER argument error: ${e}`);
  process.exit(2);
}
const wizardVariant = process.argv.includes('--wizard') ? 'fake'
  : process.argv.includes('--wizard-detect') ? 'detect'
  : process.argv.includes('--wizard-install') ? 'install'
  : '';
const exe = exeOverride !== ''
  ? exeOverride
  : useDev
    ? join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
    : join(root, 'apps', 'desktop', 'release', 'win-unpacked', 'HMH Desktop.exe');
const args = [...(useDev ? [join(root, 'apps', 'desktop', 'dist-electron', 'main', 'index.js')] : []), ...electronArgsFor(isolation)];

const updateReal = process.argv.includes('--update-real');
const forgeReal = process.argv.includes('--forge-real');
const isolationNote = isolation.userDataDir === '' && isolation.runtime === '' ? ''
  : ` (user-data-dir=${isolation.userDataDir || 'default'}${isolation.runtime !== '' ? ` runtime=${isolation.runtime}` : ''})`;
console.log(`UIVERIFY-DRIVER layout=${layout} mode=${mode}${wizardVariant !== '' ? ` wizard=${wizardVariant}` : ''}${updateReal ? ' update=real' : ''}${forgeReal ? ' forge=real' : ''}${isolationNote}`);
const child = spawn(exe, args, {
  cwd: join(root, 'apps', 'desktop'),
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    ...runtimeEnvFor({ layout, mode, runtime: isolation.runtime }),
    HMH_DESKTOP_UIVERIFY: '1',
    HMH_DESKTOP_UIVERIFY_MODE: mode,
    HMH_DESKTOP_UIVERIFY_SHOTS: join(root, `ui-verify-shots-${mode}`),
    ...(wizardVariant !== '' ? { HMH_DESKTOP_UIVERIFY_WIZARD: wizardVariant, HMH_DESKTOP_WIZARD_FORCE: '1' } : {}),
    ...(process.argv.includes('--real-task') ? { HMH_DESKTOP_UIVERIFY_REAL_TASK: '1' } : {}),
    // 任务 13-C 真实更新验收:FORCE_TAG 非空 → 无视版本比较强制走更新流程
    // (dev 版本 0.2.9 == latest 0.2.9 仍下载),真实 Setup 走 atomgit 资产链。
    ...(updateReal ? { HMH_DESKTOP_UIVERIFY_UPDATE: 'real', HMH_DESKTOP_UPDATE_FORCE_TAG: 'v0.2.9' } : {}),
    // 任务 14-B 真实仓库冒烟:forge 服务绕过 fixture 直连本机 gh/ag(只读)
    ...(forgeReal ? { HMH_DESKTOP_UIVERIFY_FORGE: 'real' } : {}),
  },
});
let tail = '';
// 控制台每行截到 300 字符;没过的那一步整行打印(至多 4000)—— 红步骤的明细常常就在被截掉的那一段里(全文在 <shots>/uiverify-last.log)
const lineLimit = (line) => (line.includes('UIVERIFY FAIL') ? 4_000 : 300);
// 管道是按块来的,一行可能被切成两块:留着手尾,拼到下一块再按整行处理(整行打印的那一步才真的是整行)
let pending = '';
const emit = (line) => {
  if (line.includes('UIVERIFY') || line.includes('hmh-desktop:host') || line.includes('hmh-desktop:install') || line.includes('hmh-desktop:update')) console.log(line.slice(0, lineLimit(line)));
};
child.stdout.on('data', (d) => {
  const s = d.toString();
  tail = (tail + s).slice(-8_000);
  pending += s;
  const lines = pending.split(/\r?\n/);
  pending = lines.pop() ?? '';
  for (const line of lines) emit(line);
});
child.stderr.on('data', (d) => { tail += d.toString(); });
child.on('exit', (code) => {
  if (pending !== '') { emit(pending); pending = ''; }
  // 没有结论行就不算过:应用在跑到 SUMMARY 之前退出(哪怕退出码是 0 —— 例如更新那一步本该留在应用里却退了)或崩了,都是没验完
  const summarised = tail.includes('UIVERIFY SUMMARY');
  if (!summarised) {
    console.error(`--- ${code === 0 ? 'exited' : 'crashed'} before summary (exit code ${code}); stdout/stderr tail ---`);
    console.error(tail.slice(-2_000));
  }
  process.exit(summarised && code === 0 ? 0 : 1);
});
// 硬超时:fake 5 分钟(POL1 起完整一轮多了 5 步:上一棒实测 194 秒,再加约 30 秒,离 4 分钟的线太近);real 只读 5 分钟;real 含真实任务 8 分钟(模型回复可慢);
// 真实更新 20 分钟(112MB 慢速 CDN 兜底)
const realTask = process.argv.includes('--real-task');
const hardTimeout = updateReal ? 1_200_000
  : forgeReal ? 420_000
  : wizardVariant === 'install' ? 720_000
  : mode === 'real' ? (realTask ? 480_000 : 300_000)
  : 300_000;
setTimeout(() => { try { child.kill(); } catch {} }, hardTimeout);
