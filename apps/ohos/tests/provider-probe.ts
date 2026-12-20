/**
 * 模型列表探测(KEY1 的深开鸿侧, LOC-F3m, 2026-12-13)。
 * 基准 = Windows packages/host-adapter/src/provider-probe.ts @ 1d08821 的 probeModels:
 * 只发一次 GET(带 Authorization)、8 秒超时、不跟随重定向(密钥只发往这一个地址)、回包超过 400 万字符不读;
 * 2xx 且是认得的列表形状(可以为空)→ ok;401 / 403 → auth;其它状态码 → http;连不上 → network;超时 → timeout;2xx 但认不出 → shape。
 * 永不抛错;结果里只有状态码与原因, 任何情况下都不含密钥。
 * 发请求的那一层(net/ProviderHttp.ets)从外面传进来, 这一份是纯逻辑, 可以在宿主机上单测。
 * 与 tests/provider-probe.ts 一字不差(绑定测试盯着)。
 */
import { hasModelListShape, modelsUrl, parseModelIds, parseProbeInput, probeFail, probeOk, ProbeResult } from './provider-presets.ts'

/** 一次请求的回包:状态码与原文 */
export interface RawResponse {
  readonly status: number
  readonly body: string
}
/** 发请求的那一层:连不上、被拒、超时一律抛错(错误里不许带密钥) */
export type FetchLike = (url: string, apiKey: string) => Promise<RawResponse>

/** 模型列表响应的体量上限(最大的公开列表也只有几百 KB);超过当作认不出, 不往内存里读。 */
export const MAX_BODY_CHARS: number = 4000000
export const PROBE_TIMEOUT_MS: number = 8000

/** 状态码 + 回包原文 → 探测结果(不发请求) */
export function probeOutcomeOf(status: number, body: string): ProbeResult {
  if (status === 401 || status === 403) {
    return probeFail('auth', status)
  }
  if (status < 200 || status >= 300) {
    return probeFail('http', status)
  }
  if (body.length > MAX_BODY_CHARS) {
    return probeFail('shape', status)
  }
  let json: Object | null = null
  try {
    json = JSON.parse(body) as Object
  } catch (e) {
    return probeFail('shape', status)
  }
  if (json === null || !hasModelListShape(json)) {
    return probeFail('shape', status)
  }
  return probeOk(parseModelIds(json))
}

/** GET {base}/models。地址与密钥先过守卫(不许的地址一次都不发);失败只有原因, 永不抛错。 */
export async function probeModels(fetchLike: FetchLike, baseUrlIn: string, apiKeyIn: string, timeoutMs: number = PROBE_TIMEOUT_MS): Promise<ProbeResult> {
  const guard = parseProbeInput(baseUrlIn, apiKeyIn)
  if (!guard.ok) {
    return probeFail('network')
  }
  let timedOut = false
  let timer: number | null = null
  const work = fetchLike(modelsUrl(guard.baseUrl), guard.apiKey).then((res: RawResponse): ProbeResult => probeOutcomeOf(res.status, res.body),
    (e: Object): ProbeResult => probeFail(timedOut ? 'timeout' : 'network'))
  const timeout = new Promise<ProbeResult>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true
      resolve(probeFail('timeout'))
    }, timeoutMs)
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    if (timer !== null) {
      clearTimeout(timer)
    }
  }
}
