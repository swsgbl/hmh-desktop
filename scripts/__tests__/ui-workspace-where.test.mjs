/**
 * POL2:工作区菜单里「路径」一栏显示什么 —— 深开鸿 DockFiles.whereOfPath 的同一条规则,分隔符 / 与 \ 都认。
 *   整个路径放得下(≤ 13 个字符)→ 原样;放不下只显示所在位置:去掉最后一级目录的上级路径,
 *   取从某个分隔符开始、放得下的最长一段(整级目录,不从目录名中间断),开头一个省略号;只有一级目录就超过上限时才按字符硬截。
 *   截断放在文字这一层而不是交给省略号:一列工作区的路径开头都一样,省略号砍的是结尾,砍掉就分不出谁是谁。
 * 纯函数,不起界面;菜单里量出来的样子(名字完整、路径没有被省略号再砍)由验收驱动 pol2 一节断言。
 * 规则的出处:renderer/src/workspace-where.ts。表驱动:一条输入一条测试,红了直接看出是哪一条。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameWorkspacePath, whereOfPath } from '../../apps/desktop/renderer/src/workspace-where.ts';

const CASES = [
  ['C:/demo', 'C:/demo', '短路径: 原样'],
  ['C:\\demo', 'C:\\demo', '反斜杠的短路径: 原样'],
  ['/workspace', '/workspace', '13 个字符以内: 原样'],
  ['/', '/', '根目录'],
  ['/workspace/xy', '/workspace/xy', '正好 13 个字符: 原样'],
  ['/workspace/xyz', '…/workspace', '14 个字符: 上级路径放得下 → 省略号 + 整个上级路径'],
  ['/workspace/a/xyz', '…/workspace/a', '省略号加上级路径正好 13 个字符: 整个上级路径'],
  ['/data/local/home/loc3r-ws', '…/local/home', '上级路径放得下'],
  ['/data/service/el2/100/hmdfs/account/files/Docs/Documents/loc3-picked', '…/Documents', '上级路径也放不下: 在分隔符处断开(不从目录名中间断)'],
  ['/data/local/home/alice/hmh-desktop', '…/home/alice', '取的是结尾那几级'],
  ['/aaaa/bbbb/cccc/dddd/eeee/ffff', '…/dddd/eeee', '从分隔符开始、放得下的最长一段(不是最短的那一段 /eeee)'],
  ['C:\\Users\\alice\\Docs\\Documents\\loc3-picked', '…\\Documents', '反斜杠的分隔符'],
  ['C:/Users/alice/Documents/alpha/loc3r-ws', '…/alpha', 'Windows 路径写成正斜杠'],
  ['/averyveryverylongname/child', '…verylongname', '一级目录就超过上限: 才按字符硬截'],
  ['C:\\averyveryverylongname\\child', '…verylongname', 'Windows 上的一级目录: 同样硬截'],
];
for (const [path, want, why] of CASES) {
  test(`whereOfPath: ${path} → ${want}(${why})`, () => {
    assert.equal(whereOfPath(path), want);
  });
}

test('whereOfPath: 上限可以指定(更窄的一栏)', () => {
  assert.equal(whereOfPath('/a/bc/de', 5), '…/bc');
});

test('whereOfPath: 放不下时结果不超过 13 个字符', () => {
  for (const path of CASES.map((c) => c[0]).concat(['/workspace/a', '/a/bc/de', 'C:\\Users\\alice\\Documents\\projects\\alpha\\loc3r-ws'])) {
    const shown = whereOfPath(path);
    assert.ok(shown.length <= 13, `${path} → ${shown}(${shown.length} 个字符)`);
  }
});

test('whereOfPath: 放得下的路径原样返回(不截、不改分隔符)', () => {
  for (const path of ['C:/demo', 'C:\\demo\\src', 'C:\\demo\\src\\']) {
    assert.equal(whereOfPath(path), path);
  }
});

/* ---------- 添加工作区之后按路径认出它(sameWorkspacePath) ---------- */

const SAME = [
  [['C:\\deep\\ws', 'C:\\deep\\ws'], true, '一模一样'],
  [['c:\\DEEP\\ws', 'C:\\deep\\WS'], true, '不分大小写'],
  [['C:/deep/ws', 'C:\\deep\\ws'], true, '分隔符写法不同'],
  [['C:\\deep\\ws\\', 'C:\\deep\\ws'], true, '结尾多一个分隔符'],
  [['C:\\deep\\ws', 'C:\\deep\\other'], false, '不是同一个目录'],
  [['C:\\deep\\ws\\sub', 'C:\\deep\\ws'], false, '一个是另一个的下级'],
  [['', 'C:\\deep\\ws'], false, '空路径不等于任何路径'],
  [['', ''], false, '两个都是空'],
];
for (const [[a, b], want, why] of SAME) {
  test(`sameWorkspacePath: ${JSON.stringify(a)} 对 ${JSON.stringify(b)} → ${want}(${why})`, () => {
    assert.equal(sameWorkspacePath(a, b), want);
    assert.equal(sameWorkspacePath(b, a), want, '两个方向一样');
  });
}
