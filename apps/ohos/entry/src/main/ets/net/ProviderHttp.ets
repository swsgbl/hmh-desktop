/**
 * 模型列表探测的网络层(KEY1 的深开鸿侧, LOC-F3m, 2026-12-13)。
 * 基准 = Windows packages/host-adapter/src/provider-probe.ts @ 1d08821 发请求的那一处:
 *   GET · Authorization: Bearer <密钥> · Accept: application/json · 不跟随重定向 · 8 秒超时。
 * 只发往探测计划给的那一个地址(发之前已过守卫: 预设地址, 或用户自己填的 https / 本机地址);连不上、被拒、超时一律抛错,
 * 抛出去的错只有一句话 —— 不带 SDK 的错误对象(里面可能带着请求地址), 更不会带密钥。
 * 这一层要在设备上才跑得起来(宿主机上没有系统的网络模块);状态码与超时的判定在 model/ProviderProbe.ets, 那一份有单测。
 * 不跟随重定向(密钥只发往这一个地址):系统请求选项里的 maxRedirects 是 API 23 才有的, 本工程按 API 20 编译,
 *   编译器看不见它, 所以用接口扩展把它带上(0 = 不跟随)。
 *   取证机(API 20)实测(2026-12-17):地址回 302 时不跟随 —— 重定向的目标地址没有收到任何请求, 界面显示「没连上」;
 *   是这个选项在这一版系统上生效、还是它本来就不跟随, 没有分开验(两种情况下密钥都不会被带到别处)。
 */
import { http } from '@kit.NetworkKit'
import { PROBE_TIMEOUT_MS, RawResponse } from '../model/ProviderProbe'

/** 探测请求的选项:在系统的 HttpRequestOptions 之上多带一个 maxRedirects(API 23 才有) */
interface ProbeRequestOptions extends http.HttpRequestOptions {
  maxRedirects?: number
}

/** 发给外面看的错只有这一句 */
class ProbeHttpError extends Error {
  constructor() {
    super('probe request failed')
  }
}

const NETWORK_FAIL: ProbeHttpError = new ProbeHttpError()

/** GET 一个地址, 带上密钥;回包只取状态码与原文 */
export function providerFetch(url: string, apiKey: string): Promise<RawResponse> {
  return new Promise<RawResponse>((resolve, reject) => {
    const header: Record<string, string> = {
      'Authorization': 'Bearer ' + apiKey,
      'Accept': 'application/json'
    }
    const options: ProbeRequestOptions = {
      method: http.RequestMethod.GET,
      header: header,
      expectDataType: http.HttpDataType.STRING,
      connectTimeout: PROBE_TIMEOUT_MS,
      readTimeout: PROBE_TIMEOUT_MS,
      maxRedirects: 0
    }
    let h: http.HttpRequest | null = null
    try {
      h = http.createHttp()
    } catch (e) {
      reject(NETWORK_FAIL)
      return
    }
    const req = h
    req.request(url, options).then((resp: http.HttpResponse) => {
      req.destroy()
      const body = typeof resp.result === 'string' ? resp.result : ''
      const raw: RawResponse = { status: Number(resp.responseCode), body: body }
      resolve(raw)
    }, (e: Object) => {
      req.destroy()
      reject(NETWORK_FAIL)
    })
  })
}
