/**
 * 审批卡(蓝本 §5.11,alert 式):橙色 TriangleAlert + headline「需要批准:工具名」+ 正文说明;
 * 目标 / 权限两行为分组键值;参数预览 mono;按钮右对齐:bordered「拒绝」+ prominent「批准」。
 * 发丝描边 + shadow-md,不再用橙色粗边框。权威在 runtime:UI 只转述与转发。
 */
import type { ReactElement } from 'react';
import type { Strings } from '../../i18n.ts';
import { Icon } from '../../icons.tsx';
import type { Item } from './types.ts';

type ApprovalItem = Extract<Item, { kind: 'approval' }>;

/** 从 argsPreview 提取目标(常见参数键);解析不出时截首行摘要。 */
function approvalTargetOf(argsPreview: string): string {
  try {
    const a = JSON.parse(argsPreview) as Record<string, unknown>;
    for (const k of ['path', 'file', 'target', 'dest', 'cwd', 'command', 'cmd', 'url']) {
      const v = a[k];
      if (typeof v === 'string' && v !== '') return v;
    }
  } catch { /* 非 JSON 参数 */ }
  return (argsPreview.split('\n')[0] ?? '').slice(0, 120);
}

/** 权限范围(按工具名推断的展示文案;不替代 runtime 审批门)。 */
type ApprovalScope = 'write' | 'delete' | 'exec' | 'read' | 'net' | 'tool';
function approvalScopeOf(tool: string): ApprovalScope {
  const t = tool.toLowerCase();
  if (/(delete|remove|trash|drop)/.test(t)) return 'delete';
  if (/(write|create|mkdir|rename|move|patch|edit)/.test(t)) return 'write';
  if (/(exec|shell|bash|cmd|powershell|spawn|run)/.test(t)) return 'exec';
  if (/(fetch|http|web|net|curl|request)/.test(t)) return 'net';
  if (/(read|list|glob|search|stat|grep|find)/.test(t)) return 'read';
  return 'tool';
}
function scopeText(L: Strings, scope: ApprovalScope): string {
  const S = L.stream;
  switch (scope) {
    case 'write': return S.scopeWrite;
    case 'delete': return S.scopeDelete;
    case 'exec': return S.scopeExec;
    case 'net': return S.scopeNet;
    case 'read': return S.scopeRead;
    default: return S.scopeTool;
  }
}

/** decided:null = 待决定;true / false = 已批准 / 已拒绝(按钮换成结果行,不再可点)。 */
export function ApprovalCard({ L, it, busy, decided, approve }: {
  L: Strings; it: ApprovalItem; busy: boolean; decided: boolean | null; approve: (granted: boolean) => void;
}): ReactElement {
  const S = L.stream;
  const tone = decided === null ? 'var(--hmh-orange-text)' : decided ? 'var(--hmh-green-text)' : 'var(--hmh-gray-text)';
  return (
    <article className="turn approval-card" aria-label={S.approvalAria}>
      <div className="approval-head">
        <span className="approval-icon" style={{ color: tone }}><Icon name="triangle-alert" size={20} /></span>
        <span className="approval-title">{S.needApproval}:{it.tool}</span>
      </div>
      {it.risk !== '' && <p className="approval-text">{it.risk}</p>}
      <div className="approval-fields">
        <div className="approval-field">
          <span className="approval-k">{S.approvalTargetLabel}</span>
          <code className="approval-v mono">{approvalTargetOf(it.argsPreview)}</code>
        </div>
        <div className="approval-field">
          <span className="approval-k">{S.approvalScopeLabel}</span>
          <span className="approval-v">{scopeText(L, approvalScopeOf(it.tool))}</span>
        </div>
      </div>
      {it.argsPreview !== '' && <pre className="approval-args">{it.argsPreview}</pre>}
      {decided === null ? (
        <div className="approval-actions">
          <button type="button" className="btn sm" disabled={busy} onClick={() => approve(false)}>{S.reject}</button>
          <button type="button" className="btn sm primary" disabled={busy} onClick={() => approve(true)}>{S.approve}</button>
        </div>
      ) : (
        <div className="approval-decided" role="status" data-decision={decided ? 'granted' : 'rejected'}>
          <Icon name={decided ? 'check' : 'x'} size={12} />
          <span>{decided ? S.approvalGranted : S.approvalRejected}</span>
        </div>
      )}
    </article>
  );
}
