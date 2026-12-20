/**
 * #12 模型选择 / #13 审批模式 / #14 Provider —— 设置页数据装配纯逻辑
 * 同构源:apps/ohos/entry/src/main/ets/model/SettingsBiz.ets
 * 契约(routes/settings.ts 实读):
 *   POST /api/model {name} → {ok, model}
 *   POST /api/config {approval:'ask'|'auto'} → {ok}
 *   POST /api/providers {name,baseUrl,model,apiKey?} → {ok,name}
 *   GET  /api/state.providers[] = [{name, model, purposes?}]
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

// ---------- 被测纯逻辑(与 ArkTS SettingsBiz 同构) ----------
interface ProviderRow { name: string; model: string; purposes: string[] }

/** #12 chip 文案:name:model(蓝本"provider+model 对"语义);无 model 降级只显 name */
export function modelChipLabel(name: string, model: string): string {
  if (model === '') return name
  return `${name}:${model}`
}

/** #12 当前高亮判定:/api/model 回读的 model 字段 == provider.model 且该 provider 是当前 chat 路由 */
export function isCurrentProvider(rowName: string, rowModel: string, stateModel: string, stateChat: string): boolean {
  if (stateChat !== '' && rowName === stateChat) return true
  return stateModel !== '' && rowModel !== '' && rowModel === stateModel
}

/** #13 审批模式值域守卫(服务端 400 'approval must be ask|auto') */
export function validApproval(v: string): boolean {
  return v === 'ask' || v === 'auto'
}

/** #14 表单校验(服务端同款:name/baseUrl/model 三必填;apiKey 可空=保留) */
export function validateProviderForm(name: string, baseUrl: string, model: string): string {
  if (name.trim() === '') return 'name required'
  if (baseUrl.trim() === '') return 'baseUrl required'
  if (model.trim() === '') return 'model required'
  return ''
}

/** #14 providers[] 解析守卫(非数组/缺 name 直接空,不抛) */
export function parseProviderRows(raw: unknown): ProviderRow[] {
  if (!Array.isArray(raw)) return []
  const out: ProviderRow[] = []
  for (const p of raw) {
    if (typeof p !== 'object' || p === null) continue
    const o = p as Record<string, unknown>
    if (typeof o['name'] !== 'string' || o['name'] === '') continue
    const model = typeof o['model'] === 'string' ? (o['model'] as string) : ''
    const purposes = Array.isArray(o['purposes'])
      ? (o['purposes'] as unknown[]).filter((x): x is string => typeof x === 'string')
      : []
    // O3-8: hasKey / keyTail 透传
    const hasKey = typeof o['hasKey'] === 'boolean' ? (o['hasKey'] as boolean) : false
    const keyTail = typeof o['keyTail'] === 'string' ? (o['keyTail'] as string) : ''
    out.push({ name: o['name'] as string, model, purposes, hasKey, keyTail })
  }
  return out
}

// ---------- O3-8 设置六页签纯逻辑 ----------
/** FIX-10: 模型服务页密钥列, 与 Windows SettingsPanel.tsx L194 S.hasKey(keyTail ?? '????') 逐字一致 */
export function keyTailText(hasKey: boolean | undefined, tail: string | undefined, hasKeyT: string, noKey: string): string {
  if (hasKey !== true) return noKey
  const t4 = typeof tail === 'string' ? tail : ''
  return hasKeyT.replace('{t}', t4 === '' ? '????' : t4)
}

/** FIX-10(第 4 项): 保存 Provider 请求体 = Windows App.tsx L437 providerSave(...); apiKey 空不带字段 */
export function providerSaveBody(name: string, baseUrl: string, model: string, apiKey: string): { name: string; baseUrl: string; model: string; apiKey?: string } {
  const body: { name: string; baseUrl: string; model: string; apiKey?: string } = { name: name.trim(), baseUrl: baseUrl.trim(), model: model.trim() }
  if (apiKey.trim() !== '') body.apiKey = apiKey.trim()
  return body
}

