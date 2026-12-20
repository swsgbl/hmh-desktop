/**
 * LOC-F3z:会话流的滚动跟随里可以纯算的几条规矩(基准 Windows NARROW4 f7a8623:renderer/src/stream-follow.ts 与 ChatStream.tsx L119–180;
 * WorkspacePane 用。逐字节拷贝在 tests/stream-follow-ets.ts, 由 tests/locf3z-stream-follow.test.ts 按字节钉住)。
 */

/** 离底多少 vp 以内算「贴底」(Windows BOTTOM_SLACK 40:滚动条拇指仍碰得到底的范围内都继续跟随)。 */
export const BOTTOM_SLACK: number = 40

/** 新内容上屏时要不要亮「有新内容」:只有用户上滚(离开底部)之后才亮;还贴底就跟着到底。(Windows lightsNewContent) */
export function lightsNewContent(farFromBottom: boolean): boolean {
  return farFromBottom
}

/** 视口尺寸变了(窗口缩放 / 检查器收展 / 输入区长高)时要不要跟着到底:原来贴底、且此刻离底已超过阈值才跟。(Windows resizeFollows)
 *  没有人滚过 —— 新内容与视口在同一帧里都变了的话, 这一刻离底的距离会越过阈值, 量出来像「已滚离」, 其实只是还没来得及跟到底。
 *  阈值以内本来就还算贴底, 不动它。gap = 内容高 − 滚动位置 − 视口高。 */
export function resizeFollows(farFromBottom: boolean, gap: number): boolean {
  return !farFromBottom && gap >= BOTTOM_SLACK
}

/** 离底多远:内容高 − 视口高 − 滚动位置(内容不足一屏时是负数, 算贴底)。 */
export function gapToBottom(contentH: number, clipH: number, yOffset: number): number {
  return contentH - clipH - yOffset
}

/** 按离底距离判「已滚离底部」:内容与视口都量到了才算;没量到当贴底。(Windows measure:scrollHeight − scrollTop − clientHeight < BOTTOM_SLACK 为贴底) */
export function isFarFromBottom(gap: number, measured: boolean): boolean {
  return measured && gap >= BOTTOM_SLACK
}
