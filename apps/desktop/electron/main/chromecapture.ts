/**
 * 桌面级截图 + 像素采样(窗口材质 / 原生窗口控制条取证)。
 *
 * webContents.capturePage 截不到 DWM 材质,也截不到系统绘制的窗口控制按钮,所以这两类断言
 * 只能走屏幕截图(PowerShell CopyFromScreen)。截图期间窗口临时置顶但不抢焦点(showInactive),
 * 被别的窗口盖住时截到的就不是本窗口——调用方应同时核对 canary(例如内容层不透明底色)。
 */
import { BrowserWindow, screen } from 'electron';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { copyFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { decodePng } from '../../../../scripts/lib/png.mjs';
import { SETTLE_MAX_FRAMES, parseTopWindows, patchesOnScreen, settle, type Rect, type ScreenWindow } from './chrome-settle.ts';

const execFileP = promisify(execFile);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * 桌面级截图的 PowerShell 源码(ASCII)。内嵌进主进程包:打包布局(app.asar)里没有
 * scripts/ 目录,按仓库相对路径找脚本只在 dev 布局下成立——这条断言在打包版曾因此
 * 从未真正执行。使用时落到系统临时目录再 -File 运行。
 */
const CAPTURE_PS = `param([int]$x, [int]$y, [int]$w, [int]$h, [string]$out)
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class HmhDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[HmhDpi]::SetProcessDPIAware() | Out-Null
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$size = New-Object System.Drawing.Size $w, $h
$g.CopyFromScreen($x, $y, 0, 0, $size)
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
`;

/** 屏幕上可见的顶层窗口,z 序从上到下,每行 hwnd|pid|left|top|width|height|title(物理像素;隐藏与 cloaked 的不列)。 */
const WINDOWS_PS = `Add-Type -TypeDefinition 'using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public class HmhTopWindows {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  public static List<string> List() {
    List<string> o = new List<string>();
    EnumProc cb = delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      int cloaked = 0;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      RECT r; GetWindowRect(h, out r);
      uint pid; GetWindowThreadProcessId(h, out pid);
      StringBuilder s = new StringBuilder(256); GetWindowTextW(h, s, 256);
      o.Add(h.ToInt64() + "|" + pid + "|" + r.L + "|" + r.T + "|" + (r.R - r.L) + "|" + (r.B - r.T) + "|" + s.ToString().Replace("|", "/"));
      return true;
    };
    EnumWindows(cb, IntPtr.Zero);
    return o;
  }
}'
[HmhTopWindows]::SetProcessDPIAware() | Out-Null
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
[HmhTopWindows]::List() | ForEach-Object { $_ }
`;

/** 脚本落系统临时目录再 -File 运行(同 CAPTURE_PS 的理由);写失败时允许下次重试。 */
function scriptRunner(name: string, source: string): () => Promise<string> {
  let ready: Promise<string> | null = null;
  return (): Promise<string> => {
    ready ??= writeFile(join(tmpdir(), name), source, 'utf8')
      .then((): string => join(tmpdir(), name), (err: unknown): never => { ready = null; throw err; });
    return ready;
  };
}
const captureScript = scriptRunner('hmh-capture-window.ps1', CAPTURE_PS);
const windowsScript = scriptRunner('hmh-top-windows.ps1', WINDOWS_PS);

export interface CaptureRect { x: number; y: number; width: number; height: number; scale: number; fresh: boolean }
export interface Rgb { r: number; g: number; b: number }
/** colors = 整张截图(隔 8px 取一点)里有几种颜色:截到的是本窗口还是别的,靠它分辨。 */
export interface ChromeSample { toolbar: Rgb; gap: Rgb; strip: Rgb; deltaStrip: number; deltaGap: number; colors: number }

/** 等页面真正可见并出了新帧:窗口被完全遮挡时 Chromium 判为 occluded 停止出帧,截到的会是旧画面。 */
async function awaitFreshFrame(win: BrowserWindow): Promise<boolean> {
  return (await win.webContents.executeJavaScript(`new Promise(function(res){
    var done = false; var t = setTimeout(function(){ if (!done) { done = true; res(false); } }, 4000);
    var n = 0;
    var step = function(){ if (done) return; if (++n >= 3) { done = true; clearTimeout(t); res(true); } else requestAnimationFrame(step); };
    var waitVisible = function(){ if (done) return; if (document.visibilityState === 'visible') requestAnimationFrame(step); else setTimeout(waitVisible, 100); };
    waitVisible();
  })`, true).catch(() => false)) === true;
}

async function runCapture(rect: Rect, out: string): Promise<void> {
  await execFileP('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', await captureScript(),
    '-x', String(rect.x), '-y', String(rect.y), '-w', String(rect.width), '-h', String(rect.height), '-out', out,
  ], { timeout: 30_000, windowsHide: true });
}

