import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// POL1b 11 的深开鸿镜像(2027-01-01):提示条显示期间盯着锚点还在不在, 锚点被卸载就收起(Windows ui/Tooltip.tsx 的 WATCH_MS 轮询 + retire)。
// 这里读源码做断言(写法同 tests/locf3t-*.test.ts);Tooltip.ets 依赖 ArkUI, 宿主机上不能直接跑。
const tip = readFileSync(new URL('../entry/src/main/ets/components/Tooltip.ets', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const win = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/ui/Tooltip.tsx', 'utf8').replace(/\r\n/g, '\n')
const count = (s: string, needle: string): number => s.split(needle).length - 1

test('提示条盯着锚点: 每 300ms 看一眼(TipAnchor.byId), 锚点没了就收起;收起时停表', () => {
  assert.match(tip, /const WATCH_MS: number = 300\b/)
  assert.ok(tip.includes('setInterval(() => {') && tip.includes('}, WATCH_MS)'), '按 WATCH_MS 轮询')
  assert.ok(/gone = TipAnchor\.byId\(tipAnchorId\) === null/.test(tip), '按 id 找锚点')
  assert.ok(tip.includes('if (gone) {\n      tipWatchStop()\n      tipHide()\n    }'), '锚点没了 = 收起')
  assert.ok(tip.includes('export function tipHide(): void {\n  tipWatchStop()'), '收起时停表')
})
test('按 id 排的提示(悬停)与聚焦显示都记下锚点 id;只给 TipAnchor 的不盯', () => {
  assert.ok(tip.includes('export function tipScheduleId(label: string, id: string): void {') && tip.includes('tipSchedule(label, a, id)'), '悬停: id 传进去')
  assert.ok(tip.includes('export function tipSchedule(label: string, a: TipAnchor, id: string = \'\'): void {'), '排期带可选 id')
  assert.ok(tip.includes("    AppStorage.setOrCreate('tipRev', (AppStorage.get<number>('tipRev') ?? 0) + 1)\n    tipWatchStart(id)\n  }, DELAY_MS)"), '显示出来那一刻开始盯')
  assert.ok(tip.includes('export function tipShowNow(label: string, a: TipAnchor, id: string = \'\'): void {') && tip.includes("  AppStorage.setOrCreate('tipText', label)\n  tipWatchStart(id)\n"), '聚焦显示也开始盯')
  assert.equal(count(tip, 'tipWatchStart('), 3, '定义 + 两处调用')
})
test('Windows 基准: TooltipHost 的锚点轮询与 retire 还在', () => {
  assert.ok(win.includes('const WATCH_MS = 300;'), 'Windows 的 WATCH_MS 变了')
  assert.ok(win.includes('if (el === null || !el.isConnected) hide();'), 'Windows 的「锚点不在文档里就收起」变了')
  assert.ok(win.includes('retire(el: HTMLElement | null): void'), 'Windows 的 retire 变了')
})