/** FIX-10(第 3 项, 复验修法 a): 面板根节点按键动作(同构 SettingsBiz.panelKeyAction) */
export function panelKeyAction(code: number, ctrl: boolean, down: boolean, escCode: number, commaCode: number): string {
  if (!down) { return 'none' }
  if (code === escCode) { return 'close' }
  if (ctrl && code === commaCode) { return 'close' }
  return 'none'
}

/** FIX-10(第 3 项): 输入框放行 Esc / Ctrl 组合键 */
export function inputPassThrough(code: number, ctrl: boolean, escCode: number): boolean {
  return code === escCode || ctrl
}

/** prefs 原值 → enterSends(默认 send) */
export function enterBehaviorOf(raw: string | undefined): boolean {
  return raw !== 'newline'
}

/** 内核页「连接失效不静默回退」判定 */
/** O3-8 Enter 分流(Windows Composer.tsx L77): busy 全发; 发送模式 Shift 换行; 换行模式 Ctrl 发 */
export function enterAction(busy: boolean, enterSends: boolean, shiftHeld: boolean, ctrlHeld: boolean): string {
  if (busy) return 'send'
  if (enterSends) return shiftHeld ? 'newline' : 'send'
  return ctrlHeld ? 'send' : 'newline'
}

export function connFail(baseUrl: string, sseConnected: boolean | undefined, lastErr: string | undefined): boolean {
  if (baseUrl === '') return false
  const err = typeof lastErr === 'string' ? lastErr : ''
  return sseConnected === false && err !== ''
}

// ---------- #11 @引用:搜索结果 → chip 渲染模型 ----------
interface FsSearchHit { rel: string; path: string; kind: string }

/** rel 截短显示(>28 字符取尾部,保留文件名——蓝本同款省中策略) */
export function relChipText(rel: string): string {
  if (rel.length <= 28) return rel
  return '…' + rel.slice(rel.length - 27)
}

/** 选中集去重追加(同 rel 不重复)。LOC-F3g:与产品 SettingsBiz.addAttachment 一致, 不再封顶 5 个(Windows 没有上限; 产品那一份在 locf3g-att-picker.test.ts 里验) */
export function addAttachment(list: string[], rel: string): string[] {
  if (rel === '' || list.includes(rel)) return list
  return [...list, rel]
}

// ---------- 测试 ----------
test('#12 modelChipLabel: name:model 组合与降级', () => {
  assert.equal(modelChipLabel('agnes', 'glm-4.7'), 'agnes:glm-4.7')
  assert.equal(modelChipLabel('deepseek', ''), 'deepseek')
})

test('#12 isCurrentProvider: chat 路由名优先,回退 model 匹配', () => {
  assert.ok(isCurrentProvider('agnes', 'glm-4.7', 'glm-4.7', 'agnes'))
  assert.ok(isCurrentProvider('agnes', 'glm-4.7', 'glm-4.7', ''))       // 无 chat 字段时按 model
  assert.ok(!isCurrentProvider('deepseek', 'deepseek-chat', 'glm-4.7', 'agnes'))
  assert.ok(!isCurrentProvider('x', '', 'glm-4.7', ''))                  // 空 model 永不命中
})

test('#13 validApproval: ask/auto 通过,其余拒绝', () => {
  assert.ok(validApproval('ask'))
  assert.ok(validApproval('auto'))
  assert.ok(!validApproval('yolo'))
  assert.ok(!validApproval(''))
})

test('#14 validateProviderForm: 三必填校验与服务端同序', () => {
  assert.equal(validateProviderForm('', 'http://x', 'm'), 'name required')
  assert.equal(validateProviderForm('n', '  ', 'm'), 'baseUrl required')
  assert.equal(validateProviderForm('n', 'http://x', ''), 'model required')
  assert.equal(validateProviderForm(' n ', ' http://x ', ' m '), '')
})

