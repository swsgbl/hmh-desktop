/**
 * O3-10 会话流条目与 Markdown 切分(严苛模式; 与 tests/stream-items.ts 同构, 单测在那边跑)。
 * 基准 = Windows W3 (15f63cf) components/stream/parse.ts + ToolRows.tsx + ApprovalCard.tsx。
 * 只做切分, 不产生富文本节点——模型输出永远只当文本渲染。
 */

// ---------- 块 ----------
export type BlockKind = 'text' | 'code' | 'heading' | 'list' | 'quote'

export class MdBlock {
  kind: BlockKind = 'text'
  body: string = ''          // text / code / quote
  lang: string = ''          // code
  level: number = 1          // heading
  text: string = ''          // heading
  ordered: boolean = false   // list
  items: string[] = []       // list
}

const FENCE_LEN_MAX = 24

/** 行首围栏标记(``` 或 ~~~, ≥3 个), 返回标记串; 无则 '' */
function fenceMark(t: string): string {
  if (t.length < 3) {
    return ''
  }
  const c = t.charAt(0)
  if (c !== '`' && c !== '~') {
    return ''
  }
  let n = 0
  while (n < t.length && t.charAt(n) === c) {
    n++
  }
  return n >= 3 ? t.substring(0, n) : ''
}

function isHeading(t: string): boolean {
  if (t.length < 2 || t.charAt(0) !== '#') {
    return false
  }
  let n = 0
  while (n < t.length && t.charAt(n) === '#') {
    n++
  }
  return n <= 6 && n < t.length && t.charAt(n) === ' '
}

function headingLevel(t: string): number {
  let n = 0
  while (n < t.length && t.charAt(n) === '#') {
    n++
  }
  return n
}

/** 无序列表项前缀长度; 非列表项 → -1 */
function ulPrefix(l: string): number {
  if (l.length < 3) {
    return -1
  }
  const c = l.charAt(0)
  if (c !== '-' && c !== '*' && c !== '+') {
    return -1
  }
  return l.charAt(1) === ' ' ? 2 : -1
}

/** 有序列表项前缀长度(1. / 2)); 非列表项 → -1 */
function olPrefix(l: string): number {
  let n = 0
  while (n < l.length && l.charCodeAt(n) >= 48 && l.charCodeAt(n) <= 57) {
    n++
  }
  if (n === 0 || n >= l.length) {
    return -1
  }
  const c = l.charAt(n)
  if (c !== '.' && c !== ')') {
    return -1
  }
  return l.charAt(n + 1) === ' ' ? n + 2 : -1
}

/** 松散列表: 空行之后如果还是同类列表项, 空行不打断列表。 */
function listContinues(lines: string[], from: number, ordered: boolean): boolean {
  for (let j = from; j < lines.length; j++) {
    const l = (lines[j] ?? '').trimStart()
    if (l === '') {
      continue
    }
    return ordered ? olPrefix(l) >= 0 : ulPrefix(l) >= 0
  }
  return false
}

