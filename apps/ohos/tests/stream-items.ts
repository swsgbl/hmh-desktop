/**
 * O3-10 会话流纯逻辑(与 entry/ets/model/StreamItems.ets 同构, 严苛模式; 单测在此跑)。
 * 基准 = Windows W3 (15f63cf) components/stream/parse.ts + ToolRows.tsx + ApprovalCard.tsx:
 *   parseBlocks / tokenizeInline / groupTools / toolCategory / fmtDuration / approvalTargetOf / approvalScopeOf。
 * 只做切分,不产生任何富文本节点——模型输出永远只当文本。
 */

export type Block =
  | { kind: 'text'; body: string }
  | { kind: 'code'; lang: string; body: string }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'quote'; body: string };

const FENCE = /^(`{3,}|~{3,})\s*(\S*)/
const HEAD = /^(#{1,6})\s+(.*)$/
const UL = /^[-*+]\s+(.*)$/
const OL = /^\d+[.)]\s+(.*)$/

/** 松散列表:空行之后如果还是同类列表项,空行不打断列表。 */
function listContinues(lines: string[], from: number, ordered: boolean): boolean {
  for (let j = from; j < lines.length; j++) {
    const l = (lines[j] ?? '').trimStart()
    if (l === '') continue
    return (ordered ? OL : UL).test(l)
  }
  return false
}

export function parseBlocks(src: string, markdown: boolean): Block[] {
  const lines = src.split('\n')
  const out: Block[] = []
  let text: string[] = []
  const flush = (): void => {
    if (text.length > 0) out.push({ kind: 'text', body: text.join('\n') })
    text = []
  }
  let i = 0
  while (i < lines.length) {
    const raw = lines[i] ?? ''
    const t = raw.trimStart()
    const fence = FENCE.exec(t)
    if (fence !== null) {
      flush()
      const mark = fence[1] ?? '```'
      const body: string[] = []
      for (i += 1; i < lines.length; i++) {
        if ((lines[i] ?? '').trimStart().startsWith(mark)) { i += 1; break }
        body.push(lines[i] ?? '')
      }
      out.push({ kind: 'code', lang: (fence[2] ?? '').slice(0, 24), body: body.join('\n') })
      continue
    }
    if (!markdown) { text.push(raw); i += 1; continue }
    const head = HEAD.exec(t)
    if (head !== null) { flush(); out.push({ kind: 'heading', level: (head[1] ?? '#').length, text: head[2] ?? '' }); i += 1; continue }
    const isOl = OL.test(t)
    if (isOl || UL.test(t)) {
      flush()
      const items: string[] = []
      for (; i < lines.length; i++) {
        const l = (lines[i] ?? '').trimStart()
        const m = (isOl ? OL : UL).exec(l)
        if (m !== null) { items.push(m[1] ?? ''); continue }
        if (l === '' && listContinues(lines, i + 1, isOl)) continue
        break
      }
      out.push({ kind: 'list', ordered: isOl, items })
      continue
    }
    if (t.startsWith('>')) {
      flush()
      const body: string[] = []
      for (; i < lines.length && (lines[i] ?? '').trimStart().startsWith('>'); i++) {
        body.push(((lines[i] ?? '').trimStart().slice(1)).replace(/^ /, ''))
      }
      out.push({ kind: 'quote', body: body.join('\n') })
      continue
    }
    if (t === '') { flush(); i += 1; continue }
    text.push(raw)
    i += 1
  }
  flush()
  return out
}

export type Inline =
  | { kind: 'text' | 'code' | 'strong' | 'em'; text: string }
  | { kind: 'link'; text: string; url: string }

