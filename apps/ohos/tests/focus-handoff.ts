// tests/focus-handoff.ts — entry/src/main/ets/model/FocusHandoff.ets 的同构镜像(宿主机跑不了 .ets 的 struct / 装饰器,
//   纯函数在这里真跑;pol5-focus-handoff.test.ts 另外比对两边的转译结果,防止两边走样)。改一边必须改另一边。
/** 对话框打开之前哪个输入框拿着焦点 → 关掉之后焦点回哪儿:'composer' | 'search' | ''(都没有就不还) */
export function focusBackTarget(composerFocused: boolean, searchFocused: boolean): string {
  if (composerFocused) {
    return 'composer'
  }
  return searchFocused ? 'search' : ''
}

/** 三个对话框是不是都关了(焦点只在它们全关之后才回去:面板切到设置时那笔记账留着) */
export function dialogsClosed(cmdk: boolean, shortcuts: boolean, settings: boolean): boolean {
  return !cmdk && !shortcuts && !settings
}

/** 回焦的节点 id(没得还就是空串) */
export function focusBackId(target: string): string {
  if (target === 'composer') {
    return 'composer-input'
  }
  return target === 'search' ? 'sb-search' : ''
}

/** POL5b:Ctrl 松开之后多久之内到达的插入,仍算「Ctrl 按着时按的键」 */
export const CHORD_INSERT_GRACE_MS: number = 60

/**
 * POL5b:输入区里 Ctrl 按着时插进来的字符是哪个快捷键(取证机实测 2027-01-01 23:27–23:47)。
 *  这个平台上,输入区聚焦时可打印字符不经按键回调,被文字输入(输入法)当一次普通字符提交:onWillInsert 看得到、onKeyEvent 看不到
 *  (Ctrl 本身的 Down / Up 两边都到;带字母的组合键如 Ctrl+K 照常走按键事件)。所以 Composer 在落笔之前拦:
 *  Ctrl 按着 + 插入「/」= 快捷键面板(Ctrl+/)、插入「,」= 设置(Ctrl+,),字不落进输入区。别的字符返回空串 = 照常插入。
 *  ctrlHeld = 此刻 Ctrl 是否按着;sinceCtrlUp = 距上一次 Ctrl 松开过了多少毫秒(从没松开过给一个很大的数)。
 *  要宽限的原因:提交比按键事件晚几毫秒到;界面线程忙的时候系统把攒下的按键事件挨着送,Ctrl 的按下与松开只差 1–4 毫秒,
 *  提交比松开还晚 10–15 毫秒 —— 只看「此刻按着」会漏(取证机 23:46 量到)。人松开 Ctrl 再去按「/」,两下之间至少几十上百毫秒,
 *  再加提交延迟,落不进这 60 毫秒。
 */
export function chordInsertHotkey(inserted: string, ctrlHeld: boolean, sinceCtrlUp: number): string {
  if (!ctrlHeld && sinceCtrlUp > CHORD_INSERT_GRACE_MS) { return '' }
  if (inserted === '/') {
    return 'shortcuts'
  }
  return inserted === ',' ? 'settings' : ''
}
