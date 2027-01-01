import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { keyPageText, recognizedText, setupText, statusText, subjectName } from './provider-setup-text.ts'
import {
  initialState, providerSetupReducer, evPick, evKey, evBaseUrl, evProbeStart, evProbeDone, probeOk, probeFail,
  type ProbeStatus, type ProviderSetupState
} from './provider-presets.ts'

// LOC-F3m(2026-12-13):配置模型服务的文案与状态行 —— Windows apps/desktop/renderer/src/i18n.ts 的 settings.setup*(ui/apple-design @ 1d08821;
// KEY3 2026-12-18 加了 setupBadUrl / setupNameRule 两条)。
// 这里跑的是 tests/provider-setup-text.ts(与 model/ProviderSetupText.ets 一字不差, 见最后一条)。
// Windows 基准只读:G:/hmh-desktop-wtA7/apps/desktop/renderer/src/i18n.ts(第一条拿它逐条相减;后面几条的期望值是照 Windows 真实渲染手抄的,
// 抄错一个标点那一条就红)。样例密钥现场用不是凭据的零件拼,不发任何请求。
const WIN = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/i18n.ts', 'utf8').replace(/\r\n/g, '\n')
const here = dirname(fileURLToPath(import.meta.url))
const lf = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const DEEPSEEK_KEY = 'sk-' + '0'.repeat(32)

const KEYS = ['setupAdd', 'setupProvider', 'setupCustom', 'setupKeyPage', 'setupApiKey', 'setupKeyPh', 'setupModel', 'setupModelPh', 'setupChecking',
  'setupRecognized', 'setupRejected', 'setupUnreachable', 'setupUnrecognized', 'setupUnsafe', 'setupBadUrl', 'setupAdvanced', 'setupName',
  'setupNameRule', 'setupBaseUrl', 'setupBaseUrlPh',
  // OKEY5(2026-12-31):「免费开始」与三步的 9 条(这边的表插在 setupSave 前面;Windows i18n.ts L353-362 / L960-968)
  'setupFreeTitle', 'setupFreeIntro', 'setupFreeBadge', 'setupStep1', 'setupStep2', 'setupStep3', 'setupStep3Wizard', 'setupOther', 'setupDefaultFree',
  'setupSave']
/** Windows 的 settings.setup*:按行取原文;带占位的几条取反引号里的那一串(${x} 换成 {x};英文 model / models 的单复数按「两个数」拆开) */
function winStrings(key: string, nth: number): string[] {
  const lines = WIN.split('\n').filter((l) => l.trimStart().startsWith(key + ':'))
  assert.equal(lines.length, 2, `Windows i18n.ts 里 ${key} 应恰好 2 处(zh / en)`)
  const l = lines[nth]
  const plain = new RegExp('^\\s*' + key + ": '(.*)',$").exec(l)
  if (plain !== null) {
    return [plain[1]]
  }
  const tpl = new RegExp('^\\s*' + key + ': \\(.*\\): string => `(.*)`,$').exec(l)
  assert.ok(tpl !== null, `Windows 里 ${key} 这一行认不出: ${l}`)
  const body = tpl![1]
  if (key === 'setupRecognized') {
    if (nth === 0) {
      assert.equal(body, '已识别:${name} · ${n} 个模型', 'Windows 中文 setupRecognized 的表达式变了')
      return ['已识别:{name} · {n} 个模型']
    }
    assert.equal(body, "Detected: ${name} · ${n} ${n === 1 ? 'model' : 'models'}", `Windows 英文 setupRecognized 的表达式变了: ${body}`)
    return ['Detected: {name} · {n} models', 'Detected: {name} · {n} model']
  }
  return [body.split('${name}').join('{name}').split('${host}').join('{host}').split('${model}').join('{model}')]
}

const st = (kind: string, id: string, host: string, count: number): ProbeStatus => ({ kind, id, host, count })

