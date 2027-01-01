/**
 * 桥的错误答复里「给人看的那一句」(POL3):提示条不再把一整串 JSON 拼给人看。
 *
 * 界面拿到的 error 是主进程 hostCall 给的字符串 —— JSON.stringify(错误对象) 截到 300 字符。client 抛的 DesktopHttpError 是
 * { detail: { code, message, retryable } }:假主机的错误体就是这个形状,message 直接是那句原话;内核回的错误体是 { error: '…' },
 * 不是 DesktopError 的形状,client 把原文包成 "HTTP <状态码>: {…}" 当 message。
 * 所以:是字符串,先看它写的是不是一个 JSON 对象;是对象就取 message,没有再取 error;取到的还是 "HTTP <状态码>: {…}"
 * 或嵌着对象,就继续往里剥。都不是(纯文字、截断的 JSON、JSON 标量、没有这两样字段的对象)→ 照旧给人看原来的样子。
 */
type Rec = Record<string, unknown>;

const MAX_DEPTH = 8;

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 字符串若写的是一个 JSON 对象,就当对象看;其余(不是 JSON、数组、标量、解析不了)原样返回。 */
function asObject(s: string): Rec | string {
  if (!s.startsWith('{')) return s;
  try {
    const parsed: unknown = JSON.parse(s);
    return isRecord(parsed) ? parsed : s;
  } catch {
    return s;
  }
}

function sentenceOf(v: string | Rec, depth: number): string {
  if (typeof v === 'string') {
    if (depth > MAX_DEPTH) return v;
    const inner = asObject(v);
    if (typeof inner === 'string') {
      const wrapped = /^HTTP \d{3}: ([\s\S]+)$/.exec(inner);
      if (wrapped !== null) {
        const body = asObject(wrapped[1] ?? '');
        if (typeof body !== 'string') return sentenceOf(body, depth + 1);
      }
      return v;
    }
    return sentenceOf(inner, depth + 1);
  }
  if (depth > MAX_DEPTH) return JSON.stringify(v);
  const pick = (field: unknown): string | null => {
    if (typeof field === 'string') return field.trim() === '' ? null : sentenceOf(field, depth + 1);
    return isRecord(field) ? sentenceOf(field, depth + 1) : null;
  };
  for (const name of ['message', 'detail', 'error']) {
    const got = pick(v[name]);
    if (got !== null) return got;
  }
  return JSON.stringify(v);
}

export function errorText(err: unknown): string {
  if (typeof err === 'string') return err.trim() === '' ? '' : sentenceOf(err, 0);
  if (isRecord(err)) return sentenceOf(err, 0);
  return err === null || err === undefined ? '' : String(err);
}
