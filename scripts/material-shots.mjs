/**
 * 材质取证驱动:对 HMH_DESKTOP_MATERIAL=auto|off × 浅/深 主题各跑一次应用(dev 布局、fake host),
 * 由主进程钩子(materialshots.ts)输出桌面级截图(PowerShell CopyFromScreen)到 evidence/apple-design/material/。
 *   light-acrylic.png / light-off.png / dark-acrylic.png / dark-off.png
 *   light-acrylic-by-reduce-transparency.png(应用内"减少透明度"开关 → 不透明回退)
 * 用法:node scripts/material-shots.mjs [--out <dir>]
 * 截图里窗口后面垫着彩条背景窗(scripts/material-backdrop.cjs),好让"透出桌面模糊"可辨。
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outIdx = process.argv.indexOf('--out');
const out = outIdx >= 0 ? join(root, process.argv[outIdx + 1] ?? '') : join(root, 'evidence', 'apple-design', 'material');
mkdirSync(out, { recursive: true });

const run = (theme, knob) => new Promise((resolve) => {
  const child = spawn(join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), [join(root, 'apps', 'desktop', 'dist-electron', 'main', 'index.js')], {
    cwd: join(root, 'apps', 'desktop'),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      HMH_DESKTOP_FAKE: '1',
      HMH_DESKTOP_MATERIAL: knob,
      HMH_DESKTOP_MATERIAL_SHOTS: out,
      HMH_DESKTOP_SHOTS_THEME: theme,
    },
  });
  let tail = '';
  child.stdout.on('data', (d) => {
    const s = d.toString();
    tail = (tail + s).slice(-4_000);
    for (const line of s.split(/\r?\n/)) {
      if (line.includes('MATERIAL-SHOT') || line.includes('MATERIAL-CHROME') || line.includes('hmh-desktop:material')) console.log(line.slice(0, 700));
    }
  });
  child.stderr.on('data', (d) => { tail += d.toString(); });
  child.on('exit', (code) => {
    if (code !== 0) console.error(`--- ${theme}/${knob} exited ${code}; tail ---\n${tail.slice(-1_200)}`);
    resolve(code ?? 1);
  });
  setTimeout(() => { try { child.kill(); } catch { /* already gone */ } }, 120_000);
});

const codes = [];
for (const theme of ['light', 'dark']) {
  for (const knob of ['auto', 'off']) {
    console.log(`MATERIAL-SHOTS run theme=${theme} knob=${knob}`);
    codes.push(await run(theme, knob));
  }
}
const failed = codes.filter((c) => c !== 0).length;
console.log(`MATERIAL-SHOTS SUMMARY pass=${codes.length - failed}/${codes.length} out=${out}`);
process.exit(failed === 0 ? 0 : 1);
