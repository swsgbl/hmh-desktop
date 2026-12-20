/** 结构导出 / 证据图库的 Electron 驱动:启动应用(fake host + 向导构造模式)、透传结果行、硬超时。
 *  被测逻辑全在主进程 electron/main/parity*.ts;这里只负责参数、进程与退出码。 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * @returns {Promise<number>} 应用退出码(0 = 全部界面采集成功)
 */
export function runParityDump({ surface, theme, size = '1160x696', lang = 'zh', out, layout = 'dev', gallery = false, material = 'off', timeoutMs }) {
  mkdirSync(out, { recursive: true });
  const useDev = layout === 'dev';
  const exe = useDev
    ? join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
    : join(root, 'apps', 'desktop', 'release', 'win-unpacked', 'HMH Desktop.exe');
  const args = useDev ? [join(root, 'apps', 'desktop', 'dist-electron', 'main', 'index.js')] : [];
  console.log(`PARITY-DRIVER layout=${layout} surface=${surface} theme=${theme} size=${size} lang=${lang} material=${material} out=${out}`);
  const child = spawn(exe, args, {
    cwd: join(root, 'apps', 'desktop'),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      HMH_DESKTOP_FAKE: '1',
      HMH_DESKTOP_MATERIAL: material,
      HMH_DESKTOP_UIVERIFY: '1',
      HMH_DESKTOP_UIVERIFY_MODE: 'fake',
      HMH_DESKTOP_UIVERIFY_SECTION: 'parity',
      HMH_DESKTOP_UIVERIFY_WIZARD: 'fake',
      HMH_DESKTOP_PARITY_SURFACE: surface,
      HMH_DESKTOP_PARITY_THEME: theme,
      HMH_DESKTOP_PARITY_SIZE: size,
      HMH_DESKTOP_PARITY_LANG: lang,
      HMH_DESKTOP_PARITY_OUT: out,
      ...(gallery ? { HMH_DESKTOP_PARITY_GALLERY: '1' } : {}),
    },
  });
  let tail = '';
  child.stdout.on('data', (d) => {
    const s = d.toString();
    tail = (tail + s).slice(-8_000);
    for (const line of s.split(/\r?\n/)) {
      if (line.includes('UIVERIFY') || line.includes('PARITY') || line.includes('IDLE-SAMPLE')) console.log(line.slice(0, 900));
    }
  });
  child.stderr.on('data', (d) => { tail += d.toString(); });
  const hard = setTimeout(() => { try { child.kill(); } catch { /* already gone */ } }, timeoutMs);
  return new Promise((resolve) => {
    child.on('exit', (code) => {
      clearTimeout(hard);
      if (code !== 0 && !tail.includes('UIVERIFY SUMMARY')) {
        console.error('--- parity driver: crashed before summary; stdout/stderr tail ---');
        console.error(tail.slice(-2_000));
      }
      resolve(code ?? 1);
    });
  });
}
