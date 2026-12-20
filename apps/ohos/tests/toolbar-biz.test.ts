/**
 * O3-2 工具栏纯逻辑(双端 1:1 对照表 §1-B)
 * 同构源:apps/ohos/entry/src/main/ets/model/ToolbarBiz.ets
 * 基准:Windows renderer/src/App.tsx statusLabel / hostBadge、components/Toolbar.tsx modelEntries、
 *       electron/main/updater-channels.ts CHECK_CHANNELS + normalizeRelease + cmpVersion
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'   // FIX-23: 源码同步断言读 .ets

// ---------- 被测纯逻辑(与 ArkTS ToolbarBiz 同构) ----------
const ZH: Record<string, string> = {
  'status.connected': '已连接', 'status.idle': '空闲',
  'tb.stPlanning': '规划中', 'tb.stRunning': '运行中', 'tb.stWaiting': '等待审批', 'tb.stVerifying': '验证中',
  'tb.stRecovering': '恢复中', 'tb.stCompleted': '已完成', 'tb.stFailed': '失败', 'tb.stCancelled': '已取消',
  'tb.hostStopped': '已停止', 'tb.hostStarting': '启动中', 'tb.hostRestarting': '重启中',
  'tb.hostOff': '未连接',
}
function t(key: string): string { return ZH[key] ?? key }

/** 八态 + 空闲/已停止/启动中/重启中;未知原样返回(Windows statusLabel default 分支) */
export function runStateLabel(st: string): string {
  const map: Record<string, string> = {
    planning: 'tb.stPlanning', running: 'tb.stRunning', waiting_approval: 'tb.stWaiting',
    verifying: 'tb.stVerifying', recovering: 'tb.stRecovering', completed: 'tb.stCompleted',
    failed: 'tb.stFailed', cancelled: 'tb.stCancelled',
    idle: 'status.idle', stopped: 'tb.hostStopped', starting: 'tb.hostStarting', restarting: 'tb.hostRestarting',
  }
  const k = map[st]
  return k !== undefined ? t(k) : st
}

/** Windows App.tsx hostBadge.label = connected ? status.connected : statusLabel(hostState) */
export function hostStateLabel(st: string): string {
  if (st === 'ready') return t('status.connected')
  if (st === 'off') return t('tb.hostOff')   // 本平台 sseConnected 二值 → 'off' = 未连接(有 i18n)
  return runStateLabel(st)
}

/** 模型菜单右侧 meta: provider 名, 无 key 追加 ' · no key'(Windows 原文, 非 i18n) */
export function providerMeta(name: string, hasKey: boolean): string {
  return name + (hasKey ? '' : ' · no key')
}

export function providerHasKey(raw: Record<string, unknown>): boolean {
  const hk = raw['hasKey']
  if (typeof hk === 'boolean') return hk
  const ak = raw['apiKey']
  return typeof ak === 'string' && ak !== ''
}

function stripV(s: string): string {
  const v = s.trim()
  return v.startsWith('v') ? v.slice(1) : v
}

/** Windows cmpVersion: 去 v 前缀, 按 . 分段数值比, 不足补 0; a>b → 1, a<b → -1, 相等 0 */
export function cmpVersion(a: string, b: string): number {
  const pa = stripV(a).split('.')
  const pb = stripV(b).split('.')
  for (let i = 0; i < 3; i++) {
    const x = i < pa.length ? parseInt(pa[i], 10) : 0
    const y = i < pb.length ? parseInt(pb[i], 10) : 0
    const nx = isNaN(x) ? 0 : x
    const ny = isNaN(y) ? 0 : y
    if (nx > ny) return 1
    if (nx < ny) return -1
  }
  return 0
}

// FIX-3: 允许 `-后缀`(-hap / -rc1); 只排除无版本号的 tag(nightly)。两发布源当前 tag 全是 v0.2.17-hap
function isSemver(s: string): boolean { return /^v?\d+\.\d+\.\d+(-[A-Za-z0-9.]+)?$/.test(s.trim()) }

