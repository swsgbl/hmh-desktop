/**
 * 纯逻辑镜像(与 entry/ets/model/AppStore.ets injectDebugApproval 同构)
 * O3-10 E5 调试钩子: 构造一条假的 approval.required 信封(event: hmh), 走与内核推送相同的 Reducer 路径。
 * 仅 dbgApproval 为 true 时调用方才注入; 本函数不读 AppStorage, 由调用方决定。
 */
export interface DebugApprovalOpts {
  sessionId: string
  tool?: string
  argsPreview?: string
  risk?: string
  now?: () => string
}

export const DBG_APPROVAL_ID = 'dbg-approval-1'

/** 返回 SseFrame 形状的 {id,event,data}; sessionId 为空 → null(与 AppStore 守卫一致) */
export function buildDebugApprovalFrame(o: DebugApprovalOpts): { id: string; event: string; data: string } | null {
  if (o.sessionId === '') {
    return null
  }
  const payload: Record<string, unknown> = {
    approvalId: DBG_APPROVAL_ID,
    tool: o.tool ?? 'write_file',
    argsPreview: o.argsPreview ?? '{\n  "path": "o310-approval-proof.txt",\n  "content": "hello"\n}',
    risk: o.risk ?? '执行工具 write_file(可能修改文件);批准后 runtime 可立即执行。'
  }
  const env: Record<string, unknown> = {
    schemaVersion: 1,
    eventId: 'dbg-approval-evt-1',
    sessionId: o.sessionId,
    runId: 'dbg-run-1',
    seq: 1,
    occurredAt: o.now ? o.now() : new Date().toISOString(),
    kind: 'approval.required',
    payload
  }
  return { id: '', event: 'hmh', data: JSON.stringify(env) }
}

/** 调用方守卫: 仅 want 参数 hmhApproval === '1' 时为 true(EntryAbility 解析) */
export function wantDebugApproval(v: string | undefined): boolean {
  return v === '1'
}
