/**
 * runtime 入口解析 —— startHost() 的纯逻辑核心(依赖经参数注入;单测见
 * scripts/__tests__/runtime-resolve.test.mjs)。
 *
 * 发现顺序:显式覆盖(runtime.json 的 entry:手动 / 向导选择)> 内置开关
 * (HMH_DESKTOP_BUNDLED=1)> 外部发现(dev 相邻仓库 / where hmh / npm 全局 /
 * 向导安装目录 / 源码位置)> 内置兜底。外部优先=老用户继续用自己装的版本;
 * 内置=新机器装完直连真实内核。
 * 只有显式演示(runtime.json demo=true / HMH_DESKTOP_FAKE=1)才进 fake。
 */

export interface RuntimeConfig { entry: string; demo: boolean }

export interface RuntimeResolveInput {
  /** HMH_DESKTOP_FAKE=1 或 runtime.json demo=true(显式演示)。 */
  forceFake: boolean;
  /** HMH_DESKTOP_BUNDLED=1。 */
  forceBundled: boolean;
  /** runtime.json 里保存的入口(''=未设置)。 */
  savedEntry: string;
  packaged: boolean;
  /** dev 相邻源码仓的入口(打包版不用)。 */
  adjacent: string;
  /** 内置 runtime 路径(打包=resources/runtime/runtime.cjs;dev=仓库构建产物)。 */
  bundled: string;
  exists: (p: string) => boolean;
  /** 外部发现结果(''=未找到)。 */
  detectExternal: () => string;
  log: (msg: string) => void;
}

export interface RuntimeFallback {
  /** 已不存在的保存入口。 */
  stale: string;
  /** 改用后的入口(''=没有可用运行时,只能演示)。 */
  entry: string;
  kind: 'external' | 'bundled' | 'none';
}

export interface RuntimePlan {
  /** 解析出的入口(''=无)。 */
  entry: string;
  /** 走内置 runtime(electron-as-node 直跑自包含 cjs)。 */
  bundled: boolean;
  mode: 'fake' | 'real';
  /** 保存的入口已失效、本次改道(进程内保留,供界面说明);null=未发生。 */
  fallback: RuntimeFallback | null;
  /** 入口失效后要落盘的修正配置(新入口,或清空回到自动发现);null=无需写。 */
  persist: RuntimeConfig | null;
}

export function resolveRuntime(i: RuntimeResolveInput): RuntimePlan {
  if (i.forceFake) return { entry: '', bundled: false, mode: 'fake', fallback: null, persist: null };
  // 保存的入口已不存在(CLI 升级换了目录布局 / 被卸载):不能再当有效覆盖用,
  // 否则下面的存在性检查会静默落进演示模式。丢弃后按原顺序重新解析。
  const stale = i.savedEntry !== '' && i.savedEntry !== i.bundled && !i.exists(i.savedEntry);
  const saved = stale ? '' : i.savedEntry;
  let entry = '';
  let bundled = false;
  if (saved !== '') {
    entry = saved;
    bundled = saved === i.bundled; // 向导选"内置精简内核"的持久形态
  } else if (i.forceBundled) {
    if (i.exists(i.bundled)) { entry = i.bundled; bundled = true; }
    else i.log('HMH_DESKTOP_BUNDLED=1 但内置 runtime 缺失(先跑 scripts/bundle-runtime.mjs)');
  } else {
    entry = i.packaged ? i.detectExternal() : (i.exists(i.adjacent) ? i.adjacent : i.detectExternal());
    if (entry === '' && i.exists(i.bundled)) { entry = i.bundled; bundled = true; }
  }
  const real = entry !== '' && (bundled || i.exists(entry));
  const plan: RuntimePlan = { entry, bundled, mode: real ? 'real' : 'fake', fallback: null, persist: null };
  if (!stale) return plan;
  const used = real ? entry : '';
  plan.fallback = { stale: i.savedEntry, entry: used, kind: real ? (bundled ? 'bundled' : 'external') : 'none' };
  // 修正结果落盘:下次启动直接用,不必每次启动重新探测
  plan.persist = { entry: used, demo: false };
  i.log(`saved runtime entry no longer exists: ${i.savedEntry}; switching to ${used !== '' ? used : 'demo mode (no runtime found)'}`);
  return plan;
}

export type RuntimeAttach =
  /** 不附着(打包形态一律如此,即使环境变量在)。 */
  | { kind: 'off' }
  | { kind: 'attach'; port: number; baseUrl: string }
  /** 带了值但不合法:调用方必须拒绝启动任何内核,不能回落到正常解析(那样对着的就是用户的真实 ~/.hmharness)。 */
  | { kind: 'invalid'; reason: string };

/**
 * dev 专用的「附着到一个已经在运行的内核」(HMH_DESKTOP_DEV_RUNTIME)。只认 http://127.0.0.1:<端口> ——
 * 与「host 只探测 127.0.0.1」的安全不变量一致。单测见 scripts/__tests__/runtime-attach.test.mjs。
 */
export function resolveAttachedRuntime(packaged: boolean, value: string | undefined): RuntimeAttach {
  const raw = (value ?? '').trim();
  if (packaged || raw === '') return { kind: 'off' };
  const invalid = (reason: string): RuntimeAttach => ({ kind: 'invalid', reason });
  let u: URL;
  try { u = new URL(raw); } catch { return invalid('not a URL'); }
  if (u.protocol !== 'http:') return invalid('must be http:');
  if (u.username !== '' || u.password !== '') return invalid('must not carry credentials');
  if (u.hostname !== '127.0.0.1') return invalid('must point at 127.0.0.1');
  if ((u.pathname !== '/' && u.pathname !== '') || u.search !== '' || u.hash !== '') return invalid('must be a bare origin such as http://127.0.0.1:7799');
  const port = Number(u.port);
  if (u.port === '' || !Number.isInteger(port) || port < 1 || port > 65_535) return invalid('must include an explicit port');
  return { kind: 'attach', port, baseUrl: `http://127.0.0.1:${port}` };
}
