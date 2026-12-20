/**
 * 阶段H 安全测试矩阵驱动:spawn electron(HMH_DESKTOP_SECURITY_TEST=1),
 * main 自跑六项探针(renderer 无 process/require、白名单桥、导航拦截、
 * window.open 拒绝、CSP、桥可用),按 exit code 判定。
 * 可选 `--user-data-dir <目录>`:userData 改用这个目录(默认是用户真实的 %APPDATA% 配置目录);不传时行为不变。
 */
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { electronArgsFor, parseDriverArgs } from './lib/driver-args.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const isolation = parseDriverArgs(process.argv.slice(2), { layout: 'dev', mode: 'fake' });
if (isolation.errors.length > 0) {
  for (const e of isolation.errors) console.error(`SECURITY-DRIVER argument error: ${e}`);
  process.exit(2);
}
// 前缀刻意不用 SECURITY-TEST:按行首挑结果行时不会把它当成一条探针
if (isolation.userDataDir !== '') console.log(`SECURITY-DRIVER user-data-dir=${isolation.userDataDir}`);
const electronExe = join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const child = spawn(electronExe, [join(root, 'apps', 'desktop'), ...electronArgsFor(isolation)], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, HMH_DESKTOP_SECURITY_TEST: '1', HMH_DESKTOP_FAKE: '1' },
});
let out = '';
child.stdout.on('data', (d) => { out += d.toString(); });
child.stderr.on('data', (d) => { out += d.toString(); });
const timer = setTimeout(() => {
  console.log('TIMEOUT');
  child.kill();
  process.exit(1);
}, 60_000);
child.on('exit', (code) => {
  clearTimeout(timer);
  const lines = out.split('\n').filter((l) => l.startsWith('SECURITY-TEST'));
  for (const l of lines) console.log(l);
  process.exit(code === 0 ? 0 : 1);
});
