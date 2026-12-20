/**
 * 消息流的滚动跟随里可以纯算的两条规则(ChatStream 用;单测见 scripts/__tests__/ui-stream-follow.test.mjs)。
 */
/** 离底多少像素以内算「贴底」(滚动条拇指仍碰得到底的范围内都继续跟随)。 */
export const BOTTOM_SLACK = 40;

/** 新内容上屏时要不要亮「有新内容」:只有用户上滚(离开底部)之后才亮;还贴底就跟着到底。 */
export function lightsNewContent(stuck: boolean): boolean {
  return !stuck;
}

/** 视口尺寸变了(窗口缩放 / 检查器收展 / 输入区长高)时要不要跟着到底:原来贴底、且此刻离底已超过阈值才跟。
 *  没有人滚过 —— 新内容与视口在同一帧里都变了的话,这一刻离底的距离会越过阈值,量出来像「已滚离」,其实只是还没来得及跟到底。
 *  阈值以内本来就还算贴底,不动它:空状态在底部抽屉那一档只超出视口几个像素,推到底会让它整块上移。gap = scrollHeight - scrollTop - clientHeight。 */
export function resizeFollows(stuck: boolean, gap: number): boolean {
  return stuck && gap >= BOTTOM_SLACK;
}
