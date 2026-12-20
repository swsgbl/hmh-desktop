/**
 * 审批卡派生 ArkTS 版(与 tests/approval-rows.ts 同构, 严苛模式)。
 * 事实边界: SSE approvalReq 只带 { name, args, sessionId }, "目标"从 args 如实派生; 派生不出 = 未提供, 绝不伪造。
 */

/** 候选目标键(按优先级) */
const TARGET_KEYS: string[] = ['path', 'file_path', 'filePath', 'command', 'cmd', 'url', 'query', 'pattern', 'sessionId', 'id']

/** 从 args 取"目标": 逐个候选键取第一个非空字符串; 都没有 → '' */
export function approvalTarget(args: Object | null): string {
  if (args === null) {
    return ''
  }
  const a = args as Record<string, Object>
  for (const k of TARGET_KEYS) {
    const v = a[k]
    if (typeof v === 'string' && (v as string).trim() !== '') {
      return v as string
    }
  }
  return ''
}

/** 目标超长时中段省略(保头保尾); ≤ max 原样返回 */
export function clipMiddle(s: string, max: number): string {
  if (max < 4 || s.length <= max) {
    return s
  }
  const head = Math.ceil((max - 1) * 0.6)
  const tail = max - 1 - head
  return s.substring(0, head) + '…' + s.substring(s.length - tail)
}

/** 参数预览: JSON 缩进 2; 超过 maxChars 截断加省略号; 不可序列化 → '' */
export function approvalArgsPreview(args: Object | null, maxChars: number = 600): string {
  if (args === null) {
    return ''
  }
  try {
    const s = JSON.stringify(args, null, 2)
    if (s === undefined) {
      return ''
    }
    return s.length > maxChars ? s.substring(0, maxChars) + '…' : s
  } catch (e) {
    return ''
  }
}

/** 高风险工具(命令/删除类): 审批卡正文措辞升级用 */
export function isDangerousTool(name: string): boolean {
  const n = name.toLowerCase()
  return n.indexOf('delete') >= 0 || n.indexOf('remove') >= 0 || n.indexOf('command') >= 0
    || n.indexOf('shell') >= 0 || n.indexOf('exec') >= 0
}