/** GitHub /releases/latest → 对象 tag_name; AtomGit → 数组, 取语义版本最大者(Windows normalizeRelease) */
export function latestTag(body: unknown): string {
  const arr = Array.isArray(body) ? (body as unknown[]) : [body]
  let best = ''
  for (const o of arr) {
    if (typeof o !== 'object' || o === null) continue
    const tg = (o as Record<string, unknown>)['tag_name']
    const s = typeof tg === 'string' ? tg : ''
    if (!isSemver(s)) continue
    if (best === '' || cmpVersion(s, best) > 0) best = s
  }
  return best
}

export function stripVersion(v: string): string { return stripV(v) }

const GITHUB_REPO = 'swsgbl/hmh-desktop'
const ATOMGIT_REPO = 'hongfu/hmh-desktop'
export const URL_GITHUB_LATEST = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`
export const URL_ATOMGIT_RELEASES = `https://api.atomgit.com/api/v5/repos/${ATOMGIT_REPO}/releases?per_page=5&direction=desc`

/** 发布页(与 Windows UPDATE_REPOS 同源) */
export function releasePageUrl(repo: string): string {
  return repo === ATOMGIT_REPO ? `https://atomgit.com/${ATOMGIT_REPO}/releases` : `https://github.com/${GITHUB_REPO}/releases`
}

/** 通道选择: 默认链序 直连 → atomgit → gh-proxy → ghfast(Windows orderedCheckChannels 无粘性) */
export function checkChannelUrls(): string[] {
  return [URL_GITHUB_LATEST, URL_ATOMGIT_RELEASES, 'https://gh-proxy.com/' + URL_GITHUB_LATEST, 'https://ghfast.top/' + URL_GITHUB_LATEST]
}

// ---------- B7 / B8 ----------
test('B8 runStateLabel: 八态 + 空闲/已停止/启动中/重启中, 未知键原样返回', () => {
  assert.equal(runStateLabel('planning'), '规划中')
  assert.equal(runStateLabel('running'), '运行中')
  assert.equal(runStateLabel('waiting_approval'), '等待审批')
  assert.equal(runStateLabel('verifying'), '验证中')
  assert.equal(runStateLabel('recovering'), '恢复中')
  assert.equal(runStateLabel('completed'), '已完成')
  assert.equal(runStateLabel('failed'), '失败')
  assert.equal(runStateLabel('cancelled'), '已取消')
  assert.equal(runStateLabel('idle'), '空闲')
  assert.equal(runStateLabel('stopped'), '已停止')
  assert.equal(runStateLabel('starting'), '启动中')
  assert.equal(runStateLabel('restarting'), '重启中')
  assert.equal(runStateLabel('weird-state'), 'weird-state')
})

test('B7 hostStateLabel: ready → 已连接; 非 ready 走状态表(未连接时旁显状态文字)', () => {
  assert.equal(hostStateLabel('ready'), '已连接')
  assert.equal(hostStateLabel('stopped'), '已停止')
  assert.equal(hostStateLabel('starting'), '启动中')
  assert.equal(hostStateLabel('restarting'), '重启中')
  assert.equal(hostStateLabel('off'), '未连接')
  assert.equal(hostStateLabel(''), '')
})

// ---------- B11 ----------
test('B11 providerMeta: provider 名, 无 key 追加 " · no key"(Windows 原文)', () => {
  assert.equal(providerMeta('agnes', true), 'agnes')
  assert.equal(providerMeta('agnes', false), 'agnes · no key')
})

test('B11 providerHasKey: hasKey 布尔优先, 回退 apiKey 非空串', () => {
  assert.equal(providerHasKey({ hasKey: true }), true)
  assert.equal(providerHasKey({ hasKey: false, apiKey: 'sk-x' }), false)   // hasKey 显式优先
  assert.equal(providerHasKey({ apiKey: 'sk-x' }), true)
  assert.equal(providerHasKey({ apiKey: '' }), false)
  assert.equal(providerHasKey({}), false)
  assert.equal(providerHasKey({ hasKey: 'yes' }), false)                  // 非布尔不认
})

// ---------- B14 ----------
test('B14 cmpVersion: 三段数值比较 + v 前缀可选 + 不足补 0(Windows 同构)', () => {
  assert.equal(cmpVersion('0.2.17', '0.2.17'), 0)
  assert.equal(cmpVersion('v0.2.17', '0.2.17'), 0)
  assert.equal(cmpVersion('0.2.17', '0.2.18'), -1)
  assert.equal(cmpVersion('0.2.19', '0.2.18'), 1)
  assert.equal(cmpVersion('0.3', '0.2.99'), 1)        // 不足三段补 0
  assert.equal(cmpVersion('1.0.0', '0.99.99'), 1)
  assert.equal(cmpVersion('0.2.9', '0.2.10'), -1)     // 数值比, 非字符串比
})