/** 走真实的状态机到某个状态(事件照 Windows 的用法派发), 返回那一刻的状态行 */
function textAfter(locale: string, ...events: Parameters<typeof providerSetupReducer>[1][]): string {
  let s: ProviderSetupState = initialState()
  for (const e of events) {
    s = providerSetupReducer(s, e)
  }
  return statusText(s.status, locale)
}
const OK2 = probeOk(['deepseek-v4-pro', 'deepseek-flash'])

test('LOC-F3m 文案: 30 条中英文与 Windows i18n.ts 的 settings.setup* 逐字相同(带占位的按模板比, 英文单复数拆两条)', () => {
  assert.equal(KEYS.length, 30, 'Windows KEY1 的 settings.setup* 是 19 条, KEY3 加了 2 条, KEY5 加了 9 条')
  for (const key of KEYS) {
    const zh = winStrings(key, 0)
    const en = winStrings(key, 1)
    assert.equal(setupText(key, 'zh'), zh[0], `zh ${key}`)
    assert.equal(setupText(key, 'en'), en[0], `en ${key}`)
    if (en.length === 2) {
      assert.equal(zh.length, 1, `${key}: 中文没有单复数`)
      assert.equal(setupText('setupRecognizedOne', 'en'), en[1], 'en setupRecognizedOne')
    }
  }
})

