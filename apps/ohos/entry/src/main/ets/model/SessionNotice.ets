/**
 * LOC-F3u(Windows App.tsx L282-303 + electron/main/index.ts notifyEvent L149-165): 别的会话的帧里, 有三类要跨会话让用户知道 ——
 *   审批等待(系统通知必弹 + 应用内带「查看」的提示条, 点了切到那个会话)、运行完成 / 运行失败(只走系统通知: 应用不在前台时才弹, 见 Notify.notifyPlan)。
 * 打开着一个会话时, toRunEvent 会把别的会话的帧整个丢掉(FIX-17 ②: 不归并进当前视图), 所以 AppStore.handleFrame 得先来问这里。
 * LOC-F3x: 审批结果帧(信封 approval.done / 旧事件名 approvalDone)也算「别的会话的」—— 不提醒, 只让 AppStore 把那个会话留着的审批卡标成已决定。
 * 纯换算: 不发通知、不写 AppStorage。 */
import { RawEvent } from './Types'

export class OtherSessionNotice {
  kind: string = ''        // 'approval.required' | 'approval.done' | 'run.completed' | 'run.failed'
  sessionId: string = ''
  tool: string = ''        // 只对审批有意义: 信封 payload.tool, 旧协议的帧退到 name
}

/** 这一帧是不是「不是当前打开的那个会话」的审批等待 / 审批结果 / 运行完成 / 运行失败;不是 → null(没带会话号的、当前会话的、别的种类) */
export function otherSessionNotice(raw: RawEvent, currentSession: string): OtherSessionNotice | null {
  const d = raw.data as Record<string, Object>
  const sid = str(d['sessionId'])
  if (sid === '' || sid === currentSession) {
    return null
  }
  let kind = ''
  if (raw.event === 'hmh') {
    const k = str(d['kind'])
    if (k === 'approval.required' || k === 'approval.done' || k === 'run.completed' || k === 'run.failed') {
      kind = k
    }
  } else if (raw.event === 'approvalReq') {
    kind = 'approval.required'
  } else if (raw.event === 'approvalDone') {
    kind = 'approval.done'
  } else if (raw.event === 'final') {
    kind = 'run.completed'
  } else if (raw.event === 'error') {
    kind = 'run.failed'
  }
  if (kind === '') {
    return null
  }
  const n = new OtherSessionNotice()
  n.kind = kind
  n.sessionId = sid
  n.tool = approvalTool(d)
  return n
}

/** 审批帧里的工具名: 信封 payload.tool → 顶层 tool → payload.name → 顶层 name。
 *  Windows 取的是 payload.tool(notifyEvent 的 `p.tool ?? '操作'`、提示条的 `p.tool ?? ''`);旧协议的帧只有 name, 这里退到 name, 冒号后面不留空。 */
export function approvalTool(d: Record<string, Object>): string {
  const p = d['payload']
  const po = (p !== undefined && p !== null && typeof p === 'object') ? p as Record<string, Object> : d
  const t1 = str(po['tool'])
  if (t1 !== '') {
    return t1
  }
  const t2 = str(d['tool'])
  if (t2 !== '') {
    return t2
  }
  const n1 = str(po['name'])
  if (n1 !== '') {
    return n1
  }
  return str(d['name'])
}

function str(v: Object | undefined): string {
  return typeof v === 'string' ? v as string : ''
}
