/**
 * 配置模型服务的文案(KEY1 的深开鸿侧, LOC-F3m, 2026-12-13)。
 * 基准 = Windows apps/desktop/renderer/src/i18n.ts 的 settings.setup*(ui/apple-design:KEY1 @ 1d08821;KEY3 2026-12-18 补两条
 * setupBadUrl / setupNameRule): 21 条中英文逐字相同
 * (有测试拿 Windows 的源文件逐条相减)。Windows 里带占位的 5 条是函数, 这里是「{占位}」模板加几个填充函数;
 * 英文的「N models」有单复数, 多一条 setupRecognizedOne(中文没有单复数, 两个数共用一条)。
 * 单独一张表、不并进 I18n.ets:组件里状态行的那句话(statusText)要能在宿主机上单测, 整张表也要能整份与 Windows 相减。
 * 纯数据 + 纯函数:不碰界面。与 tests/provider-setup-text.ts 一字不差(绑定测试盯着)。
 */
import { PROVIDER_PRESETS, presetLabel, ProbeStatus } from './provider-presets.ts'

const zh: Record<string, string> = {
  'setupAdd': '添加模型服务',
  'setupProvider': '服务商',
  'setupCustom': '自定义',
  'setupKeyPage': '还没有密钥?去 {name} 创建',
  'setupApiKey': 'API Key',
  'setupKeyPh': '粘贴 API Key',
  'setupModel': '模型',
  'setupModelPh': '填模型 ID',
  'setupChecking': '正在识别…',
  'setupRecognized': '已识别:{name} · {n} 个模型',
  'setupRejected': '密钥没有被 {name} 接受',
  'setupUnreachable': '没连上 {name},可以先手填模型',
  'setupUnrecognized': '没识别出来,请选择服务商',
  'setupUnsafe': '不会把密钥发到 {host}(只支持 https,或本机的 http 地址);模型请手填',
  'setupBadUrl': '接口地址看不懂(要像 https://api.example.com/v1 或 http://127.0.0.1:端口/v1 这样写)',
  'setupAdvanced': '高级',
  'setupName': '名称',
  'setupNameRule': '名称里只能用字母、数字、下划线和连字符(-)',
  'setupBaseUrl': '接口地址',
  'setupBaseUrlPh': 'https://… 或 http://127.0.0.1:端口/v1',
  'setupSave': '保存',
}

const en: Record<string, string> = {
  'setupAdd': 'Add a model provider',
  'setupProvider': 'Provider',
  'setupCustom': 'Custom',
  'setupKeyPage': 'No key yet? Create one at {name}',
  'setupApiKey': 'API Key',
  'setupKeyPh': 'Paste your API key',
  'setupModel': 'Model',
  'setupModelPh': 'Enter a model ID',
  'setupChecking': 'Detecting…',
  'setupRecognized': 'Detected: {name} · {n} models',
  // 英文的「N models」有单复数: 1 个用这条, 其余用上一条(Windows: n === 1 ? 'model' : 'models')
  'setupRecognizedOne': 'Detected: {name} · {n} model',
  'setupRejected': '{name} did not accept this key',
  'setupUnreachable': 'Could not reach {name}; you can enter a model by hand',
  'setupUnrecognized': 'Could not tell which provider this is. Choose one',
  'setupUnsafe': 'The key will not be sent to {host} (https only, or http on this computer); enter a model by hand',
  'setupBadUrl': 'Cannot read this address (write it like https://api.example.com/v1 or http://127.0.0.1:port/v1)',
  'setupAdvanced': 'Advanced',
  'setupName': 'Name',
  'setupNameRule': 'Use only letters, numbers, underscores and hyphens in the name',
  'setupBaseUrl': 'Server address',
  'setupBaseUrlPh': 'https://… or http://127.0.0.1:port/v1',
  'setupSave': 'Save',
}

/** 表里的原句(不填占位);locale 是 'en' 用英文, 其余一律中文;英文缺的那一条退回中文, 再缺退回键名(同 I18n 的 t)。 */
export function setupText(key: string, locale: string): string {
  const v = locale === 'en' ? en[key] : zh[key]
  if (v !== undefined) {
    return v
  }
  const z = zh[key]
  return z !== undefined ? z : key
}

/** 把模板里的 {name} {n} {host} 换成给的值(用不上的一位给空串)。不用 replace:替换串里的 $ 在 replace 里有特殊含义。 */
function fill(tpl: string, name: string, n: string, host: string): string {
  return tpl.split('{name}').join(name).split('{n}').join(n).split('{host}').join(host)
}

/** 取密钥那一行的链接:「还没有密钥?去 某某 创建」。 */
export function keyPageText(name: string, locale: string): string {
  return fill(setupText('setupKeyPage', locale), name, '', '')
}

/** 「已识别:某某 · N 个模型」;英文 1 个用 model、其余用 models(同 Windows)。 */
export function recognizedText(name: string, count: number, locale: string): string {
  const key = locale === 'en' && count === 1 ? 'setupRecognizedOne' : 'setupRecognized'
  return fill(setupText(key, locale), name, count.toString(), '')
}

/** 状态行说的对象:预设 → 它的界面名(随语言);自定义地址(id 为空)→ 主机名;认不出的 id → 原样(同 Windows subjectName)。 */
export function subjectName(status: ProbeStatus, locale: string): string {
  if (status.id === '') {
    return status.host
  }
  const preset = PROVIDER_PRESETS.find((p) => p.id === status.id)
  return preset !== undefined ? presetLabel(preset, locale) : status.id
}

/** 状态行的那句话:没得说 = 空串;其余按状态的种类取文案, 状态全靠文字说(不用颜色)。 */
export function statusText(status: ProbeStatus, locale: string): string {
  if (status.kind === 'idle') {
    return ''
  }
  if (status.kind === 'checking') {
    return setupText('setupChecking', locale)
  }
  if (status.kind === 'ok') {
    return recognizedText(subjectName(status, locale), status.count, locale)
  }
  if (status.kind === 'rejected') {
    return fill(setupText('setupRejected', locale), subjectName(status, locale), '', '')
  }
  if (status.kind === 'unreachable') {
    return fill(setupText('setupUnreachable', locale), subjectName(status, locale), '', '')
  }
  if (status.kind === 'unrecognized') {
    return setupText('setupUnrecognized', locale)
  }
  if (status.kind === 'unsafe') {
    // 地址解析不出主机名时主机名是空串:这时不提「不会把密钥发到 …」, 改说地址看不懂(Windows statusText 同一处)
    return status.host === '' ? setupText('setupBadUrl', locale) : fill(setupText('setupUnsafe', locale), '', '', status.host)
  }
  return ''
}
