/**
 * 对话模型是否可用,以及保存 Provider 之后要不要选用它(WPROV1)。
 *
 * 依据 = host `GET /api/state` 的 `model`:内核按 chat 路由解析出的模型名;路由没有落在任何
 * Provider 上时它是空串。内核保存 Provider 不设路由,所以全新环境里"只有一个 Provider"与
 * "没有可用模型"同时成立——界面进「运行中」而请求根本没发给模型,约 99 秒后才报错。
 * 这里只放判定与流程,不碰 DOM;向导页与设置页共用同一条保存流程。
 */
import type { HmhBridge } from './bridge.ts';
import type { Strings } from './i18n.ts';

export interface ProviderInput { name: string; baseUrl: string; model: string; apiKey?: string }

type ProviderBridge = Pick<HmhBridge, 'providerSave' | 'providers' | 'modelSet'>;

/** 当前是否有可用的对话模型(model 取自 /api/state;空串 / 空白 = 没有)。 */
export function hasChatModel(model: string | null | undefined): boolean {
  return (model ?? '').trim() !== '';
}

/** 保存 Provider 成功后要不要顺手选用它:只在当前没有可用对话模型时;已有的选择不动。 */
export function shouldSelectAfterSave(model: string | null | undefined): boolean {
  return !hasChatModel(model);
}

export interface ModelState {
  /** 是否已从 host 读到过 model(未读到时空串不代表没配置)。 */
  known: boolean;
  model: string;
}

/** 发送前是否该拦下来并提示去配置模型服务。 */
export function needsModelSetup(ms: ModelState): boolean {
  return ms.known && !hasChatModel(ms.model);
}

export interface SaveOutcome { ok: true; name: string; model: string; selected: boolean; selectError?: string }
export type SaveResult = SaveOutcome | { ok: false; error: string };

/** bridge 失败回执里的原因(error 优先,其次 code)。 */
function errorOf(r: unknown): string {
  const { error, code } = r as { error?: unknown; code?: unknown };
  if (typeof error === 'string' && error !== '') return error;
  return typeof code === 'string' ? code : 'unknown';
}

/** 保存 Provider;若此前没有可用的对话模型,再把它选为当前模型。 */
export async function saveProviderThenSelect(b: ProviderBridge | undefined, input: ProviderInput): Promise<SaveResult> {
  if (b === undefined) return { ok: false, error: 'bridge unavailable' };
  // 空密钥不上传:内核把「没带 apiKey」理解为保留已存的密钥
  const saved = await b.providerSave(input.apiKey ? input : { name: input.name, baseUrl: input.baseUrl, model: input.model });
  if (!('ok' in saved) || saved.ok !== true) return { ok: false, error: errorOf(saved) };
  const name = input.name.trim();
  const state = await b.providers();
  if (!('providersDetail' in state)) return { ok: true, name, model: '', selected: false, selectError: errorOf(state) };
  if (!shouldSelectAfterSave(state.model)) return { ok: true, name, model: state.model ?? '', selected: false };
  const switched = await b.modelSet(name);
  if ('ok' in switched && switched.ok === true) return { ok: true, name, model: switched.model ?? input.model.trim(), selected: true };
  return { ok: true, name, model: '', selected: false, selectError: errorOf(switched) };
}

/** 保存成功后给用户看的一句结果(设置页的提示行与向导完成页共用)。 */
export function providerSavedHint(S: Strings['settings'], r: SaveOutcome): string {
  if (r.selected) return S.savedAndSelected(r.name);
  if (r.selectError !== undefined) return S.savedSelectFailed(r.name, r.selectError);
  return `${S.saved(r.name)} · ${S.modelKept}`;
}
