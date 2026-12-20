/**
 * v7 O3-5 检查器纯逻辑(与 ArkTS 零依赖, 同构 model/DockBiz.ets)。
 * 基准: Windows Inspector.tsx L198-309(DiffPane / EvidencePane / RemotePane)· L100-101(num / sub)· App.tsx L850-937(loadCog / loadDiff / remoteWebStatus)。
 *       routes/sessions.ts L82(GET /api/diff?sessionId=)· routes/remote.ts L70(GET /api/remote-info)· L113(POST /api/tunnel/toggle, desktop only)。
 */
export interface DiffEntry { state: string; path: string }
export interface DiffResp { git: boolean; cwd: string; changed: DiffEntry[]; stat: string }
export interface RemoteInfo { lanIp: string; port: number; exposure: string; token: string }

/** Windows App.tsx L925-929: GET /api/diff?sessionId=<sid>(无 sid → 内核 wsRoot()) */
export function diffQuery(sessionId: string): string {
  return sessionId === '' ? '/api/diff' : '/api/diff?sessionId=' + encodeURIComponent(sessionId);
}

/** /api/diff 响应守卫: 错型回退"非 git 空响应", 绝不抛异常 */
export function parseDiff(v: unknown): DiffResp | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const changedRaw = o['changed'];
  const changed: DiffEntry[] = [];
  if (Array.isArray(changedRaw)) {
    for (const c of changedRaw as Array<Record<string, unknown>>) {
      if (typeof c !== 'object' || c === null) continue;
      changed.push({ state: typeof c['state'] === 'string' ? c['state'] as string : '', path: typeof c['path'] === 'string' ? c['path'] as string : '' });
    }
  }
  return {
    git: o['git'] === true,
    cwd: typeof o['cwd'] === 'string' ? o['cwd'] as string : '',
    changed,
    stat: typeof o['stat'] === 'string' ? o['stat'] as string : '',
  };
}

/** /api/remote-info 响应守卫 */
export function parseRemoteInfo(v: unknown): RemoteInfo | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const port = o['port'];
  if (typeof o['lanIp'] !== 'string' || typeof port !== 'number' || !Number.isFinite(port)) return null;
  return { lanIp: o['lanIp'] as string, port, exposure: typeof o['exposure'] === 'string' ? o['exposure'] as string : '', token: typeof o['token'] === 'string' ? o['token'] as string : '' };
}

/** Inspector.tsx L210-212: 含 D → del; 含 A 或 ? → add; 否则 mod */
export function diffKind(state: string): 'add' | 'mod' | 'del' {
  if (state.includes('D')) return 'del';
  if (state.includes('A') || state.includes('?')) return 'add';
  return 'mod';
}

/** 状态字母: 空 → 'M'(Windows `c.state || 'M'`) */
export function diffLetter(state: string): string {
  return state === '' ? 'M' : state;
}

/** Inspector.tsx L92: `非 git 工作区(cwd)` / `cwd(git 变更 n 项,只读)` */
export function notGitText(tpl: string, cwd: string): string { return tpl.replace('{c}', cwd); }
export function gitChangesText(tpl: string, cwd: string, n: number): string { return tpl.replace('{c}', cwd).replace('{n}', n.toString()); }

/** Inspector.tsx L100 num(): 只有 typeof number && isFinite 才显示, 否则「无数据」(不假填 0) */
export function evidenceNum(v: unknown, noData: string): string {
  return typeof v === 'number' && Number.isFinite(v) ? String(v) : noData;
}

/** Inspector.tsx L101 sub(): 取嵌套对象字段, 非对象 → undefined */
export function pickCog(o: Record<string, unknown> | null, path: string[]): unknown {
  let cur: unknown = o;
  for (const p of path) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/** Inspector.tsx L277: w.up ? `http://${w.lanIp || '127.0.0.1'}:${w.port}` : '' */
export function remoteUrl(lanIp: string, port: number, up: boolean): string {
  if (!up) return '';
  return `http://${lanIp === '' ? '127.0.0.1' : lanIp}:${String(port)}`;
}

/** Inspector.tsx L354 remoteRunning: `运行中(vX)` / `运行中` */
export function remoteRunningText(runningTpl: string, runningVTpl: string, version: string): string {
  return version !== '' ? runningVTpl.replace('{v}', version) : runningTpl;
}

/** LogsPane L265: 会话 id 前 10 位 */
export function logsSid(sessionId: string): string {
  return sessionId === '' ? '' : sessionId.slice(0, 10);
}
