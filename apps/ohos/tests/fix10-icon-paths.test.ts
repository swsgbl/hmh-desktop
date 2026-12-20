// FIX-10 回归: LucideIcon.ets ICON_PATHS 的丢笔画真因 —— lucide-react 一个图标的多个 <path d>
// 各自从原点(0,0)起算; 拼成一个字符串后, 第 2 个起的子路径若仍用相对 m, 会接着上一子路径的终点
// 继续偏移 → 漂出 24 网格 → 箭头/交叉/对勾整笔不见(download 只剩竖线+托盘, x 只剩一笔 ...)。
// 规则: 拼接后的每个子路径起点必须是绝对 M。本测试对全表做几何走查: 任何图标有控制点落在
// [0,24] 之外即失败(不只是修过的 6 个)。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'components', 'LucideIcon.ets'), 'utf8')

/** name → d (only the ICON_PATHS table) */
function table(): Map<string, string> {
  const m = src.match(/const ICON_PATHS[^\[]*\[([\s\S]*?)\n\];/)
  assert.ok(m, 'ICON_PATHS table not found')
  const out = new Map<string, string>()
  for (const row of m![1].matchAll(/^\s*\['([a-z0-9-]+)', '([^']+)'\],?\s*$/gm)) out.set(row[1], row[2])
  return out
}

/** Tiny SVG path walker. Returns every control/endpoint (curves use control points: a superset of the curve's bbox). */
function points(d: string): number[][] {
  // numbers: 12 / -3.086 / .9 / -.4 ; letters: one SVG command (no implicit-repeat flags)
  const toks = d.match(/[MmLlHhVvAaZzCcSsQqTt]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || []
  const pts: number[][] = []
  let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0
  const num = () => { const v = parseFloat(toks[i++]); return v }
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++]
    const rel = cmd === cmd.toLowerCase()
    switch (cmd.toUpperCase()) {
      case 'M': {
        let x = num(), y = num()
        if (rel) { x += cx; y += cy }
        cx = sx = x; cy = sy = y; pts.push([x, y]); cmd = rel ? 'l' : 'L'; break // implicit lineto after M/m
      }
      case 'L': {
        let x = num(), y = num()
        if (rel) { x += cx; y += cy }
        cx = x; cy = y; pts.push([x, y]); break
      }
      case 'H': { let x = num(); if (rel) x += cx; cx = x; pts.push([cx, cy]); break }
      case 'V': { let y = num(); if (rel) y += cy; cy = y; pts.push([cx, cy]); break }
      case 'A': {
        num(); num(); num(); num(); num() // rx ry rot laf sf
        let x = num(), y = num()
        if (rel) { x += cx; y += cy }
        cx = x; cy = y; pts.push([x, y]); break
      }
      case 'Z': { cx = sx; cy = sy; break }
      case 'C': {
        const p: number[] = []; for (let k = 0; k < 6; k++) p.push(num())
        const q = rel ? p.map((v, k) => v + (k % 2 === 0 ? cx : cy)) : p
        pts.push([q[0], q[1]], [q[2], q[3]], [q[4], q[5]]); cx = q[4]; cy = q[5]; break
      }
      case 'S': case 'Q': {
        const p: number[] = []; for (let k = 0; k < 4; k++) p.push(num())
        const q = rel ? p.map((v, k) => v + (k % 2 === 0 ? cx : cy)) : p
        pts.push([q[0], q[1]], [q[2], q[3]]); cx = q[2]; cy = q[3]; break
      }
      case 'T': {
        let x = num(), y = num(); if (rel) { x += cx; y += cy }
        cx = x; cy = y; pts.push([x, y]); break
      }
      default: throw new Error('unhandled cmd ' + cmd + ' in ' + d)
    }
  }
  return pts
}

const EPS = 0.01
const outside = (d: string) => points(d).filter(([x, y]) => x < -EPS || x > 24 + EPS || y < -EPS || y > 24 + EPS)

test('LucideIcon ICON_PATHS: every icon stays inside the 24x24 viewPort (relative m after a subpath drifts off-grid)', () => {
  const t = table()
  assert.ok(t.size >= 40, 'table parsed (' + t.size + ' rows)')
  const bad: string[] = []
  for (const [name, d] of t) {
    const o = outside(d)
    if (o.length) bad.push(`${name}: ${o.length} pt off-grid e.g. ${o[0].map(v => v.toFixed(1)).join(',')}`)
  }
  assert.deepEqual(bad, [])
})

test('LucideIcon ICON_PATHS: no concatenated subpath starts with a relative m (the FIX-10 drift bug)', () => {
  const bad: string[] = []
  for (const [name, d] of table()) {
    // a lowercase 'm' anywhere except as the very first command = a subpath restarting relative to the previous one
    if (/m/.test(d.slice(1))) bad.push(name)
  }
  assert.deepEqual(bad, [], 'use absolute M for every subpath start')
})

test('LucideIcon FIX-10 six icons: subpath count and stroke structure match lucide-react', () => {
  const t = table()
  const subpaths = (d: string) => d.match(/M/g)!.length
  assert.equal(subpaths(t.get('download')!), 3, 'download: stem + tray + arrow head')
  assert.equal(subpaths(t.get('x')!), 2, 'x: two crossing strokes')
  assert.equal(subpaths(t.get('pencil')!), 2, 'pencil: body + tip stroke')
  assert.equal(subpaths(t.get('chevrons-up-down')!), 2, 'chevrons-up-down: upper V + lower V')
  assert.equal(subpaths(t.get('languages')!), 6, 'languages: 2 strokes of 文 + bar + top tick + A (2 legs) + A bar')
  assert.equal(subpaths(t.get('file-check')!), 3, 'file-check: outline + corner + check')
  // download: arrow head apex must be (12,15) = stem bottom; wing tips at y=10
  const dl = points(t.get('download')!)
  assert.ok(dl.some(([x, y]) => Math.abs(x - 12) < EPS && Math.abs(y - 15) < EPS), 'download apex at stem bottom')
  assert.ok(dl.some(([x, y]) => Math.abs(x - 7) < EPS && Math.abs(y - 10) < EPS) && dl.some(([x, y]) => Math.abs(x - 17) < EPS && Math.abs(y - 10) < EPS), 'download wings (7,10)/(17,10)')
  // x: the 4 endpoints
  const xs = points(t.get('x')!).map(p => p.join(',')).sort()
  assert.deepEqual(xs, ['18,18', '18,6', '6,18', '6,6'], 'x endpoints: (18,6)-(6,18) and (6,6)-(18,18)')
  // chevrons: upper V from (7,9) to (17,9) apex (12,4); lower V from (7,15) to (17,15) apex (12,20)
  const cv = points(t.get('chevrons-up-down')!)
  for (const [x, y] of [[7, 9], [12, 4], [17, 9], [7, 15], [12, 20], [17, 15]]) assert.ok(cv.some(p => Math.abs(p[0] - x) < EPS && Math.abs(p[1] - y) < EPS), `chevrons pt ${x},${y}`)
  // file-check: check from (9,15) apex (11,17) to (15,13)  [lucide m9 15 2 2 4-4]
  const fc = points(t.get('file-check')!)
  for (const [x, y] of [[9, 15], [11, 17], [15, 13]]) assert.ok(fc.some(p => Math.abs(p[0] - x) < EPS && Math.abs(p[1] - y) < EPS), `file-check pt ${x},${y}`)
  // languages: A legs (17,12)→(22,22)→(27..) must be inside grid now
  const lg = points(t.get('languages')!)
  assert.ok(lg.some(p => Math.abs(p[0] - 22) < EPS && Math.abs(p[1] - 22) < EPS) && lg.some(p => Math.abs(p[0] - 12) < EPS && Math.abs(p[1] - 22) < EPS), 'languages A legs 22,22 / 12,22')
  // the two extra drift bugs found by the geometric sweep (panel-left-open chevron, image mountain)
  assert.ok(points(t.get('panel-left-open')!).some(p => Math.abs(p[0] - 17) < EPS && Math.abs(p[1] - 12) < EPS), 'panel-left-open chevron tip (17,12)')
  assert.ok(points(t.get('image')!).some(p => Math.abs(p[0] - 21) < EPS && Math.abs(p[1] - 15) < EPS), 'image mountain start (21,15)')
})