// 行内标记依次尝试:行内代码 / 粗体 / 斜体 / [文字](地址)(Windows parse.ts L95 同一正则)。
const INLINE = /`(?<code>[^`\n]+)`|\*\*(?!\s)(?!\*)(?<strong>(?:[^*\n]|\*(?!\*))*?)(?<![\s*])\*\*|(?<![A-Za-z0-9])\*(?!\s)(?<em>[^*\n]+?)(?<!\s)\*(?!\*)|\[(?<ltext>[^\]\n]+)\]\((?<url>[^()\s]+)\)/g
/** 链接只认这几种地址;其余(如 javascript:)整段当普通文本。 */
export const SAFE_URL = /^(https?:\/\/|mailto:|#)/i

export function tokenizeInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push({ kind: 'text', text: text.slice(last, at) })
    const g: Partial<Record<'code' | 'strong' | 'em' | 'ltext' | 'url', string>> = m.groups ?? {}
    if (g.code !== undefined) out.push({ kind: 'code', text: g.code })
    else if (g.strong !== undefined) out.push({ kind: 'strong', text: g.strong })
    else if (g.em !== undefined) out.push({ kind: 'em', text: g.em })
    else if (g.url !== undefined && g.ltext !== undefined && SAFE_URL.test(g.url)) out.push({ kind: 'link', text: g.ltext, url: g.url })
    else out.push({ kind: 'text', text: m[0] })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) })
  return out
}

// ---------------- 会话流条目(Windows stream/types.ts 七类 Item,单一交错列表) ----------------

export interface StreamToolItem {
  kind: 'tool'; id: string; name: string; argsPreview: string; outputPreview?: string; isError?: boolean
  startedAt?: string; completedAt?: string
}
export type StreamItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string }
  | StreamToolItem
  | { kind: 'approval'; id: string; approvalId: string; tool: string; argsPreview: string; risk: string; sessionId: string; decided: boolean | null }
  | { kind: 'artifact'; id: string; relPath: string; title: string }
  | { kind: 'turnsum'; id: string; turns: number; tools: number; tokens: number | null }
  | { kind: 'error'; id: string; code: string; message: string; sessionId: string; runId: string }

export function isToolItem(it: StreamItem): it is StreamToolItem { return it.kind === 'tool' }

export function toolCategory(name: string): string {
  const t = name.toLowerCase()
  if (/(delete|remove|trash|rmdir|unlink)/.test(t)) return 'trash'
  if (/(write|edit|patch|create|mkdir|rename|move|apply)/.test(t)) return 'pencil'
  if (/(exec|shell|bash|cmd|powershell|spawn|terminal|run)/.test(t)) return 'terminal'
  if (/(fetch|http|web|net|curl|request|browser)/.test(t)) return 'globe'
  if (/(read|list|search|glob|grep|find|view|cat|ls)/.test(t)) return 'file'
  return 'wrench'
}

/** 耗时:毫秒 → "340ms" / "1.2s" / "2m 05s";没有时间戳(历史回放)返回 null。 */
export function fmtDuration(startedAt: string | undefined, completedAt: string | undefined): string | null {
  if (startedAt === undefined || completedAt === undefined) return null
  const ms = Date.parse(completedAt) - Date.parse(startedAt)
  if (!Number.isFinite(ms) || ms < 0) return null
  if (ms < 1_000) return `${Math.max(1, Math.round(ms))}ms`
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)}s`
  return `${Math.floor(ms / 60_000)}m ${String(Math.round((ms % 60_000) / 1_000)).padStart(2, '0')}s`
}

export type ToolBlock = { kind: 'tool'; tool: StreamToolItem } | { kind: 'group'; id: string; tools: StreamToolItem[] }

/** 连续 ≥2 个"已完成且未出错"的工具折叠成一组;运行中 / 出错的工具单独成行并打断连续段。 */
export function groupTools(items: ReadonlyArray<StreamToolItem>): ToolBlock[] {
  const out: ToolBlock[] = []
  let run: StreamToolItem[] = []
  const flush = (): void => {
    if (run.length >= 2) out.push({ kind: 'group', id: `g-${(run[0] as StreamToolItem).id}`, tools: run })
    else for (const t of run) out.push({ kind: 'tool', tool: t })
    run = []
  }
  for (const t of items) {
    if (t.outputPreview !== undefined && t.isError !== true) { run.push(t); continue }
    flush()
    out.push({ kind: 'tool', tool: t })
  }
  flush()
  return out
}

