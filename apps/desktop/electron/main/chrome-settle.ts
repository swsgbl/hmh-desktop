/**
 * 「原生窗口控制条 vs 工具栏」取色:稳定性判定、遮挡判定与结果归类(纯函数,不起 Electron;
 * 单测 scripts/__tests__/chrome-settle.test.mjs)。
 * 桌面级截图取的是 DWM 的合成结果:窗口刚置顶 / 背景刚换的那几帧还没合成完,所以隔一段采一帧,
 * 连续几帧读数不变才取其中间那一帧。量不到(读数一直在变、取样区被别的窗口压住)与失焦都不算产品的红。
 */
export interface Rgb { r: number; g: number; b: number }
/** 一帧的三块取样:工具栏中段、右侧预留空白、窗口控制条(两个按钮交界处的平均)。 */
export interface ChromeReading { toolbar: Rgb; gap: Rgb; strip: Rgb }
export interface Rect { x: number; y: number; width: number; height: number }
/** 屏幕上的一个可见顶层窗口(物理像素)。 */
export interface ScreenWindow { hwnd: string; pid: number; title: string; rect: Rect }

export const SETTLE_RUN = 3;
export const SETTLE_TOLERANCE = 1.5;
export const SETTLE_MAX_FRAMES = 6;

const dist = (a: Rgb, b: Rgb): number => Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);

/** 截图里有多少种颜色才算截到了本窗口:真实窗口的文字与图标有几百种;被压住时整张只剩一种(后面的底或别的窗口)。 */
export const CAPTURE_MIN_COLORS = 16;

export function captureShowsWindow(distinctColors: number): boolean {
  return distinctColors >= CAPTURE_MIN_COLORS;
}

/** 一帧里工具栏与控制条 / 右侧预留空白各差多少(这一步报的读数)。 */
export function chromeDeltas(r: ChromeReading): { deltaStrip: number; deltaGap: number } {
  return { deltaStrip: dist(r.toolbar, r.strip), deltaGap: dist(r.toolbar, r.gap) };
}

/** 第一段「连续 need 帧、两两相差不超过 tol」的起点;没有就返回 null。 */
export function settledIndex<T>(frames: readonly T[], distance: (a: T, b: T) => number, need: number = SETTLE_RUN, tol: number = SETTLE_TOLERANCE): number | null {
  for (let start = 0; start + need <= frames.length; start += 1) {
    let calm = true;
    for (let i = start; i < start + need && calm; i += 1) {
      for (let j = i + 1; j < start + need; j += 1) {
        if (distance(frames[i]!, frames[j]!) > tol) {
          calm = false;
          break;
        }
      }
    }
    if (calm) return start;
  }
  return null;
}

/**
 * 两帧的读数相差多少:两个差值各差多少,取大的那个。判的是差值而不是三块的绝对色 —— 取样均值取整到整数,
 * 灰度差 1 的欧氏距离就是 1.73,按绝对色判会把正常的取整抖动报成仪器不稳;绝对色一起变时差值不变,读数就是稳的。
 */
export function frameDistance(a: ChromeReading, b: ChromeReading): number {
  const x = chromeDeltas(a);
  const y = chromeDeltas(b);
  return Math.max(Math.abs(x.deltaStrip - y.deltaStrip), Math.abs(x.deltaGap - y.deltaGap));
}

export type Settled = { kind: 'settled'; reading: ChromeReading; frames: number };
export type SettledResult = Settled | { kind: 'unstable' };

