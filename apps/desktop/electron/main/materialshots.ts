/**
 * 材质取证钩子 —— HMH_DESKTOP_MATERIAL_SHOTS=<输出目录> 时,界面就绪后对材质各档位做
 * 桌面级截图(PowerShell CopyFromScreen 截窗口区域)。webContents.capturePage 截不到
 * 系统材质(材质在 DWM 层,不在网页合成层里),所以这里必须走屏幕截图。
 *
 * 流程:窗口后垫一张彩条背景窗(scripts/material-backdrop.cjs,正好盖住窗口范围),
 * 让"透出桌面模糊"可辨 → 先点掉演示模式指引(fake host 首次就绪会弹,遮住整个界面)→
 * 截当前档位 → 若 acrylic 可用,再经"减少透明度"开关路径截不透明回退并恢复 →
 * 还原本地主题偏好 → 退出。每张图同时采样"原生窗口控制条 vs 工具栏"并打印 MATERIAL-CHROME。
 * 截图期间窗口临时置顶但不抢焦点(用户的前台窗口不失焦)。
 * 主题由 HMH_DESKTOP_SHOTS_THEME=light|dark 指定;驱动:node scripts/material-shots.mjs
 */
import { app, type BrowserWindow } from 'electron';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { captureWindow, fmtChromeSample, sampleChromeFile } from './chromecapture.ts';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const here = import.meta.dirname ?? '.';
const repoRoot = join(here, '..', '..', '..', '..'); // apps/desktop/dist-electron/main → repo root

export interface MaterialShotsApi {
  materialState(): { tier: string; reduceTransparency: boolean; supported: boolean };
  setReduceTransparency(enabled: boolean): Promise<void>;
}

async function waitForHost(win: BrowserWindow): Promise<void> {
  for (let i = 0; i < 80; i++) {
    const ready = await win.webContents.executeJavaScript("!!document.querySelector('.host-dot.on')", true).catch(() => false);
    if (ready === true) return;
    await sleep(250);
  }
}

/** 点掉演示模式指引(与 UIVERIFY 同一手法:点"先用演示模式"),等它消失。 */
async function dismissGuide(win: BrowserWindow): Promise<boolean> {
  const shown = await win.webContents.executeJavaScript(`(function(){
    var g = document.querySelector('.runtime-guide');
    if (!g) return false;
    var b = [].slice.call(g.querySelectorAll('button')).find(function(x){ return /演示|demo/i.test(x.textContent); });
    if (b) b.click();
    return true;
  })()`, true).catch(() => false);
  if (shown !== true) return false;
  for (let i = 0; i < 20; i++) {
    const gone = await win.webContents.executeJavaScript("!document.querySelector('.runtime-guide')", true).catch(() => false);
    if (gone === true) return true;
    await sleep(200);
  }
  return false;
}

async function runShots(win: BrowserWindow, api: MaterialShotsApi, outDir: string, theme: 'light' | 'dark'): Promise<void> {
  await mkdir(outDir, { recursive: true });
  const prevTheme = (await win.webContents.executeJavaScript("localStorage.getItem('hmh.theme')", true)) as string | null;
  const prevPref = api.materialState().reduceTransparency;
  let backdrop: ReturnType<typeof spawn> | null = null;
  try {
    if (prevTheme !== theme) {
      await win.webContents.executeJavaScript(`localStorage.setItem('hmh.theme', ${JSON.stringify(theme)})`, true);
      const reloaded = new Promise<void>((r) => win.webContents.once('did-finish-load', () => r()));
      win.webContents.reload();
      await reloaded;
    }
    await waitForHost(win);
    await sleep(1_200);
    const guideDismissed = await dismissGuide(win);
    const b = win.getBounds();
    backdrop = spawn(process.execPath, [join(repoRoot, 'scripts', 'material-backdrop.cjs'), String(b.x), String(b.y), String(b.width), String(b.height)], { stdio: 'ignore', windowsHide: true });
    // 整个取证期间保持置顶(不抢焦点):窗口一旦被别的窗口完全遮挡,Chromium 会把它判为
    // occluded 并停止出帧,之后截到的就是切换档位前的旧画面。
    win.setAlwaysOnTop(true, 'pop-up-menu');
    win.moveTop();
    await sleep(2_200);
    win.moveTop();
    await sleep(1_200);
    const shot = async (name: string): Promise<void> => {
      const out = join(outDir, `${theme}-${name}.png`);
      const rect = await captureWindow(win, out);
      const sample = sampleChromeFile(out, rect.scale);
      const dom = (await win.webContents.executeJavaScript(`(function(){
        var cs = function(sel){ var el = document.querySelector(sel); return el ? getComputedStyle(el).backgroundColor : 'none'; };
        return JSON.stringify({ material: document.documentElement.dataset.material, html: cs('html'), titlebar: cs('.titlebar'), sidebar: cs('.sidebar') });
      })()`, true).catch(() => 'n/a')) as string;
      console.log(`MATERIAL-SHOT ${out} theme=${theme} state=${JSON.stringify(api.materialState())} rect=${JSON.stringify(rect)} guide-dismissed=${guideDismissed} dom=${dom}`);
      console.log(`MATERIAL-CHROME theme=${theme} tier=${name} ${fmtChromeSample(sample)}`);
    };
    const first = api.materialState();
    await shot(first.tier);
    if (first.tier === 'acrylic') {
      await api.setReduceTransparency(true);
      await sleep(1_600);
      await shot(`${api.materialState().tier}-by-reduce-transparency`);
      await api.setReduceTransparency(prevPref);
      await sleep(600);
    }
  } finally {
    backdrop?.kill();
    win.setAlwaysOnTop(false);
    if (prevTheme !== theme) {
      await win.webContents.executeJavaScript(prevTheme === null ? "localStorage.removeItem('hmh.theme')" : `localStorage.setItem('hmh.theme', ${JSON.stringify(prevTheme)})`, true).catch(() => undefined);
    }
    if (api.materialState().reduceTransparency !== prevPref) await api.setReduceTransparency(prevPref).catch(() => undefined);
  }
}

export function attachMaterialShots(win: BrowserWindow, api: MaterialShotsApi): void {
  const outDir = process.env.HMH_DESKTOP_MATERIAL_SHOTS ?? '';
  if (outDir === '' || app.isPackaged) return;
  const theme = process.env.HMH_DESKTOP_SHOTS_THEME === 'dark' ? 'dark' : 'light';
  const hard = setTimeout(() => { console.log('MATERIAL-SHOT TIMEOUT'); app.exit(1); }, 90_000);
  win.webContents.once('did-finish-load', () => {
    setTimeout(() => {
      void runShots(win, api, outDir, theme)
        .then(() => { clearTimeout(hard); app.exit(0); })
        .catch((err: unknown) => { console.log(`MATERIAL-SHOT error ${String(err).slice(0, 200)}`); app.exit(1); });
    }, 2_000);
  });
}
