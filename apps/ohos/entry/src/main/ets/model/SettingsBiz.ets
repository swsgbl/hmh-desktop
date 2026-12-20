/**
 * 设置页业务纯逻辑(与 tests/settings-biz.test.ts 同构)
 * #12 模型选择 / #13 审批模式 / #14 Provider / #11 @引用 chip
 */
import { ProviderRow, FsSearchHit, ProviderUpsertReq } from './Types'

export function modelChipLabel(name: string, model: string): string {
  if (model === '') {
    return name
  }
  return `${name}:${model}`
}

export function isCurrentProvider(rowName: string, rowModel: string, stateModel: string, stateChat: string): boolean {
  if (stateChat !== '' && rowName === stateChat) {
    return true
  }
  return stateModel !== '' && rowModel !== '' && rowModel === stateModel
}

export function validApproval(v: string): boolean {
  return v === 'ask' || v === 'auto'
}

export function validateProviderForm(name: string, baseUrl: string, model: string): string {
  if (name.trim() === '') {
    return 'name required'
  }
  if (baseUrl.trim() === '') {
    return 'baseUrl required'
  }
  if (model.trim() === '') {
    return 'model required'
  }
  return ''
}

export function parseProviderRows(raw: object[] | null): ProviderRow[] {
  if (raw === null) {
    return []
  }
  const out: ProviderRow[] = []
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i] as Record<string, Object>
    const n = p['name']
    if (typeof n !== 'string' || n === '') {
      continue
    }
    const m = p['model']
    const model = typeof m === 'string' ? m as string : ''
    const purposes: string[] = []
    const pu = p['purposes']
    if (pu instanceof Array) {
      const arr = pu as Object[]
      for (let j = 0; j < arr.length; j++) {
        const s = arr[j]
        if (typeof s === 'string') {
          purposes.push(s as string)
        }
      }
    }
    // O3-8: hasKey / keyTail 透传(模型服务页「密钥 ····末四」; Windows ProviderDetailDto)
    const hk = p['hasKey']
    const hasKey = typeof hk === 'boolean' ? hk as boolean : false
    const kt = p['keyTail']
    const keyTail = typeof kt === 'string' ? kt as string : ''
    out.push({ name: n as string, model: model, purposes: purposes, hasKey: hasKey, keyTail: keyTail } as ProviderRow)
  }
  return out
}

/** O3-8/FIX-10: 模型服务页密钥列文案, 与 Windows SettingsPanel.tsx L194 逐字一致:
 *  hasKey → S.hasKey(keyTail ?? '????') = '密钥 ····{末四}'(hasKeyT 模板由调用方按 locale 传入);
 *  否则「未配置密钥」(noKey)。hasKey 但末四为空 → '密钥 ····????'(Windows 的 ?? '????' 兜底) */
export function keyTailText(hasKey: boolean | undefined, tail: string | undefined, hasKeyT: string, noKey: string): string {
  if (hasKey !== true) {
    return noKey
  }
  const t4 = typeof tail === 'string' ? tail : ''
  return hasKeyT.replace('{t}', t4 === '' ? '????' : t4)
}

/** O3-8/FIX-10(第 4 项): 「保存 Provider」请求体, 与 Windows App.tsx L437 逐字段一致:
 *  providerSave(apiKey === '' ? { name, baseUrl, model } : { name, baseUrl, model, apiKey }) — apiKey 为空不带该字段(= 保留已存密钥) */
export function providerSaveBody(name: string, baseUrl: string, model: string, apiKey: string): ProviderUpsertReq {
  const body: ProviderUpsertReq = { name: name.trim(), baseUrl: baseUrl.trim(), model: model.trim() }
  if (apiKey.trim() !== '') {
    body.apiKey = apiKey.trim()
  }
  return body
}

