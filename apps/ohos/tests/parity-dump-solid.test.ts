/**
 * FIX-25 parity-dump --solid —— 源码锁单测。
 * --solid 必须复用 app 自己的「减少透明度」链路(aa start --ps hmhSolid → AppStore.saveReduceTransparency
 * → Th.setReduceTransparency),拍前打开、拍完恢复原值并复读确认;不许另写材质判断、不许把 prefs 整体打日志。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const dump = readFileSync(join(here, '../scripts/parity-dump.mjs'), 'utf8')
const ability = readFileSync(join(here, '../entry/src/main/ets/entryability/EntryAbility.ets'), 'utf8')
const store = readFileSync(join(here, '../entry/src/main/ets/model/AppStore.ets'), 'utf8')

test('FIX-25 --solid: 通过 --ps hmhSolid 重开 app 切档, 不直接改 prefs 文件', () => {
  assert.match(dump, /argv\.includes\('--solid'\)/, '必须解析 --solid')
  assert.match(dump, /--ps hmhSolid \$\{solid \? '1' : '0'\}/, '切换必须走 aa start --ps hmhSolid')
  assert.doesNotMatch(dump, /shell (sed|echo|vi)[^\n]*hmh_store/, '不许直接改写设备上的 prefs 文件')
  // 原值只从 reduceTransparency 这一个键读出; 键不存在 = false(玻璃档)
  assert.match(dump, /<bool key="reduceTransparency" value="\(true|false\)"\/>/, '只解析 reduceTransparency 一个键')
  assert.match(dump, /m \? m\[1\] === 'true' : false/, '键不存在时原值 = false')
})

test('FIX-25 --solid: 拍前打开 → 拍完恢复原值 → 复读 prefs 确认; 早退也恢复', () => {
  assert.match(dump, /relaunch\(true\b/, '拍前 relaunch(true) 打开不透明档')
  assert.match(dump, /relaunch\(solidBefore\)/, '拍完按原值 relaunch 恢复')
  // 热启不带 hmhWin: 带 1160x696 热启会让 p-root 变 1170x712(2026-12-06 实测); 窗口记忆由冷启配方定好
  assert.doesNotMatch(dump, /aa start -a EntryAbility -b \$\{BUNDLE\}[^`]*hmhWin/, 'relaunch/panel 热启不得带 hmhWin')
  // onNewWant 也必须消费 hmhSolid(aa start 热启不重跑 onCreate; 2026-12-06 实测: 只在 onCreate 时 --solid 不生效)
  assert.match(ability, /onNewWant[\s\S]*?wantParam\(p, 'hmhSolid'\)/, 'onNewWant 必须解析 hmhSolid')
  assert.match(dump, /const after = readSolid\(\)/, '恢复后必须复读 prefs')
  assert.match(dump, /after !== solidBefore\) \{ process\.exitCode = 4/, '恢复不一致 → 退出码 4')
  // try 内的早退用 ParityExit 抛出, 让 finally 先恢复设备, 再按原退出码退出(process.exit 不走 finally)
  assert.match(dump, /class ParityExit extends Error/, '早退必须用 ParityExit 抛出')
  assert.match(dump, /\} finally \{\s*if \(SOLID\) \{/, '恢复逻辑在 finally 里')
  assert.doesNotMatch(dump.slice(dump.indexOf('try {'), dump.indexOf('} catch (e)')), /process\.exit\(\d\)/, 'try 块内不许直接 process.exit(会跳过 finally)')
})

test('FIX-25 hmhSolid 通道复用设置页同一条 saveReduceTransparency → Th.setReduceTransparency 链路', () => {
  assert.match(ability, /wantParam\(p, 'hmhSolid'\)/, 'EntryAbility 必须解析 hmhSolid')
  assert.match(ability, /store\.saveReduceTransparency\(solid === '1'\)/, 'hmhSolid 必须调用 store.saveReduceTransparency')
  assert.match(store, /async saveReduceTransparency\(on: boolean\): Promise<void> \{[\s\S]*?Th\.setReduceTransparency\(on\)/, 'saveReduceTransparency 内部必须调 Th.setReduceTransparency')
  assert.match(store, /put\(KEY_REDUCE_TRANSPARENCY, on\)/, 'saveReduceTransparency 必须写 prefs(原值可被 readSolid 读回)')
  // 设置页开关走的是同一个 store 方法 —— 三者同源
  const settings = readFileSync(join(here, '../entry/src/main/ets/pages/SettingsPage.ets'), 'utf8')
  assert.match(settings, /this\.store\.saveReduceTransparency\(on\)/, '设置页开关也必须走 store.saveReduceTransparency')
})
