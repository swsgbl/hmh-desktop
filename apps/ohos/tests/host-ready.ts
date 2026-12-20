/**
 * FIX-15: host 连接状态上升沿(与 model/Guards.ets shouldRefetchOnHost 同构)
 * Windows 基准 App.tsx L342-344 / L939-943: useEffect(..., [hostState]) 在 hostState 变为 'ready' 时
 * 拉 refreshSessions(null) / refreshWorkspaces() / refreshProviders()。
 * 深开鸿侧 hostState 由 AppStore.notifySse 写入(ready / off 二值); Sidebar @Watch('hostState') 用本函数做边沿检测。
 */

export const HOST_READY = 'ready'

/** 上一次不是 ready、这一次是 ready → true(才重拉); 其它一切(含 ready→ready 同值重写、ready→off、off→off)→ false */
export function shouldRefetchOnHost(prev: string, next: string): boolean {
  return prev !== HOST_READY && next === HOST_READY
}
