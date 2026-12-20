/**
 * 工具活动折叠行(蓝本 §5.11):图标(按工具类别)+ mono 12 工具名 + 状态符号(转圈 / 绿勾 / 红叉)
 * + 耗时;展开 = 分组单元格内的参数与输出(mono,最高 220 内滚动)。容器 fill-tertiary 底、
 * 圆角 10、无边框。连续完成的工具合并为"N 个步骤"可折叠组;运行中与出错的工具永远单独成行。
 */
import type { ReactElement } from 'react';
import type { Strings } from '../../i18n.ts';
import { Icon, type IconName } from '../../icons.tsx';
import type { ToolItem } from './types.ts';

export function toolCategory(name: string): IconName {
  const t = name.toLowerCase();
  if (/(delete|remove|trash|rmdir|unlink)/.test(t)) return 'trash';
  if (/(write|edit|patch|create|mkdir|rename|move|apply)/.test(t)) return 'pencil';
  if (/(exec|shell|bash|cmd|powershell|spawn|terminal|run)/.test(t)) return 'terminal';
  if (/(fetch|http|web|net|curl|request|browser)/.test(t)) return 'globe';
  if (/(read|list|search|glob|grep|find|view|cat|ls)/.test(t)) return 'file';
  return 'wrench';
}

/** 耗时:毫秒 → "340ms" / "1.2s" / "2m 05s";没有时间戳(历史回放)返回 null。 */
export function fmtDuration(startedAt: string | undefined, completedAt: string | undefined): string | null {
  if (startedAt === undefined || completedAt === undefined) return null;
  const ms = Date.parse(completedAt) - Date.parse(startedAt);
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1_000) return `${Math.max(1, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${String(Math.round((ms % 60_000) / 1_000)).padStart(2, '0')}s`;
}

type Block = { kind: 'tool'; tool: ToolItem } | { kind: 'group'; id: string; tools: ToolItem[] };

/** 连续 ≥2 个"已完成且未出错"的工具折叠成一组;运行中 / 出错的工具单独成行并打断连续段。 */
export function groupTools(items: ReadonlyArray<ToolItem>): Block[] {
  const out: Block[] = [];
  let run: ToolItem[] = [];
  const flush = (): void => {
    if (run.length >= 2) out.push({ kind: 'group', id: `g-${run[0]!.id}`, tools: run });
    else for (const t of run) out.push({ kind: 'tool', tool: t });
    run = [];
  };
  for (const t of items) {
    if (t.outputPreview !== undefined && t.isError !== true) { run.push(t); continue; }
    flush();
    out.push({ kind: 'tool', tool: t });
  }
  flush();
  return out;
}

const stateOf = (t: ToolItem): 'running' | 'error' | 'done' => (t.outputPreview === undefined ? 'running' : t.isError === true ? 'error' : 'done');

function Status({ tool, S }: { tool: ToolItem; S: Strings['stream'] }): ReactElement {
  const state = stateOf(tool);
  const text = state === 'running' ? S.toolRunning : state === 'error' ? S.toolFailed : (fmtDuration(tool.startedAt, tool.completedAt) ?? S.toolDone);
  return (
    <span className="tool-status" data-state={state}>
      {state === 'running' ? <span className="spinner" aria-hidden="true" /> : <Icon name={state === 'error' ? 'x' : 'check'} size={12} className="tool-mark" />}
      <span className="tool-status-text">{text}</span>
    </span>
  );
}

function ToolRow({ tool, S }: { tool: ToolItem; S: Strings['stream'] }): ReactElement {
  return (
    <details className="tool-card" data-tool={tool.name} data-state={stateOf(tool)}>
      <summary className="tool-row">
        <span className="tool-icon"><Icon name={toolCategory(tool.name)} /></span>
        <span className="tool-name">{tool.name}</span>
        <Status tool={tool} S={S} />
        <Icon name="chevron-right" size={12} className="tool-caret" />
      </summary>
      <div className="tool-detail">
        <section className="tool-cell">
          <div className="tool-cell-k">{S.toolArgs}</div>
          <pre className="tool-io">{tool.argsPreview}</pre>
        </section>
        {tool.outputPreview !== undefined && (
          <section className="tool-cell">
            <div className="tool-cell-k">{S.toolOutput}</div>
            <pre className="tool-io out">{tool.outputPreview}</pre>
          </section>
        )}
      </div>
    </details>
  );
}

function ToolGroup({ tools, S }: { tools: ReadonlyArray<ToolItem>; S: Strings['stream'] }): ReactElement {
  const names = [...new Set(tools.map((t) => t.name))];
  return (
    <details className="tool-group" data-testid="tool-group" data-count={tools.length}>
      <summary className="tool-row group">
        <span className="tool-icon"><Icon name="steps" /></span>
        <span className="tool-name">{S.toolGroup(tools.length)}</span>
        <span className="tool-group-meta">{names.join(' · ')}</span>
        <Icon name="chevron-right" size={12} className="tool-caret" />
      </summary>
      <div className="tool-group-body">{tools.map((t) => <ToolRow key={t.id} tool={t} S={S} />)}</div>
    </details>
  );
}

/** 把一串工具条目渲染成行与组(调用方保证传入的都是 tool)。 */
export function ToolRows({ tools, S }: { tools: ReadonlyArray<ToolItem>; S: Strings['stream'] }): ReactElement[] {
  return groupTools(tools).map((b) => (b.kind === 'group'
    ? <ToolGroup key={b.id} tools={b.tools} S={S} />
    : <ToolRow key={b.tool.id} tool={b.tool} S={S} />));
}