export function parseBlocks(src: string, markdown: boolean): MdBlock[] {
  const lines = src.split('\n')
  const out: MdBlock[] = []
  let text: string[] = []
  const flush = (): void => {
    if (text.length > 0) {
      const b = new MdBlock()
      b.kind = 'text'
      b.body = text.join('\n')
      out.push(b)
    }
    text = []
  }
  let i = 0
  while (i < lines.length) {
    const raw = lines[i] ?? ''
    const t = raw.trimStart()
    const mark = fenceMark(t)
    if (mark !== '') {
      flush()
      const rest = t.substring(mark.length).trimStart()
      const sp = rest.indexOf(' ')
      const lang = (sp >= 0 ? rest.substring(0, sp) : rest).substring(0, FENCE_LEN_MAX)
      const body: string[] = []
      for (i += 1; i < lines.length; i++) {
        if ((lines[i] ?? '').trimStart().startsWith(mark)) {
          i += 1
          break
        }
        body.push(lines[i] ?? '')
      }
      const c = new MdBlock()
      c.kind = 'code'
      c.lang = lang
      c.body = body.join('\n')
      out.push(c)
      continue
    }
    if (!markdown) {
      text.push(raw)
      i += 1
      continue
    }
    if (isHeading(t)) {
      flush()
      const h = new MdBlock()
      h.kind = 'heading'
      h.level = headingLevel(t)
      h.text = t.substring(h.level + 1)
      out.push(h)
      i += 1
      continue
    }
    const isOl = olPrefix(t) >= 0
    if (isOl || ulPrefix(t) >= 0) {
      flush()
      const items: string[] = []
      for (; i < lines.length; i++) {
        const l = (lines[i] ?? '').trimStart()
        const p = isOl ? olPrefix(l) : ulPrefix(l)
        if (p >= 0) {
          items.push(l.substring(p))
          continue
        }
        if (l === '' && listContinues(lines, i + 1, isOl)) {
          continue
        }
        break
      }
      const lb = new MdBlock()
      lb.kind = 'list'
      lb.ordered = isOl
      lb.items = items
      out.push(lb)
      continue
    }
    if (t.startsWith('>')) {
      flush()
      const body: string[] = []
      for (; i < lines.length && (lines[i] ?? '').trimStart().startsWith('>'); i++) {
        const q = (lines[i] ?? '').trimStart().substring(1)
        body.push(q.startsWith(' ') ? q.substring(1) : q)
      }
      const qb = new MdBlock()
      qb.kind = 'quote'
      qb.body = body.join('\n')
      out.push(qb)
      continue
    }
    if (t === '') {
      flush()
      i += 1
      continue
    }
    text.push(raw)
    i += 1
  }
  flush()
  return out
}

// ---------- 行内 ----------
export type InlineKind = 'text' | 'code' | 'strong' | 'em' | 'link'

export class InlineTok {
  kind: InlineKind = 'text'
  text: string = ''
  url: string = ''   // link
}

export class InlineParse {
  tok: InlineTok | null = null   // 命中则非空
  end: number = 0                // 命中时消费到的位置
}

/** 链接只认这几种地址; 其余(如 javascript:)整段当普通文本。 */
export function isSafeUrl(url: string): boolean {
  const u = url.toLowerCase()
  return u.startsWith('http://') || u.startsWith('https://') || u.startsWith('mailto:') || u.startsWith('#')
}

function isAlnum(c: string): boolean {
  const k = c.charCodeAt(0)
  return (k >= 48 && k <= 57) || (k >= 65 && k <= 90) || (k >= 97 && k <= 122)
}

function isWs(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\u3000'
}

/** 从 at 起找闭合 ` (不跨行); 返回闭合位置, 无则 -1 */
function closeBacktick(s: string, from: number): number {
  for (let j = from; j < s.length; j++) {
    const c = s.charAt(j)
    if (c === '`') {
      return j
    }
    if (c === '\n') {
      return -1
    }
  }
  return -1
}

