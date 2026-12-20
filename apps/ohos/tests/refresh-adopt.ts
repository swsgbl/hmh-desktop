/**
 * FIX-35: 侧栏刷新结果「要不要采用」(与 model/Guards.ets adoptRefresh / adoptAppend 同构)
 *
 * 背景(FIX-33 审查出, RESUME FIX-35 断点 1 复现): Sidebar.refresh() 有 6 个触发源, 各自独立 async 无序号。
 * 典型时序 = aboutToAppear 的 refresh#1 撞上地址未就绪 → 失败; hostState ready 的 refresh#2 成功清 errMsg;
 * refresh#1 的 catch 晚到又把「网络不可达」写回 → 列表已到位却常驻红字条(把列表推低 28px)。
 *
 * 规则: ①每次刷新领一个递增序号, 只有最新一次可以写 sessions / errMsg / loading;
 *      ②请求发出后模式(演示 ↔ 真实)变过的旧请求, 成功和失败都丢弃;
 *      ③loadMore 是「追加」, 不领新号, 只在期间没发生新刷新且模式没变时追加。
 * 真正加载失败(最新一次请求失败)红字条照常显示。
 */

/** 最新一次刷新并且模式没变 → 采用(写列表 / 清 errMsg / 关 loading); 否则丢弃 */
export function adoptRefresh(mySeq: number, curSeq: number, demoAtStart: boolean, demoNow: boolean): boolean {
  return mySeq === curSeq && demoAtStart === demoNow
}

/** 追加(loadMore 成功): 期间没有新刷新(seq 未变)且模式没变 → 追加到现有列表; 否则丢弃 */
export function adoptAppend(seqAtStart: number, curSeq: number, demoAtStart: boolean, demoNow: boolean): boolean {
  return seqAtStart === curSeq && demoAtStart === demoNow
}

/** 失败写提示(loadMore / doUseWs 的 catch): 期间没有新刷新 → 写; 否则丢弃(新刷新自己负责列表与提示) */
export function adoptStaleError(seqAtStart: number, curSeq: number): boolean {
  return seqAtStart === curSeq
}
