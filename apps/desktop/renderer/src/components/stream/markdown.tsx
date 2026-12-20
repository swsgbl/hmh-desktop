/**
 * 会话流的文本排版(蓝本 §5.11)。切分规则在 parse.ts(纯函数,有单元测试);这里只把块与
 * 行内片段渲染成 React 节点。
 *
 * 安全:全部是 React 文本节点,不走 innerHTML——模型输出永远只当文本。链接不跳转:
 * 应用内没有通用"打开外链"通道(安全不变量:外链仅限 forge 的两个域名),点击 = 拷贝地址。
 */
import { Fragment, type ReactElement, type ReactNode } from 'react';
import type { Strings } from '../../i18n.ts';
import { Icon } from '../../icons.tsx';
import { Tip } from '../../ui/Tooltip.tsx';
import { parseBlocks, tokenizeInline, type Block } from './parse.ts';

export type CopyFn = (text: string, done: string) => void;

function Link({ text, url, copy, S }: { text: string; url: string; copy: CopyFn; S: Strings['stream'] }): ReactElement {
  return (
    <Tip label={url}>
      <button type="button" className="md-link" aria-label={`${S.copyLinkAria}:${text}`} onClick={() => copy(url, S.linkCopied)}>{text}</button>
    </Tip>
  );
}

/** 行内排版;tail(流式光标)接在最后一个片段之后。 */
export function renderInline(text: string, tail: ReactNode, copy: CopyFn, S: Strings['stream']): ReactNode[] {
  const out: ReactNode[] = [];
  for (const tk of tokenizeInline(text)) {
    const key = out.length;
    if (tk.kind === 'code') out.push(<code key={key} className="md-code">{tk.text}</code>);
    else if (tk.kind === 'strong') out.push(<strong key={key}>{tk.text}</strong>);
    else if (tk.kind === 'em') out.push(<em key={key}>{tk.text}</em>);
    else if (tk.kind === 'link') out.push(<Link key={key} text={tk.text} url={tk.url} copy={copy} S={S} />);
    else out.push(tk.text);
  }
  out.push(<Fragment key={out.length}>{tail}</Fragment>);
  return out;
}

function CodeBlock({ block, tail, copy, S }: { block: Block & { kind: 'code' }; tail: ReactNode; copy: CopyFn; S: Strings['stream'] }): ReactElement {
  return (
    <div className="code-block">
      <button type="button" className="code-copy" aria-label={S.copyCodeAria} disabled={block.body === ''} onClick={() => copy(block.body, S.codeCopied)}>
        <Icon name="copy" size={12} />
      </button>
      <pre className="turn-code">{block.body}{tail}</pre>
    </div>
  );
}

/** 整段排版;tail 只接在最后一个块的末尾(流式光标)。 */
export function renderBlocks(src: string, markdown: boolean, tail: ReactNode, copy: CopyFn, S: Strings['stream']): ReactNode[] {
  const blocks = parseBlocks(src, markdown);
  if (blocks.length === 0) return [<p key="p" className="turn-text">{tail}</p>];
  return blocks.map((b, i) => {
    const last = i === blocks.length - 1;
    const end: ReactNode = last ? tail : null;
    switch (b.kind) {
      case 'code': return <CodeBlock key={i} block={b} tail={end} copy={copy} S={S} />;
      case 'heading': {
        // 真正的标题元素:读屏可按标题导航;样式全走 .md-h* 类,与标签无关
        const level = Math.min(6, Math.max(1, b.level));
        const Tag = level === 1 ? 'h1' : level === 2 ? 'h2' : level === 3 ? 'h3' : level === 4 ? 'h4' : level === 5 ? 'h5' : 'h6';
        return <Tag key={i} className={`md-h md-h${b.level}`}>{renderInline(b.text, end, copy, S)}</Tag>;
      }
      case 'quote': return <blockquote key={i} className="md-quote">{renderInline(b.body, end, copy, S)}</blockquote>;
      case 'list': return (
        <ul key={i} className={`md-list${b.ordered ? ' ordered' : ''}`}>
          {b.items.map((it, k) => <li key={k} className="turn-text">{renderInline(it, last && k === b.items.length - 1 ? tail : null, copy, S)}</li>)}
        </ul>
      );
      default: return <p key={i} className="turn-text">{renderInline(b.body, end, copy, S)}</p>;
    }
  });
}