/** 尝试在 at 处解析一个行内标记(顺序同 Windows parse.ts L95: 行内代码 / 粗体 / 斜体 / 链接)。 */
function tryInline(s: string, at: number): InlineParse {
  const r = new InlineParse()
  const c = s.charAt(at)
  if (c === '`') {
    const j = closeBacktick(s, at + 1)
    if (j > at + 1) {
      const t = new InlineTok()
      t.kind = 'code'
      t.text = s.substring(at + 1, j)
      r.tok = t
      r.end = j + 1
    }
    return r
  }
  if (c === '*' && s.charAt(at + 1) === '*') {
    // 粗体: ** 开头不贴空白、不三连; 内容 lazy; 闭合 ** 前不贴空白/星号
    const first = s.charAt(at + 2)
    if (isWs(first) || first === '*' || first === '') {
      return r
    }
    for (let j = at + 2; j < s.length - 1; j++) {
      if (s.charAt(j) === '*' && s.charAt(j + 1) === '*') {
        const prev = s.charAt(j - 1)
        if (isWs(prev) || prev === '*') {
          return r
        }
        const t = new InlineTok()
        t.kind = 'strong'
        t.text = s.substring(at + 2, j)
        r.tok = t
        r.end = j + 2
        return r
      }
      if (s.charAt(j) === '\n') {
        return r
      }
    }
    return r
  }
  if (c === '*') {
    // 斜体: 前面不能紧挨字母数字; 开头不贴空白; 闭合 * 前不贴空白, 后面不能再接 *
    if (at > 0 && isAlnum(s.charAt(at - 1))) {
      return r
    }
    const first = s.charAt(at + 1)
    if (isWs(first) || first === '*' || first === '') {
      return r
    }
    for (let j = at + 1; j < s.length; j++) {
      const cj = s.charAt(j)
      if (cj === '\n') {
        return r
      }
      if (cj === '*') {
        const prev = s.charAt(j - 1)
        if (isWs(prev) || s.charAt(j + 1) === '*') {
          return r
        }
        const t = new InlineTok()
        t.kind = 'em'
        t.text = s.substring(at + 1, j)
        r.tok = t
        r.end = j + 1
        return r
      }
    }
    return r
  }
  if (c === '[') {
    const rb = s.indexOf('](', at + 1)
    if (rb < 0) {
      return r
    }
    const ltext = s.substring(at + 1, rb)
    if (ltext.length === 0 || ltext.indexOf('\n') >= 0 || ltext.indexOf(']') >= 0) {
      return r
    }
    const rp = s.indexOf(')', rb + 2)
    if (rp < 0) {
      return r
    }
    const url = s.substring(rb + 2, rp)
    if (url.length === 0 || /[\s()]/.test(url)) {
      return r
    }
    if (!isSafeUrl(url)) {
      // 不安全地址: 整段当文本(与 Windows 一致: 命中后按 text 推入)
      const t = new InlineTok()
      t.kind = 'text'
      t.text = s.substring(at, rp + 1)
      r.tok = t
      r.end = rp + 1
      return r
    }
    const t = new InlineTok()
    t.kind = 'link'
    t.text = ltext
    t.url = url
    r.tok = t
    r.end = rp + 1
    return r
  }
  return r
}

/** 行内切分(只认闭合标记; 半截的 ** / ` / [ 原样当文本——流式输出期间每次整段重排)。 */
export function tokenizeInline(text: string): InlineTok[] {
  const out: InlineTok[] = []
  let last = 0
  let i = 0
  while (i < text.length) {
    const c = text.charAt(i)
    if (c === '`' || c === '*' || c === '[') {
      const r = tryInline(text, i)
      if (r.tok !== null) {
        if (i > last) {
          const t = new InlineTok()
          t.kind = 'text'
          t.text = text.substring(last, i)
          out.push(t)
        }
        out.push(r.tok)
        last = r.end
        i = r.end
        continue
      }
    }
    i++
  }
  if (last < text.length) {
    const t = new InlineTok()
    t.kind = 'text'
    t.text = text.substring(last)
    out.push(t)
  }
  return out
}

// ---------- 会话流条目(Windows stream/types.ts 的各类 Item, 单一交错列表; LOC-F3a 起多了 thinking 一类) ----------
export type ItemKind = 'user' | 'assistant' | 'tool' | 'approval' | 'artifact' | 'turnsum' | 'error' | 'thinking'
export type ToolState = 'running' | 'error' | 'done'

/** 一条运行失败的原文(内核给的错误码与错误串; 错误卡上只出现在「查看详情」里)。LOC-F3a = Windows stream/types.ts 的 FailureEntry。 */
export class FailureEntry {
  code: string = ''
  message: string = ''

  constructor(code: string, message: string) {
    this.code = code
    this.message = message
  }
}

export class StreamItem {
  kind: ItemKind = 'user'
  id: string = ''
  // user / assistant
  text: string = ''
  // tool
  name: string = ''
  argsPreview: string = ''
  outputPreview: string | null = null   // null = 运行中(与 Windows undefined 同义)
  isError: boolean = false
  startedAt: string = ''                // ISO; '' = 无数据
  completedAt: string = ''
  // approval
  approvalId: string = ''
  risk: string = ''
  sessionId: string = ''
  decided: boolean | null = null        // null = 待决定; true/false = 已批准/已拒绝
  // artifact
  relPath: string = ''
  title: string = ''
  // turnsum
  turns: number = 0
  tools: number = 0
  tokens: number = -1                   // -1 = 无数据
  // error
  code: string = ''
  runId: string = ''
  // LOC-F3a(Windows UserItem.sent): 本窗口发出时的原文(内核回显的 task 以它结尾, 据此去重); '' = 不是本窗口发的(回放 / 别的入口 / 注入)
  sent: string = ''
  // LOC-F3a(Windows ThinkingItem): 思考块的时刻(毫秒); thinkEndedAt < 0 = 还在进行
  thinkStartedAt: number = -1
  thinkEndedAt: number = -1
  // LOC-F3a(Windows ErrorItem): 同一运行里并进这张卡的多条失败; stopped = 用户点了停止之后才失败的
  failures: FailureEntry[] = []
  stopped: boolean = false

