import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// LOC-F3j(2026-12-13):窗口初始化(forceFloat)里,四个窗口监听的注册各自兜错,窗口活动状态先写成当前值。
// 背景:取证机的启动日志里,应用每次启动都有 forceFloat skipped {"code":801} —— 四个监听里有一个在本系统上不被支持,
// 注册时同步抛错,同一个 try 块就地退出;块里最后一句(写入窗口活动状态当前值)因此从未执行,而系统其实会给窗口焦点信号。
// 这里的断言读的是真实源码(entry/src/main/ets/entryability/EntryAbility.ets);optionalSync 从源码里取出来跑。
const SRC = readFileSync(new URL('../entry/src/main/ets/entryability/EntryAbility.ets', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const START = 'const forceFloat = (): void => {'
const at = SRC.indexOf(START)
assert.ok(at >= 0, 'forceFloat 还在')
const END = '\n      forceFloat()'
const end = SRC.indexOf(END, at)
assert.ok(end > at, 'forceFloat() 的调用还在')
const BODY = SRC.slice(at, end)
const first = (what: string): number => {
  const i = BODY.indexOf(what)
  assert.ok(i >= 0, `forceFloat 里没有「${what}」`)
  return i
}
const count = (what: string): number => BODY.split(what).length - 1

const IND = '          '
const CLOSE = IND + '})'
const WIN_LINE = "AppStorage.setOrCreate('winActive', win.isFocused())"
const LISTENERS: ReadonlyArray<[string, string]> = [
  ['rectChange', "win.on('windowRectChange'"],
  ['windowEvent', "win.on('windowEvent'"],
  ['windowStatusChange', "win.on('windowStatusChange'"],
  ['windowVisibilityChange', "win.on('windowVisibilityChange'"],
]
/** 改前(提交 077e0f5 里,缩进 10 格)四个监听的原文。本段只许把它们包起来、不许改写 —— 这里逐字锁定。
 *  名册由脚本从改前的源文件里按行取出来写入;非 ASCII 的字符一律写成 \u 转义(转写不会错)。 */
const ORIGINAL: ReadonlyArray<[string, string[]]> = [
  // @@PIN-BEGIN@@(这一段由 .hm-tmp/vm-line/f3j-pin.cjs 写入,别手改)
  ['rectChange', [
    "          win.on('windowRectChange', () => { this.rememberRect(win) })",
  ]],
  ['windowEvent', [
    "          win.on('windowEvent', (ev: window.WindowEventType) => {",
    "            console.info('[hmh-win] windowEvent ' + ev + ' focused=' + win.isFocused())",
    "            if (ev === window.WindowEventType.WINDOW_ACTIVE) {",
    "              if (win.isFocused()) { AppStorage.setOrCreate('winActive', true) }",
    "            } else if (ev === window.WindowEventType.WINDOW_INACTIVE) {",
    "              AppStorage.setOrCreate('winActive', false)",
    "            }",
    "          })",
  ]],
  ['windowStatusChange', [
    "          win.on('windowStatusChange', (st: window.WindowStatusType) => {",
    "            console.info('[hmh-win] status ' + st + ' focused=' + win.isFocused())",
    "            // SDK20 WindowStatusType \u53ea\u6709 UNDEFINED/FULL_SCREEN/MAXIMIZE/MINIMIZE(\u65e0 ACTIVE/BACKGROUND):",
    "            //   MINIMIZE \u2192 \u5931\u7126; \u5176\u5b83\u72b6\u6001\u4e0d\u76f2\u7f6e true, \u4ee5\u7a97\u53e3\u81ea\u8eab isFocused() \u4e3a\u51c6",
    "            if (st === window.WindowStatusType.MINIMIZE) {",
    "              AppStorage.setOrCreate('winActive', false)",
    "            } else if (win.isFocused()) {",
    "              AppStorage.setOrCreate('winActive', true)",
    "            }",
    "          })",
  ]],
  ['windowVisibilityChange', [
    "          win.on('windowVisibilityChange', (vis: boolean) => {",
    "            console.info('[hmh-win] visibility ' + vis + ' focused=' + win.isFocused())",
    "            if (!vis) {",
    "              AppStorage.setOrCreate('winActive', false)",
    "            } else if (win.isFocused()) {",
    "              AppStorage.setOrCreate('winActive', true)",
    "            }",
    "          })",
  ]],
  // @@PIN-END@@
]

/** 包里去掉两格缩进后的原文(只认这一处开、其后第一处收) */
const unwrapped = (label: string): string => {
  const open = `${IND}optionalSync('${label}', () => {`
  const a = BODY.indexOf(open)
  assert.ok(a >= 0, `forceFloat 里没有 optionalSync('${label}', …)`)
  assert.equal(BODY[a + open.length], '\n', `optionalSync('${label}', …) 的开一行后面不是换行`)
  const inner = a + open.length + 1
  const b = BODY.indexOf(`\n${CLOSE}`, inner)
  assert.ok(b > inner, `optionalSync('${label}', …) 没有收尾`)
  return BODY.slice(inner, b + 1)
    .split('\n')
    .map((l) => (l === '' ? l : l.replace(/^  /, '')))
    .join('\n')
}
/** 两段文本第一处不同的行号(相同返回 -1) */
const firstDiff = (a: string, b: string): number => {
  const x = a.split('\n')
  const y = b.split('\n')
  const n = Math.max(x.length, y.length)
  for (let i = 0; i < n; i += 1) {
    if (x[i] !== y[i]) return i
  }
  return -1
}

test('LOC-F3j:取到窗口之后先写窗口活动状态的当前值,排在四个监听与各步设置之前;全函数只有这一处', () => {
  assert.ok(first('windowStage.getMainWindowSync()') < first(WIN_LINE), '取窗口在最前')
  assert.ok(first(WIN_LINE) < first('win.restore()'), '排在 restore 之前')
  for (const [, on] of LISTENERS) assert.ok(first(WIN_LINE) < first(on), `排在「${on}」之前`)
  assert.equal(count(WIN_LINE), 1)
})

test('LOC-F3j:四个监听的注册各自包在 optionalSync 里,没有裸的 win.on(', () => {
  assert.equal(count('win.on('), 4)
  for (const [label, on] of LISTENERS) {
    assert.equal(count(`optionalSync('${label}', () => {\n            ${on}`), 1, `「${on}」没有包进 optionalSync('${label}', …)`)
  }
  assert.equal((BODY.match(/\n {10}optionalSync\('/g) || []).length, 4, 'optionalSync 的调用恰好 4 处')
})

test('LOC-F3j:监听回调没被改写 —— 四个包里去掉两格缩进后逐字等于改前的原文(A12 的规则与去抖记忆原样在)', () => {
  assert.deepEqual(ORIGINAL.map(([label]) => label), LISTENERS.map(([label]) => label), '四个监听的名册')
  for (const [label, lines] of ORIGINAL) {
    const expected = lines.join('\n') + '\n'
    const actual = unwrapped(label)
    const i = firstDiff(actual, expected)
    assert.ok(
      i < 0,
      `「${label}」的回调被改写了:第 ${i + 1} 行起不同\n  期望:${JSON.stringify(expected.split('\n')[i])}\n  实际:${JSON.stringify(actual.split('\n')[i])}`,
    )
  }
})

test('LOC-F3j:四个包依次排下来,包之间只许留注释行与空行;最后一个包的下一行就是 forceFloat 的 catch(中间不夹别的语句)', () => {
  const lines = BODY.split('\n')
  let cur = lines.indexOf(`${IND}optionalSync('rectChange', () => {`)
  assert.ok(cur >= 0, '找不到第一个包')
  assert.equal(lines.slice(0, cur).filter((l) => l.startsWith(IND + 'optionalSync(')).length, 0, '矩形变化那个包之前不该有别的包')
  for (const [label] of LISTENERS) {
    while (cur < lines.length && (lines[cur] === '' || lines[cur].startsWith(IND + '//'))) cur += 1
    assert.equal(lines[cur], `${IND}optionalSync('${label}', () => {`, `第 ${cur + 1} 行应是「${label}」的开`)
    cur += 1
    while (cur < lines.length && lines[cur] !== CLOSE) {
      assert.ok(lines[cur] === '' || lines[cur].startsWith(IND + '  '), `「${label}」的包里有一行缩进不足 12 格:${lines[cur]}`)
      cur += 1
    }
    cur += 1
  }
  assert.equal(lines[cur], '        } catch (e) {', '最后一个包的下一行应是 forceFloat 的 catch')
  assert.equal(lines.slice(cur + 1).filter((l) => l === CLOSE).length, 0, 'catch 之后不该再有包的收尾')
})

test('LOC-F3j:restore / setWindowLimits 是异步拒绝的,各自的 .catch 还在(它们不是抛错的原因, 不动)', () => {
  assert.ok(/win\.restore\(\)\.catch\(/.test(BODY))
  assert.ok(/win\.setWindowLimits\(\{[^\n]*\}\)\.catch\(/.test(BODY))
})

/** 从源码里把 optionalSync 取出来跑:去掉参数与返回值的类型标注,其余原样 */
function loadOptionalSync(): (label: string, fn: () => void) => void {
  const a = SRC.indexOf('function optionalSync(')
  assert.ok(a >= 0, 'optionalSync 还在')
  const b = SRC.indexOf('\n}\n', a)
  assert.ok(b > a, 'optionalSync 没有收尾')
  const text = SRC.slice(a, b + 2)
  assert.equal(text.split('\n').length, 7, 'optionalSync 的行数变了(取出来跑的那段要跟着看)')
  const js = text.replace('(label: string, fn: () => void): void', '(label, fn)')
  assert.ok(!/:\s*(string|void)\b/.test(js), '类型标注没去干净')
  const factory = new Function(`${js}\nreturn optionalSync;`)
  return factory()
}

/** 用替换掉的 console.warn 跑一次,收集它记下的警告 */
function collect(fn: () => void): string[] {
  const warns: string[] = []
  const orig = console.warn
  console.warn = (...a: unknown[]) => {
    warns.push(a.map(String).join(' '))
  }
  try {
    loadOptionalSync()('x', fn)
  } finally {
    console.warn = orig
  }
  return warns
}

test('LOC-F3j:optionalSync —— 同步抛错(本系统上是 code 801):只记一条带步骤名的警告,不往外抛', () => {
  const warns = collect((): void => {
    throw { code: 801 }
  })
  assert.deepEqual(warns, ['x skipped: {"code":801}'])
})

test('LOC-F3j:optionalSync —— 正常返回:不记警告', () => {
  assert.deepEqual(collect(() => {}), [])
})

test('LOC-F3j:一个监听不被支持,后面的监听照常注册(按 forceFloat 里的写法连着注册四个)', () => {
  const step = loadOptionalSync()
  const registered: string[] = []
  const orig = console.warn
  const warns: string[] = []
  console.warn = (...a: unknown[]) => {
    warns.push(a.map(String).join(' '))
  }
  try {
    step('rectChange', (): void => {
      registered.push('rectChange')
    })
    step('windowEvent', (): void => {
      registered.push('windowEvent')
    })
    step('windowStatusChange', (): void => {
      throw { code: 801 }
    })
    step('windowVisibilityChange', (): void => {
      registered.push('windowVisibilityChange')
    })
  } finally {
    console.warn = orig
  }
  assert.deepEqual(registered, ['rectChange', 'windowEvent', 'windowVisibilityChange'])
  assert.deepEqual(warns, ['windowStatusChange skipped: {"code":801}'])
})
