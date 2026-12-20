/**
 * 思考块(「等待 / 思考 / 出错」):模型的思考与正文分开渲染,排在这一轮回答的上方。
 * 默认折叠成一行:标题(思考中… / 思考了 N 秒)+ 最新一行的截断预览;点开看全文(限高、可滚动)。
 * 与工具折叠行同一族(fill-tertiary 底、圆角 10、无边框),但占满整栏,与回答同宽。
 * 折叠 / 展开是 <details> 自己的状态:用户点开过的块保持展开,没点过的始终折叠(运行结束后也留着)。
 * 可访问名 = 行内标题(思考中… / 思考了 N 秒):不用固定 aria-label 盖掉它,读屏听得出是在思考还是已经想完。
 */
import type { ReactElement } from 'react';
import type { Strings } from '../../i18n.ts';
import { Icon } from '../../icons.tsx';
import { thinkingPreview, thinkingSeconds } from '../../run-feedback.ts';
import type { ThinkingItem } from './types.ts';

export function ThinkingBlock({ it, S }: { it: ThinkingItem; S: Strings['stream'] }): ReactElement {
  const live = it.endedAt === undefined;
  const title = live ? S.thinkingLive : S.thinkingDone(thinkingSeconds(it.startedAt, it.endedAt ?? 0, 0));
  return (
    <details className="think-block" data-testid="thinking-block" data-state={live ? 'live' : 'done'}>
      <summary className="think-row">
        <span className="think-icon"><Icon name="brain" /></span>
        <span className="think-title">{title}</span>
        {live && <span className="think-preview" aria-hidden="true">{thinkingPreview(it.text)}</span>}
        <Icon name="chevron-right" size={12} className="tool-caret" />
      </summary>
      <div className="think-body"><div className="think-text">{it.text}</div></div>
    </details>
  );
}
