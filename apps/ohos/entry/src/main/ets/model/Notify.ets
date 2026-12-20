/**
 * #19 通知:approvalReq → notificationManager 发本地通知
 * 点击通知 → wantAgent 拉起 EntryAbility(路由到会话页)
 * 纯逻辑:通知 id 生成/去重窗口(同工具名 10s 内不重复轰炸)
 */
export interface NotifyDecision {
  shouldPublish: boolean
  notifyId: number
}

const DEDUP_WINDOW_MS = 10_000

/** 通知 id:hash 工具名 → 稳定正整数(同一工具复用同一 id,新内容覆盖旧通知) */
export function notifyIdFor(toolName: string): number {
  let h = 0
  for (let i = 0; i < toolName.length; i++) {
    h = (h * 31 + toolName.charCodeAt(i)) | 0
  }
  return (h >>> 0) % 100000 + 1
}

/** 去重窗口:同 id 在窗口内已发过则跳过(防 SSE 重连重放轰炸) */
export function shouldNotify(id: number, now: number, lastSent: Map<number, number>): NotifyDecision {
  const prev = lastSent.get(id)
  if (prev !== undefined && now - prev < DEDUP_WINDOW_MS) {
    return { shouldPublish: false, notifyId: id } as NotifyDecision
  }
  lastSent.set(id, now)
  return { shouldPublish: true, notifyId: id } as NotifyDecision
}

/**
 * v7 O3-12 A14: 通知规则(与 Windows electron/main/index.ts notifyEvent L148-155 同构)
 *  - approval.required:必弹(标题「HMH 需要审批」,正文「{tool|操作} 等待你的批准」)
 *  - run.completed:仅应用不在前台 → 「HMH 任务完成」/「会话 {sid} 的任务已完成」
 *  - run.failed:   仅应用不在前台 → 「HMH 任务失败」/「会话 {sid} 的任务失败,点击查看」
 * 纯逻辑:只决定「发不发 + 用哪组文案键 + 去重 id」,不发通知;文案由 I18n.t 取(两语同文, Windows 原文)。
 */
export type NotifyKind = 'approval.required' | 'run.completed' | 'run.failed'

export interface NotifyPlan {
  publish: boolean
  id: number
  titleKey: string
  bodyKey: string
  /** 正文插值:approval → 工具名(空 → Windows 原文「操作」);completed/failed → 会话 id */
  arg: string
}

export function notifyPlan(kind: string, focused: boolean, name: string, sessionId: string): NotifyPlan {
  if (kind === 'approval.required') {
    const arg = name === '' ? '操作' : name
    return { publish: true, id: notifyIdFor('approval:' + arg), titleKey: 'notify.approvalTitle', bodyKey: 'notify.approvalBody', arg: arg } as NotifyPlan
  }
  if (kind !== 'run.completed' && kind !== 'run.failed') {
    return { publish: false, id: 0, titleKey: '', bodyKey: '', arg: '' } as NotifyPlan
  }
  if (focused) {
    return { publish: false, id: 0, titleKey: '', bodyKey: '', arg: '' } as NotifyPlan
  }
  const done = kind === 'run.completed'
  return {
    publish: true,
    id: notifyIdFor('run:' + sessionId),
    titleKey: done ? 'notify.doneTitle' : 'notify.failTitle',
    bodyKey: done ? 'notify.doneBody' : 'notify.failBody',
    arg: sessionId
  } as NotifyPlan
}