/** 截窗口区域(物理像素);scale = 物理像素 / DIP,供采样坐标换算;fresh = 截图前确认过新帧。 */
export async function captureWindow(win: BrowserWindow, out: string): Promise<CaptureRect> {
  const wasOnTop = win.isAlwaysOnTop();
  // 层级高于取证背景窗(floating):背景窗也置顶时,本窗口仍在其上
  win.setAlwaysOnTop(true, 'pop-up-menu');
  win.moveTop();
  await sleep(500);
  const fresh = await awaitFreshFrame(win);
  const rect = screen.dipToScreenRect(win, win.getBounds());
  try {
    await runCapture(rect, out);
  } finally {
    win.setAlwaysOnTop(wasOnTop);
  }
  const dip = win.getBounds();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: rect.width / Math.max(dip.width, 1), fresh };
}

function patch(img: { width: number; data: Uint8Array }, x0: number, x1: number, y0: number, y1: number): Rgb {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      r += img.data[i]!; g += img.data[i + 1]!; b += img.data[i + 2]!; n++;
    }
  }
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
}
const hex = (c: Rgb): string => '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('');
const dist = (a: Rgb, b: Rgb): number => Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);

export type ChromePatchName = 'toolbar' | 'gap' | 'strip';
export interface ChromePatch extends Rect { name: ChromePatchName }

/**
 * 取样块(DIP,相对窗口左上角;顶带 y 4..13):工具栏取中段;gap = 工具栏右侧 150px 预留区里、按钮左侧的空白
 * (应当与工具栏同色);strip = 两个窗口控制按钮交界处(无字形),两块取平均。
 */
export function chromePatches(width: number): ChromePatch[] {
  const P = (name: ChromePatchName, x: number, w: number): ChromePatch => ({ name, x, y: 4, width: w, height: 9 });
  return [P('toolbar', width * 0.4, 40), P('gap', width - 150, 8), P('strip', width - 48, 5), P('strip', width - 94, 5)];
}

export function sampleChrome(buf: Uint8Array, scale: number): ChromeSample {
  // png.mjs 的签名校验用 Buffer#equals:零拷贝转成 Buffer(不复制像素数据)
  const img = decodePng(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
  const s = Math.max(scale, 0.01);
  const byName: Record<ChromePatchName, Rgb[]> = { toolbar: [], gap: [], strip: [] };
  for (const p of chromePatches(img.width / s)) {
    byName[p.name].push(patch(img, Math.round(p.x * s), Math.round((p.x + p.width) * s), Math.round(p.y * s), Math.round((p.y + p.height) * s)));
  }
  const mean = (list: Rgb[]): Rgb => ({
    r: Math.round(list.reduce((sum, c) => sum + c.r, 0) / list.length),
    g: Math.round(list.reduce((sum, c) => sum + c.g, 0) / list.length),
    b: Math.round(list.reduce((sum, c) => sum + c.b, 0) / list.length),
  });
  const toolbar = mean(byName.toolbar);
  const gap = mean(byName.gap);
  const strip = mean(byName.strip);
  const colors = new Set<number>();
  for (let y = 0; y < img.height; y += 8) {
    for (let x = 0; x < img.width; x += 8) {
      const i = (y * img.width + x) * 4;
      colors.add((img.data[i]! << 16) | (img.data[i + 1]! << 8) | img.data[i + 2]!);
    }
  }
  return { toolbar, gap, strip, deltaStrip: dist(toolbar, strip), deltaGap: dist(toolbar, gap), colors: colors.size };
}

export function sampleChromeFile(file: string, scale: number): ChromeSample {
  return sampleChrome(new Uint8Array(readFileSync(file)), scale);
}

export function fmtChromeSample(s: ChromeSample): string {
  return `toolbar=${hex(s.toolbar)} strip=${hex(s.strip)} gap=${hex(s.gap)} deltaStrip=${s.deltaStrip.toFixed(1)} deltaGap=${s.deltaGap.toFixed(1)}`;
}

/**
 * 取证背景窗:不透明单色、盖满整个显示器、不可聚焦(不抢焦点),层级 floating —— 比本窗口(pop-up-menu)低,
 * 比屏幕上其它窗口高。亚克力档的玻璃透出的是窗口背后的东西:背后左右不均匀时,同一帧里工具栏中段与右缘
 * 就不是一个色(红过的读数:toolbar=#1a1a1a 对 strip=gap=#2e2e2e;反过来也有)。垫一块已知、均匀的底,
 * 读数才只跟产品有关。盖满显示器是因为模糊半径会把窗口边界之外的东西也算进来。
 */
const BACKDROP_COLOR = '#141414';
function openBackdrop(win: BrowserWindow): BrowserWindow {
  const b = screen.getDisplayMatching(win.getBounds()).bounds;
  const backdrop = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height, show: false, frame: false, focusable: false, skipTaskbar: true,
    hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    roundedCorners: false, backgroundColor: BACKDROP_COLOR, webPreferences: { sandbox: true, contextIsolation: true },
  });
  backdrop.setAlwaysOnTop(true, 'floating');
  backdrop.showInactive();
  return backdrop;
}