test('#14 parseProviderRows: 守卫畸形输入', () => {
  assert.deepEqual(parseProviderRows(null), [])
  assert.deepEqual(parseProviderRows('nope'), [])
  assert.deepEqual(parseProviderRows([null, 42, { name: '' }, { model: 'm' }]), [])
  const rows = parseProviderRows([
    { name: 'agnes', model: 'glm-4.7', purposes: ['chat'] },
    { name: 'deepseek', model: 'deepseek-chat', purposes: 'not-array' },
    { name: 'local' },
  ])
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], { name: 'agnes', model: 'glm-4.7', purposes: ['chat'], hasKey: false, keyTail: '' })
  assert.deepEqual(rows[1].purposes, [])
  assert.equal(rows[2].model, '')
})

test('O3-8 parseProviderRows: hasKey/keyTail 透传(模型服务页「密钥 ····末四」)', () => {
  const rows = parseProviderRows([
    { name: 'agnes', model: 'glm-4.7', hasKey: true, keyTail: '9f2c' },
    { name: 'nokey', model: 'm', hasKey: false },
    { name: 'badtail', model: 'm', hasKey: true, keyTail: 42 },
  ])
  assert.equal(rows[0].hasKey, true)
  assert.equal(rows[0].keyTail, '9f2c')
  assert.equal(rows[1].keyTail, '')
  assert.equal(rows[2].keyTail, '')                         // 非字符串 keyTail → ''
})

test('FIX-10 keyTailText: 与 Windows i18n.hasKey 逐字一致 — 已配「密钥 ····末四」/ 未配 noKey / 已配无末四「密钥 ····????」', () => {
  assert.equal(keyTailText(true, '9f2c', '密钥 ····{t}', '未配置密钥'), '密钥 ····9f2c')      // zh: 密钥 ····末四
  assert.equal(keyTailText(false, '9f2c', '密钥 ····{t}', '未配置密钥'), '未配置密钥')
  assert.equal(keyTailText(undefined, undefined, '密钥 ····{t}', '未配置密钥'), '未配置密钥')
  assert.equal(keyTailText(true, '', '密钥 ····{t}', '未配置密钥'), '密钥 ····????')          // Windows: keyTail ?? '????'
  assert.equal(keyTailText(true, '9f2c', 'key ····{t}', 'No key configured'), 'key ····9f2c')  // en: 小写 key
})

test('FIX-10 providerSaveBody: 与 Windows App.tsx L437 逐字段一致 — apiKey 空不带字段(保留已存密钥)', () => {
  assert.deepEqual(providerSaveBody(' n ', ' https://x/v1 ', ' m ', ''), { name: 'n', baseUrl: 'https://x/v1', model: 'm' })
  assert.ok(!('apiKey' in providerSaveBody('n', 'u', 'm', '   ')))          // 空白 = 空
  assert.deepEqual(providerSaveBody('n', 'u', 'm', ' sk '), { name: 'n', baseUrl: 'u', model: 'm', apiKey: 'sk' })
  assert.deepEqual(providerSaveBody('n', 'u', 'm', 'sk'), { name: 'n', baseUrl: 'u', model: 'm', apiKey: 'sk' })
})

test('FIX-10 inputPassThrough: Esc 与 Ctrl 组合键放行冒泡, 普通键吞', () => {
  const ESC = 2070
  assert.equal(inputPassThrough(ESC, false, ESC), true)
  assert.equal(inputPassThrough(2043, true, ESC), true)                  // Ctrl+,
  assert.equal(inputPassThrough(2054, false, ESC), false)                // Enter
  assert.equal(inputPassThrough(2017, false, ESC), false)                // 字母
})