  isTool(): boolean {
    return this.kind === 'tool'
  }
}

/** 全字段拷贝(LOC-F3a: 会话流的纯函数靠它改末尾条目而不动原对象; StreamItem 加字段时这里要跟着加)。 */
export function cloneStreamItem(src: StreamItem): StreamItem {
  const n = new StreamItem()
  n.kind = src.kind
  n.id = src.id
  n.text = src.text
  n.name = src.name
  n.argsPreview = src.argsPreview
  n.outputPreview = src.outputPreview
  n.isError = src.isError
  n.startedAt = src.startedAt
  n.completedAt = src.completedAt
  n.approvalId = src.approvalId
  n.risk = src.risk
  n.sessionId = src.sessionId
  n.decided = src.decided
  n.relPath = src.relPath
  n.title = src.title
  n.turns = src.turns
  n.tools = src.tools
  n.tokens = src.tokens
  n.code = src.code
  n.runId = src.runId
  n.sent = src.sent
  n.thinkStartedAt = src.thinkStartedAt
  n.thinkEndedAt = src.thinkEndedAt
  n.failures = src.failures
  n.stopped = src.stopped
  return n
}

export class ToolGroup {
  id: string = ''
  tools: StreamItem[] = []
}

export class ToolBlock {
  isGroup: boolean = false
  tool: StreamItem | null = null
  group: ToolGroup | null = null
}

/** 工具类别 → Lucide 图标名(Windows toolCategory) */
export function toolCategory(name: string): string {
  const t = name.toLowerCase()
  if (/(delete|remove|trash|rmdir|unlink)/.test(t)) {
    return 'trash'
  }
  if (/(write|edit|patch|create|mkdir|rename|move|apply)/.test(t)) {
    return 'pencil'
  }
  if (/(exec|shell|bash|cmd|powershell|spawn|terminal|run)/.test(t)) {
    return 'terminal'
  }
  if (/(fetch|http|web|net|curl|request|browser)/.test(t)) {
    return 'globe'
  }
  if (/(read|list|search|glob|grep|find|view|cat|ls)/.test(t)) {
    return 'file'
  }
  return 'wrench'
}

function isoNow(): string {
  return new Date().toISOString()
}

export function nowIso(): string {
  return isoNow()
}

function parseIsoMs(s: string): number {
  if (s === '') {
    return NaN
  }
  return Date.parse(s)
}

function pad2(n: number): string {
  return n < 10 ? '0' + n.toString() : n.toString()
}

/** 耗时: 毫秒 → "340ms" / "1.2s" / "2m 05s"; 没有时间戳(历史回放)返回 ''。 */
export function fmtDuration(startedAt: string, completedAt: string): string {
  if (startedAt === '' || completedAt === '') {
    return ''
  }
  const ms = parseIsoMs(completedAt) - parseIsoMs(startedAt)
  if (Number.isNaN(ms) || ms < 0) {
    return ''
  }
  if (ms < 1000) {
    return Math.max(1, Math.round(ms)).toString() + 'ms'
  }
  if (ms < 60000) {
    return (ms / 1000).toFixed(1) + 's'
  }
  return Math.floor(ms / 60000).toString() + 'm ' + pad2(Math.round((ms % 60000) / 1000)) + 's'
}

export function toolStateOf(t: StreamItem): ToolState {
  if (t.outputPreview === null) {
    return 'running'
  }
  return t.isError ? 'error' : 'done'
}