/** 屏幕上可见的顶层窗口(z 序从上到下);脚本跑不起来时返回 null。 */
export async function listTopWindows(): Promise<ScreenWindow[] | null> {
  try {
    const { stdout } = await execFileP('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', await windowsScript()], { timeout: 30_000, windowsHide: true });
    return parseTopWindows(stdout);
  } catch {
    return null;
  }
}

export interface ChromeFrame { file: string; sample: ChromeSample }
export interface ChromeSeries {
  frames: ChromeFrame[];
  /** 截第一帧之前页面在出帧。 */
  fresh: boolean;
  /** z 序在本窗口之上的其它进程的窗口;null = 枚举不出来。 */
  above: ScreenWindow[] | null;
  /** 取样块在屏幕上的位置(物理像素)。 */
  patches: Rect[];
}

/**
 * 取「窗口控制条 vs 工具栏」的一组读数:背后垫上取证背景窗,置顶后隔一段采一帧,读数稳定了就停
 * (最多 SETTLE_MAX_FRAMES 帧);最后枚举屏幕上的窗口。第 i 帧落在 out 的同名 -f<i>.png;稳定时把选中的
 * 那一帧另存为 out(排障与既有工具看的是这个名字)。
 */
export async function captureChromeSeries(win: BrowserWindow, out: string): Promise<ChromeSeries> {
  const backdrop = openBackdrop(win);
  const wasOnTop = win.isAlwaysOnTop();
  // 让底先上屏;再把本窗口挪 1px 又挪回:空闲的窗口不会因为背后的东西变了就重画,玻璃里留着的是 DWM 上一次
  // 采到的背后画面(实测:底色翻转之后读数不变)。窗口自己一动,DWM 才按现在的背后重采。
  await sleep(300);
  win.setAlwaysOnTop(true, 'pop-up-menu');
  win.moveTop();
  const home = win.getBounds();
  win.setBounds({ ...home, x: home.x + 1 });
  win.setBounds(home);
  // 层级按构造定下来:底先提到最上,本窗口再提到它上面(不靠两个层级档的相对顺序)
  backdrop.moveTop();
  win.moveTop();
  const frames: ChromeFrame[] = [];
  const series: ChromeSeries = { frames, fresh: false, above: null, patches: [] };
  let picked = -1;
  try {
    await sleep(500);
    series.fresh = await awaitFreshFrame(win);
    const rect = screen.dipToScreenRect(win, win.getBounds());
    const scale = rect.width / Math.max(win.getBounds().width, 1);
    series.patches = patchesOnScreen(chromePatches(rect.width / scale), rect, scale);
    const stem = out.replace(/\.png$/, '');
    for (let i = 0; i < SETTLE_MAX_FRAMES; i += 1) {
      if (i > 0) await sleep(250);
      const file = `${stem}-f${i + 1}.png`;
      await runCapture(rect, file);
      frames.push({ file, sample: sampleChromeFile(file, scale) });
      const s = settle(frames.map((f) => f.sample));
      if (s.kind === 'settled') { picked = s.frames - 2; break; }
    }
    series.above = await listTopWindows();
  } finally {
    win.setAlwaysOnTop(wasOnTop);
    if (!backdrop.isDestroyed()) backdrop.close();
  }
  const chosen = frames[picked];
  if (chosen !== undefined) {
    await copyFile(chosen.file, out).catch(() => undefined);
    // 从第一帧起就稳:另两帧没有信息,删掉;前面几帧还在变的那一组整组留着
    if (picked === 1) for (const f of frames) if (f !== chosen) await unlink(f.file).catch(() => undefined);
  }
  return series;
}