test('FIX-10 panelKeyAction: Esc Down 关 / Ctrl+, Down 关 / Up 与普通键无动作 / Ctrl+其他键无动作', () => {
  const ESC = 2070
  const COMMA = 2043
  assert.equal(panelKeyAction(ESC, false, true, ESC, COMMA), 'close')        // Esc 按下 → 关
  assert.equal(panelKeyAction(COMMA, true, true, ESC, COMMA), 'close')     // Ctrl+, 按下 → 关
  assert.equal(panelKeyAction(ESC, false, false, ESC, COMMA), 'none')       // Up 事件不重复关
  assert.equal(panelKeyAction(COMMA, true, false, ESC, COMMA), 'none')
  assert.equal(panelKeyAction(COMMA, false, true, ESC, COMMA), 'none')     // 无 Ctrl 的 , 交给输入框
  assert.equal(panelKeyAction(2017, true, true, ESC, COMMA), 'none')       // Ctrl+其他键无动作
  assert.equal(panelKeyAction(2054, false, true, ESC, COMMA), 'none')      // Enter
})

test('O3-8 enterBehaviorOf: 默认 send, 仅 newline 关', () => {
  assert.equal(enterBehaviorOf(undefined), true)
  assert.equal(enterBehaviorOf('send'), true)
  assert.equal(enterBehaviorOf('newline'), false)
  assert.equal(enterBehaviorOf('garbage'), true)             // 非法值 → 默认
})

test('O3-8 connFail: 有入口且运行时不可达才算失效; 演示模式(无入口)不算', () => {
  assert.equal(connFail('', false, 'x'), false)              // 无入口 = 演示, 不是失效
  assert.equal(connFail('http://192.168.1.5:7788', false, '网络不可达'), true)
  assert.equal(connFail('http://192.168.1.5:7788', true, ''), false)   // 连着
  assert.equal(connFail('http://192.168.1.5:7788', false, ''), false)  // 未连但无错误(启动中) 不提示
  assert.equal(connFail('http://192.168.1.5:7788', undefined, 'x'), false) // sse 状态未知 不提示
})

test('FIX-10 bootstrap unreachable → connFail: 启动探测失败写入 hostLastError 后, 内核页必须显示连不上(非演示模式, 不静默)', () => {
  // Bootstrap.markHostUnreachable('unreachable: ...') → AppStorage sseConnected=false, hostLastError=msg
  const msg = 'unreachable: {"code":7,"message":"connect ECONNREFUSED 127.0.0.1:9"}'
  assert.equal(connFail('http://127.0.0.1:9', false, msg), true)       // 坏地址 + 失败 → 提示
  assert.equal(connFail('http://127.0.0.1:9', false, ''), false)      // 尚未探测(无错误) → 不误报
  assert.equal(connFail('', false, msg), false)                       // 演示模式(无入口) → 不算失效
  assert.equal(connFail('http://192.168.161.1:7788', true, ''), false) // 恢复后 → 提示消失
})

test('#11 relChipText: 短路径原样,长路径省中保尾', () => {
  assert.equal(relChipText('package.json'), 'package.json')
  assert.equal(relChipText('a'.repeat(40)), '…' + 'a'.repeat(27))
})

test('#11 addAttachment: 去重+空串拒绝, 没有条数上限(LOC-F3g)', () => {
  let l: string[] = []
  l = addAttachment(l, 'docs/a.md')
  assert.deepEqual(l, ['docs/a.md'])
  l = addAttachment(l, 'docs/a.md')                    // 重复
  assert.equal(l.length, 1)
  l = addAttachment(l, '')                              // 空串
  assert.equal(l.length, 1)
  l = addAttachment(l, 'b1'); l = addAttachment(l, 'b2'); l = addAttachment(l, 'b3'); l = addAttachment(l, 'b4')
  assert.equal(l.length, 5)
  l = addAttachment(l, 'b6')                            // 第 6 个照加(Windows 没有上限)
  assert.equal(l.length, 6)
})

