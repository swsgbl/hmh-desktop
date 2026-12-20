/**
 * dev 专用:附着到一个已经在运行的内核(WDRV1)。不 spawn、不 kill、也不发 /api/desktop/shutdown ——
 * 这个进程不是本应用起的,生命周期归起它的人。对 index.ts 来说与 DesktopRuntimeSupervisor 被用到的部分同形
 * (start / stop / state / endpoint)。只在非打包形态且带了 HMH_DESKTOP_DEV_RUNTIME 时启用。
 */
import { desktopError } from '@hmh-desktop/contracts';
import type { HostEndpoint, HostState } from '@hmh-desktop/host-adapter';

export interface AttachedHostOptions {
  onStateChange?(state: HostState, info: { restartCount: number; lastError?: string }): void;
  onReady?(endpoint: HostEndpoint): void;
  probeTimeoutMs?: number;
}

type SetState = (state: HostState, lastError?: string) => void;

export class AttachedRuntimeSupervisor {
  private _state: HostState = 'stopped';
  private _endpoint: { port: number; version: string } | null = null;

  constructor(
    private readonly opts: AttachedHostOptions,
    private readonly spec: { baseUrl: string; port: number; token: string },
  ) {}

  get state(): HostState {
    return this._state;
  }

  get endpoint(): { port: number; version: string } | null {
    return this._endpoint;
  }

  /** 带会话 token 探测 GET /api/state;通过才算就绪。内核不在、拒认 token 都直接失败,不重试。 */
  async start(): Promise<HostEndpoint> {
    const setState: SetState = (s, err) => {
      this._state = s;
      this.opts.onStateChange?.(s, err === undefined ? { restartCount: 0 } : { restartCount: 0, lastError: err });
    };
    setState('starting');
    const endpoint = await this.probe(setState);
    this._endpoint = { port: endpoint.port, version: endpoint.version };
    setState('ready');
    this.opts.onReady?.(endpoint);
    return endpoint;
  }

  private async probe(setState: SetState): Promise<HostEndpoint> {
    let res: Response;
    try {
      res = await fetch(`${this.spec.baseUrl}/api/state`, {
        headers: { 'x-hmh-key': this.spec.token },
        signal: AbortSignal.timeout(this.opts.probeTimeoutMs ?? 3_000),
      });
    } catch (err) {
      const lastError = `health probe failed: ${String(err).slice(0, 160)}`;
      setState('failed', lastError);
      throw desktopError('HOST_NOT_READY', lastError, { retryable: true });
    }
    if (res.status === 401 || res.status === 403) {
      const lastError = `host rejected the session token (HTTP ${res.status})`;
      setState('failed', lastError);
      throw desktopError('AUTH_FAILED', lastError, { retryable: false, recoveryAction: 'RECONNECT' });
    }
    if (!res.ok) {
      const lastError = `health probe HTTP ${res.status}`;
      setState('failed', lastError);
      throw desktopError('HOST_NOT_READY', lastError, { retryable: true });
    }
    let version = '';
    try {
      const body = (await res.json()) as { daemonVersion?: unknown };
      if (typeof body.daemonVersion === 'string') version = body.daemonVersion;
    } catch { /* 版本只是标注,读不到不影响就绪 */ }
    return { port: this.spec.port, version, token: this.spec.token };
  }

  /** 只是断开:不通知内核退出。 */
  async stop(): Promise<void> {
    this._endpoint = null;
    this._state = 'stopped';
    this.opts.onStateChange?.('stopped', { restartCount: 0 });
  }
}
