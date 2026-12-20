/**
 * v6.1 首启智能检测(ArkTS 同构,见 tests/first-run.ts)
 * 纯归约,无副作用;探测动作在 Bootstrap.ets。
 * v7 O3-9: + 向导六步骨架纯逻辑(同构 tests/wizard-flow.ts; 基准 Windows SetupWizard.tsx)
 */
export type ProbeOutcome = 'local-share' | 'local-guide' | 'wizard' | 'keep'

export interface ProbeInput {
  localStateOk: boolean
  hmhInstalled: boolean
  hasConfig: boolean
}

export function reduceProbe(p: ProbeInput): ProbeOutcome {
  if (p.hasConfig) return 'keep'
  if (p.localStateOk) return 'local-share'
  if (p.hmhInstalled) return 'local-guide'
  return 'wizard'
}

/** FIX-20 启动三分支(Windows App.tsx 启动即连宿主: 内置/假宿主也算「已连接」):
 *  demo     = isDemo()(演示开关 或 baseUrl==='' 未配置) → 直接 startSse('') 连本地假宿主, 工具栏 / 检查器同源 ready
 *  reconnect = 已有地址 → 健康检查 + 自动重连
 *  (旧「baseUrl==='' 探本机 7788」分支: isDemo() 已覆盖 baseUrl==='', 不可达; firstRunProbe 函数保留未调用)
 *  注意: demo 只决定「主界面连哪个宿主」, 不决定「弹不弹向导」—— 首启向导见 isConfigured / shouldAutoOpenWizard。 */
export type BootPlan = 'demo' | 'reconnect'

export function bootstrapPlan(demo: boolean, baseUrl: string): BootPlan {
  if (demo || baseUrl === '') {
    return 'demo'
  }
  return 'reconnect'
}

/** LOC-F1: 「已配置」= 走完过向导(含取消 / 先体验) 或 保存过服务地址(任一满足)。
 *  Windows 基准 electron/main/index.ts L1283 getWizard().done = w.done || cfg.entry !== '' || cfg.demo;
 *  App.tsx L323-329 首启只看这个 done(done !== true 且未被抑制 → 弹向导), 与内核在不在线无关。
 *  v7 退步成因: 只看 baseUrl(=== '' 即演示), 全新安装落演示态主界面、向导不弹(v6.1 ACCEPTANCE SW1 是过的)。 */
export function isConfigured(wizardDone: boolean, baseUrl: string): boolean {
  return wizardDone || baseUrl !== ''
}

/** LOC-F1: 冷启动是否自动进向导(欢迎页)。
 *  未走完向导 且 未配置 → 弹; 已配置(取消过 / 先体验过 / 有地址, LOC-1 二次冷启动)→ 不弹直接连。
 *  内核在不在本机只影响向导走哪一页(检测页「检测到…」/ D-12 安装指引), 不影响弹不弹。 */
export function shouldAutoOpenWizard(wizardDone: boolean, baseUrl: string): boolean {
  return !isConfigured(wizardDone, baseUrl)
}

/** LOC-F1: 冷启动挂载时的最终判定(Index.aboutToAppear 调这个, 便于单测锁行为)。
 *  demoByChoice = 用户主动选了演示(内存开关: 向导「先体验」/ 设置页演示入口 / 取证通道 --ps hmhDemo 1)→ 不叠加自动向导。
 *  必须与「未配置」区分: isDemo() 把 baseUrl==='' 也算演示, 若拿它当守卫, 全新安装永远不弹(首版实测踩坑)。 */
export function autoWizardAtBoot(wizardDone: boolean, baseUrl: string, demoByChoice: boolean): boolean {
  if (demoByChoice) {
    return false
  }
  return shouldAutoOpenWizard(wizardDone, baseUrl)
}

export function bannerKey(outcome: ProbeOutcome): string | null {
  return outcome === 'local-share' ? 'wizard.bannerLocal' : null
}

export const WIZARD_OPTIONS: string[] = ['local-install', 'remote', 'demo']

export function shouldShowWizard(wizardDone: boolean, hasConfig: boolean, outcome: ProbeOutcome): boolean {
  if (wizardDone || hasConfig) return false
  return outcome === 'wizard' || outcome === 'local-guide'
}

