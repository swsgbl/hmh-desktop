/**
 * 会话流文本的解析(纯函数,无 React;蓝本 §5.11)。助手回答按一个很小的 Markdown 子集排版:
 * 标题 / 列表 / 引用 / fenced 代码块 / 行内代码 / 粗斜体 / 链接;用户消息按原文(只认 fenced 代码块)。
 * 流式输出期间每次整段重排,所以只认"已闭合"的标记——写到一半的 `**`、``` ` `` 原样当文本。
 * 只做切分,不产生 HTML:模型输出永远只当文本节点渲染。
 */

export type Block =
  | { kind: 'text'; body: string }
  | { kind: 'code'; lang: string; body: string }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'quote'; body: string };

const FENCE = /^(`{3,}|~{3,})\s*(\S*)/;
const HEAD = /^(#{1,6})\s+(.*)$/;
const UL = /^[-*+]\s+(.*)$/;
const OL = /^\d+[.)]\s+(.*)$/;

/** 松散列表:空行之后如果还是同类列表项,空行不打断列表。 */
function listContinues(lines: string[], from: number, ordered: boolean): boolean {
  for (let j = from; j < lines.length; j++) {
    const l = (lines[j] ?? '').trimStart();
    if (l === '') continue;
    return (ordered ? OL : UL).test(l);
  }
  return false;
}

export function parseBlocks(src: string, markdown: boolean): Block[] {
  const lines = src.split('\n');
  const out: Block[] = [];
  let text: string[] = [];
  const flush = (): void => {
    if (text.length > 0) out.push({ kind: 'text', body: text.join('\n') });
    text = [];
  };
  let i = 0;
  while (i < lines.length) {
    const raw = lines[i] ?? '';
    const t = raw.trimStart();
    const fence = FENCE.exec(t);
    if (fence !== null) {
      flush();
      const mark = fence[1] ?? '```';
      const body: string[] = [];
      for (i += 1; i < lines.length; i++) {
        if ((lines[i] ?? '').trimStart().startsWith(mark)) { i += 1; break; }
        body.push(lines[i] ?? '');
      }
      out.push({ kind: 'code', lang: (fence[2] ?? '').slice(0, 24), body: body.join('\n') });
      continue;
    }
    if (!markdown) { text.push(raw); i += 1; continue; }
    const head = HEAD.exec(t);
    if (head !== null) { flush(); out.push({ kind: 'heading', level: head[1]!.length, text: head[2] ?? '' }); i += 1; continue; }
    const isOl = OL.test(t);
    if (isOl || UL.test(t)) {
      flush();
      const items: string[] = [];
      for (; i < lines.length; i++) {
        const l = (lines[i] ?? '').trimStart();
        const m = (isOl ? OL : UL).exec(l);
        if (m !== null) { items.push(m[1] ?? ''); continue; }
        if (l === '' && listContinues(lines, i + 1, isOl)) continue;
        break;
      }
      out.push({ kind: 'list', ordered: isOl, items });
      continue;
    }
    if (t.startsWith('>')) {
      flush();
      const body: string[] = [];
      for (; i < lines.length && (lines[i] ?? '').trimStart().startsWith('>'); i++) {
        body.push(((lines[i] ?? '').trimStart().slice(1)).replace(/^ /, ''));
      }
      out.push({ kind: 'quote', body: body.join('\n') });
      continue;
    }
    if (t === '') { flush(); i += 1; continue; }
    text.push(raw);
    i += 1;
  }
  flush();
  return out;
}

export type Inline =
  | { kind: 'text' | 'code' | 'strong' | 'em'; text: string }
  | { kind: 'link'; text: string; url: string };

// 行内标记依次尝试:行内代码 / 粗体 / 斜体 / [文字](地址)。
// 粗体与斜体都要求"贴着非空白"(CommonMark 的左右侧规则):"** 加 **" 不是粗体,"a * b * c" 不是斜体;
// 斜体前面还不能紧挨字母数字(免得把 2*3*4 当斜体)——中文没有词间空格,"、*斜体*、"必须能识别。
const INLINE = /`(?<code>[^`\n]+)`|\*\*(?!\s)(?!\*)(?<strong>(?:[^*\n]|\*(?!\*))*?)(?<![\s*])\*\*|(?<![A-Za-z0-9])\*(?!\s)(?<em>[^*\n]+?)(?<!\s)\*(?!\*)|\[(?<ltext>[^\]\n]+)\]\((?<url>[^()\s]+)\)/g;
/** 链接只认这几种地址;其余(如 javascript:)整段当普通文本。 */
export const SAFE_URL = /^(https?:\/\/|mailto:|#)/i;

export function tokenizeInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ kind: 'text', text: text.slice(last, at) });
    const g: Partial<Record<'code' | 'strong' | 'em' | 'ltext' | 'url', string>> = m.groups ?? {};
    if (g.code !== undefined) out.push({ kind: 'code', text: g.code });
    else if (g.strong !== undefined) out.push({ kind: 'strong', text: g.strong });
    else if (g.em !== undefined) out.push({ kind: 'em', text: g.em });
    else if (g.url !== undefined && g.ltext !== undefined && SAFE_URL.test(g.url)) out.push({ kind: 'link', text: g.ltext, url: g.url });
    else out.push({ kind: 'text', text: m[0] });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}
