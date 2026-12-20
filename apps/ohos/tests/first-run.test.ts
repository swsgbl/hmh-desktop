import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { reduceProbe, bannerKey, shouldShowWizard, WIZARD_OPTIONS, isConfigured, shouldAutoOpenWizard, autoWizardAtBoot } from './first-run.ts'

test('reduceProbe: 已有配置 → keep(不打扰,走自动重连)', () => {
  assert.equal(reduceProbe({ localStateOk: true, hmhInstalled: true, hasConfig: true }), 'keep')
  assert.equal(reduceProbe({ localStateOk: false, hmhInstalled: false, hasConfig: true }), 'keep')
})

test('reduceProbe: 本机 7788 在线且无配置 → local-share(默认连本地共享)', () => {
  assert.equal(reduceProbe({ localStateOk: true, hmhInstalled: true, hasConfig: false }), 'local-share')
  assert.equal(reduceProbe({ localStateOk: true, hmhInstalled: false, hasConfig: false }), 'local-share')
})

test('reduceProbe: 无服务但 hmh 已装 → local-guide(启动指引)', () => {
  assert.equal(reduceProbe({ localStateOk: false, hmhInstalled: true, hasConfig: false }), 'local-guide')
})

test('reduceProbe: 都无 → wizard(安装向导)', () => {
  assert.equal(reduceProbe({ localStateOk: false, hmhInstalled: false, hasConfig: false }), 'wizard')
})

test('bannerKey: 仅 local-share 显示横幅', () => {
  assert.equal(bannerKey('local-share'), 'wizard.bannerLocal')
  assert.equal(bannerKey('keep'), null)
  assert.equal(bannerKey('wizard'), null)
  assert.equal(bannerKey('local-guide'), null)
})

test('shouldShowWizard: done/有配置 不再弹;local-guide 也走向导(给启动指引)', () => {
  assert.equal(shouldShowWizard(true, false, 'wizard'), false)
  assert.equal(shouldShowWizard(false, true, 'wizard'), false)
  assert.equal(shouldShowWizard(false, false, 'wizard'), true)
  assert.equal(shouldShowWizard(false, false, 'local-guide'), true)
  assert.equal(shouldShowWizard(false, false, 'local-share'), false)
  assert.equal(shouldShowWizard(false, false, 'keep'), false)
})

test('WIZARD_OPTIONS: 三选一,local-install 为首位(推荐默认)', () => {
  assert.deepEqual([...WIZARD_OPTIONS], ['local-install', 'remote', 'demo'])
})

// ---------- LOC-F1: 首启自动进向导(Windows App.tsx L323-329 getWizard().done;1:1) ----------
// v7 退步回归锁: bm clean 后无参冷启动必须自动弹向导(此前 firstRunProbe 死码 → outcome 恒 keep → 不弹, 落演示态主界面)。

test('LOC-F1 首次启动 → 向导: 全新安装(未走完向导、无地址)冷启动自动进欢迎页', () => {
  assert.equal(isConfigured(false, ''), false)
  assert.equal(shouldAutoOpenWizard(false, ''), true)
})

test('LOC-F1 已配置 → 不弹: 走完向导且有地址(LOC-1 二次冷启动)直接连', () => {
  assert.equal(isConfigured(true, 'http://127.0.0.1:7788'), true)
  assert.equal(shouldAutoOpenWizard(true, 'http://127.0.0.1:7788'), false)
})

test('LOC-F1 已配置 → 不弹: 取消 / 先体验过向导(地址仍空)不再弹, 留在演示态主界面(对照表演示态取证依赖此条)', () => {
  assert.equal(isConfigured(true, ''), true)
  assert.equal(shouldAutoOpenWizard(true, ''), false)
})

test('LOC-F1 已配置 → 不弹: 向导未走完但已保存地址(E2E --ps hmhUrl 直达)不弹, bootstrap 直连', () => {
  assert.equal(isConfigured(false, 'http://192.168.161.1:7788'), true)
  assert.equal(shouldAutoOpenWizard(false, 'http://192.168.161.1:7788'), false)
})

test('LOC-F1 应该弹的判定不依赖探测结果: 内核在不在线只影响向导走哪页, 不影响弹不弹', () => {
  // 旧 shouldShowWizard(…, 'keep') 恒 false 是退步成因; 新判定不看 outcome
  assert.equal(shouldShowWizard(false, false, 'keep'), false)
  assert.equal(shouldAutoOpenWizard(false, ''), true)
})

test('LOC-F1 挂载判定: 全新安装(未配置, 非主动选演示)→ 弹 —— 守卫不能拿 isDemo() 当(它把未配置也算演示)', () => {
  assert.equal(autoWizardAtBoot(false, '', false), true)
})

test('LOC-F1 挂载判定: 主动进演示(向导先体验 / 设置页 / --ps hmhDemo 1 = demoActive)→ 不叠加自动向导, 留在演示态主界面', () => {
  assert.equal(autoWizardAtBoot(false, '', true), false)
  assert.equal(autoWizardAtBoot(true, 'http://127.0.0.1:7788', true), false)
})

test('LOC-F1 挂载判定: 已配置冷启动(LOC-1 二次冷启动)→ 不弹, 无论是否曾选过演示', () => {
  assert.equal(autoWizardAtBoot(true, 'http://127.0.0.1:7788', false), false)
  assert.equal(autoWizardAtBoot(false, 'http://192.168.161.1:7788', false), false)
})



test('LOC-F1 竞态修正: 判定只能在 EntryAbility prefs 回调里做, Index.aboutToAppear 不再写 wizardOpen (本系统 loadContent 不等 initPrefs, aboutToAppear 只读到初值; 取消向导后二次冷启动重弹, 2026-12-09 实机复现)', () => {
  const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')
  const ea = read('../entry/src/main/ets/entryability/EntryAbility.ets')
  const ix = read('../entry/src/main/ets/pages/Index.ets')
  assert.ok(ea.includes('autoWizardAtBoot(store.wizardDone, store.baseUrl, store.isDemoByChoice())'), 'EntryAbility: 判定读的是 prefs 就绪后的 store 值')
  assert.ok(!ix.includes('autoWizardAtBoot('), 'Index: 不再在 aboutToAppear 里判定')
  assert.ok(!/setOrCreate\('wizardOpen', false\)\s*\r?\n\s*this\.publishSbVis/.test(ix), 'Index: aboutToAppear 不再无条件覆盖 wizardOpen=false')
  assert.ok(ix.includes("AppStorage.has('wizardOpen')"), 'Index: 只建键不覆盖')
})