test('LOC-F3m 文案: 表里没有多出来的条目 —— 产品文件里 zh 30 行、en 31 行(多的那一行是英文单复数)', () => {
  const src = lf(join(here, '..', 'entry', 'src', 'main', 'ets', 'model', 'ProviderSetupText.ets'))
  const zhAt = src.indexOf('const zh: Record<string, string> = {')
  const enAt = src.indexOf('const en: Record<string, string> = {')
  const end = src.indexOf('\n}\n', enAt)
  assert.ok(zhAt > 0 && enAt > zhAt && end > enAt, '两张表的位置不对')
  const rows = (seg: string): string[] => seg.split('\n').filter((l) => /^  'setup/.test(l))
  const zhRows = rows(src.slice(zhAt, enAt))
  const enRows = rows(src.slice(enAt, end))
  assert.equal(zhRows.length, 30, 'zh 应 30 行')
  assert.equal(enRows.length, 31, 'en 应 31 行')
  for (const l of zhRows.concat(enRows)) {
    assert.match(l, /^  '(setup\w+)': '[^'\\]*',$/, `表里有一行不是「键: 串」: ${l}`)
  }
  const names = enRows.map((l) => /'(setup\w+)'/.exec(l)![1])
  const want = KEYS.slice()
  want.splice(want.indexOf('setupRecognized') + 1, 0, 'setupRecognizedOne')
  assert.deepEqual(names, want, 'en 的键 = Windows 的 30 条同序, 单复数那一条紧跟在 setupRecognized 后面')
  assert.equal(names.length, 31)
})

test('LOC-F3m 文案: setupText 的退路 —— 不认得的键原样返回;不是 en 的 locale 一律中文;单复数那一条只有英文有, 中文的「1 个」照用复数那一句', () => {
  assert.equal(setupText('setupNoSuchKey', 'zh'), 'setupNoSuchKey')
  assert.equal(setupText('setupNoSuchKey', 'en'), 'setupNoSuchKey')
  assert.equal(setupText('setupRecognizedOne', 'zh'), 'setupRecognizedOne', '中文表里没有这一条(中文不问它要)')
  assert.equal(setupText('setupSave', 'zh-CN'), '保存', '不是 en 的 locale 一律中文')
  assert.equal(setupText('setupSave', 'en'), 'Save')
})

test('LOC-F3m 文案: 取密钥链接与「已识别」两句(照 Windows 真实渲染手抄的期望值)', () => {
  assert.equal(keyPageText('DeepSeek', 'zh'), '还没有密钥?去 DeepSeek 创建')
  assert.equal(keyPageText('DeepSeek', 'en'), 'No key yet? Create one at DeepSeek')
  assert.equal(recognizedText('DeepSeek', 2, 'zh'), '已识别:DeepSeek · 2 个模型')
  assert.equal(recognizedText('DeepSeek', 1, 'zh'), '已识别:DeepSeek · 1 个模型')
  assert.equal(recognizedText('DeepSeek', 2, 'en'), 'Detected: DeepSeek · 2 models')
  assert.equal(recognizedText('DeepSeek', 1, 'en'), 'Detected: DeepSeek · 1 model')
})

test('LOC-F3m 文案: 状态行按状态的种类取句 —— 空闲 / 识别中 / 认出来了 / 密钥被拒 / 没连上', () => {
  assert.equal(textAfter('zh'), '', '还没动: 空串')
  assert.equal(textAfter('en'), '', '还没动: 空串')
  assert.equal(textAfter('zh', evPick('deepseek'), evKey(DEEPSEEK_KEY)), '', '密钥填了但还没探: 仍是空串')
  const checking = [evPick('deepseek'), evKey(DEEPSEEK_KEY), evProbeStart()]
  assert.equal(textAfter('zh', ...checking), '正在识别…')
  assert.equal(textAfter('en', ...checking), 'Detecting…')
  const doneOk = [...checking, evProbeDone(DEEPSEEK_KEY, 'deepseek', [{ id: 'deepseek', result: OK2 }])]
  assert.equal(textAfter('zh', ...doneOk), '已识别:DeepSeek · 2 个模型')
  assert.equal(textAfter('en', ...doneOk), 'Detected: DeepSeek · 2 models')
  const rejected = [...checking, evProbeDone(DEEPSEEK_KEY, 'deepseek', [{ id: 'deepseek', result: probeFail('auth', 401) }])]
  assert.equal(textAfter('zh', ...rejected), '密钥没有被 DeepSeek 接受')
  assert.equal(textAfter('en', ...rejected), 'DeepSeek did not accept this key')
  const unreachable = [...checking, evProbeDone(DEEPSEEK_KEY, 'deepseek', [{ id: 'deepseek', result: probeFail('network') }])]
  assert.equal(textAfter('zh', ...unreachable), '没连上 DeepSeek,可以先手填模型')
  assert.equal(textAfter('en', ...unreachable), 'Could not reach DeepSeek; you can enter a model by hand')
})

test('LOC-F3m 文案: 认不出密钥是哪一家 / 地址不许探测(带主机名)两句', () => {
  const unrecognized = [evKey('not-a-key-shape-0000000000'), evProbeStart()]
  assert.equal(textAfter('zh', ...unrecognized), '没识别出来,请选择服务商')
  assert.equal(textAfter('en', ...unrecognized), 'Could not tell which provider this is. Choose one')
  const unsafe = [evPick('custom'), evKey(DEEPSEEK_KEY), evBaseUrl('http://192.168.1.5:8000/v1'), evProbeStart()]
  assert.equal(textAfter('zh', ...unsafe), '不会把密钥发到 192.168.1.5:8000(只支持 https,或本机的 http 地址);模型请手填')
  assert.equal(textAfter('en', ...unsafe), 'The key will not be sent to 192.168.1.5:8000 (https only, or http on this computer); enter a model by hand')
})

test('LOC-F3m 文案: 自定义地址说的对象是主机名;自动识别出来说的是那一家的名字', () => {
  const custom = [evPick('custom'), evKey(DEEPSEEK_KEY), evBaseUrl('http://127.0.0.1:5099/v1'), evProbeStart(),
    evProbeDone(DEEPSEEK_KEY, 'custom', [{ id: 'custom', result: probeFail('auth', 401) }])]
  assert.equal(textAfter('zh', ...custom), '密钥没有被 127.0.0.1:5099 接受')
  assert.equal(textAfter('en', ...custom), '127.0.0.1:5099 did not accept this key')
  const auto = [evKey(DEEPSEEK_KEY), evProbeStart(), evProbeDone(DEEPSEEK_KEY, null, [{ id: 'deepseek', result: OK2 }])]
  assert.equal(textAfter('zh', ...auto), '已识别:DeepSeek · 2 个模型')
})

test('LOC-F3m 文案: subjectName —— 预设随语言;id 为空说主机;认不出的 id 原样;主机名里的 $ 不被当成替换符', () => {
  assert.equal(subjectName(st('rejected', 'qwen', '', 0), 'zh'), '通义千问')
  assert.equal(subjectName(st('rejected', 'qwen', '', 0), 'en'), 'Qwen')
  assert.equal(subjectName(st('unsafe', '', 'example.com', 0), 'zh'), 'example.com')
  assert.equal(subjectName(st('ok', 'no-such-provider', '', 1), 'zh'), 'no-such-provider')
  assert.equal(statusText(st('unsafe', '', 'a$b.c', 0), 'zh'), '不会把密钥发到 a$b.c(只支持 https,或本机的 http 地址);模型请手填')
  assert.equal(statusText(st('rejected', '', "$' `x", 0), 'en'), "$' `x did not accept this key")
  assert.equal(statusText(st('something-new', '', '', 0), 'zh'), '', '没见过的种类: 空串(不抛错)')
})

test('LOC-F3m KEY3 文案: 地址解析不出主机名(主机名是空串)→ 状态行说「接口地址看不懂」, 不再提「不会把密钥发到 …」;走真实的状态机也一样', () => {
  assert.equal(statusText(st('unsafe', '', '', 0), 'zh'), '接口地址看不懂(要像 https://api.example.com/v1 或 http://127.0.0.1:端口/v1 这样写)')
  assert.equal(statusText(st('unsafe', '', '', 0), 'en'), 'Cannot read this address (write it like https://api.example.com/v1 or http://127.0.0.1:port/v1)')
  assert.equal(statusText(st('unsafe', '', 'a$b.c', 0), 'zh'), '不会把密钥发到 a$b.c(只支持 https,或本机的 http 地址);模型请手填', '主机名不是空串: 照旧')
  assert.equal(textAfter('zh', evPick('custom'), evKey(DEEPSEEK_KEY), evBaseUrl('not a url'), evProbeStart()),
    '接口地址看不懂(要像 https://api.example.com/v1 或 http://127.0.0.1:端口/v1 这样写)')
  assert.equal(textAfter('en', evPick('custom'), evKey(DEEPSEEK_KEY), evBaseUrl('http://'), evProbeStart()),
    'Cannot read this address (write it like https://api.example.com/v1 or http://127.0.0.1:port/v1)')
  assert.equal(setupText('setupNameRule', 'zh'), '名称里只能用字母、数字、下划线和连字符(-)')
  assert.equal(setupText('setupNameRule', 'en'), 'Use only letters, numbers, underscores and hyphens in the name')
})

test('绑定: tests/provider-setup-text.ts 与 model/ProviderSetupText.ets 一字不差(只有引入路径那一行按测试前的名字改写)', () => {
  const copy = lf(join(here, 'provider-setup-text.ts'))
  const src = lf(join(here, '..', 'entry', 'src', 'main', 'ets', 'model', 'ProviderSetupText.ets'))
  assert.equal(copy.split('\n').length, src.split('\n').length, '行数不同')
  const a = copy.split('\n')
  const b = src.split('\n')
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      diff++
      assert.equal(b[i], "import { PROVIDER_PRESETS, presetLabel, ProbeStatus } from './ProviderPresets'", `第 ${i + 1} 行不同, 且不是引入那一行`)
      assert.equal(a[i], "import { PROVIDER_PRESETS, presetLabel, ProbeStatus } from './provider-presets.ts'", `第 ${i + 1} 行的引入写法不对`)
    }
  }
  assert.equal(diff, 1, '只应有引入那一行不同')
})