test('B14 latestTag: GitHub 对象 / AtomGit 数组取 semver 最大 / 畸形回空', () => {
  assert.equal(latestTag({ tag_name: 'v0.2.17' }), 'v0.2.17')
  // Windows 注释实测: atomgit 列表首元素不保证最新(v0.2.8 建得比 v0.2.9 晚而排第一)
  assert.equal(latestTag([{ tag_name: 'v0.2.8' }, { tag_name: 'v0.2.9' }]), 'v0.2.9')
  assert.equal(latestTag([{ tag_name: 'nightly' }, { tag_name: 'v1.0.0-rc1' }, { name: 'x' }]), 'v1.0.0-rc1')   // FIX-3: 带后缀的版本 tag 要认(Windows normalizeRelease 不过滤形状); 无版本号的 nightly 仍排除
  assert.equal(latestTag([{ tag_name: 'v0.2.17-hap' }, { tag_name: 'v0.2.16-hap' }]), 'v0.2.17-hap')   // FIX-3 实测形状: GitHub/AtomGit 当前 tag
  assert.equal(cmpVersion('v0.2.17-hap', '0.2.17'), 0)   // 同版本号带 -hap 后缀 = 同一版本(不提示更新)
  assert.equal(latestTag(null), '')
  assert.equal(latestTag('oops'), '')
  assert.equal(latestTag({}), '')
})

test('B14 stripVersion: 去 v 前缀(Toast 文案用)', () => {
  assert.equal(stripVersion('v0.2.17'), '0.2.17')
  assert.equal(stripVersion('0.2.17'), '0.2.17')
})

test('B14 发布源与 Windows 主进程同源(swgbl/hmh-desktop · hongfu/hmh-desktop · 四通道链序)', () => {
  assert.equal(URL_GITHUB_LATEST, 'https://api.github.com/repos/swsgbl/hmh-desktop/releases/latest')
  assert.equal(URL_ATOMGIT_RELEASES, 'https://api.atomgit.com/api/v5/repos/hongfu/hmh-desktop/releases?per_page=5&direction=desc')
  assert.deepEqual(checkChannelUrls(), [
    'https://api.github.com/repos/swsgbl/hmh-desktop/releases/latest',
    'https://api.atomgit.com/api/v5/repos/hongfu/hmh-desktop/releases?per_page=5&direction=desc',
    'https://gh-proxy.com/https://api.github.com/repos/swsgbl/hmh-desktop/releases/latest',
    'https://ghfast.top/https://api.github.com/repos/swsgbl/hmh-desktop/releases/latest',
  ])
  assert.equal(releasePageUrl('hongfu/hmh-desktop'), 'https://atomgit.com/hongfu/hmh-desktop/releases')
  assert.equal(releasePageUrl('swsgbl/hmh-desktop'), 'https://github.com/swsgbl/hmh-desktop/releases')
})

// ---------- B3 标题回退(Windows App.tsx toolbarTitle) ----------
/** 会话标题(非空) → 会话 task 前 40 字 → id; 无会话行 → 工作区名 → 未记录工作区 */
export function toolbarTitle(rowTitle: string, rowTask: string, rowId: string, hasRow: boolean, wsName: string, noWs: string): string {
  if (hasRow) return rowTitle !== '' ? rowTitle : (rowTask.slice(0, 40) !== '' ? rowTask.slice(0, 40) : rowId)
  return wsName !== '' ? wsName : noWs
}

test('B3 toolbarTitle: 会话名 → task 截 40 → id; 无会话 → 工作区名 → 占位', () => {
  assert.equal(toolbarTitle('修登录 bug', '', 's1', true, 'ws', '无'), '修登录 bug')
  assert.equal(toolbarTitle('', 'x'.repeat(60), 's1', true, 'ws', '无'), 'x'.repeat(40))
  assert.equal(toolbarTitle('', '', 'abc123', true, 'ws', '无'), 'abc123')
  assert.equal(toolbarTitle('', '', '', false, 'hmh-desktop', '未记录工作区'), 'hmh-desktop')
  assert.equal(toolbarTitle('', '', '', false, '', '未记录工作区'), '未记录工作区')
})

