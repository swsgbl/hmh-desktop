export interface ApiLike { getJson<T>(path: string): Promise<T>; postJson<T>(path: string, body: object | null): Promise<T> }
export class ApiError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status } }
export interface ModelReq { name: string }
export interface ProviderUpsertReq { name: string; baseUrl: string; model: string; apiKey?: string }

/** LOC-F2: 表单值;apiKey 为空串 = 请求体不带该字段(= 保留已存密钥) */
export interface ProviderInput {
  name: string
  baseUrl: string
  model: string
  apiKey: string
}

/** LOC-F2: 保存 + 选用的结果。ok=false:error 是原因;ok=true:看 selected / selectError / model */
export interface SaveResult {
  ok: boolean
  error: string
  name: string
  model: string
  selected: boolean
  selectError: string
}

/** LOC-F2: 四句文案的模板({n} = Provider 名,{e} = 原因) */
export interface SavedHintStrings {
  savedAndSelected: string
  saved: string
  modelKept: string
  savedSelectFailed: string
}

/** 当前是否有可用的对话模型(model 取自 /api/state;空串 / 空白 = 没有) */
export function hasChatModel(model: string): boolean {
  return model.trim() !== ''
}

/** 保存 Provider 成功后要不要顺手选用它:只在当前没有可用对话模型时;已有的选择不动 */
export function shouldSelectAfterSave(model: string): boolean {
  return !hasChatModel(model)
}

/** 发送前是否该拦下来并提示去配置模型服务(known = 已经从内核读到过一次状态;没读到时空串不算没配置) */
export function needsModelSetup(known: boolean, model: string): boolean {
  return known && !hasChatModel(model)
}

/** 这条失败原文是不是「模型没配置好」:provider: 与 Invalid URL 同时出现,或含内核那句「地址不可达」 */
export function isModelSetupError(message: string): boolean {
  const badUrl = message.includes('provider: ') && message.includes('Invalid URL')
  return badUrl || message.includes('the provider endpoint was unreachable')
}

/** 回执里的原因(error 优先,其次 code) */
function errorText(o: Record<string, Object>): string {
  const e = o['error']
  if (typeof e === 'string' && (e as string) !== '') {
    return e as string
  }
  const c = o['code']
  return typeof c === 'string' ? (c as string) : 'unknown'
}

/** 异常里的原因:ApiError = HTTP 状态 + 原文;其它 Error = message;再其它 = unknown */
function exceptionText(e: object): string {
  if (e instanceof ApiError) {
    return `HTTP ${e.status}: ${e.message}`
  }
  return e instanceof Error ? e.message : 'unknown'
}

function result(ok: boolean, error: string, name: string, model: string, selected: boolean, selectError: string): SaveResult {
  const r: SaveResult = { ok: ok, error: error, name: name, model: model, selected: selected, selectError: selectError }
  return r
}

/** 保存 Provider;若此前没有可用的对话模型,再把它选为当前模型。顺序固定:保存 → 读状态 → model 为空才选用 */
export async function saveProviderThenSelect(api: ApiLike | null, input: ProviderInput): Promise<SaveResult> {
  const name = input.name.trim()
  if (api === null) {
    return result(false, 'api unavailable', name, '', false, '')
  }
  const body: ProviderUpsertReq = { name: name, baseUrl: input.baseUrl.trim(), model: input.model.trim() }
  if (input.apiKey.trim() !== '') {
    body.apiKey = input.apiKey.trim()
  }
  try {
    const saved = await api.postJson<Object>('/api/providers', body)
    const o = saved as Record<string, Object>
    if (o['ok'] !== true) {
      return result(false, errorText(o), name, '', false, '')
    }
  } catch (e) {
    return result(false, exceptionText(e as object), name, '', false, '')
  }
  let cur = ''
  try {
    const st = await api.getJson<Object>('/api/state')
    const s = st as Record<string, Object>
    cur = typeof s['model'] === 'string' ? (s['model'] as string) : ''
  } catch (e) {
    return result(true, '', name, '', false, exceptionText(e as object))
  }
  if (!shouldSelectAfterSave(cur)) {
    return result(true, '', name, cur, false, '')
  }
  const req: ModelReq = { name: name }
  try {
    const switched = await api.postJson<Object>('/api/model', req)
    const o = switched as Record<string, Object>
    if (o['ok'] === true) {
      const m = o['model']
      return result(true, '', name, typeof m === 'string' ? (m as string) : input.model.trim(), true, '')
    }
    return result(true, '', name, '', false, errorText(o))
  } catch (e) {
    return result(true, '', name, '', false, exceptionText(e as object))
  }
}

/** 保存成功后给用户看的一句结果(设置页的提示行与向导完成页共用) */
export function providerSavedHint(r: SaveResult, S: SavedHintStrings): string {
  if (r.selected) {
    return S.savedAndSelected.replace('{n}', r.name)
  }
  if (r.selectError !== '') {
    return S.savedSelectFailed.replace('{n}', r.name).replace('{e}', r.selectError)
  }
  return S.saved.replace('{n}', r.name) + ' · ' + S.modelKept
}
