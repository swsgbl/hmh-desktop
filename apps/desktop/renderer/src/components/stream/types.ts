/** 会话流的条目类型(App 的 applyEnvelope 产出;stream/ 下各渲染模块共用)。 */
export type ToolItem = {
  kind: 'tool'; id: string; name: string; argsPreview: string; outputPreview?: string; isError?: boolean;
  /** 信封的 occurredAt(ISO);缺一则不显示耗时(历史回放没有时间)。 */
  startedAt?: string; completedAt?: string;
};

/** 一条运行失败的原文(内核给的错误码与错误串;错误卡上只出现在「查看详情」里)。 */
export type FailureEntry = { code: string; message: string };

/** 模型的思考:与正文分开存、分开渲染;endedAt 缺失 = 还在进行。 */
export type ThinkingItem = { kind: 'thinking'; id: string; text: string; startedAt: number; endedAt?: number };

/** 用户消息;sent = 本窗口发出时的原文(内核回显的 task 以它结尾,据此去重)。 */
export type UserItem = { kind: 'user'; id: string; text: string; sent?: string };

/** 失败卡:同一运行里接连到来的多条失败合成一张;stopped = 用户点了停止之后才失败的(标题「已停止」)。 */
export type ErrorItem = { kind: 'error'; id: string; sessionId: string; runId: string; failures: ReadonlyArray<FailureEntry>; stopped?: boolean };

export type Item =
  | UserItem
  | { kind: 'assistant'; id: string; text: string }
  | ToolItem
  /** decided 缺失 = 还在等人决定;true / false = 已批准 / 已拒绝(在别处决定的,或本窗口点过之后内核的结果帧)。 */
  | { kind: 'approval'; id: string; approvalId: string; tool: string; argsPreview: string; risk: string; decided?: boolean }
  | { kind: 'artifact'; id: string; relPath: string; title: string }
  | { kind: 'turnsum'; id: string; turns: number; tools: number; tokens: number | null }
  | ThinkingItem
  | ErrorItem;
