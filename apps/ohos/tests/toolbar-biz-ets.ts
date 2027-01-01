/**
 * O3-2 工具栏纯逻辑(无 UI, 可被 tests 单测直接 import):
 *   - hostStateLabel: Windows App.tsx hostBadge.label = connected ? status.connected : statusLabel(hostState)
 *   - runStateLabel: Windows statusLabel(runStatus)
 *   - providerMeta: Windows Toolbar.tsx model menu meta = `${pr.name}${pr.hasKey ? '' : ' · no key'}`
 *   - modelMenuSource: 模型菜单取哪一份 provider(带密钥状态的明细优先;Windows App.tsx L480 providers = r.providersDetail)
 *   - cmpVersion / latestTag / releasePage: B14 更新检查(Windows updater-channels 语义)
 */
import { t } from './i18n-dict.ts'

export function hostStateLabel(st: string, locale: string): string {
  if (st === 'ready') {
    return t('status.connected', locale === 'en' ? 'en' : 'zh')
  }
  if (st === 'off') {
    return t('tb.hostOff', locale === 'en' ? 'en' : 'zh')
  }
  return runStateLabel(st, locale)
}

/** 八态 + 空闲/已停止/启动中/重启中; 未知原样返回(Windows statusLabel default 分支) */
export function runStateLabel(st: string, locale: string): string {
  const lc = locale === 'en' ? 'en' : 'zh'
  const map: Record<string, string> = {
    'planning': 'tb.stPlanning', 'running': 'tb.stRunning', 'waiting_approval': 'tb.stWaiting',
    'verifying': 'tb.stVerifying', 'recovering': 'tb.stRecovering', 'completed': 'tb.stCompleted',
    'failed': 'tb.stFailed', 'cancelled': 'tb.stCancelled',
    'idle': 'status.idle', 'stopped': 'tb.hostStopped', 'starting': 'tb.hostStarting', 'restarting': 'tb.hostRestarting'
  }
  const k = map[st]
  return k !== undefined ? t(k, lc) : st
}

/** FIX-23: 工具栏/检查器显示的运行态(Windows App.tsx runStatus 的取值规则, 应用级、不分当前会话):
 *  等待审批(门控当前会话 L233) → 运行中(任一会话 busy, L188/L839) → 上一次运行结果(completed L251 / failed L264,
 *  一直保持到 openSession L520 / newSession L554 / interrupt L861 清空) → 空(空闲)。
 *  旧实现 failed 读当前会话 lastError、run.completed 之后直接回空闲 → 任务结束后胶囊显示「空闲」而 Windows 是「已完成」。 */
export function runStatusOf(approving: boolean, running: boolean, busyCount: number, lastResult: string): string {
  if (approving) {
    return 'waiting_approval'
  }
  if (running || busyCount > 0) {
    return 'running'
  }
  if (lastResult === 'completed' || lastResult === 'failed') {
    return lastResult
  }
  return ''
}

/** FIX-23: 工具栏「运行指示器胶囊」与「停止」按钮的显示条件(Windows App.tsx L955
 *  `busy = runStatus === 'running' || 'waiting_approval' || 'planning' || 'verifying'`;
 *  Toolbar.tsx L189/L192 两者都是 `p.busy &&`)。已完成 / 失败 / 已取消 / 空闲 → 不显示(检查器不受此限, 仍显示「已完成」)。
 *  旧实现用 `runStatus !== ''` 当条件, 是因为 run.completed 之后 runStatus 必回空才"碰巧"正确;
 *  FIX-23 让「已完成」保持到切换会话后, 停止按钮就会错误地一直留着。 */
export function runBusy(rs: string): boolean {
  return rs === 'running' || rs === 'waiting_approval' || rs === 'planning' || rs === 'verifying'
}

/** 模型菜单右侧 meta: provider 名, 无 key 时追加 ' · no key'(Windows 原文, 非 i18n) */
export function providerMeta(name: string, hasKey: boolean): string {
  return name + (hasKey ? '' : ' · no key')
}

/** 从 /api/state providers 条目里读 hasKey(字段名兼容 hasKey / apiKey) */
export function providerHasKey(raw: Record<string, Object>): boolean {
  const hk = raw['hasKey']
  if (typeof hk === 'boolean') {
    return hk as boolean
  }
  const ak = raw['apiKey']
  return typeof ak === 'string' && (ak as string) !== ''
}