// ---------- B2 分裂钮 / B9 停止 的窄窗规则(Windows app.css @media max-width 1100) ----------
export function compactToolbar(winW: number): boolean { return winW < 1100 }

test('B2/B9 compactToolbar: 窗宽 <1100 只留图标(Windows @media max-width: 1100px)', () => {
  assert.equal(compactToolbar(1099), true)
  assert.equal(compactToolbar(1100), false)
  assert.equal(compactToolbar(1280), false)
})

// ---------- FIX-23: runStatusOf —— 运行结束后的状态对齐 Windows App.tsx runStatus ----------
/** Windows 规则: 等待审批(门控当前会话 L233) → 运行中(L188/L839) → 上一次运行结果(completed L251 / failed L264,
 *  保持到 openSession L520 / newSession L554 / interrupt L861 清空) → 空。 */
export function runStatusOf(approving: boolean, running: boolean, busyCount: number, lastResult: string): string {
  if (approving) return 'waiting_approval'
  if (running || busyCount > 0) return 'running'
  if (lastResult === 'completed' || lastResult === 'failed') return lastResult
  return ''
}

test('FIX-23 runStatusOf: 优先级 等待审批 > 运行中 > 上一次结果 > 空', () => {
  assert.equal(runStatusOf(true, false, 0, 'completed'), 'waiting_approval', '审批门控压过一切')
  assert.equal(runStatusOf(true, true, 2, 'failed'), 'waiting_approval')
  assert.equal(runStatusOf(false, true, 0, 'completed'), 'running', '当前会话在跑')
  assert.equal(runStatusOf(false, false, 1, ''), 'running', '别的会话在跑(busySessions)')
  assert.equal(runStatusOf(false, false, 0, 'completed'), 'completed', '任务结束后保持「已完成」(旧实现回空闲 = 本棒修的差异)')
  assert.equal(runStatusOf(false, false, 0, 'failed'), 'failed', '失败保持(旧实现读当前会话 lastError)')
  assert.equal(runStatusOf(false, false, 0, ''), '', '从未跑过 → 空(空闲)')
  assert.equal(runStatusOf(false, false, 0, 'cancelled'), '', '只认 completed / failed, 其它值按空')
  assert.equal(runStatusOf(false, false, 0, 'COMPLETED'), '', '大小写敏感')
})

test('FIX-23 runStatusOf: 证据场景 —— 同一条种子会话, 跑完后切换回来仍是「已完成」(evidence/parity/ohos-main-light.json 与 Windows 同)', () => {
  // 跑完 → 上一次结果 = completed; 打开别的会话(startSse 清空)→ 空; 再打开种子会话(再清空)→ 空
  // (Windows openSession 也清空; 种子会话在 Windows 显示「已完成」是因为打开它时 runStatus 尚未被别的会话清过)
  let last = ''
  const tick = (approving: boolean, running: boolean, busy: number) => runStatusOf(approving, running, busy, last)
  assert.equal(tick(false, false, 0), '')
  assert.equal(tick(false, true, 1), 'running')
  last = 'completed'                                                   // run.completed 帧(不分会话)
  assert.equal(tick(false, false, 0), 'completed')
  last = ''                                                            // openSession / newSession / interrupt
  assert.equal(tick(false, false, 0), '')
})

