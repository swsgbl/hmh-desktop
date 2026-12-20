/**
 * FIX-3 B10: 审批模式读取(与 model/Guards.ets approvalOf 同构)
 * 契约(routes/state 实读 2026-12-04): GET /api/state 返回 `settings.approval: 'ask' | 'auto'`;
 * Windows 基准 App.tsx L391 `r.settings?.approval === 'auto'`。
 * 旧代码读顶层 `o.approval`(不存在) → 永远 'ask', 徽章永不出现。
 */

export type ApprovalMode = 'ask' | 'auto'

/** 从 /api/state 对象取审批模式: settings.approval 优先, 顶层 approval 兜底; 其它值一律 'ask' */
export function approvalOf(v: unknown): ApprovalMode {
  if (typeof v !== 'object' || v === null) return 'ask'
  const o = v as Record<string, unknown>
  const s = o.settings
  if (typeof s === 'object' && s !== null) {
    const a = (s as Record<string, unknown>).approval
    if (a === 'auto') return 'auto'
    if (a === 'ask') return 'ask'
  }
  const top = o.approval
  if (top === 'auto') return 'auto'
  if (top === 'ask') return 'ask'
  return 'ask'
}

/** 有效值才认(设置页切换 / POST /api/config 回包校验) */
export function isApprovalMode(v: unknown): v is ApprovalMode {
  return v === 'ask' || v === 'auto'
}

/** O3-10 F: 徽章点击的下一档(Windows Toolbar: ask ↔ auto 二态互切); 未知 / 异常值一律回 ask(安全侧) */
export function nextApproval(cur: unknown): ApprovalMode {
  return cur === 'ask' ? 'auto' : 'ask'
}

/** O3-10 F: POST /api/config 回包是否确认成功(Windows bridge.approvalSet → { ok: true });
 *  只有确认成功才翻本地 —— 内核不可达 / 拒绝时保持原值, 不假切换。 */
export function approvalAckOk(v: unknown): boolean {
  return typeof v === 'object' && v !== null && (v as Record<string, unknown>).ok === true
}