/**
 * B11 模型菜单的数据源:带密钥状态的明细(providersDetail)优先, 没有这一项时退回 providers(那一份读不到密钥状态)。
 * Windows App.tsx L480 providers = r.providersDetail, Toolbar.tsx L135-140 逐项 label / checked / meta。
 * 2026-12-10 看图查出:深开鸿一直取 /api/state 的 providers(内核只在这份里给 name / model / purposes,
 * 密钥状态只在 providersDetail 里), 所以每一项都带「· no key」。
 */
export function modelMenuSource(providers: object[] | undefined, providersDetail: object[] | undefined): object[] {
  if (providersDetail !== undefined) {
    return providersDetail
  }
  return providers !== undefined ? providers : []
}

/** 去 v 前缀, 按 . 三段数值比(Windows cmpVersion): a>b → 1, a<b → -1, 相等 0 */
export function cmpVersion(a: string, b: string): number {
  const pa = stripV(a).split('.')
  const pb = stripV(b).split('.')
  for (let i = 0; i < 3; i++) {
    const x = i < pa.length ? parseInt(pa[i], 10) : 0
    const y = i < pb.length ? parseInt(pb[i], 10) : 0
    const nx = isNaN(x) ? 0 : x
    const ny = isNaN(y) ? 0 : y
    if (nx > ny) {
      return 1
    }
    if (nx < ny) {
      return -1
    }
  }
  return 0
}

function stripV(s: string): string {
  const v = s.trim()
  return v.startsWith('v') ? v.slice(1) : v
}

/**
 * 版本 tag 形状: `v?X.Y.Z` 可带 `-后缀`(-hap / -rc1)。Windows normalizeRelease 只要求 tag_name 非空,
 * cmpVersion 对 '17-hap' 取 Number → NaN → 与数值不等即判"不同", 所以 Windows 对 -hap tag 可比。
 * 这里保留形状过滤只为排除 nightly 这类无版本号的 tag(FIX-3 实测: 两发布源 tag 全是 v0.2.17-hap,
 * 旧严格 semver 把它们全丢 → 四通道全空 → 真机恒报"检查更新失败")。
 */
function isSemver(s: string): boolean {
  return /^v?\d+\.\d+\.\d+(-[A-Za-z0-9.]+)?$/.test(s.trim())
}

/** GitHub /releases/latest → 对象 tag_name; AtomGit → 数组, 取语义版本最大者 */
export function latestTag(body: Object): string {
  if (body instanceof Array) {
    const arr = body as Object[]
    let best = ''
    for (let i = 0; i < arr.length; i++) {
      const o = arr[i] as Record<string, Object>
      const tg = o['tag_name']
      const s = typeof tg === 'string' ? tg as string : ''
      if (!isSemver(s)) {
        continue
      }
      if (best === '' || cmpVersion(s, best) > 0) {
        best = s
      }
    }
    return best
  }
  const o = body as Record<string, Object>
  const tg = o['tag_name']
  const s = typeof tg === 'string' ? tg as string : ''
  return isSemver(s) ? s : ''
}

export function stripVersion(v: string): string {
  return stripV(v)
}

export const GITHUB_REPO = 'swsgbl/hmh-desktop'
export const ATOMGIT_REPO = 'hongfu/hmh-desktop'
export const URL_GITHUB_LATEST = 'https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest'
export const URL_ATOMGIT_RELEASES = 'https://api.atomgit.com/api/v5/repos/' + ATOMGIT_REPO + '/releases?per_page=5&direction=desc'
export const URL_GH_PROXY = 'https://gh-proxy.com/' + URL_GITHUB_LATEST
export const URL_GHFAST = 'https://ghfast.top/' + URL_GITHUB_LATEST
/** 发布页(用户点「打开发布页」时用系统浏览器打开; 与 Windows UPDATE_REPOS 同源) */
export function releasePageUrl(repo: string): string {
  if (repo === ATOMGIT_REPO) {
    return 'https://atomgit.com/' + ATOMGIT_REPO + '/releases'
  }
  return 'https://github.com/' + GITHUB_REPO + '/releases'
}

