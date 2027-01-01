// OUPD1(OH-B1 A5): 有新版 → 「复制一行安装命令」—— 纯函数与文案的单测(宿主机上跑, tsx / node:test)。
// 真函数从 ./toolbar-biz-ets.ts 导入:它是 model/ToolbarBiz.ets 的原样拷贝(只改 import 路径),
// locf3c-model-menu.test.ts 里有绑定测试盯着两边逐字相同 → 这里测的就是产品里的那一份。
// I18n 部分照 i18n-parity.test.ts 的取法:直接读运行时词典源码 I18n.ets,数 zh / en 两张表里的键。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { hapAssetName, assetUrl, assetUrls, installCommand, looksLikeHap, stripVersion, ATOMGIT_REPO, GITHUB_REPO } from './toolbar-biz-ets.ts'

const TAG = 'v0.2.19'
const FILE = '/data/local/tmp/HMH-OHOS-0.2.19.hap'
const AG_URL = 'https://atomgit.com/' + ATOMGIT_REPO + '/releases/download/v0.2.19/HMH-OHOS-0.2.19.hap'
const GH_URL = 'https://github.com/swsgbl/hmh-desktop/releases/download/v0.2.19/HMH-OHOS-0.2.19.hap'

test('1. hapAssetName: HMH-OHOS-<去掉 v 的版本>.hap;带 v 与不带 v 同样', () => {
  assert.equal(hapAssetName('v0.2.19'), 'HMH-OHOS-0.2.19.hap')
  assert.equal(hapAssetName('0.2.19'), 'HMH-OHOS-0.2.19.hap')
})

test('2. assetUrl: ATOMGIT_REPO 走 AtomGit 地址;GITHUB_REPO 与其余任何值一律按 GitHub', () => {
  assert.equal(assetUrl(ATOMGIT_REPO, TAG), AG_URL)
  assert.equal(assetUrl(GITHUB_REPO, TAG), GH_URL)
  assert.equal(assetUrl('whatever', TAG), GH_URL)
  assert.notEqual(assetUrl('whatever', TAG), AG_URL)
})

test('3. installCommand(ATOMGIT_REPO): 一行、AtomGit 在前 GitHub 兜底、以 bm install -r -p 收尾', () => {
  const cmd = installCommand(ATOMGIT_REPO, TAG)
  assert.ok(!cmd.includes('\n'), '一行里不许有换行')
  assert.ok(cmd.startsWith('curl -fL -o ' + FILE + ' '), '以 curl -fL -o <文件> 开头')
  assert.ok(cmd.endsWith('; bm install -r -p ' + FILE), '以 ; bm install -r -p <文件> 收尾')
  const sep = cmd.indexOf(' || ')
  assert.ok(sep > 0, '有 || 兜底')
  assert.ok(cmd.indexOf(AG_URL) < sep, 'AtomGit 地址在 || 之前')
  assert.ok(cmd.indexOf(GH_URL) > sep, 'GitHub 地址在 || 之后')
  assert.equal(cmd, 'curl -fL -o ' + FILE + ' ' + AG_URL + ' || curl -fL -o ' + FILE + ' ' + GH_URL + '; bm install -r -p ' + FILE)
})

test('3b. installCommand(GITHUB_REPO): GitHub 在前、AtomGit 兜底', () => {
  const cmd = installCommand(GITHUB_REPO, TAG)
  assert.ok(!cmd.includes('\n'), '一行里不许有换行')
  const sep = cmd.indexOf(' || ')
  assert.ok(sep > 0, '有 || 兜底')
  assert.ok(cmd.indexOf(GH_URL) < sep, 'GitHub 地址在 || 之前')
  assert.ok(cmd.indexOf(AG_URL) > sep, 'AtomGit 地址在 || 之后')
  assert.ok(cmd.endsWith('; bm install -r -p ' + FILE))
})

/* ---------- I18n:照 i18n-parity.test.ts 的取法直接解析 I18n.ets ---------- */

const i18nSrc = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8')

function block(name: string): string {
  const start = i18nSrc.indexOf(`const ${name}: Record<string, string> = {`)
  assert.ok(start >= 0, `I18n.ets 缺 const ${name}`)
  const end = i18nSrc.indexOf('\n}', start)
  assert.ok(end > start, `I18n.ets ${name} 块未闭合`)
  return i18nSrc.slice(start, end)
}

