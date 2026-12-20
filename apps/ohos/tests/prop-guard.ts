/**
 * FIX-2(1): @Prop 数组 / 字符串安全读取 — 单测镜像(与 Composer.att/hits/s/canSend、LogsCell.rows 同构)。
 *
 * 根因: KaihongOS 6.1.2 AceStateMgmt 在 @Prop(不分数组/标量) update 周期内, build/update 路径上读 this.<prop> 可得 undefined
 *   - fix1b-hilog1: If 分支 this.attachments.length → TypeError → RuntimeError 退出
 *   - fix2 inject(数组守卫后): 发送钮 Row elmtId 165 this.input.trim() → TypeError → RuntimeError 退出
 * 守卫: Array.isArray / typeof 判定, 否则回退空值; 与 Windows Composer.tsx:125 / canSend 语义一致, 不改写内容。
 */

export type PropArr = string[] | undefined | null

/** 等价于 Composer.ets / GroupCell.ets 的 private att()/hits()/rows() */
export function safeArr(v: PropArr): string[] {
  return Array.isArray(v) ? v : []
}

/** 等价于 Composer.ets 的 private s(v) */
export function safeStr(v: string | undefined | null): string {
  return typeof v === 'string' ? v : ''
}

/** 等价于 Composer.canSend(): this.s(this.input).trim() !== '' && !this.sending */
export function canSend(input: string | undefined | null, sending: boolean): boolean {
  return safeStr(input).trim() !== '' && !sending
}

/** 等价于 If 分支条件 `this.att().length > 0`(Windows Composer.tsx:125) */
export function hasChips(v: PropArr): boolean {
  return safeArr(v).length > 0
}

/** 等价于 `this.att().indexOf(rel) >= 0` */
export function isPicked(v: PropArr, rel: string): boolean {
  return safeArr(v).indexOf(rel) >= 0
}

/** 等价于 LogsCell ForEach 内 `idx < this.rows().length - 1`(是否还需要发丝线) */
export function needsHairline(v: PropArr, idx: number): boolean {
  return idx < safeArr(v).length - 1
}

/** 原始写法(修前)在 undefined 上的行为 — 用于锁定「修前必崩、修后不崩」 */
export function rawLength(v: PropArr): number {
  // @ts-ignore: 故意复现修前 `this.attachments.length` 的直读
  return v.length
}