// ---------- v7 O3-9 向导六步骨架 ----------
export type WizardPage = 'welcome' | 'detect' | 'select' | 'install' | 'config' | 'done'
export type SelectPick = 'install' | 'remote' | 'demo'
export type RemoteMode = 'remote' | 'local'
/** FIX-16 检测页单选(Windows DetectPick: use / new;深开鸿无内置内核, 不列 bundled) */
export type DetectPick = 'use' | 'new'

export const PAGE_ORDER: WizardPage[] = ['welcome', 'detect', 'select', 'install', 'config', 'done']
export const STEP_KEYS: string[] = ['wiz.stepWelcome', 'wiz.stepDetect', 'wiz.stepSelect', 'wiz.stepInstall', 'wiz.stepConfig', 'wiz.stepDone']

/** 防连点 300ms(Windows advanceGuard) */
export const ADVANCE_GUARD_MS = 300
/** 检测页停留(Windows 未找到 700ms;找到则停住不跳, FIX-16) */
export const DETECT_HOLD_MS = 700
/** 安装就绪 → 配置(Windows 600) */
export const INSTALL_DONE_HOLD_MS = 600
/** 配置页已有 Provider → 完成(Windows 500) */
export const CONFIG_SKIP_HOLD_MS = 500
export const COPIED_HOLD_MS = 1500
export const POLL_INTERVAL_MS = 2000
export const POLL_MAX = 60

export function pageIndex(p: WizardPage): number {
  return PAGE_ORDER.indexOf(p)
}

/** 步骤条状态: 当前 on / 已过 past / 未到 todo */
export function stepState(i: number, current: number): string {
  if (i === current) return 'on'
  return i < current ? 'past' : 'todo'
}

/** 上一步目标; null = 禁用(welcome / install) */
export function backTarget(p: WizardPage, detected: boolean): WizardPage | null {
  if (p === 'detect') return 'welcome'
  if (p === 'select') return detected ? 'detect' : 'welcome'
  if (p === 'config') return detected ? 'detect' : 'select'
  if (p === 'done') return 'config'
  return null
}

export function backDisabled(p: WizardPage): boolean {
  return p === 'welcome' || p === 'install'
}

/** 检测结果 → 下一页(FIX-16, Windows 1:1): 检测到 = null(停在检测页等用户选);未检测到 → 700ms 后进选择页。 */
export function afterDetect(found: boolean): WizardPage | null {
  return found ? null : 'select'
}

/** 检测页单选默认值(Windows detectChoice 初值 'use') */
export const DEFAULT_DETECT_PICK: DetectPick = 'use'

/** 检测页「下一步 / 点选项」确认(Windows confirmDetect): 使用它 → config(本机模式);仍要下载新版 → select */
export function confirmDetect(v: DetectPick): WizardPage {
  return v === 'use' ? 'config' : 'select'
}

/** 检测页地址行 = 探测入口(Windows 显示 detect.entry;不是已保存的 baseUrl) */
export function detectEntry(): string {
  return 'http://127.0.0.1:7788'
}

/** 选择路由: ① install+开始等待 / ② config(远程) / ③ done */
export function routeSelect(pick: SelectPick): WizardPage {
  if (pick === 'install') return 'install'
  if (pick === 'remote') return 'config'
  return 'done'
}

export function configModeFor(pick: SelectPick): RemoteMode {
  return pick === 'remote' ? 'remote' : 'local'
}

/** 配置页自动跳完成: local 看已有 Provider; remote 看地址非空 */
export function configCanSkip(hasProvider: boolean, mode: RemoteMode, remoteUrl: string): boolean {
  if (mode === 'remote') return remoteUrl.trim() !== ''
  return hasProvider
}

/** FIX-13 远程配置页保存用的令牌:输入框留空(含纯空白)= 保留本机已存令牌;否则用输入值。
 *  与设置 Provider 表单「API 密钥(留空=保留已存密钥)」同一规则 —— 留空不清已存令牌(否则 403)。 */
export function tokenToPersist(input: string, savedToken: string): string {
  return input.trim() === '' ? savedToken : input.trim()
}
