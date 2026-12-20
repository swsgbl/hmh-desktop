/**
 * 侧栏会话时间(本地时区;LOC-F3a = Windows WFB1 的 apps/desktop/renderer/src/local-time.ts):
 * 内核给的是 ISO 时间串,直接截前 16 位显示出来的是 UTC。这里按本机时区排成 "YYYY-MM-DD HH:MM";排序仍用原始时间戳,不经这里。
 * Windows 用 Intl.DateTimeFormat(还带一个只给测试用的 timeZone 参数);ArkTS 版直接读 Date 的本地字段,
 * 显示结果相同(都是本机时区的年月日时分)。时间串解析不了时退回"截前 16 位"的旧显示,不抛错。
 */
export function formatLocalTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) {
    return iso.slice(0, 16).replace('T', ' ')
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function pad2(n: number): string {
  return n < 10 ? '0' + n.toString() : n.toString()
}
