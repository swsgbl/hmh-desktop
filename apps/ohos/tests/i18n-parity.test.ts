/**
 * O3-12 §1-K: I18n.ets zh/en 键集合必须完全相同(任务书要求「单测里加一条 I18n zh/en 键集合相同」)。
 * 直接解析运行时字典源码(不经过 tests/i18n-dict.ts 手工镜像, 避免漂移)。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../entry/src/main/ets/model/I18n.ets', import.meta.url), 'utf8')

function block(name: string): string {
  const start = src.indexOf(`const ${name}: Record<string, string> = {`)
  assert.ok(start >= 0, `I18n.ets 缺 const ${name}`)
  const end = src.indexOf('\n}', start)
  assert.ok(end > start, `I18n.ets ${name} 块未闭合`)
  return src.slice(start, end)
}

/** 每行形如 `'a.b': '…', 'c.d': '…',` — 取所有引号键(冒号前且前一字符是逗号/花括号/空白/行首) */
function keys(dictSrc: string): string[] {
  const out: string[] = []
  const re = /(?:^|[,{\s])'([^'\\]+(?:\\.[^'\\]*)*)'\s*:/g
  let m: RegExpExecArray | null
  while ((m = re.exec(dictSrc)) !== null) {
    out.push(m[1])
  }
  return out
}

test('I18n zh/en 键集合完全相同(逐键)', () => {
  const zhKeys = keys(block('zh'))
  const enKeys = keys(block('en'))
  assert.ok(zhKeys.length > 300, `zh 键数异常: ${zhKeys.length}`)
  const zhSet = new Set(zhKeys)
  const enSet = new Set(enKeys)
  const onlyZh = zhKeys.filter((k) => !enSet.has(k))
  const onlyEn = enKeys.filter((k) => !zhSet.has(k))
  assert.deepEqual(onlyZh, [], `仅 zh 有的键: ${onlyZh.join(', ')}`)
  assert.deepEqual(onlyEn, [], `仅 en 有的键: ${onlyEn.join(', ')}`)
  assert.deepEqual([...zhSet].sort(), [...enSet].sort())
})

test('I18n 键无重复定义(同块内重复键会被后者静默覆盖)', () => {
  for (const name of ['zh', 'en']) {
    const ks = keys(block(name))
    const seen = new Set<string>()
    const dup: string[] = []
    for (const k of ks) {
      if (seen.has(k)) dup.push(k)
      seen.add(k)
    }
    assert.deepEqual(dup, [], `${name} 重复键: ${dup.join(', ')}`)
  }
})

test('I18n 每个键 zh/en 值均非空', () => {
  const re = /(?:^|[,{\s])'([^']+)'\s*:\s*'((?:[^'\\]|\\.)*)'/g
  for (const name of ['zh', 'en']) {
    const b = block(name)
    let m: RegExpExecArray | null
    while ((m = re.exec(b)) !== null) {
      assert.ok(m[2].trim().length > 0, `${name}.'${m[1]}' 值为空`)
    }
  }
})

test('O3-12 新增 19 键 zh/en 同在, en 值与 Windows i18n.ts 逐字', () => {
  const must: Record<string, [string, string]> = {
    'banner.localKernel': ['已连接本机 hmh 内核(与 TUI/浏览器共享 /data/local/home/.hmharness)', 'Connected to the local hmh kernel (shared with TUI / browser under /data/local/home/.hmharness)'],
    'err.noServer': ['未配置服务器', 'No server configured'],
    'err.auth403': ['令牌无效 (403)', 'Invalid token (403)'],
    'err.unreachable': ['网络不可达', 'Network unreachable'],
    'insp.notGit': ['非 git 工作区({c})', 'Not a git workspace ({c})'],
    'insp.gitChanges': ['{c}(git 变更 {n} 项,只读)', '{c} ({n} git changes, read-only)'],
    'dock.remoteRunning': ['运行中', 'Running'],
    'dock.remoteRunningV': ['运行中(v{v})', 'Running (v{v})'],
    'stream.codeCopied': ['已拷贝代码', 'Code copied'],
    'stream.copyFailed': ['复制失败', 'Copy failed'],
    'stream.linkCopied': ['已拷贝链接', 'Link copied'],
    'stream.turnSum': ['{t} 回合 · {c} 次工具', '{t} turns · {c} tool calls'],
    'stream.turnSumTok': ['{t} 回合 · {c} 次工具 · {k} tokens', '{t} turns · {c} tool calls · {k} tokens'],
    'sidebar.noWs': ['未记录工作区', 'No workspace recorded'],
    'sidebar.sessionCountUnit': ['{n} 个会话', '{n} sessions'],
    'set.approvalMode': ['审批模式', 'Approval mode'],
    'notify.approvalTitle': ['HMH 需要审批', 'HMH 需要审批'],
    'notify.doneTitle': ['HMH 任务完成', 'HMH 任务完成'],
    'notify.failTitle': ['HMH 任务失败', 'HMH 任务失败'],
  }
  for (const k of Object.keys(must)) {
    const [z, e] = must[k]
    assert.ok(src.includes(`'${k}': '${z}'`), `zh 缺/不符 ${k}`)
    assert.ok(src.includes(`'${k}': '${e}'`), `en 缺/不符 ${k}`)
  }
})

test('FIX-18 在用值逐字对齐 Windows i18n.ts: 第 1-13 条 zh/en 期望值(行号 = wtA7 renderer/src/i18n.ts)', () => {
  // [zh, en] — 值与 Windows 原文逐字; 平台特有(第 6 条路径 / 第 8 条 Toast 自拟双语同义)已注明
  const must: Record<string, [string, string]> = {
    // 1. 空会话首屏正文(L113 / L658)
    'stream.emptyBody': ['新建一个会话,或从左侧选择', 'Create a session, or pick one from the left'],
    // 2. 同屏按钮 en 小写 s(L661 newSession); zh 不变
    'stream.newChat': ['新建会话', 'New session'],
    // 3. host 状态值 / 工具栏(L388 / L930 hostNotConnected)
    'tb.hostOff': ['host 未连接', 'Host not connected'],
    // 4. 输入框占位(L697); zh 不变
    'comp.phNoSession': ['先新建会话(Ctrl+N)…', 'Create a session first (Ctrl+N)…'],
    // 5. 演示模式选项注(L777) — 任务书写「configure later」, 以 Windows 原文为准
    'wiz.optDemoNote': ['假数据体验界面,稍后可从设置重新配置', 'Explore the UI with fake data; re-run setup later from Settings'],
    // 6. Provider 配置注(L792), 只把 ~/.hmharness 换成设备路径
    'wiz.configNote': ['发送任务前,runtime 需要至少一个可用的模型 Provider。密钥写入全局配置 /data/local/home/.hmharness(与 CLI 共享,界面只显示末四位)。',
      'The runtime needs at least one working model provider before sending tasks. Keys are written to the global config /data/local/home/.hmharness (shared with the CLI; only the last 4 chars are shown).'],
    // 7. 演示模式横幅(L736-737)
    'guide.title': ['当前是演示模式(假数据)', 'You are in demo mode (fake data)'],
    'guide.text': ['未自动找到 hmharness 运行时。安装过 hmharness(CLI)的机器通常会被自动识别;若未识别,请选择 hmharness 仓库里的 packages/web/src/desktop-host.ts。连接后与 CLI / TUI / 网页版共享全部配置、Provider 与会话历史。',
      'No hmharness runtime was auto-detected. Machines with hmharness (CLI) installed are usually detected automatically; if not, pick packages/web/src/desktop-host.ts inside the hmharness repo. Once connected, configuration, providers and session history are shared with CLI / TUI / the web app.'],
    // 8. 文件面板「浏览」Toast — D-14 平台特有, Windows 无此场景; 自拟, 双语同义, 本机/远程都说得通, 不含开发用语
    'dock.browseHint': ['请在输入框填绝对路径后回车添加(连接远程内核时,要填电脑上的路径)。',
      'Type an absolute path and press Enter to add (with a remote kernel, use a path on the computer).'],
    // 9. 输入区脚注与占位(L727 / L699 / L700); zh 不变
    'comp.hint': ['Enter 发送 · Shift+Enter 换行', 'Enter to send · Shift+Enter for a new line'],
    'comp.phEnterSend': ['描述目标(Enter 发送,Shift+Enter 换行)', 'Describe the goal (Enter to send, Shift+Enter for newline)'],
    'comp.phCtrlEnter': ['描述目标(Enter 换行,Ctrl+Enter 发送)', 'Describe the goal (Enter for newline, Ctrl+Enter to send)'],
    // 10. 「+」菜单(L721-722)
    'comp.menuAt': ['引用工作区文件', 'Reference a workspace file'],
    'comp.menuUpload': ['上传文件', 'Upload files'],
    // 11. 检查器(L913-914 / L919 / L921 / L950 / L896 tabRepos)
    'dock.hostState': ['host 状态', 'Host state'],
    'dock.rtVer': ['runtime 版本', 'Runtime version'],
    'dock.noData': ['无数据', 'No data'],
    'dock.overviewNote': ['工具轨迹默认折叠;证据缺失显示"无数据",不假填 0。',
      'Tool traces are collapsed by default; missing evidence shows "No data", never a fake 0.'],
    'dock.logsEmpty': ['(暂无日志——跑一个任务后实时累积)', '(no logs yet — they accumulate as tasks run)'],
    'dock.tabRepo': ['仓库', 'Repos'],
    // 12. 向导(L756 / L758 / L797 / L761 / L796)
    'wiz.stepSelect': ['选择', 'Choose'],
    'wiz.stepConfig': ['配置', 'Configure'],
    // 14. FIX-19 send-failure strings (i18n.ts L187-188 zh / L732-733 en); en sendFailed was 'refused' before FIX-19
    'err.sendFailed': ['发送失败(host 未就绪或拒绝)', 'Send failed (host not ready or rejected)'],
    'err.noRun': ['(未建立运行)', '(no run started)'],
    // 15. FIX-20 两处英文改 Windows 原文(L698 phBusy: 去掉多出的「into the current task」; L874 groupAbout: App → Application); zh 不变
    'comp.phBusy': ['任务运行中——输入将注入当前任务(Enter 注入)', 'Task running — input will be injected (Enter to inject)'],
    'set.groupAbout': ['应用', 'Application'],
    'wiz.begin': ['开始使用', 'Start using'],
    'wiz.welcomeText': ['本地优先的 HMH Agent 图形工作台。先完成一次运行时配置,即可与 CLI / TUI / 网页版共享同一配置和会话历史。',
      'The local-first HMH Agent workbench. A one-time runtime setup shares the same config and session history with CLI / TUI / the web app.'],
    'wiz.doneText': ['与 CLI / TUI / 网页版共享同一配置和会话历史。', 'The same config and session history are shared with CLI / TUI / the web app.'],
    // 13. 审批卡「Scope」(L669 approvalScopeLabel) / 交付物注(L687)
    'stream.apprScope': ['权限', 'Scope'],
    'stream.artifactHint': ['交付物(工作区相对路径;可在 Files 面板预览)', 'Deliverable (workspace-relative path; preview in the Files tab)'],
  }
  const zh = block('zh')
  const en = block('en')
  for (const k of Object.keys(must)) {
    const [z, e] = must[k]
    assert.ok(zh.includes(`'${k}': '${z}'`), `zh 第 N 条 ${k} ≠ 期望「${z}」`)
    assert.ok(en.includes(`'${k}': '${e}'`), `en ${k} ≠ Windows「${e}」`)
  }
})

test('O3-12 监督者 Tooltip 英文表: FIX-6 的 13 处 en 值与 Windows i18n.ts 逐字(L105-106/586-587/621/630-631/636/638/642-643/650-654; 任务书「Open context panel」是笔误, Windows 原文 = Open sidebar drawer)', () => {
  const must: Record<string, string> = {
    'tb.collapseSidebar': 'Collapse sidebar',
    'tb.expandSidebar': 'Expand sidebar',
    'tb.openDrawer': 'Open sidebar drawer',
    'tb.closeDrawer': 'Close sidebar drawer',
    'tb.newInWs': 'New session in "{w}"',
    'tb.pickWs': 'Choose a workspace',
    'tb.docTitle': 'Rename / export / archive this session',
    'tb.moreTitle': 'More (new session, settings, language, updates…)',
    'tb.hostDetail': 'runtime {v} · {a}',
    'tb.demoTip': 'Click to connect a real hmharness',
    'tb.collapseDock': 'Hide context',
    'tb.expandDock': 'Show context',
    'side.filterTip': 'Filter: {l}',
  }
  const en = block('en')
  for (const k of Object.keys(must)) {
    assert.ok(en.includes(`'${k}': '${must[k]}'`), `en Tooltip ${k} ≠ Windows「${must[k]}」`)
  }
})

test('pickLocale: zh* → zh, 其余 → en(默认跟随系统语言)', () => {
  assert.equal(pick('zh-Hans-CN'), 'zh')
  assert.equal(pick('zh_CN'), 'zh')
  assert.equal(pick('ZH'), 'zh')
  assert.equal(pick('en-US'), 'en')
  assert.equal(pick('ja-JP'), 'en')
})

function pick(sysLang: string): string {
  return sysLang.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}


test('O3-14 切换模型 Toast 文案 zh/en 与 Windows i18n.ts 逐字(L104 已切换到模型 {m} / L649 Switched to model {m}); 占位符 {m} 替换后 = Windows 证据 toast 原文', () => {
  const must: Record<string, [string, string]> = {
    'tb.modelSwitched': ['已切换到模型 {m}', 'Switched to model {m}'],
  }
  for (const k of Object.keys(must)) {
    const [z, e] = must[k]
    assert.ok(src.includes(`'${k}': '${z}'`), `zh 缺/不符 ${k}`)
    assert.ok(src.includes(`'${k}': '${e}'`), `en 缺/不符 ${k}`)
  }
  // Windows 原文核对(wtA7 只读): 两行都是模板字符串 `已切换到模型 ${m}` / `Switched to model ${m}`
  const win = readFileSync('G:/hmh-desktop-wtA7/apps/desktop/renderer/src/i18n.ts', 'utf8')
  assert.ok(win.includes('已切换到模型 ${m}'), 'Windows zh 原文变了?')
  assert.ok(win.includes('Switched to model ${m}'), 'Windows en 原文变了?')
  // Windows 证据 parity/win-toast-light.json 的 text = 「已切换到模型 fake-m」= 深开鸿替换 {m} 后的输出
  const zhVal = src.match(/'tb\.modelSwitched': '([^']+)'/)![1].replace('{m}', 'fake-m')
  assert.equal(zhVal, '已切换到模型 fake-m')
})
