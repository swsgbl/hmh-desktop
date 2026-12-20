import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { probeModels, probeOutcomeOf, MAX_BODY_CHARS, PROBE_TIMEOUT_MS, type FetchLike, type RawResponse } from './provider-probe.ts'
import { probeFail } from './provider-presets.ts'

// LOC-F3m(2026-12-13):模型列表探测的纯逻辑 —— Windows packages/host-adapter/src/provider-probe.ts(ui/apple-design @ 1d08821)的 probeModels。
// 这里跑的是 tests/provider-probe.ts(与 model/ProviderProbe.ets 一字不差, 见最后一条)。发请求的那一层用假的;样例密钥现场用不是凭据的零件拼,不连任何服务商。
const KEY = 'sk-' + '0'.repeat(32)
const here = dirname(fileURLToPath(import.meta.url))
const lf = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')

/** 假的发请求层:记下每次被调用的地址与密钥, 按给定方式回应 */
function fakeFetch(reply: (url: string) => RawResponse | Promise<RawResponse> | never): { fetch: FetchLike; calls: Array<[string, string]> } {
  const calls: Array<[string, string]> = []
  const fetch = (url: string, apiKey: string): Promise<RawResponse> => {
    calls.push([url, apiKey])
    return new Promise<RawResponse>((resolve, reject) => {
      try { resolve(reply(url)) } catch (e) { reject(e as Object) }
    })
  }
  return { fetch, calls }
}

test('LOC-F3m 回包判定: 401 / 403 = 密钥没被接受;其它非 2xx(含跳转)= http;2xx 且认得 = ok(空列表也算)', () => {
  assert.deepEqual(probeOutcomeOf(401, ''), probeFail('auth', 401))
  assert.deepEqual(probeOutcomeOf(403, ''), probeFail('auth', 403))
  assert.deepEqual(probeOutcomeOf(500, ''), probeFail('http', 500))
  assert.deepEqual(probeOutcomeOf(404, ''), probeFail('http', 404))
  assert.deepEqual(probeOutcomeOf(302, ''), probeFail('http', 302), '跳转不跟随: 3xx 就是失败')
  assert.deepEqual(probeOutcomeOf(300, '{"data":[]}'), probeFail('http', 300), '300 也是跳转那一类: 列表形状对也不算认出来')
  assert.deepEqual(probeOutcomeOf(199, '{"data":[]}'), probeFail('http', 199), '2xx 之前的不算成功')
  assert.deepEqual(probeOutcomeOf(200, '{"data":[{"id":"b"},{"id":"a"}]}'), { ok: true, models: ['b', 'a'], reason: null, status: 0 })
  assert.deepEqual(probeOutcomeOf(200, '{"data":[]}'), { ok: true, models: [], reason: null, status: 0 })
  assert.deepEqual(probeOutcomeOf(299, '["x"]'), { ok: true, models: ['x'], reason: null, status: 0 })
})
test('LOC-F3m 回包判定: 2xx 但不是 JSON、认不出的形状、超过体量上限 = shape', () => {
  assert.equal(MAX_BODY_CHARS, 4000000, '体量上限 400 万字符(同 Windows provider-probe.ts 的 MAX_BODY_CHARS)')
  assert.deepEqual(probeOutcomeOf(200, '<html>'), probeFail('shape', 200))
  assert.deepEqual(probeOutcomeOf(200, 'null'), probeFail('shape', 200))
  assert.deepEqual(probeOutcomeOf(200, '{"object":"list","items":[]}'), probeFail('shape', 200))
  assert.deepEqual(probeOutcomeOf(200, 'x'.repeat(MAX_BODY_CHARS + 1)), probeFail('shape', 200))
  // '{"data":[]}' 是 11 个字符: 下面两条一条恰好比上限多 1、一条恰好等于上限
  assert.deepEqual(probeOutcomeOf(200, '{"data":[]}' + ' '.repeat(MAX_BODY_CHARS - 10)), probeFail('shape', 200))
  assert.deepEqual(probeOutcomeOf(200, '{"data":[]}' + ' '.repeat(MAX_BODY_CHARS - 11)), { ok: true, models: [], reason: null, status: 0 }, '恰好等于上限: 照常认')
  assert.deepEqual(probeOutcomeOf(200, '{"data":[' + JSON.stringify('m'.repeat(10)) + ']}'), { ok: true, models: ['m'.repeat(10)], reason: null, status: 0 })
})
test('LOC-F3m 探测: 只发一次 GET 到模型列表的地址、带上去掉首尾空白的密钥;结果里只有模型列表', async () => {
  const { fetch, calls } = fakeFetch(() => ({ status: 200, body: '{"data":[{"id":"glm-a"},{"id":"text-embedding-1"}]}' }))
  const r = await probeModels(fetch, ' https://api.deepseek.com/v1/ ', '  ' + KEY + '  ')
  assert.deepEqual(calls, [['https://api.deepseek.com/v1/models', KEY]])
  assert.deepEqual(r, { ok: true, models: ['glm-a', 'text-embedding-1'], reason: null, status: 0 })
  assert.equal(JSON.stringify(r).includes(KEY), false, '结果里不许有密钥')
})
test('LOC-F3m 探测: 地址不许或密钥是空的 → 一次都不发;连不上 → network;永不抛错、错误文本不进结果', async () => {
  const a = fakeFetch(() => ({ status: 200, body: '[]' }))
  assert.deepEqual([await probeModels(a.fetch, 'http://192.168.1.5:8000/v1', KEY), await probeModels(a.fetch, 'https://api.deepseek.com/v1', '   '), a.calls.length],
    [probeFail('network'), probeFail('network'), 0])
  const b = fakeFetch(() => { throw new Error('ECONNREFUSED ' + KEY) })
  const r = await probeModels(b.fetch, 'https://api.deepseek.com/v1', KEY)
  assert.deepEqual(r, probeFail('network'))
  assert.equal(JSON.stringify(r).includes(KEY), false)
  const c = fakeFetch(() => ({ status: 401, body: '{"error":"bad key ' + KEY + '"}' }))
  assert.equal(JSON.stringify(await probeModels(c.fetch, 'https://api.deepseek.com/v1', KEY)).includes(KEY), false, '回包原文不进结果')
})
test('LOC-F3m 探测: 超时(缺省 8 秒, 测试里缩短)→ timeout;之后迟到的成功不再改变结果', async () => {
  assert.equal(PROBE_TIMEOUT_MS, 8000)
  let late: ((v: RawResponse) => void) | null = null
  const { fetch } = fakeFetch(() => new Promise<RawResponse>((resolve) => { late = resolve }))
  const r = await probeModels(fetch, 'https://api.deepseek.com/v1', KEY, 30)
  assert.deepEqual(r, probeFail('timeout'))
  if (late !== null) late({ status: 200, body: '[]' })
  assert.equal(r.ok, false, '结果已经定了')
})
test('绑定:tests/provider-probe.ts 与 model/ProviderProbe.ets 一字不差(只有引入路径那一处按测试副本的规矩改写)', () => {
  const copy = lf(join(here, 'provider-probe.ts'))
  const src = lf(join(here, '..', 'entry', 'src', 'main', 'ets', 'model', 'ProviderProbe.ets'))
  assert.equal(copy.split("from './provider-presets.ts'").length - 1, 1, '副本里的引入路径')
  assert.equal(src.split("from './ProviderPresets'").length - 1, 1, '源文件里的引入路径')
  assert.equal(copy.replace("from './provider-presets.ts'", "from './ProviderPresets'"), src)
})