/** 每行形如 `'a.b': '…', 'c.d': '…',` — 取所有引号键与其值(值里不含单引号转义) */
function entries(dictSrc: string): Map<string, string> {
  const out = new Map<string, string>()
  const re = /(?:^|[,{\s])'([^'\\]+)'\s*:\s*'((?:[^'\\]|\\.)*)'/g
  let m: RegExpExecArray | null
  while ((m = re.exec(dictSrc)) !== null) {
    out.set(m[1], m[2])
  }
  return out
}

// OUPD2(2027-01-02)加四个:主钮「下载安装包」、下载中、下载失败、已保存;命令那一行降为备选, 原有七个键都留着
const UPD_KEYS = ['upd.title', 'upd.body', 'upd.copy', 'upd.copied', 'upd.copyFail', 'upd.openTerm', 'upd.noTerm',
  'upd.download', 'upd.dlning', 'upd.dlFail', 'upd.saved', 'upd.termHint']

test('4. I18n: zh 与 en 两张表都有 upd.* 这 12 个键, 且都非空', () => {
  for (const name of ['zh', 'en']) {
    const dict = entries(block(name))
    for (const k of UPD_KEYS) {
      assert.ok(dict.has(k), `I18n.ets ${name} 表缺键 ${k}`)
      assert.ok((dict.get(k) ?? '').trim() !== '', `I18n.ets ${name} 表的 ${k} 为空`)
    }
  }
})

test('4b. I18n: upd.title / upd.body 的占位符在位({v} = 新版本, {c} = 当前版本)', () => {
  const zh = entries(block('zh'))
  const en = entries(block('en'))
  assert.equal(zh.get('upd.title'), '发现新版本 v{v}')
  assert.equal(en.get('upd.title'), 'Update available v{v}')
  assert.ok((zh.get('upd.body') ?? '').includes('v{c}'))
  assert.ok((en.get('upd.body') ?? '').includes('v{c}'))
  // 「打开发布页」「稍后」不新增键, 复用已有的两个
  assert.ok(zh.has('tb.updateOpenBtn') && en.has('tb.updateOpenBtn'))
  assert.ok(zh.has('tb.updateLater') && en.has('tb.updateLater'))
})

test('4c. 对话框标题里的版本号不带 v(模板自带一个「v{v}」, tag 是带 v 的;真机 2027-01-01 01:54 曾弹出「发现新版本 vv0.2.18」)', () => {
  const zh = entries(block('zh'))
  const en = entries(block('en'))
  assert.equal((zh.get('upd.title') ?? '').replace('{v}', stripVersion('v0.2.18')), '发现新版本 v0.2.18')
  assert.equal((en.get('upd.title') ?? '').replace('{v}', stripVersion('v0.2.18')), 'Update available v0.2.18')
  const dialog = readFileSync(new URL('../entry/src/main/ets/components/UpdateDialog.ets', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.ok(dialog.includes("Text(this.L('upd.title').replace('{v}', stripVersion(this.tag)))"), '对话框标题用 stripVersion 填 {v}')
  assert.equal(dialog.includes("replace('{v}', this.tag)"), false, '不许直接拿带 v 的 tag 去填')
})

/* ---------- OUPD2(2027-01-02):主路径 = 应用下载 → 系统「保存」对话框 → 文件管理器里双击安装;命令降为备选 ---------- */

test('5. assetUrls: 这次命中的发布源在前、另一家兜底(与 installCommand 里的两个地址同一对)', () => {
  assert.deepEqual(assetUrls(GITHUB_REPO, TAG), [GH_URL, AG_URL])
  assert.deepEqual(assetUrls(ATOMGIT_REPO, TAG), [AG_URL, GH_URL])
  assert.deepEqual(assetUrls('whatever', TAG), [GH_URL, AG_URL], '不认识的发布源按 GitHub')
  const cmd = installCommand(ATOMGIT_REPO, TAG)
  for (const u of assetUrls(ATOMGIT_REPO, TAG)) { assert.ok(cmd.includes(u), `命令里有 ${u}`) }
})

test('6. looksLikeHap: 200 且不少于 100000 字节才算;报错页 / 空文件 / 非 200 不算', () => {
  assert.equal(looksLikeHap(200, 3893757), true, '0.2.18 的包')
  assert.equal(looksLikeHap(200, 100000), true, '下限之上')
  assert.equal(looksLikeHap(200, 99999), false, '太小:多半是报错页')
  assert.equal(looksLikeHap(200, 0), false, '空文件')
  assert.equal(looksLikeHap(404, 3893757), false, '非 200')
  assert.equal(looksLikeHap(302, 0), false)
})

test('7. 对话框:主钮是「下载安装包」(busy 时换成「正在下载」且不响应);「复制安装命令」降为描边钮;命令那一行还在、上面带一句备选的说明;Index 接了 busy 与 onDownload', () => {
  const dialog = readFileSync(new URL('../entry/src/main/ets/components/UpdateDialog.ets', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.ok(dialog.includes('@Prop busy: boolean = false'), 'busy 属性')
  assert.ok(dialog.includes('onDownload: () => void = () => {}'), 'onDownload 回调')
  assert.ok(dialog.includes("this.L(this.busy ? 'upd.dlning' : 'upd.download')"), '主钮文字')
  assert.equal((dialog.match(/linearGradient\(Th\.solid\(/g) ?? []).length, 1, '实底主钮只有一个(Th.solid)')
  assert.ok(dialog.includes('.onClick(() => { if (!this.busy) { this.onDownload() } })'), 'busy 时不响应')
  assert.ok(dialog.includes("Text(this.L('upd.copy'))"), '「复制安装命令」还在')
  assert.ok(dialog.includes("Text(this.L('upd.termHint'))"), '命令上方有一句备选的说明')
  assert.ok(dialog.includes('Text(installCommand(this.repo, this.tag))'), '命令那一行还在')
  const index = readFileSync(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.ok(index.includes('busy: this.updBusy,'), 'Index 把下载状态交给对话框')
  assert.ok(index.includes('onDownload: (): void => { this.onUpdDownload() }'), 'Index 接了下载回调')
  assert.equal(index.includes('TEMP'), false, '探针包量时序用的临时日志已删')
  assert.equal(dialog.includes('TEMP'), false)
})

/* ---------- 8. Index 的下载流程在假对象上真跑(做法同 pol5-focus-handoff.test.ts):方法体从源码里取出来转译 ---------- */
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
function skipString(src: string, i: number, quote: string): number {
  let j = i + 1
  for (; j < src.length; j++) {
    if (src[j] === '\\') { j++ } else if (src[j] === quote) { return j }
  }
  return src.length - 1
}
/** 取出 struct 里的一个方法(行首的 `  <sig>` 到配平的 `}`;字符串与注释里的花括号不算) */
function method(src: string, sig: string): string {
  const at = src.indexOf(`\n  ${sig}`)
  assert.ok(at >= 0, `Index.ets 缺 ${sig}`)
  let depth = 0
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    const ch = src[i]
    const nx = src[i + 1]
    if (ch === '/' && nx === '/') { i = src.indexOf('\n', i); continue }
    if (ch === '/' && nx === '*') { i = src.indexOf('*/', i) + 1; continue }
    if (ch === "'" || ch === '"' || ch === '`') { i = skipString(src, i, ch); continue }
    if (ch === '{') { depth++ } else if (ch === '}') { depth--; if (depth === 0) { return src.slice(at + 1, i + 1) } }
  }
  throw new Error(`Index.ets 的 ${sig} 没有配平`)
}
type Reply = [number, number] | 'throw' | 'hold'
interface UpdWorld {
  self: { updBusy: boolean; updOpen: boolean; updRepo: string; updTag: string; onUpdDownload: () => Promise<void> }
  toasts: string[]
  file: string[]
  hits: string[]
  release: () => void
}
function updWorld(cfg: { ctx?: boolean; replies: Record<string, Reply>; save?: string[] | 'throw'; writeFails?: boolean }): UpdWorld {
  const toasts: string[] = []
  const file: string[] = []
  const hits: string[] = []
  const held: Array<() => void> = []
  const http = {
    RequestMethod: { GET: 'GET' },
    HttpDataType: { ARRAY_BUFFER: 7 },
    createHttp: () => ({
      request: (url: string): Promise<object> => {
        hits.push(url)
        const r = cfg.replies[url]
        if (r === undefined || r === 'throw') { return Promise.reject(new Error('network')) }
        if (r === 'hold') { return new Promise((resolve) => { held.push(() => { resolve({ responseCode: 200, result: new ArrayBuffer(3893757) }) }) }) }
        return Promise.resolve({ responseCode: r[0], result: new ArrayBuffer(r[1]) })
      },
      destroy: (): void => {},
    }),
  }
  const fileIo = {
    OpenMode: { READ_WRITE: 1, TRUNC: 2 },
    openSync: (uri: string): object => { file.push('open ' + uri); if (cfg.writeFails === true) { throw new Error('EACCES') } return { fd: 7 } },
    writeSync: (fd: number, data: ArrayBuffer): void => { file.push('write ' + fd + ' ' + data.byteLength) },
    closeSync: (): void => { file.push('close') },
  }
  const picker = {
    DocumentViewPicker: class {
      save(): Promise<string[]> {
        file.push('save')
        if (cfg.save === 'throw') { return Promise.reject(new Error('cancel')) }
        return Promise.resolve(cfg.save ?? [])
      }
    },
  }
  const WinEnv = { ctx: cfg.ctx === false ? null : {} }
  const indexSrc = lf(fileURLToPath(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url)))
  const T = new Function('WinEnv', 'http', 'picker', 'fileIo', 'assetUrls', 'hapAssetName', 'looksLikeHap', 'toasts',
    `${ts.transpileModule(`class T {
  public updBusy: boolean = false
  public updRepo: string = 'swsgbl/hmh-desktop'
  public updTag: string = 'v0.2.19'
  public updOpen: boolean = true
  public showToast(text: string, kind: string, ms: number): void { toasts.push(kind + ':' + text + ':' + ms) }
  public L(key: string): string { return key }
${method(indexSrc, 'private async fetchAsset(url: string): Promise<ArrayBuffer | null> {')}
${method(indexSrc, 'private async onUpdDownload(): Promise<void> {')}
}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText}\nreturn T;`)(WinEnv, http, picker, fileIo, assetUrls, hapAssetName, looksLikeHap, toasts) as new () => UpdWorld['self']
  return { self: new T(), toasts, file, hits, release: () => { while (held.length > 0) { (held.shift() as () => void)() } } }
}

test('8. Index 下载流程:命中源在前、另一家兜底;像安装包才认;存进「保存」对话框给的路径;关对话框 + 提示去「下载」双击', async () => {
  const w = updWorld({ replies: { [GH_URL]: [200, 3893757] }, save: ['file://docs/Download/HMH-OHOS-0.2.19.hap'] })
  await w.self.onUpdDownload()
  assert.deepEqual(w.hits, [GH_URL], '命中源成功就不再试另一家')
  assert.deepEqual(w.file, ['save', 'open file://docs/Download/HMH-OHOS-0.2.19.hap', 'write 7 3893757', 'close'])
  assert.equal(w.self.updOpen, false, '关对话框')
  assert.deepEqual(w.toasts, ['ok:upd.saved:9000'])
  assert.equal(w.self.updBusy, false, 'busy 复位')
  // 保存对话框给的文件名就是安装包的名字
  const indexSrc = lf(fileURLToPath(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url)))
  assert.ok(method(indexSrc, 'private async onUpdDownload(): Promise<void> {').includes('newFileNames: [name]'), '默认文件名 = hapAssetName')
})

test('8b. 第一个地址 404 → 另一家;200 但小得不像安装包(报错页)也换下一家;抛错同理', async () => {
  let w = updWorld({ replies: { [GH_URL]: [404, 0], [AG_URL]: [200, 3893757] }, save: ['u'] })
  await w.self.onUpdDownload()
  assert.deepEqual(w.hits, [GH_URL, AG_URL])
  assert.deepEqual(w.toasts, ['ok:upd.saved:9000'])
  w = updWorld({ replies: { [GH_URL]: [200, 99999], [AG_URL]: [200, 3893757] }, save: ['u'] })
  await w.self.onUpdDownload()
  assert.deepEqual(w.hits, [GH_URL, AG_URL], '99999 字节不算安装包')
  assert.equal(w.file[2], 'write 7 3893757', '写进去的是第二家那份')
  w = updWorld({ replies: { [GH_URL]: 'throw', [AG_URL]: 'throw' } })
  await w.self.onUpdDownload()
  assert.deepEqual(w.toasts, ['error:upd.dlFail:5000'], '两家都失败 → 下载失败')
  assert.equal(w.self.updOpen, true, '对话框不关')
  assert.equal(w.file.includes('save'), false, '没弹保存对话框')
  assert.equal(w.self.updBusy, false)
})

test('8c. 用户在保存对话框里取消(空数组 / 抛错)→ 不提示、不写、对话框留着;写不进去 → 下载失败;下载中防重入;没有上下文 → 直接失败', async () => {
  let w = updWorld({ replies: { [GH_URL]: [200, 3893757] }, save: [] })
  await w.self.onUpdDownload()
  assert.deepEqual(w.toasts, [], '取消:静默')
  assert.deepEqual(w.file, ['save'])
  assert.equal(w.self.updOpen, true)
  w = updWorld({ replies: { [GH_URL]: [200, 3893757] }, save: 'throw' })
  await w.self.onUpdDownload()
  assert.deepEqual(w.toasts, [], '选择器抛错(取消):静默')
  w = updWorld({ replies: { [GH_URL]: [200, 3893757] }, save: ['u'], writeFails: true })
  await w.self.onUpdDownload()
  assert.deepEqual(w.toasts, ['error:upd.dlFail:5000'], '写不进去')
  assert.equal(w.self.updOpen, true)
  w = updWorld({ replies: { [GH_URL]: 'hold' }, save: [] })
  const first = w.self.onUpdDownload()
  const second = w.self.onUpdDownload()
  assert.equal(w.self.updBusy, true, '下载中')
  w.release()
  await first
  await second
  assert.equal(w.hits.length, 1, '第二次点按不重复下载')
  w = updWorld({ ctx: false, replies: { [GH_URL]: [200, 3893757] } })
  await w.self.onUpdDownload()
  assert.deepEqual(w.toasts, ['error:upd.dlFail:5000'])
  assert.deepEqual(w.hits, [])
})