/** LOC-3G: 这次 menuRev 自增是否归属工具栏菜单(AppMenu signalKey 'menuReq' 的四个: ▾工作区 / 文档 / 模型 / ⋯)。
 *  Menu.pick 对所有 AppMenu 一视同仁地 menuRev++, Index.onMenuPick 只盯 menuRev → 别处点菜单(文件页弹出菜单
 *  wsReq / 侧栏会话菜单 ctxMenuReq / 侧栏工作区菜单 wsSideReq / 侧栏筛选菜单 sideMenuReq)会把 menuReq 里
 *  残留的上一次工具栏动作重放一遍(ws:add → 再弹系统选择器; more:new → 凭空新建会话)。
 *  判据 = 「菜单开着」(与 Sidebar.onSideMenuPick / FilesPane.onMenuPick 同一做法); 只看这四个 ——
 *  Index.anyMenuOpen() 还含 sideCtxOpen / sideWsOpen, 那两个用的是别的 signalKey, 不能用。 */
export function toolbarMenuOwnsPick(wsOpen: boolean, docOpen: boolean, modelOpen: boolean, moreOpen: boolean): boolean {
  return wsOpen || docOpen || modelOpen || moreOpen
}

/**
 * OUPD1(A1)深开鸿更新:公开 SDK 没有应用内装包接口,所以「有新版」时给用户复制一行安装命令,
 * 用户打开系统「终端」(com.kaihong.terminal, root shell)粘贴回车:这一行自己下载安装包并 `bm install -r` 覆盖安装
 * (应用数据保留)。三个纯函数,不碰界面;宿主机上有单测(tests/toolbar-biz-update.test.ts)。
 * 两个安装包地址 2026-12-31 在本机终端 curl -I 都是 200。
 */

/** 资产文件名:HMH-OHOS-<去掉 v 的版本>.hap */
export function hapAssetName(tag: string): string {
  return 'HMH-OHOS-' + stripVersion(tag) + '.hap'
}

/** 某个发布源上这个 tag 的安装包地址。repo 是 ATOMGIT_REPO 就是 AtomGit 的地址,其余一律按 GitHub。 */
export function assetUrl(repo: string, tag: string): string {
  if (repo === ATOMGIT_REPO) {
    return 'https://atomgit.com/' + ATOMGIT_REPO + '/releases/download/' + tag + '/' + hapAssetName(tag)
  }
  return 'https://github.com/' + GITHUB_REPO + '/releases/download/' + tag + '/' + hapAssetName(tag)
}

/** 给用户复制的那一行(一行,里面不许有换行):下载 → 另一家兜底 → 覆盖安装。repo = 这次检查命中的发布源,排第一。 */
export function installCommand(repo: string, tag: string): string {
  const file = '/data/local/tmp/HMH-OHOS-' + stripVersion(tag) + '.hap'
  const first = assetUrl(repo, tag)
  const second = assetUrl(repo === ATOMGIT_REPO ? GITHUB_REPO : ATOMGIT_REPO, tag)
  return 'curl -fL -o ' + file + ' ' + first + ' || curl -fL -o ' + file + ' ' + second + '; bm install -r -p ' + file
}

/**
 * OUPD2(2027-01-02 取证机实测):应用自己取安装包的地址顺序 —— 这次命中的发布源在前, 另一家兜底(同 installCommand 的两个地址)。
 *  为什么不再只给命令:这张系统(OpenHarmony 6.1)的「终端」自己声明了 READ_PASTEBOARD 却没被授予, 剪贴板里的东西粘不进去
 *  (hilog: Clipboard: GetData failed (status=201));命令本身在终端里是对的(curl 在 /data/ferrium/flat/usr/bin, bm install -r 成功),
 *  只是用户到不了那一步。所以主路径改成:应用下载 → 系统「保存」对话框存进「下载」→ 文件管理器里双击安装包(实测双击即装,
 *  右下角提示「应用安装成功」)。命令降为备选, 留给粘得进去的机器。
 */
export function assetUrls(repo: string, tag: string): string[] {
  const first = assetUrl(repo, tag)
  const second = assetUrl(repo === ATOMGIT_REPO ? GITHUB_REPO : ATOMGIT_REPO, tag)
  return first === second ? [first] : [first, second]
}

/** OUPD2:取回来的东西算不算一个安装包 —— HTTP 200 且不少于 100000 字节(报错页 / 空文件不算;0.2.18 的包 3893757 字节) */
export function looksLikeHap(code: number, bytes: number): boolean {
  return code === 200 && bytes >= 100000
}
