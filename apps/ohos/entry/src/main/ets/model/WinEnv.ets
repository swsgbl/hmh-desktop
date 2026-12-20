/**
 * v7 O3-1 窗口环境(双端 1:1 对照表 A1/A2/A4/A12 的桥接层):
 *   - EntryAbility 把主窗口引用与"调试窗宽"(hmhWin want 参数)放在这里, 组件侧只读本模块;
 *   - A1 窗口记忆: prefs 键 `winRect` = {x,y,w,h}(JSON), 由 EntryAbility 在窗口矩形变化(去抖)与销毁时写入;
 *   - A2 最小窗口: minWidth 560 / minHeight 600(Windows 基准 minWidth 560 / minHeight 600, BrowserWindow 无系统标题栏);
 *     深开鸿主窗口多一条系统标题栏(DecorBar 实测 37px), 故窗口最小高 = 600 + 37, 保证内容区 ≥ 560×600;
 *   - A4 工具栏拖动: startMoving() 仅在 onTouch Down 回调内生效(SDK @ohos.window.d.ts L7319-7332, since 14);
 *   - A12 窗口失焦: windowEvent WINDOW_ACTIVE / WINDOW_INACTIVE → AppStorage 'winActive'(Sidebar 选中行读取)。
 * 纯桥接: 不做业务, 不打印密钥。
 */
import { window, display } from '@kit.ArkUI'
import { common } from '@kit.AbilityKit'

export class WinEnv {
  /** 主窗口(EntryAbility.onWindowStageCreate 赋值; 销毁时清空) */
  static main: window.Window | null = null
  /** v7 O3-2: Ability 上下文(⋯ 菜单「退出」terminateSelf / 「检查更新」openLink 发布页; EntryAbility 赋值) */
  static ctx: common.UIAbilityContext | null = null
  /** 调试窗宽(hmhUrl 同款 E2E 通道): aa start --ps hmhWin 1060x688 → 内容区设为 1060×688; 正式路径为空串 */
  static debugWin: string = ''
  /** 窗口装饰总高(本系统实测: resize(w,h) 请求高 → 窗口帧高 = h + 53 = 边框 8×2 + DecorBar 37;
   *  O3-1 三次实测 725→778 / 750→803 / 717→770 稳定 +53。内容区高 = 请求高; 帧底 = top + h + 53) */
  static readonly decorBarH: number = 53
  static readonly frameW: number = 10   // LOC-F3t:窗口矩形比 resize() 的入参宽出的量(本系统实测:resize(w, h) 之后 windowRect = (w + 10, h + decorBarH))
  static readonly titleBarH: number = 37   // LOC-F3t:系统标题栏的高, 在 windowRect 之内(2026-12-19 实测内容区根节点:上沿 = 矩形上沿 + 37、下沿 = 矩形下沿)。所以内容区 = (windowRect.width, windowRect.height − titleBarH);resize() 的入参 = (内容区宽 − frameW, 内容区高 − (decorBarH − titleBarH))
  static readonly minW: number = 560
  static readonly minH: number = 600
  /** 默认窗口(无记忆时): Windows 基准 1440×900, 验证机可用区仅 1164×754 → 用内容区 1150×680 的既有浮动窗 */
  static readonly defW: number = 1150
  static readonly defH: number = 680
  /** LOC-F3t: EntryAbility 挂上来的回调 —— 内容区尺寸变了(Index 的 onAreaChange 调)。本系统 win.on('windowRectChange') 回 801, 窗口级的信号收不到 */
  static resizeSink: (() => void) | null = null

  /** 解析 hmhWin 参数 "宽x高" → [w,h]; 非法返回 null */
  static parseWin(v: string): number[] | null {
    const m = v.match(/^(\d{2,4})[xX](\d{2,4})$/)
    if (m === null) {
      return null
    }
    const w = parseInt(m[1], 10)
    const h = parseInt(m[2], 10)
    if (w < 320 || h < 320) {
      return null
    }
    return [w, h]
  }

  /** 底部任务栏保守预留(验证机 KaihongOS taskbar 实测 46px; 本系统 display.availableHeight 返回整屏 800 不排任务栏,
   *  O3-1 实测窗口帧底 796 被任务栏(754)压住 → 取两者较小值作可用底界) */
  static readonly taskbarReserve: number = 46

  /** 可用区高 = min(display.availableHeight, height − 任务栏预留); >0 保证 */
  static availH(): number {
    const d = display.getDefaultDisplaySync()
    const byTaskbar = d.height - WinEnv.taskbarReserve
    const a = d.availableHeight > 0 ? d.availableHeight : d.height
    return a < byTaskbar ? a : byTaskbar
  }

  /** 把窗口矩形钳到屏内(保留既有 O1b/O2-d 钳制: 右缘/底界/左/上 + 任务栏避让), 返回 [x,y,w,h] */
  static clampToScreen(x: number, y: number, w: number, h: number): number[] {
    const d = display.getDefaultDisplaySync()
    const sw = d.width
    const shAvail: number = WinEnv.availH()
    const cw = w > sw - 8 ? sw - 8 : w
    const ch = h > shAvail ? shAvail : h
    let cx = x
    let cy = y
    if (cx + cw > sw - 4) { cx = sw - 4 - cw }
    if (cy + ch > shAvail) { cy = shAvail - ch }
    if (cx < 0) { cx = 0 }
    if (cy < 0) { cy = 0 }
    return [cx, cy, cw, ch]
  }

  /** A4: 工具栏空白区按下 → 让系统接管拖动窗口(仅 onTouch Down 内调用有效) */
  static startMove(): void {
    if (WinEnv.main !== null) {
      WinEnv.main.startMoving().catch((e: object) => console.warn('startMoving skipped: ' + JSON.stringify(e)))
    }
  }

  /** LOC-F3t:内容区尺寸变了 → 通知 EntryAbility(没挂回调时什么都不做) */
  static contentResized(): void {
    const sink = WinEnv.resizeSink
    if (sink !== null) {
      sink()
    }
  }
}