/** 连续 ≥2 个"已完成且未出错"的工具折叠成一组; 运行中 / 出错的工具单独成行并打断连续段。 */
export function groupTools(items: StreamItem[]): ToolBlock[] {
  const out: ToolBlock[] = []
  let run: StreamItem[] = []
  const flush = (): void => {
    if (run.length >= 2) {
      const g = new ToolGroup()
      g.id = 'g-' + (run[0] as StreamItem).id
      g.tools = run
      const b = new ToolBlock()
      b.isGroup = true
      b.group = g
      out.push(b)
    } else {
      for (const t of run) {
        const b = new ToolBlock()
        b.tool = t
        out.push(b)
      }
    }
    run = []
  }
  for (const t of items) {
    if (t.outputPreview !== null && !t.isError) {
      run.push(t)
      continue
    }
    flush()
    const b = new ToolBlock()
    b.tool = t
    out.push(b)
  }
  flush()
  return out
}

/** 组内去重工具名, ` · ` 连接(Windows ToolGroup meta) */
export function groupMeta(tools: StreamItem[]): string {
  const names: string[] = []
  for (const t of tools) {
    if (names.indexOf(t.name) < 0) {
      names.push(t.name)
    }
  }
  return names.join(' · ')
}

/** 从 argsPreview 提取目标(常见参数键); 解析不出时截首行摘要。 */
export function approvalTargetOf(argsPreview: string): string {
  try {
    const a = JSON.parse(argsPreview) as Record<string, Object>
    const keys = ['path', 'file', 'target', 'dest', 'cwd', 'command', 'cmd', 'url']
    for (const k of keys) {
      const v = a[k]
      if (typeof v === 'string' && (v as string) !== '') {
        return v as string
      }
    }
  } catch (e) {
    // 非 JSON 参数
  }
  const firstNl = argsPreview.indexOf('\n')
  const first = firstNl >= 0 ? argsPreview.substring(0, firstNl) : argsPreview
  return first.substring(0, 120)
}

export type ApprovalScope = 'write' | 'delete' | 'exec' | 'read' | 'net' | 'tool'

/** 权限范围(按工具名推断的展示文案; 不替代 runtime 审批门)。 */
export function approvalScopeOf(tool: string): ApprovalScope {
  const t = tool.toLowerCase()
  if (/(delete|remove|trash|drop)/.test(t)) {
    return 'delete'
  }
  if (/(write|create|mkdir|rename|move|patch|edit)/.test(t)) {
    return 'write'
  }
  if (/(exec|shell|bash|cmd|powershell|spawn|run)/.test(t)) {
    return 'exec'
  }
  if (/(fetch|http|web|net|curl|request)/.test(t)) {
    return 'net'
  }
  if (/(read|list|glob|search|stat|grep|find)/.test(t)) {
    return 'read'
  }
  return 'tool'
}

/** 信封 payload 里的 argsPreview / outputPreview(Windows 用 runtime 给的预览; 深开鸿旧路只有 args 对象 → 这里兼容两种) */
export function previewOfArgs(args: Object | null): string {
  if (args !== null && typeof args === 'object') {
    try {
      const j = JSON.stringify(args)
      return j.length > 120 ? j.substring(0, 117) + '…' : j
    } catch (e) {
      return ''
    }
  }
  return ''
}

/**
 * FIX-19: outer ForEach key of a tool segment in StreamItemsView. Must change when
 *   - a tool completes (running -> done) so the segment node is rebuilt and the inner
 *     ForEach (key carries r/d) re-diffs; otherwise ToolRowCard keeps a stale @Prop block
 *     and the status stays "running" forever (= O3-10 approval card / decided, same class).
 *   - a card is expanded/collapsed (expanded state lives in the child @State `open`,
 *     reported up via onOpen; the parent keys on it so the segment is not reused with a
 *     different expand state).
 * openIds = ids of the cards currently expanded (tool id, or group id for a group block).
 */
export function toolSegKey(si: number, tools: ToolBlock[], openIds: string[]): string {
  let k = 'sg:' + si.toString() + ':tools'
  for (const b of tools) {
    if (b.isGroup) {
      const g = b.group as ToolGroup
      k += ':g:' + g.id + ':' + (openIds.indexOf(g.id) >= 0 ? 'o' : 'c')
      for (const t of g.tools) {
        k += '/' + t.id + (t.outputPreview === null ? 'r' : t.isError ? 'e' : 'd')
      }
    } else {
      const t = b.tool as StreamItem
      k += ':t:' + t.id + ':' + (t.outputPreview === null ? 'r' : t.isError ? 'e' : 'd') + ':' + (openIds.indexOf(t.id) >= 0 ? 'o' : 'c')
    }
  }
  return k
}