/** 连拍的结果:稳定 → 取那一段的中间一帧(用到第几帧);最多 SETTLE_MAX_FRAMES 帧还不够 → 仪器不稳。 */
export function settle(allFrames: readonly ChromeReading[]): SettledResult {
  const frames = allFrames.slice(0, SETTLE_MAX_FRAMES);
  const start = settledIndex(frames, frameDistance);
  if (start === null) return { kind: 'unstable' };
  return { kind: 'settled', reading: frames[start + Math.floor(SETTLE_RUN / 2)]!, frames: start + SETTLE_RUN };
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** 压在取样块上的窗口,按标题去重。windows 须已按 z 序从上到下、且只含在本窗口之上的那些。 */
export function occludersOf(windows: readonly ScreenWindow[], patches: readonly Rect[]): string[] {
  const names: string[] = [];
  for (const w of windows) {
    if (patches.some((p) => overlaps(w.rect, p)) && !names.includes(w.title)) names.push(w.title);
  }
  return names;
}

/**
 * z 序在本窗口(hwnd)之上的其它进程的窗口。本窗口不在列表里时返回 null(无从判断,调用方按「不知道」处理)。
 * 同进程的窗口是驱动自己的辅助窗(取证背景窗、让焦点的引导窗),不算。
 */
export function windowsAbove(list: readonly ScreenWindow[], own: string, ownPid: number): ScreenWindow[] | null {
  const at = list.findIndex((w) => w.hwnd === own);
  if (at < 0) return null;
  return list.slice(0, at).filter((w) => w.pid !== ownPid);
}

/** 枚举脚本的输出行(hwnd|pid|left|top|width|height|title;z 序从上到下)→ 结构;认不出的行跳过。 */
export function parseTopWindows(out: string): ScreenWindow[] {
  return out.split(/\r?\n/).flatMap((line) => {
    const m = /^(\d+)\|(\d+)\|(-?\d+)\|(-?\d+)\|(\d+)\|(\d+)\|(.*)$/.exec(line.trim());
    if (m === null) return [];
    return [{ hwnd: m[1]!, pid: Number(m[2]), title: m[7]!, rect: { x: Number(m[3]), y: Number(m[4]), width: Number(m[5]), height: Number(m[6]) } }];
  });
}

/** 取样块(DIP,相对窗口左上角)换到屏幕物理像素。 */
export function patchesOnScreen(patches: readonly Rect[], origin: Rect, scale: number): Rect[] {
  const r = (v: number): number => Math.round(v * scale);
  return patches.map((p) => ({ x: origin.x + r(p.x), y: origin.y + r(p.y), width: Math.max(1, r(p.x + p.width) - r(p.x)), height: Math.max(1, r(p.y + p.height) - r(p.y)) }));
}

export type ChromeMeasure =
  | { kind: 'pass'; detail: string }
  | { kind: 'fail'; detail: string }
  | { kind: 'unstable'; detail: string }
  | { kind: 'occluded'; detail: string };
export type ChromeVerdict =
  | { kind: 'pass'; detail: string }
  | { kind: 'env'; env: '失焦'; retry: true; detail: string }
  | { kind: 'env'; env: '仪器不稳' | '被某窗口挡住'; retry: false; detail: string }
  | { kind: 'fail'; detail: string };

const prefix = (m: ChromeMeasure): string => (m.kind === 'pass' ? '' : `(${m.kind}: ${m.detail})`);

/**
 * 一次量测的结果怎么算。attempt 是第几次(1 起);blurred = 这一步开头或量的时候窗口失焦了。
 * 过了 → pass;第一次没过而且失焦过 → 报环境:失焦并再量一次;读数不稳 / 取样区被压住 → 环境,不算红;
 * 第二次还没过才算红。
 */
export function judgeChrome(m: ChromeMeasure, attempt: 1 | 2, blurred: boolean): ChromeVerdict {
  if (m.kind === 'pass') return { kind: 'pass', detail: m.detail };
  if (attempt === 1 && blurred) return { kind: 'env', env: '失焦', retry: true, detail: `环境:失焦,重试一次 ${prefix(m)}` };
  if (m.kind === 'unstable') return { kind: 'env', env: '仪器不稳', retry: false, detail: `环境:仪器不稳 ${m.detail}` };
  if (m.kind === 'occluded') return { kind: 'env', env: '被某窗口挡住', retry: false, detail: `环境:被某窗口挡住 ${m.detail}` };
  return { kind: 'fail', detail: `${attempt === 2 ? '重试仍红 ' : ''}${m.detail}` };
}
