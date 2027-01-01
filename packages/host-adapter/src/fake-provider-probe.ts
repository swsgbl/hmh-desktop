/**
 * 假主机模式下探测的替身(KEY1):给验收与演示模式用,不联网。
 *   demo-ok-…     → 预设表里的地址返回一小份假模型列表(每家 3 个,含一个非对话模型),其它地址返回 ['demo-model']
 *   demo-auth-…   → auth
 *   demo-down-…   → network
 *   其余密钥     → 地址是本机(127.0.0.1 / localhost / [::1])就走真实的 probeModels(验收能打到本地替身服务器),别的一律 network
 * 与 probeModels 同一个调用形状,主进程按模式二选一。
 * KEY5:魔搭、硅基流动两家的列表里各有一个免费模型(预设表 freeModels 里的 id),而且排在收费的后面 —— 默认选的是不是免费的,界面上一看便知。
 */
import { DEMO_KEY_MARKERS, PROVIDER_PRESETS, isLoopbackHost, type PresetId, type ProbeFn, type ProbeResult } from '@hmh-desktop/contracts';
import { probeModels, type FetchLike } from './provider-probe.ts';

const FAKE_MODELS: Readonly<Record<PresetId, readonly string[]>> = {
  zhipu: ['demo-glm-1', 'demo-glm-2', 'demo-embedding'],
  modelscope: ['Qwen/Qwen3.5-397B-A17B', 'Qwen/Qwen3.8-27B', 'demo-embedding'],
  siliconflow: ['demo-sf-1', 'THUDM/GLM-Z1-9B-0414', 'demo-embedding'],
  'zhipu-coding': ['demo-glm-1', 'demo-glm-2', 'demo-embedding'],
  deepseek: ['demo-deepseek-1', 'demo-deepseek-2', 'demo-embedding'],
  kimi: ['demo-kimi-1', 'demo-moonshot-1', 'demo-embedding'],
  qwen: ['demo-qwen-1', 'demo-qwq-1', 'demo-embedding'],
  doubao: ['demo-doubao-1', 'demo-seed-1', 'demo-embedding'],
  openai: ['demo-gpt-1', 'demo-o1-1', 'demo-embedding'],
  openrouter: ['demo-openai-1', 'demo-anthropic-1', 'demo-embedding'],
};
const LIST_BY_ADDRESS: ReadonlyMap<string, readonly string[]> = new Map(PROVIDER_PRESETS.map((p) => [p.baseUrl, FAKE_MODELS[p.id]]));

export async function fakeProbeModels(fetchLike: FetchLike, baseUrl: string, apiKey: string, opts: { timeoutMs?: number } = {}): Promise<ProbeResult> {
  if (apiKey.startsWith(DEMO_KEY_MARKERS.auth)) return { ok: false, status: 401, reason: 'auth' };
  if (apiKey.startsWith(DEMO_KEY_MARKERS.down)) return { ok: false, reason: 'network' };
  if (apiKey.startsWith(DEMO_KEY_MARKERS.ok)) return { ok: true, models: [...(LIST_BY_ADDRESS.get(baseUrl) ?? ['demo-model'])] };
  let loopback = false;
  try { loopback = isLoopbackHost(new URL(baseUrl).hostname); } catch { loopback = false; }
  return loopback ? probeModels(fetchLike, baseUrl, apiKey, opts) : { ok: false, reason: 'network' };
}

/** 假主机模式下给识别流程用的探测函数(与 resolveKey 的 probe 参数同形)。 */
export const fakeProbe = (fetchLike: FetchLike): ProbeFn => (baseUrl, apiKey) => fakeProbeModels(fetchLike, baseUrl, apiKey);