export const toolStateOf = (t: StreamToolItem): 'running' | 'error' | 'done' =>
  (t.outputPreview === undefined ? 'running' : t.isError === true ? 'error' : 'done')

/** 把一串条目切成渲染段:连续工具 → 一段(调用方按 groupTools 合并);其余逐个成段。 */
export type StreamSeg = { kind: 'tools'; id: string; tools: StreamToolItem[] } | { kind: 'item'; item: StreamItem }
export function segmentItems(items: ReadonlyArray<StreamItem>): StreamSeg[] {
  const out: StreamSeg[] = []
  let tools: StreamToolItem[] = []
  const flush = (): void => {
    if (tools.length > 0) out.push({ kind: 'tools', id: `tools-${(tools[0] as StreamToolItem).id}`, tools })
    tools = []
  }
  for (const it of items) {
    if (it.kind === 'tool') { tools.push(it); continue }
    flush()
    out.push({ kind: 'item', item: it })
  }
  flush()
  return out
}

/** 从 argsPreview 提取目标(常见参数键);解析不出时截首行摘要。 */
export function approvalTargetOf(argsPreview: string): string {
  try {
    const a = JSON.parse(argsPreview) as Record<string, unknown>
    for (const k of ['path', 'file', 'target', 'dest', 'cwd', 'command', 'cmd', 'url']) {
      const v = a[k]
      if (typeof v === 'string' && v !== '') return v
    }
  } catch { /* 非 JSON 参数 */ }
  return (argsPreview.split('\n')[0] ?? '').slice(0, 120)
}

export type ApprovalScope = 'write' | 'delete' | 'exec' | 'read' | 'net' | 'tool'
export function approvalScopeOf(tool: string): ApprovalScope {
  const t = tool.toLowerCase()
  if (/(delete|remove|trash|drop)/.test(t)) return 'delete'
  if (/(write|create|mkdir|rename|move|patch|edit)/.test(t)) return 'write'
  if (/(exec|shell|bash|cmd|powershell|spawn|run)/.test(t)) return 'exec'
  if (/(fetch|http|web|net|curl|request)/.test(t)) return 'net'
  if (/(read|list|glob|search|stat|grep|find)/.test(t)) return 'read'
  return 'tool'
}

/** 历史回放:只认 user / assistant 消息,取最后 40 条(Windows App.tsx L536-542)。 */
export function historyItems(msgs: ReadonlyArray<{ role: string; text: string }>): StreamItem[] {
  const loaded: StreamItem[] = []
  for (const m of msgs) {
    if (m.role === 'user') loaded.push({ kind: 'user', id: `h-u-${loaded.length}`, text: m.text })
    else if (m.role === 'assistant') loaded.push({ kind: 'assistant', id: `h-a-${loaded.length}`, text: m.text })
  }
  return loaded.slice(-40)
}

/**
 * FIX-19 twin of StreamItems.ets toolSegKey: outer ForEach key of a tool segment in StreamItemsView.
 * Must change when a tool completes (running -> done) and when a card is expanded/collapsed, otherwise
 * ArkUI reuses the whole segment node and ToolRowCard keeps a stale @Prop block ("running" forever).
 */
export function toolSegKey(si: number, blocks: readonly ToolBlock[], openIds: readonly string[]): string {
  let k = 'sg:' + si.toString() + ':tools'
  for (const b of blocks) {
    if (b.kind === 'group') {
      k += ':g:' + b.id + ':' + (openIds.includes(b.id) ? 'o' : 'c')
      for (const t of b.tools) k += '/' + t.id + (t.outputPreview === undefined ? 'r' : t.isError === true ? 'e' : 'd')
    } else {
      k += ':t:' + b.tool.id + ':' + (b.tool.outputPreview === undefined ? 'r' : b.tool.isError === true ? 'e' : 'd') + ':' + (openIds.includes(b.tool.id) ? 'o' : 'c')
    }
  }
  return k
}
