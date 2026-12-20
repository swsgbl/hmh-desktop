/**
 * 官方测试驱动的两个可选隔离开关(scripts/lib/driver-args.mjs)—— 纯解析,不起进程。
 * 要点:不传时驱动拿到的东西与没有这两个开关时逐项相同;传了却用不了要报错,不能悄悄忽略。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { electronArgsFor, parseDriverArgs, runtimeEnvFor } from '../lib/driver-args.mjs';

test('不传开关:解析结果全空,Electron 参数与环境变量都不多出任何东西(默认行为不变)', () => {
  for (const argv of [[], ['--dev', '--fake'], ['--packaged', '--fake'], ['--dev', '--real'], ['--wizard'], ['--dev', '--real', '--wizard'], ['--real-task']]) {
    const p = parseDriverArgs(argv, { layout: 'dev', mode: 'real' });
    assert.deepEqual(p, { userDataDir: '', runtime: '', errors: [] }, JSON.stringify(argv));
    assert.deepEqual(electronArgsFor(p), []);
    assert.deepEqual(runtimeEnvFor({ layout: 'dev', mode: 'real', runtime: p.runtime }), {});
  }
});

test('--user-data-dir:空格与等号两种写法都认;原样变成 Electron 的 --user-data-dir=<目录>', () => {
  assert.equal(parseDriverArgs(['--dev', '--fake', '--user-data-dir', 'G:\\x\\ud']).userDataDir, 'G:\\x\\ud');
  assert.equal(parseDriverArgs(['--user-data-dir=.hm-tmp/ud', '--fake']).userDataDir, '.hm-tmp/ud');
  const p = parseDriverArgs(['--dev', '--fake', '--user-data-dir', 'G:\\x\\ud']);
  assert.deepEqual(electronArgsFor(p), ['--user-data-dir=G:\\x\\ud']);
  assert.deepEqual(runtimeEnvFor({ layout: 'dev', mode: 'fake', runtime: p.runtime }), {}, 'no runtime env from a user-data-dir');
});

test('--user-data-dir:与布局、模式无关都能用(打包版、fake 模式都只隔离开关)', () => {
  for (const ctx of [{ layout: 'dev', mode: 'fake' }, { layout: 'dev', mode: 'real' }, { layout: 'packaged', mode: 'fake' }, { layout: 'packaged', mode: 'real' }]) {
    assert.deepEqual(parseDriverArgs(['--user-data-dir', 'D:\\ud'], ctx), { userDataDir: 'D:\\ud', runtime: '', errors: [] });
  }
  assert.deepEqual(parseDriverArgs(['--user-data-dir', 'D:\\ud']), { userDataDir: 'D:\\ud', runtime: '', errors: [] }, 'no context given: plain parse');
});

test('--user-data-dir:缺值、值为另一个开关、等号后为空、给两次 —— 都报错(悄悄忽略会直接写进真实配置)', () => {
  assert.deepEqual(parseDriverArgs(['--user-data-dir']).errors, ['--user-data-dir needs a value']);
  assert.deepEqual(parseDriverArgs(['--user-data-dir', '--dev']).errors, ['--user-data-dir needs a value']);
  assert.deepEqual(parseDriverArgs(['--user-data-dir', '']).errors, ['--user-data-dir needs a value']);
  assert.deepEqual(parseDriverArgs(['--user-data-dir=']).errors, ['--user-data-dir needs a value']);
  assert.deepEqual(parseDriverArgs(['--user-data-dir', 'a', '--user-data-dir=b']).errors, ['--user-data-dir given twice']);
  const both = parseDriverArgs(['--user-data-dir', '--dev', '--fake']);
  assert.equal(both.userDataDir, '', 'the flag that was taken as a missing value is not swallowed as the dir');
});

test('--runtime:dev 布局 + real 模式才生效,变成环境变量 HMH_DESKTOP_DEV_RUNTIME;不进 Electron 参数', () => {
  const p = parseDriverArgs(['--dev', '--real', '--runtime', 'http://127.0.0.1:7799'], { layout: 'dev', mode: 'real' });
  assert.deepEqual(p, { userDataDir: '', runtime: 'http://127.0.0.1:7799', errors: [] });
  assert.deepEqual(electronArgsFor(p), []);
  assert.deepEqual(runtimeEnvFor({ layout: 'dev', mode: 'real', runtime: p.runtime }), { HMH_DESKTOP_DEV_RUNTIME: 'http://127.0.0.1:7799' });
  assert.equal(parseDriverArgs(['--dev', '--real', '--runtime=http://127.0.0.1:7799'], { layout: 'dev', mode: 'real' }).runtime, 'http://127.0.0.1:7799');
});

test('--runtime:打包布局、fake 模式、向导检测/安装 —— 都报错,并且不给出环境变量', () => {
  for (const [argv, ctx, msg] of [
    [['--packaged', '--real', '--runtime', 'http://127.0.0.1:7799'], { layout: 'packaged', mode: 'real' }, '--runtime only applies to the dev layout (drop --packaged / --exe)'],
    [['--dev', '--fake', '--runtime', 'http://127.0.0.1:7799'], { layout: 'dev', mode: 'fake' }, '--runtime only applies with --real'],
    [['--dev', '--real', '--wizard-detect', '--runtime', 'http://127.0.0.1:7799'], { layout: 'dev', mode: 'real' }, '--runtime cannot be combined with --wizard-detect / --wizard-install'],
    [['--wizard-install', '--runtime', 'http://127.0.0.1:7799'], { layout: 'dev', mode: 'real' }, '--runtime cannot be combined with --wizard-detect / --wizard-install'],
  ]) {
    const p = parseDriverArgs(argv, ctx);
    assert.ok(p.errors.includes(msg), `${JSON.stringify(argv)}: ${JSON.stringify(p.errors)}`);
    assert.deepEqual(runtimeEnvFor({ layout: ctx.layout, mode: ctx.mode, runtime: '' }), {});
  }
  assert.deepEqual(parseDriverArgs(['--packaged', '--real', '--runtime', 'http://127.0.0.1:7799'], { layout: 'packaged', mode: 'real' }).runtimeEnv, undefined);
  assert.deepEqual(runtimeEnvFor({ layout: 'dev', mode: 'real', runtime: '' }), {}, 'an empty runtime never produces the env var');
  assert.deepEqual(parseDriverArgs(['--dev', '--real', '--runtime']).errors, ['--runtime needs a value']);
});

test('runtimeEnvFor:带了 runtime,但布局或模式不合格 —— 一个键都不给(打包形态 / fake 模式不认这个地址)', () => {
  for (const ctx of [{ layout: 'packaged', mode: 'real' }, { layout: 'dev', mode: 'fake' }, { layout: 'packaged', mode: 'fake' }]) {
    assert.deepEqual(runtimeEnvFor({ ...ctx, runtime: 'http://127.0.0.1:7799' }), {}, JSON.stringify(ctx));
  }
});

test('--runtime:没给上下文(或只给了一半)却带了地址 —— 报错,不悄悄当成普通解析(调用方漏传时地址会被静默丢掉)', () => {
  const msg = '--runtime needs the driver to pass its layout and mode';
  assert.deepEqual(parseDriverArgs(['--dev', '--real', '--runtime', 'http://127.0.0.1:7799']).errors, [msg]);
  for (const ctx of [{ layout: 'dev' }, { mode: 'real' }]) {
    assert.deepEqual(parseDriverArgs(['--dev', '--real', '--runtime', 'http://127.0.0.1:7799'], ctx).errors, [msg], JSON.stringify(ctx));
  }
});

test('两个开关一起用,且不吞掉别的开关的值', () => {
  const argv = ['--dev', '--real', '--user-data-dir', 'G:\\wdrv1\\ud', '--runtime', 'http://127.0.0.1:7799', '--wizard-install'];
  const p = parseDriverArgs(argv, { layout: 'dev', mode: 'real' });
  assert.equal(p.userDataDir, 'G:\\wdrv1\\ud');
  assert.equal(p.runtime, 'http://127.0.0.1:7799');
  assert.deepEqual(p.errors, ['--runtime cannot be combined with --wizard-detect / --wizard-install']);
  const q = parseDriverArgs(['--user-data-dir', 'D:\\ud', '--exe', 'C:\\app\\HMH Desktop.exe'], { layout: 'packaged', mode: 'fake' });
  assert.deepEqual(q, { userDataDir: 'D:\\ud', runtime: '', errors: [] });
});
