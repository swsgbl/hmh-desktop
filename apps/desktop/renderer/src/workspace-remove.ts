/**
 * 工作区行行尾的「移除」叉(POL3):只从列表移除,磁盘上的文件与归在这个工作区下的会话都不动(想再用再添加一次,
 * 所以不设确认框)。两条纯规则与深开鸿的 wsRemoveErrorKey / wsMenuEntries 相同;点叉之后的流程把依赖收在参数里,不起界面就能测。
 */
import type { WorkspaceDto } from './bridge.ts';
import type { Strings } from './i18n.ts';
import { errorText } from './host-error.ts';
import type { MenuRemove } from './ui/Menu.tsx';

export type WsRemoveReject = 'active' | 'last';

/** 内核拒删工作区时回的原文 → 词条键:不分大小写,短语出现在句子中间也认(到界面时原文外面还包着 HTTP 状态行与 JSON)。别的错误 → null。 */
export function wsRemoveReject(message: string): WsRemoveReject | null {
  const m = message.toLowerCase();
  if (m.includes('active workspace')) return 'active';
  if (m.includes('at least one workspace')) return 'last';
  return null;
}

/** 每一行的叉。当前工作区那行禁用(内核拒删,不给一个只会报错的按钮):无障碍名 = 说明 + 名字(一列行单听「移除」分不出是谁的),提示 = 说明;
 *  别的行是「移除工作区 <名字>」。 */
export function wsRemoveControl(dock: Strings['dock'], name: string, current: boolean, onRemove: () => void): MenuRemove {
  if (current) return { label: `${dock.wsRemoveOff} ${name}`, tip: dock.wsRemoveOff, disabled: true, onRemove };
  return { label: dock.wsRemoveAria(name), onRemove };
}

type WsList = { current: string; items: WorkspaceDto[] };
type WsRemoveReply = { ok: boolean; current?: string; items?: WorkspaceDto[] } | { error: string; code: string };

/** 点叉之后的流程要用到的几样:界面把 App 里的桥、列表状态、提示接进来;单测给假的。 */
export interface WsRemoveDeps {
  remove(id: string): Promise<unknown>;
  /** 现有列表里它叫什么(提示里要用);找不到就是 id。 */
  nameOf(id: string): string;
  /** 用新的列表换掉旧的。 */
  show(list: WsList): void;
  /** 回执里没带列表的主机:再拉一次。 */
  reload(): Promise<void>;
  toast(text: string, kind: 'success' | 'error'): void;
  dock: Strings['dock'];
}

/**
 * 点了行尾的叉:POST /api/workspaces/delete → 成了用回执里的列表换掉旧的(没带列表的主机再拉一次)并提示;
 * 内核拒删(当前工作区 / 最后一个)翻成中文,别的错误照原文。失败不动列表。
 */
export async function removeWorkspaceWith(deps: WsRemoveDeps, id: string): Promise<void> {
  const name = deps.nameOf(id);
  const r = (await deps.remove(id)) as WsRemoveReply;
  if ('ok' in r && r.ok === true) {
    if (r.items !== undefined && r.current !== undefined) deps.show({ current: r.current, items: r.items });
    else await deps.reload();
    deps.toast(deps.dock.wsRemoved(name), 'success');
    return;
  }
  const text = errorText('error' in r ? r.error : r);
  const rejected = wsRemoveReject(text);
  deps.toast(rejected === 'active' ? deps.dock.wsRemoveActive : rejected === 'last' ? deps.dock.wsRemoveLast : deps.dock.wsRemoveFailed(text), 'error');
}
