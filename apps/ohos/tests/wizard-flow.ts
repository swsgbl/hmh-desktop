/**
 * v7 O3-9 向导六步骨架(纯逻辑,与 ArkUI 零依赖;ArkTS 同构在 model/FirstRun.ets)
 *
 * 基准 = Windows SetupWizard.tsx(wtA7):
 *   PAGE_ORDER = welcome / detect / select / install / config / done
 *   back: detect→welcome; select→(检测到 ? detect : welcome); config→(检测到 ? detect : select)
 *   backDisabled: welcome / install
 *   点选项 = 选中并自动前进,300ms 内连点只改选中(advanceGuard)
 *   自动跳转:检测页未找到 → 700ms 后进选择页;安装就绪 → 600ms 后进配置;
 *            配置页已有可用 Provider → 500ms 后进完成
 *   FIX-16:检测到本机内核 → 停在检测页(与 Windows 1:1):两行结果框 + 两单选(使用它 / 仍要下载新版)
 *          +「下一步」;「使用它」= install 就绪同一路径(127.0.0.1:7788、令牌保留、立即连接)→ 配置页;
 *          「仍要下载新版」→ 选择页。深开鸿没有内置精简内核,不列第三项(D-13)。
 */
export type WizardPage = 'welcome' | 'detect' | 'select' | 'install' | 'config' | 'done'
export type SelectPick = 'install' | 'remote' | 'demo'
export type RemoteMode = 'remote' | 'local'
export type DetectPick = 'use' | 'new'

export const PAGE_ORDER: WizardPage[] = ['welcome', 'detect', 'select', 'install', 'config', 'done']

export const STEP_NAMES_ZH: string[] = ['欢迎', '检测', '选择', '安装', '配置', '完成']
export const STEP_NAMES_EN: string[] = ['Welcome', 'Detect', 'Select', 'Install', 'Config', 'Done']

/** 防连点:300ms 内重复触发只更新选中,不二次前进(Windows advanceGuard)。 */
export const ADVANCE_GUARD_MS = 300
/** 检测页停留:让「正在检测…」可见,再按结果跳转(Windows 未找到 700ms;找到则停住不跳)。 */
export const DETECT_HOLD_MS = 700
/** 安装就绪 → 配置 / 配置已有 Provider → 完成(Windows 600 / 500)。 */
export const INSTALL_DONE_HOLD_MS = 600
export const CONFIG_SKIP_HOLD_MS = 500
/** 复制钮「已复制 ✓」停留(深开鸿既有 1.5s)。 */
export const COPIED_HOLD_MS = 1500
/** 等待本机服务就绪:2s × 60(既有行为,不回退)。 */
export const POLL_INTERVAL_MS = 2000
export const POLL_MAX = 60

export function pageIndex(p: WizardPage): number {
  return PAGE_ORDER.indexOf(p)
}

/** 步骤条状态:当前 accent / 已过 secondary / 未到 fill-primary。 */
export function stepState(i: number, current: number): 'on' | 'past' | 'todo' {
  if (i === current) return 'on'
  return i < current ? 'past' : 'todo'
}

/** 上一步的目标页;返回 null = 本页禁用上一步(welcome / install)。 */
export function backTarget(p: WizardPage, detected: boolean): WizardPage | null {
  if (p === 'detect') return 'welcome'
  if (p === 'select') return detected ? 'detect' : 'welcome'
  if (p === 'config') return detected ? 'detect' : 'select'
  if (p === 'done') return 'config'
  return null
}

/** 底部左栏「上一步」是否禁用(安装进行中不回退,避免重复安装歧义)。 */
export function backDisabled(p: WizardPage): boolean {
  return p === 'welcome' || p === 'install'
}

/** 检测结果 → 下一页(FIX-16,Windows 1:1):检测到 = null(停在检测页等用户选);未检测到 → 700ms 后进选择页。 */
export function afterDetect(found: boolean): WizardPage | null {
  return found ? null : 'select'
}

/** 检测页单选默认值(Windows detectChoice 初值 'use')。 */
export const DEFAULT_DETECT_PICK: DetectPick = 'use'

/** 检测页「下一步 / 点选项」确认(Windows confirmDetect):使用它 → 配置页(本机模式);仍要下载新版 → 选择页。 */
export function confirmDetect(v: DetectPick): WizardPage {
  return v === 'use' ? 'config' : 'select'
}

/** 检测页地址行(Windows 显示探测入口 detect.entry;深开鸿探测入口固定 127.0.0.1:7788,不是已保存的 baseUrl)。 */
export function detectEntry(): string {
  return 'http://127.0.0.1:7788'
}

/** 配置页「远程模式」:选 ② 进配置页时同一页填远程地址与令牌。 */
export function configModeFor(pick: SelectPick): RemoteMode {
  return pick === 'remote' ? 'remote' : 'local'
}

/** 安装就绪后进配置页的模式:本机安装 → local(只填 Provider);远程 → remote。 */
export function routeSelect(pick: SelectPick): { page: WizardPage; startPoll: boolean } {
  if (pick === 'install') return { page: 'install', startPoll: true }
  if (pick === 'remote') return { page: 'config', startPoll: false }
  return { page: 'done', startPoll: false }
}

/** 配置页已有可用 Provider(或远程地址已就绪)→ 自动跳完成(Windows providersReady=true 500ms)。 */
export function configCanSkip(hasProvider: boolean, mode: RemoteMode, remoteUrl: string): boolean {
  if (mode === 'remote') return remoteUrl.trim() !== ''
  return hasProvider
}

/** 配置页是否显示 4 项表单(远程模式只显示地址 + 令牌两项)。 */
export function configShowsProviderForm(mode: RemoteMode): boolean {
  return mode === 'local'
}

/** 安装页标题:等待中 / 就绪 / 停止。 */
export function installTitle(polling: boolean, ready: boolean, zh: boolean): string {
  if (ready) return zh ? '安装完成' : 'Installation complete'
  if (polling) return zh ? '正在安装 hmh 内核…' : 'Installing hmh kernel…'
  return zh ? '安装 hmh 内核' : 'Install hmh kernel'
}

/** 检测页文案(FIX-16 = Windows i18n.ts L220-221 / L764-765 原文)。 */
export function detectText(detected: boolean, version: string, zh: boolean): string {
  if (!detected) return zh ? '正在检测本机 hmh 内核…' : 'Detecting the local hmh kernel…'
  const v = version !== '' ? `v${version}` : ''
  return zh ? `检测到已安装 hmharness ${v}` : `Detected hmharness ${v} already installed`
}

/** 选项路由(选 ① 安装 / ② 配置(远程) / ③ 完成)。 */
export function pickTarget(pick: SelectPick): WizardPage {
  return routeSelect(pick).page
}

/** 自动等待提示:N/60。 */
export function pollLabel(n: number, zh: boolean): string {
  return zh ? `已自动等待本机服务就绪… (${n}/${POLL_MAX})` : `Waiting for the local service… (${n}/${POLL_MAX})`
}
/** FIX-13 远程配置页保存用的令牌:输入框留空(含纯空白)= 保留本机已存令牌;否则用输入值。
 *  与设置 Provider 表单「API 密钥(留空=保留已存密钥)」同一规则 —— 留空不清已存令牌(否则 403)。 */
export function tokenToPersist(input: string, savedToken: string): string {
  return input.trim() === '' ? savedToken : input.trim()
}
