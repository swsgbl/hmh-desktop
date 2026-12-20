/**
 * 审批卡派生(纯逻辑, 与 ArkTS 零依赖; model/ApprovalRows.ets 同构)。
 * 蓝本 §5.11: 审批卡 = alert 式(橙色 TriangleAlert + headline "需要批准:工具名" + 正文说明);
 *   "目标/权限"两行为分组键值; 参数预览 mono。
 * 事实边界: SSE approvalReq 事件只带 { name, args, sessionId }, 内核不下发独立的"目标/权限"字段。
 *   → 目标 = 从 args 按已知键如实派生, 派生不出显示"未提供"; 绝不伪造。
 */

export interface ApprovalArgs {
  [k: string]: unknown;
}

/** 候选目标键(按优先级); 值必须是非空字符串, 否则继续找 */
const TARGET_KEYS: readonly string[] = ['path', 'file_path', 'filePath', 'command', 'cmd', 'url', 'query', 'pattern', 'sessionId', 'id'];

/**
 * 从 args 取"目标": 逐个候选键取第一个非空字符串值; 都没有 → ''(调用方显示"未提供")。
 * 非对象(null / 数组 / 标量)一律 ''。
 */
export function approvalTarget(args: unknown): string {
  if (args === null || args === undefined || typeof args !== 'object' || Array.isArray(args)) return '';
  const a = args as ApprovalArgs;
  for (const k of TARGET_KEYS) {
    const v = a[k];
    if (typeof v === 'string' && v.trim() !== '') return v;
  }
  return '';
}

/** 目标超长时中段省略(保头保尾, 路径的关键信息在两端); ≤ max 原样返回 */
export function clipMiddle(s: string, max: number): string {
  if (max < 4 || s.length <= max) return s;
  const head = Math.ceil((max - 1) * 0.6);
  const tail = max - 1 - head;
  return s.slice(0, head) + '…' + s.slice(s.length - tail);
}

/** 参数预览: JSON 缩进 2; 超过 maxChars 截断加省略号; null/undefined/不可序列化 → '' */
export function approvalArgsPreview(args: unknown, maxChars: number = 600): string {
  if (args === null || args === undefined) return '';
  if (typeof args !== 'object') return String(args);
  try {
    const s = JSON.stringify(args, null, 2);
    if (s === undefined) return '';
    return s.length > maxChars ? s.slice(0, maxChars) + '…' : s;
  } catch {
    return '';
  }
}

/** 高风险工具(命令/删除类): 审批卡正文措辞升级用 */
export function isDangerousTool(name: string): boolean {
  const n = (name || '').toLowerCase();
  return n.indexOf('delete') >= 0 || n.indexOf('remove') >= 0 || n.indexOf('command') >= 0
    || n.indexOf('shell') >= 0 || n.indexOf('exec') >= 0;
}
