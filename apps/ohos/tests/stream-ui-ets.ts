/**
 * 会话流界面的纯函数(LOC-F3b;不引 ArkUI,宿主机上按字节拷贝直接测)。
 *   itemSegKey   非工具段的 ForEach key —— 要带会变的内容:同 key 不重跑 itemGen(审批卡决定后不重画, O3-10 E5 踩过)
 *   idIn / idSet 思考块 / 失败卡的展开态, 由 StreamItemsView 持有: 进行中的思考块每来一段都会重建节点,
 *                状态放在组件自己身上会被重置成折叠(Windows <details> 是原生状态, 节点不重建)
 *   waitText     等待占位此刻显示哪句(排队中… / 正在连接模型… / 模型响应较慢,已等待 N 秒…)
 *   thinkTitle   思考块标题(思考中… / 思考了 N 秒;英文 1 秒用单数那一句)
 */
import { StreamItem } from './stream-items-ets.ts'
import { WaitState, waitLabel, thinkingSeconds } from './run-feedback.ts'

/** 「词条键 + 秒数」:调用方 L(key).replace('{n}', String(n)) */
export class UiText {
  key: string = ''
  n: number = 0

  constructor(key: string, n: number) {
    this.key = key
    this.n = n
  }
}

export function idIn(list: string[], id: string): boolean {
  return id !== '' && list.indexOf(id) >= 0
}

/** 把 id 加进展开清单 / 从里面去掉;返回新数组(没变化时返回原来那份) */
export function idSet(list: string[], id: string, open: boolean): string[] {
  if (id === '') {
    return list
  }
  const has = list.indexOf(id) >= 0
  if (open && !has) {
    return list.concat([id])
  }
  if (!open && has) {
    return list.filter((x: string) => x !== id)
  }
  return list
}

/** 文本的「样子」:长度 + 末尾 16 个字符。进行中的思考块到了上限(40000)之后长度不再变, 靠末尾这几个字认出新内容 */
export function textStamp(text: string): string {
  return `${text.length}:${text.slice(-16)}`
}

/** 非工具段的 key(工具段的 key 是 StreamItems.toolSegKey)。前缀与 O3-10 的写法相同, 后面带会变的内容 */
export function itemSegKey(si: number, it: StreamItem, queuedId: string, openThink: string[], openErr: string[]): string {
  let k = `sg:${si}:${it.kind}:${it.id}`
  if (it.kind === 'approval') {
    k += ':d:' + String(it.decided)
  } else if (it.kind === 'user') {
    if (queuedId !== '' && it.id === queuedId) {
      k += ':q'
    }
  } else if (it.kind === 'thinking') {
    k += `:t${textStamp(it.text)}:${it.thinkEndedAt < 0 ? 'l' : 'd'}:${idIn(openThink, it.id) ? 'o' : 'c'}`
  } else if (it.kind === 'error') {
    k += `:e${it.failures.length}:${it.stopped ? 's' : 'f'}:${idIn(openErr, it.id) ? 'o' : 'c'}`
  }
  return k
}

/** 占位此刻显示哪句(Windows WaitIndicator.tsx L17) */
export function waitText(wait: WaitState, now: number): UiText {
  const label = waitLabel(wait, now)
  if (label.phase === 'queued') {
    return new UiText('stream.waitQueued', 0)
  }
  if (label.phase === 'connecting') {
    return new UiText('stream.waitConnecting', 0)
  }
  return new UiText('stream.waitSlow', label.seconds)
}

/** 思考块标题(Windows ThinkingBlock.tsx L16) */
export function thinkTitle(it: StreamItem): UiText {
  if (it.thinkEndedAt < 0) {
    return new UiText('stream.thinkingLive', 0)
  }
  const n = thinkingSeconds(it.thinkStartedAt, it.thinkEndedAt, 0)
  return new UiText(n === 1 ? 'stream.thinkingDoneOne' : 'stream.thinkingDone', n)
}