/** O3-8/FIX-10(第 3 项): 输入框按键放行判定 — Esc 与 Ctrl 组合键不吞, 返回 false 让事件冒泡到根 onRootKey
 *  (Windows 设置面板开着时 Esc / Ctrl+, 在任何输入框内都生效, 哪怕光标在输入框里) */

/** FIX-10(第 3 项, 复验修法 a): 面板根节点按键动作 — Esc 按下 = 关; Ctrl+, 按下 = 关(Windows App.tsx L707-738: 设置开着时
 *  Ctrl+, 自身切换 = 关; 两键在输入框内亦生效)。Up 事件与非组合键 = 无动作(交输入框自身)。 */
export function panelKeyAction(code: number, ctrl: boolean, down: boolean, escCode: number, commaCode: number): string {
  if (!down) {
    return 'none'
  }
  if (code === escCode) {
    return 'close'
  }
  if (ctrl && code === commaCode) {
    return 'close'
  }
  return 'none'
}
export function inputPassThrough(code: number, ctrl: boolean, escCode: number): boolean {
  return code === escCode || ctrl
}

/** O3-8: prefs 原始值 → enterSends(Windows localStorage 'hmh.enterSends' = 'send'|'newline'; 默认 send) */
export function enterBehaviorOf(raw: string | undefined): boolean {
  return raw !== 'newline'
}

/** O3-8: Enter 键分流(Windows Composer.tsx L73-81):
 *  busy → 'send'(调用方 inject/send 不区分) / 发送模式: Shift 按住换行 / 换行模式: Ctrl 未按 = 换行 */
export function enterAction(busy: boolean, enterSends: boolean, shiftHeld: boolean, ctrlHeld: boolean): string {
  if (busy) {
    return 'send'
  }
  if (enterSends) {
    return shiftHeld ? 'newline' : 'send'
  }
  return ctrlHeld ? 'send' : 'newline'
}

/** O3-8: 分段控件回传的是显示标签(i18n),必须映射回存储值;非第一项 = 第二项(两段控件) */
export function seg2Value(label: string, firstLabel: string, first: string, second: string): string {
  return label === firstLabel ? first : second
}

/** O3-8: 三段主题控件标签 → 值 */
export function themeSegValue(label: string, sys: string, light: string): string {
  if (label === sys) {
    return 'system'
  }
  if (label === light) {
    return 'light'
  }
  return 'dark'
}

/** O3-8: 主题持久化值归一 — 只接受 light|dark,其余(含曾被误写的中文标签)→ system */
export function normTheme(raw: string | undefined): string {
  return raw === 'dark' || raw === 'light' ? raw : 'system'
}

/** O3-8: 主题值 → 分段控件选中标签 */
export function themeSegCur(th: string, sys: string, light: string, dark: string): string {
  if (th === 'dark') {
    return dark
  }
  if (th === 'light') {
    return light
  }
  return sys
}

/** O3-8: 内核页「连接失效不静默回退」判定: 配了入口(baseUrl 非空)但运行时不可达 → 必须显式提示
 *  unreachable = AppStorage sseConnected===false 且 hostLastError 非空(WorkspacePane notifySse 写入); 无入口 = 演示模式不算失效 */
export function connFail(baseUrl: string, sseConnected: boolean | undefined, lastErr: string | undefined): boolean {
  if (baseUrl === '') {
    return false
  }
  const err = typeof lastErr === 'string' ? lastErr : ''
  return sseConnected === false && err !== ''
}

export function relChipText(rel: string): string {
  if (rel.length <= 28) {
    return rel
  }
  return '…' + rel.slice(rel.length - 27)
}

export function addAttachment(list: string[], rel: string): string[] {
  // LOC-F3g(Windows App.tsx L1255):只按 rel 去重, 没有条数上限(原先封顶 5 个、第 6 个悄悄不加)
  if (rel === '' || list.indexOf(rel) >= 0) {
    return list
  }
  const out = list.slice()
  out.push(rel)
  return out
}
