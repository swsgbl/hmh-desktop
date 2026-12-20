/**
 * 模型列表探测(KEY1)—— 全应用唯一一处为「识别密钥对应哪家、拉模型列表」发网络请求的地方。
 * probeModels 只发一次 GET(带 Authorization);resolveKey 按识别顺序对候选并行探测并取第一个成功的。
 * 两者永不抛错;结果里只有状态码与原因,任何情况下都不含密钥。
 */
import {
  PROVIDER_PRESETS, candidatesForKey, chatModels, chooseProbeResult, hasModelListShape, isProbeAllowed, modelsUrl, parseModelIds,
  type PresetId, type ProbeFn, type ProbeResult, type ProbeResultFor, type ProviderPreset,
} from '@hmh-desktop/contracts';

export type { ProbeResult } from '@hmh-desktop/contracts';

/** 主进程传 net.fetch;测试传 Node 的 fetch。 */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** 模型列表响应的体量上限(最大的公开列表也只有几百 KB);超过当作认不出,不往内存里读。 */
const MAX_BODY_CHARS = 4_000_000;

/**
 * GET {base}/models:2xx 且是认得的列表形状(可以为空)→ ok;401 / 403 → auth;其它状态码 → http;
 * 连接失败 → network;超时 → timeout;2xx 但认不出 → shape。不跟随重定向:密钥只发往这一个地址。
 */
export async function probeModels(fetchLike: FetchLike, baseUrl: string, apiKey: string, { timeoutMs = 8000 }: { timeoutMs?: number } = {}): Promise<ProbeResult> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const res = await fetchLike(modelsUrl(baseUrl), {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      signal: abort.signal,
      redirect: 'error',
    });
    if (res.status === 401 || res.status === 403) return { ok: false, status: res.status, reason: 'auth' };
    if (res.status < 200 || res.status >= 300) return { ok: false, status: res.status, reason: 'http' };
    const body = await res.text();
    if (body.length > MAX_BODY_CHARS) return { ok: false, status: res.status, reason: 'shape' };
    let json: unknown;
    try { json = JSON.parse(body); } catch { return { ok: false, status: res.status, reason: 'shape' }; }
    if (!hasModelListShape(json)) return { ok: false, status: res.status, reason: 'shape' };
    return { ok: true, models: parseModelIds(json) };
  } catch {
    return { ok: false, reason: abort.signal.aborted ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

export interface ResolveOutcome {
  /** 选中的预设;没有选中(全都失败、没有候选)= null。 */
  readonly id: PresetId | null;
  /** 选中预设的对话模型列表(已过滤排序);没选中 = []。 */
  readonly models: string[];
  /** 选中的那一次探测的结果;一次都没探测 = null。 */
  readonly result: ProbeResult | null;
  /** 每个候选各自的探测结果,按识别顺序;密钥不许发往的地址不在里面(一次都不会被探测)。 */
  readonly results: readonly ProbeResultFor[];
}

/**
 * 识别一把密钥:用户指明了服务商 → 只探测它;没指明 → 按密钥形状找候选,并行探测,按识别顺序取第一个成功的。
 */
export async function resolveKey(
  probe: ProbeFn,
  presets: readonly ProviderPreset[] = PROVIDER_PRESETS,
  { key, pickedId }: { key: string; pickedId: PresetId | null },
): Promise<ResolveOutcome> {
  const apiKey = key.trim();
  const ids = (pickedId !== null ? [pickedId] : candidatesForKey(apiKey)).filter((id) => presets.some((p) => p.id === id));
  const results = await Promise.all(ids.map(async (id): Promise<ProbeResultFor | null> => {
    const baseUrl = presets.find((p) => p.id === id)?.baseUrl ?? '';
    return isProbeAllowed(baseUrl) ? { id, result: await probe(baseUrl, apiKey) } : null;
  }));
  const probed = results.filter((r): r is ProbeResultFor => r !== null);
  const chosen = chooseProbeResult(pickedId, probed);
  if (chosen === undefined || !chosen.result.ok) {
    return { id: null, models: [], result: chosen?.result ?? null, results: probed };
  }
  const preset = presets.find((p) => p.id === chosen.id);
  return { id: preset?.id ?? null, models: chatModels(chosen.result.models, preset?.family ?? []), result: chosen.result, results: probed };
}
