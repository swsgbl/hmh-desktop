// v7 构建封装: 绕开 mise java shim, 用 DevEco 自带 JBR 打包; 不改 Windows 全局
// 用法: node scripts/v7-build.mjs   (输出 BUILD SUCCESSFUL / FAILED + 关键行)
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OHOS = join(HERE, '..');
const JBR = 'C:\\Program Files\\Huawei\\DevEco Studio\\jbr';
const HVIGOR = join(OHOS, 'hvigorw.cjs');

const env = {
  ...process.env,
  JAVA_HOME: JBR,
  // JBR 置于 PATH 最前, 压过 mise shim
  PATH: JBR + '\\bin;' + process.env.PATH,
};
const cmd = `"${process.execPath}" "${HVIGOR}" assembleHap --mode module -p product=default -p buildMode=debug --no-daemon`;
console.log('$ ' + cmd.replace(process.execPath, 'node'));
let out = '';
try {
  out = execSync(cmd, { cwd: OHOS, env, encoding: 'utf8', timeout: 600000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) {
  out = (e.stdout || '') + (e.stderr || '');
}
const clean = out.replace(/\x1b\[[0-9;]*m/g, '');
const lines = clean.split('\n');
const keep = lines.filter(l => /BUILD SUCCESSFUL|BUILD FAILED|ERROR|Error:|error:|Failed :|WARN File:.*Theme|CompileArkTS|PackageHap/.test(l) && !/Function may throw|decodeWithStream|AppStore\.ets/.test(l));
console.log(keep.slice(0, 40).join('\n'));
const ok = /BUILD SUCCESSFUL/.test(clean);
console.log(ok ? '\n=== v7-build: OK ===' : '\n=== v7-build: FAILED ===');
process.exit(ok ? 0 : 1);