test('O3-8 enterAction: 发送模式 Shift 换行 / 换行模式 Enter 换行 Ctrl 发送 / 运行中一律发送(注入)', () => {
  assert.equal(enterAction(false, true, false, false), 'send')     // 发送模式 Enter 发送
  assert.equal(enterAction(false, true, true, false), 'newline')   // 发送模式 Shift+Enter 换行
  assert.equal(enterAction(false, true, false, true), 'send')      // 发送模式 Ctrl+Enter 仍发送(Windows plain||withCtrl)
  assert.equal(enterAction(false, false, false, false), 'newline') // 换行模式 Enter 换行
  assert.equal(enterAction(false, false, false, true), 'send')     // 换行模式 Ctrl+Enter 发送
  assert.equal(enterAction(false, false, true, false), 'newline')  // 换行模式 Shift+Enter 换行
  assert.equal(enterAction(true, false, false, false), 'send')     // 运行中 Enter 注入
  assert.equal(enterAction(true, false, true, true), 'send')       // 运行中 Ctrl+Enter 注入
})

// ---------- O3-8 续: 分段控件标签↔值映射 / 主题归一(设备实测缺陷: 标签直传导致审批切换静默失败、主题持久化被写脏) ----------

/** 与 ArkTS SettingsBiz.seg2Value 同构 */
function seg2Value(label: string, firstLabel: string, first: string, second: string): string {
  return label === firstLabel ? first : second
}

/** 与 ArkTS SettingsBiz.themeSegValue 同构 */
function themeSegValue(label: string, sys: string, light: string): string {
  if (label === sys) return 'system'
  if (label === light) return 'light'
  return 'dark'
}

/** 与 ArkTS SettingsBiz.normTheme 同构 */
function normTheme(raw: string | undefined): string {
  return raw === 'dark' || raw === 'light' ? raw : 'system'
}

/** 与 ArkTS SettingsBiz.themeSegCur 同构 */
function themeSegCur(th: string, sys: string, light: string, dark: string): string {
  if (th === 'dark') return dark
  if (th === 'light') return light
  return sys
}

test('#15 seg2Value: 审批分段回传显示标签 ask(默认,安全) 必须映射为存储值 ask,而非把标签当值', () => {
  assert.equal(seg2Value('ask(默认,安全)', 'ask(默认,安全)', 'ask', 'auto'), 'ask')
  assert.equal(seg2Value('auto(自动批准)', 'ask(默认,安全)', 'ask', 'auto'), 'auto')
  assert.equal(seg2Value('ask (default, safe)', 'ask (default, safe)', 'ask', 'auto'), 'ask')
})

test('#16 themeSegValue/themeSegCur: 外观三段标签↔值双向映射', () => {
  assert.equal(themeSegValue('深色', '跟随系统', '浅色'), 'dark')
  assert.equal(themeSegValue('浅色', '跟随系统', '浅色'), 'light')
  assert.equal(themeSegValue('跟随系统', '跟随系统', '浅色'), 'system')
  assert.equal(themeSegValue('Dark', 'System', 'Light'), 'dark')
  assert.equal(themeSegCur('dark', '跟随系统', '浅色', '深色'), '深色')
  assert.equal(themeSegCur('light', '跟随系统', '浅色', '深色'), '浅色')
  assert.equal(themeSegCur('system', '跟随系统', '浅色', '深色'), '跟随系统')
})

test('#17 normTheme: 曾被误写的中文标签/undefined/空串 一律归一为 system,合法值原样', () => {
  assert.equal(normTheme('深色'), 'system')
  assert.equal(normTheme('浅色'), 'system')
  assert.equal(normTheme('跟随系统'), 'system')
  assert.equal(normTheme(undefined), 'system')
  assert.equal(normTheme(''), 'system')
  assert.equal(normTheme('dark'), 'dark')
  assert.equal(normTheme('light'), 'light')
  assert.equal(normTheme('system'), 'system')
})
