/** Electron 测试驱动(ui-verify.mjs、security-test.mjs)共用的可选隔离开关 —— 纯函数,不碰进程。
 *
 *   --user-data-dir <目录>   Electron 的 userData 改用这个目录(默认是用户真实的 %APPDATA% 配置目录)
 *   --runtime <url>          只在 dev 布局 + real 模式下生效:主进程附着到这个地址上已经在运行的内核
 *                            (经环境变量 HMH_DESKTOP_DEV_RUNTIME 交给主进程;打包形态不认它)
 *
 * 不传时返回的全是空值,驱动行为与没有这两个开关时完全一样。传了却不能用的情况一律报错、不悄悄忽略 ——
 * 被悄悄忽略的 --user-data-dir 会让这一轮直接写进用户的真实配置。 */
export function parseDriverArgs(argv, { layout, mode } = {}) {
  const errors = [];
  const seen = new Map();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a !== '--user-data-dir' && a !== '--runtime') continue;
    if (a.includes('=')) continue; // --name=value 在下面单独取
    const value = argv[i + 1];
    if (value === undefined || value === '' || value.startsWith('--')) errors.push(`${a} needs a value`);
    else { seen.set(a, value); i++; }
  }
  for (const a of ['--user-data-dir', '--runtime']) {
    const eq = argv.find((x) => x.startsWith(`${a}=`));
    if (eq !== undefined) {
      if (seen.has(a)) errors.push(`${a} given twice`);
      const value = eq.slice(a.length + 1);
      if (value === '') errors.push(`${a} needs a value`);
      else seen.set(a, value);
    }
  }
  const userDataDir = seen.get('--user-data-dir') ?? '';
  const runtime = seen.get('--runtime') ?? '';

  if (runtime !== '' && (layout === undefined || mode === undefined)) errors.push('--runtime needs the driver to pass its layout and mode');
  if (layout !== undefined && mode !== undefined && runtime !== '') {
    if (layout !== 'dev') errors.push('--runtime only applies to the dev layout (drop --packaged / --exe)');
    if (mode !== 'real') errors.push('--runtime only applies with --real');
    else if (argv.includes('--wizard-detect') || argv.includes('--wizard-install')) errors.push('--runtime cannot be combined with --wizard-detect / --wizard-install');
  }
  return { userDataDir, runtime, errors };
}

/** 给驱动用的 Electron 参数:--user-data-dir 原样透传(Chromium 自己认这个开关)。 */
export function electronArgsFor({ userDataDir }) {
  return userDataDir === '' ? [] : [`--user-data-dir=${userDataDir}`];
}

/** 给驱动用的环境变量:只有 dev 布局 + real 模式 + 带了 --runtime 时才多出这一个键。 */
export function runtimeEnvFor({ layout, mode, runtime }) {
  return layout === 'dev' && mode === 'real' && runtime !== '' ? { HMH_DESKTOP_DEV_RUNTIME: runtime } : {};
}
