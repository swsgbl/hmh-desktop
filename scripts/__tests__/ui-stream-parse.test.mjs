/**
 * 会话流文本解析的单元测试(蓝本 §5.11):块级切分 + 行内标记。纯函数,不起浏览器;
 * 流式输出期间每次整段重排,所以重点覆盖"写到一半"的半截标记不闪结构。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, tokenizeInline } from '../../apps/desktop/renderer/src/components/stream/parse.ts';

const kinds = (src, markdown = true) => parseBlocks(src, markdown).map((b) => b.kind);

test('块级:fenced 代码块(闭合 / 未闭合 / ~~~ / 语言标记),正文按空行分段', () => {
  const blocks = parseBlocks('先说明。\n\n```ts\nconst a = 1;\n```\n\n结束。', true);
  assert.deepStrictEqual(blocks, [
    { kind: 'text', body: '先说明。' },
    { kind: 'code', lang: 'ts', body: 'const a = 1;' },
    { kind: 'text', body: '结束。' },
  ]);
  assert.deepStrictEqual(parseBlocks('```', true), [{ kind: 'code', lang: '', body: '' }]);
  assert.deepStrictEqual(parseBlocks('说明\n```py\nprint(1)\n', true), [
    { kind: 'text', body: '说明' },
    { kind: 'code', lang: 'py', body: 'print(1)\n' },
  ]);
  assert.deepStrictEqual(parseBlocks('~~~text\na\n~~~', true), [{ kind: 'code', lang: 'text', body: 'a' }]);
});

test('块级:用户消息按原文(空行与 # / - 开头的行都还是正文),只排版 fenced 代码块', () => {
  assert.deepStrictEqual(parseBlocks('# 不是标题\n\n- 不是列表', false), [{ kind: 'text', body: '# 不是标题\n\n- 不是列表' }]);
  assert.deepStrictEqual(parseBlocks('看这段:\n```\nrm -rf x\n```\n谢谢', false), [
    { kind: 'text', body: '看这段:' },
    { kind: 'code', lang: '', body: 'rm -rf x' },
    { kind: 'text', body: '谢谢' },
  ]);
});

test('块级:标题 1–6 级、引用、有序 / 无序列表;松散列表的空行不打断,换了列表类型才断', () => {
  assert.deepStrictEqual(kinds('# 一\n## 二\n###### 六\n> 引用\n- 甲\n- 乙\n\n- 丙\n1. 一\n2) 二\n'), ['heading', 'heading', 'heading', 'quote', 'list', 'list']);
  const blocks = parseBlocks('> 引用一\n> 引用二\n\n- 甲\n- 乙\n\n- 丙\n1. 一\n2) 二\n', true);
  assert.deepStrictEqual(blocks[0], { kind: 'quote', body: '引用一\n引用二' });
  assert.deepStrictEqual(blocks[1], { kind: 'list', ordered: false, items: ['甲', '乙', '丙'] });
  assert.deepStrictEqual(blocks[2], { kind: 'list', ordered: true, items: ['一', '二'] });
  assert.deepStrictEqual(parseBlocks('###### 六', true), [{ kind: 'heading', level: 6, text: '六' }]);
});

test('块级:流式半截——只有一个 #、只有围栏起始、只有列表起始,都不抛错且结构确定', () => {
  assert.deepStrictEqual(parseBlocks('', true), []);
  // 只有 "#" 还不是标题(后面还没跟空格):当正文;写到 "# " 才成标题
  assert.deepStrictEqual(parseBlocks('#', true), [{ kind: 'text', body: '#' }]);
  assert.deepStrictEqual(parseBlocks('# ', true), [{ kind: 'heading', level: 1, text: '' }]);
  assert.deepStrictEqual(parseBlocks('```', true), [{ kind: 'code', lang: '', body: '' }]);
  assert.deepStrictEqual(parseBlocks('- 项', true), [{ kind: 'list', ordered: false, items: ['项'] }]);
  assert.deepStrictEqual(parseBlocks('>', true), [{ kind: 'quote', body: '' }]);
});

test('行内:代码 / 粗体 / 斜体 / 链接', () => {
  assert.deepStrictEqual(tokenizeInline('行内 `code`、**粗体**、*斜体*,以及 [文档](https://example.com/docs)。'), [
    { kind: 'text', text: '行内 ' },
    { kind: 'code', text: 'code' },
    { kind: 'text', text: '、' },
    { kind: 'strong', text: '粗体' },
    { kind: 'text', text: '、' },
    { kind: 'em', text: '斜体' },
    { kind: 'text', text: ',以及 ' },
    { kind: 'link', text: '文档', url: 'https://example.com/docs' },
    { kind: 'text', text: '。' },
  ]);
  assert.deepStrictEqual(tokenizeInline(''), []);
  assert.deepStrictEqual(tokenizeInline('纯文本 ** 加 ** 减'), [{ kind: 'text', text: '纯文本 ** 加 ** 减' }]);
});

test('行内:未闭合的标记原样当文本(流式写到一半不闪)', () => {
  assert.deepStrictEqual(tokenizeInline('写到 `pri'), [{ kind: 'text', text: '写到 `pri' }]);
  assert.deepStrictEqual(tokenizeInline('**未闭合'), [{ kind: 'text', text: '**未闭合' }]);
  assert.deepStrictEqual(tokenizeInline('*未闭合'), [{ kind: 'text', text: '*未闭合' }]);
  assert.deepStrictEqual(tokenizeInline('[文字](https://exam'), [{ kind: 'text', text: '[文字](https://exam' }]);
});

test('行内:不像强调的星号不当强调(乘法 / 两侧空格);代码里的星号不参与强调', () => {
  assert.deepStrictEqual(tokenizeInline('结果 2*3*4 与 a*b*c'), [{ kind: 'text', text: '结果 2*3*4 与 a*b*c' }]);
  assert.deepStrictEqual(tokenizeInline('a * b * c'), [{ kind: 'text', text: 'a * b * c' }]);
  assert.deepStrictEqual(tokenizeInline('`**不是粗体**` 后面'), [{ kind: 'code', text: '**不是粗体**' }, { kind: 'text', text: ' 后面' }]);
  assert.deepStrictEqual(tokenizeInline('**a *b* c**'), [{ kind: 'strong', text: 'a *b* c' }]);
  assert.deepStrictEqual(tokenizeInline('** 加 **'), [{ kind: 'text', text: '** 加 **' }]);
});

test('行内:链接只认 http(s) / mailto / #,其余地址整段当普通文本;地址里不许空白或括号', () => {
  assert.deepStrictEqual(tokenizeInline('[a](javascript:alert(1)) [b](mailto:x@y.z) [c](#锚点)'), [
    { kind: 'text', text: '[a](javascript:alert(1)) ' },
    { kind: 'link', text: 'b', url: 'mailto:x@y.z' },
    { kind: 'text', text: ' ' },
    { kind: 'link', text: 'c', url: '#锚点' },
  ]);
  assert.deepStrictEqual(tokenizeInline('[文字](https://a.b/c(1))'), [{ kind: 'text', text: '[文字](https://a.b/c(1))' }]);
  assert.deepStrictEqual(tokenizeInline('[a](javascript:alert)'), [{ kind: 'text', text: '[a](javascript:alert)' }]);
});
