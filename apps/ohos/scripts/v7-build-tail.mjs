// v7 build with full tail (bypass truncated tool output): writes complete log to .hm-tmp
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
const OHOS = join(HERE, '..');
const JBR = 'C:\\Program Files\\Huawei\\DevEco Studio\\jbr';
const env = { ...process.env, JAVA_HOME: JBR, PATH: JBR + '\\bin;' + process.env.PATH };
const cmd = `"${process.execPath}" "${join(OHOS, 'hvigorw.cjs')}" assembleHap --mode module -p product=default -p buildMode=debug --no-daemon`;
let out = '';
try {
  out = execSync(cmd, { cwd: OHOS, env, encoding: 'utf8', timeout: 600000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) { out = (e.stdout || '') + (e.stderr || ''); }
const clean = out.replace(/\x1b\[[0-9;]*m/g, '');
writeFileSync(join(OHOS, '.hm-tmp', 'v7-build-full.log'), clean);
const lines = clean.split('\n').filter(l => l.trim() !== '');
// tail: last 12 non-WARN-block lines
const tail = lines.filter(l => !/^WARN|Function may throw|decodeWithStream|Special handling|^\s*$/.test(l)).slice(-14);
console.log(tail.join('\n'));
const ok = /BUILD SUCCESSFUL/.test(clean);
console.log(ok ? '\n=== BUILD OK ===' : '\n=== BUILD FAILED ===');
process.exit(ok ? 0 : 1);