test('FIX-23 源码同步: ToolbarBiz.runStatusOf 与本孪生逐字同构; WorkspacePane.publishTb 不再读 chat.lastError; AppStore 四处落地', () => {
  const src = fs.readFileSync('apps/ohos/entry/src/main/ets/model/ToolbarBiz.ets', 'utf8')
  const m = /export function runStatusOf\([\s\S]*?\n\}/.exec(src)
  assert.ok(m, 'runStatusOf missing in ToolbarBiz.ets')
  // 把 ArkTS 函数体的类型标注剥掉后 eval, 与孪生逐例对比
  const js = m[0].replace(/: (boolean|number|string)\b/g, '').replace('export function', 'function') + '\nreturn runStatusOf;'
  const fromSrc = new Function(js)() as typeof runStatusOf
  for (const a of [true, false]) for (const r of [true, false]) for (const b of [0, 1]) for (const l of ['', 'completed', 'failed', 'x']) {
    assert.equal(fromSrc(a, r, b, l), runStatusOf(a, r, b, l), `${a},${r},${b},${l}`)
  }
  const wp = fs.readFileSync('apps/ohos/entry/src/main/ets/pages/WorkspacePane.ets', 'utf8')
  assert.match(wp, /runStatusOf\(this\.chat\.approval !== null, this\.chat\.running, this\.busyCount\(\), this\.store\.lastRunResult\)/)
  assert.doesNotMatch(wp, /rs = 'failed'/, 'publishTb 不再从 chat.lastError 推 failed')
  assert.match(wp, /doInterrupt\(\): Promise<void> \{\s*this\.store\.clearRunResult\(\)/, '中断清空(Windows L861)')
  const st = fs.readFileSync('apps/ohos/entry/src/main/ets/model/AppStore.ets', 'utf8')
  assert.match(st, /lastRunResult: string = ''/)
  assert.match(st, /ev\.kind === 'run\.completed'\) \{\s*this\.lastRunResult = 'completed'/, 'run.completed 置位(L251)')
  assert.match(st, /ev\.kind === 'run\.failed'\) \{\s*this\.lastRunResult = 'failed'/, 'run.failed 置位(L264)')
  assert.match(st, /startSse\(sessionId: string\): void \{\s*this\.stopSse\(\)\s*this\.lastRunResult = ''/, 'startSse 清空(打开 / 新建会话)')
})

// ---------- FIX-23(会话 3): runBusy —— 工具栏胶囊 / 停止按钮的显示条件 ----------
// Windows App.tsx L955: const busy = runStatus === 'running' || 'waiting_approval' || 'planning' || 'verifying'
// Toolbar.tsx L189(胶囊)/ L192(停止) 都是 `p.busy &&` → 已完成 / 失败 时工具栏两者都不显示; 检查器不受限(App.tsx L1183 runLabel ?? idle)。
// 真机实证(2026-12-06): 旧条件 `runStatus !== ''` + FIX-23「已完成」保持 → 工具栏「已完成」旁多一个「停止」(13 项, Windows 11 项)。
export function runBusy(rs: string): boolean {
  return rs === 'running' || rs === 'waiting_approval' || rs === 'planning' || rs === 'verifying'
}

test('FIX-23 runBusy: 仅 running / waiting_approval / planning / verifying 为忙(Windows App.tsx L955)', () => {
  for (const b of ['running', 'waiting_approval', 'planning', 'verifying']) {
    assert.equal(runBusy(b), true, b)
  }
  for (const id of ['completed', 'failed', 'cancelled', 'recovering', '', 'idle', 'stopped', 'starting', 'restarting']) {
    assert.equal(runBusy(id), false, `「${id}」不是忙态 → 工具栏不出胶囊 / 停止`)
  }
  assert.equal(runBusy('Running'), false, '大小写敏感')
})

test('FIX-23 runBusy: 与 runStatusOf 组合 —— 任务结束后 runStatus 保持「已完成」但工具栏不再显示停止', () => {
  assert.equal(runBusy(runStatusOf(false, false, 0, 'completed')), false, '已完成: 胶囊 / 停止都不显示(检查器仍显示已完成)')
  assert.equal(runBusy(runStatusOf(false, false, 0, 'failed')), false, '失败: 同上')
  assert.equal(runBusy(runStatusOf(false, true, 0, 'completed')), true, '当前会话在跑: 显示')
  assert.equal(runBusy(runStatusOf(false, false, 2, '')), true, '别的会话在跑: 显示')
  assert.equal(runBusy(runStatusOf(true, false, 0, '')), true, '等待审批: 显示')
})

test('FIX-23 runBusy 源码同步: ToolbarBiz.runBusy 与本孪生逐字同构; Toolbar.ets 胶囊与停止按钮都改用 runBusy', () => {
  const src = fs.readFileSync('apps/ohos/entry/src/main/ets/model/ToolbarBiz.ets', 'utf8')
  const m = /export function runBusy\(rs: string\): boolean \{[\s\S]*?\n\}/.exec(src)
  assert.ok(m, 'runBusy missing in ToolbarBiz.ets')
  const js = m[0].replace(/: (boolean|string)\b/g, '').replace('export function', 'function') + '\nreturn runBusy;'
  const fromSrc = new Function(js)() as typeof runBusy
  for (const s of ['running', 'waiting_approval', 'planning', 'verifying', 'completed', 'failed', 'cancelled', '']) {
    assert.equal(fromSrc(s), runBusy(s), s)
  }
  const tb = fs.readFileSync('apps/ohos/entry/src/main/ets/components/Toolbar.ets', 'utf8')
  assert.match(tb, /import \{[^}]*\brunBusy\b[^}]*\} from '\.\.\/model\/ToolbarBiz'/, 'Toolbar 引入 runBusy')
  // ArkTS: import 的自由函数直接调用(不带 this.); 胶囊(B8)与停止(B9)各一处
  assert.equal((tb.match(/if \(runBusy\(this\.runStatus\)\) \{/g) ?? []).length, 2, '胶囊 + 停止按钮共 2 处')
  assert.doesNotMatch(tb, /this\.runBusy\(/, 'ArkTS 不允许 this. 调 import 的自由函数(10505001)')
  assert.doesNotMatch(tb, /if \(this\.runStatus !== ''\) \{/, '旧条件 runStatus !== "" 已清除(会让「已完成」旁留着停止按钮)')
})

// ---------- LOC-3G: 工具栏菜单信号归属 ----------
test('LOC-3G toolbarMenuOwnsPick: 四个 menuReq 菜单(▾工作区 / 文档 / 模型 / ⋯)全关 → false; 任一开 → true', () => {
  /** 与 model/ToolbarBiz.ets toolbarMenuOwnsPick 同构 */
  function toolbarMenuOwnsPick(wsOpen: boolean, docOpen: boolean, modelOpen: boolean, moreOpen: boolean): boolean {
    return wsOpen || docOpen || modelOpen || moreOpen
  }
  assert.equal(toolbarMenuOwnsPick(false, false, false, false), false, '全关 → 不归属工具栏(别处点菜单触发的 menuRev)')
  assert.equal(toolbarMenuOwnsPick(true, false, false, false), true, '只有 ▾ 工作区菜单开着');
  assert.equal(toolbarMenuOwnsPick(false, true, false, false), true, '只有文档菜单开着');
  assert.equal(toolbarMenuOwnsPick(false, false, true, false), true, '只有模型菜单开着');
  assert.equal(toolbarMenuOwnsPick(false, false, false, true), true, '只有 ⋯ 菜单开着');
  assert.equal(toolbarMenuOwnsPick(true, true, true, true), true, '多个同开 → true(任一开即归属)');

  // 源码同步: 从 ToolbarBiz.ets 抽出真函数跑同一组用例(与上面 FIX-23 runBusy 的做法相同)
  const src = fs.readFileSync('apps/ohos/entry/src/main/ets/model/ToolbarBiz.ets', 'utf8')
  const m = src.match(/export function toolbarMenuOwnsPick\(wsOpen: boolean, docOpen: boolean, modelOpen: boolean, moreOpen: boolean\): boolean \{[\s\S]*?\n\}/)
  assert.ok(m, 'toolbarMenuOwnsPick missing in ToolbarBiz.ets')
  assert.match(m![0], /return wsOpen \|\| docOpen \|\| modelOpen \|\| moreOpen/, '恰好这四个开关的或, 不含 sideCtx / sideWs')
  const js = m![0].replace(/: (boolean|string)\b/g, '').replace('export function', 'function') + '\nreturn toolbarMenuOwnsPick;'
  const fromSrc = new Function(js)() as typeof toolbarMenuOwnsPick
  for (const a of [false, true]) for (const b of [false, true]) for (const c of [false, true]) for (const d of [false, true]) {
    assert.equal(fromSrc(a, b, c, d), toolbarMenuOwnsPick(a, b, c, d), `${a},${b},${c},${d}`)
  }
  assert.equal(fromSrc(false, false, false, false), false, '源码: 全关 → false')
  assert.equal(fromSrc(false, false, false, true), true, '源码: ⋯ 开 → true')
})
