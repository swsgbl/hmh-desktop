/**
 * 首启安装向导(蓝本 §5.13,Setup Assistant 气质):欢迎 → 检测(自动,复用 main 发现链)→ 选择 → 安装 →
 * Provider 配置(已有密钥自动跳过)→ 完成。未检测到 CLI 时不落选择页,直接自动开始安装。
 * 交互:选项整行为按钮,单击即选中并前进(300ms 防连点);键盘 Enter/Space 同路径。上一步 / 取消全程可用
 * (安装页运行中不回退,避免重复安装歧义)。选择持久化在 main(wizard.json + runtime.json);
 * 设置面板「重新配置」可重入。全局配置语义(~/.hmharness 共享)在选择页与完成页明示。
 */
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { freePresets, providerInputOf, type ProviderSetupEvent, type ProviderSetupState } from '@hmh-desktop/contracts';
import { bridge, type DetectRuntimeDto, type InstallProgressDto } from './bridge.ts';
import type { Locale, Strings } from './i18n.ts';
import { Icon } from './icons.tsx';
import { providerSavedHint, saveProviderThenSelect } from './model-route.ts';
import { ProviderSetup } from './components/ProviderSetup.tsx';
import { WizardBack, WizardBar, WizardDots, WizardOpt } from './components/WizardSteps.tsx';

type WizardPage = 'welcome' | 'detect' | 'select' | 'install' | 'config' | 'done';
type Choice = 'external' | 'install' | 'bundled' | 'demo';
type DetectPick = 'use' | 'new' | 'bundled';
type SelectPick = 'install' | 'bundled' | 'demo';

const PAGE_ORDER: WizardPage[] = ['welcome', 'detect', 'select', 'install', 'config', 'done'];

export function SetupWizard({ L, locale, hostState, onClose, onProviderSaved, providerSetup, dispatchProviderSetup }: {
  L: Strings; locale: Locale; hostState: string; onClose: () => void; onProviderSaved?: (() => void) | undefined;
  /** 配置页的表单(与设置页共用同一个组件和同一份状态)。 */
  providerSetup: ProviderSetupState; dispatchProviderSetup: (e: ProviderSetupEvent) => void;
}): ReactElement {
  const [page, setPage] = useState<WizardPage>('welcome');
  const [detect, setDetect] = useState<DetectRuntimeDto | null>(null);
  const [detectChoice, setDetectChoice] = useState<'use' | 'new' | 'bundled'>('use');
  const [opt, setOpt] = useState<'install' | 'bundled' | 'demo'>('install');
  const [install, setInstall] = useState<{ p: InstallProgressDto | null; lines: string[]; entry: string }>({ p: null, lines: [], entry: '' });
  const [mirrorFirst, setMirrorFirst] = useState<'npmjs' | 'npmmirror'>('npmjs');
  const [providersReady, setProvidersReady] = useState<boolean | null>(null);
  const [formHint, setFormHint] = useState('');
  const [choice, setChoice] = useState<Choice>('bundled');
  const [autoInstalled, setAutoInstalled] = useState(false);
  const choiceEntry = useRef('');
  const pageRef = useRef<WizardPage>('welcome');
  pageRef.current = page;
  /** 单击前进防抖:300ms 内的重复触发只更新选中,不二次前进/安装。 */
  const lastAdvanceRef = useRef(0);
  const advanceGuard = (): boolean => {
    const now = Date.now();
    if (now - lastAdvanceRef.current < 300) return false;
    lastAdvanceRef.current = now;
    return true;
  };

  const go = (p: WizardPage): void => { setPage(p); };
  /** 上一步(安装页运行中/完成后不回退,避免重复安装歧义)。 */
  const back = (): void => {
    if (page === 'detect') go('welcome');
    else if (page === 'select') go(detect?.found === true ? 'detect' : 'welcome');
    else if (page === 'config') go(detect?.found === true && choice !== 'install' ? 'detect' : 'select');
  };
  const backDisabled = page === 'welcome' || page === 'install';

  /* ---- 检测页:进入即扫描;未检测到 → 智能化:直接自动开始安装
     (不再落选择页等人选;安装页内可一键改用内置内核/演示模式,底部可取消;
     检测到已有安装则保持默认共享,尊重用户环境) ---- */
  useEffect(() => {
    if (page !== 'detect' || bridge === undefined) return;
    let alive = true;
    void bridge.detectRuntime().then((r) => {
      if (!alive || !('found' in r)) return;
      setDetect(r);
      if (!r.found) {
        setTimeout(() => {
          if (!alive || pageRef.current !== 'detect') return;
          setAutoInstalled(true);
          setOpt('install');
          setChoice('install');
          go('install');
          startInstall(mirrorFirst);
        }, 700);
      }
    });
    return () => { alive = false; };
  }, [page]);

  /* ---- 安装进度(组件级订阅:安装跨页继续,后台跑完也生效) ---- */
  useEffect(() => {
    if (bridge === undefined) return;
    const off = bridge.onInstallProgress((p) => {
      setInstall((prev) => ({
        p,
        lines: [...prev.lines.slice(-7), p.text],
        entry: p.phase === 'done' && p.entry !== undefined ? p.entry : prev.entry,
      }));
      if (p.phase === 'done') {
        setChoice('install');
        choiceEntry.current = p.entry ?? '';
        setTimeout(() => { if (pageRef.current === 'install') go('config'); }, 600);
      }
    });
    return off;
  }, []);

  const startInstall = (m: 'npmjs' | 'npmmirror'): void => {
    setInstall({ p: null, lines: [], entry: '' });
    if (bridge !== undefined) void bridge.installCli({ mirrorFirst: m });
  };

  /* ---- 配置页:等 host ready → 查 providers(已有密钥自动跳过) ---- */
  useEffect(() => {
    if (page !== 'config' || bridge === undefined) return;
    if (hostState !== 'ready') { setProvidersReady(null); return; }
    let alive = true;
    void bridge.providers().then((r) => {
      if (!alive || !('providersDetail' in r)) return;
      if (r.providersDetail?.some((p) => p.hasKey) === true) {
        setProvidersReady(true);
        setTimeout(() => { if (alive && pageRef.current === 'config') go('done'); }, 500);
      } else {
        setProvidersReady(false);
      }
    });
    return () => { alive = false; };
  }, [page, hostState]);
  /* ---- 配置页第一次摆出表单、里面什么都没选:默认选中第一张免费卡片(KEY5),三步直接就在眼前 ---- */
  const freeDefaultGiven = useRef(false);
  useEffect(() => {
    if (page !== 'config' || providersReady !== false || freeDefaultGiven.current) return;
    freeDefaultGiven.current = true;
    if (providerSetup.pickedId === null) dispatchProviderSetup({ type: 'pick', id: freePresets()[0]?.id ?? 'zhipu', via: 'free' });
  }, [page, providersReady, providerSetup.pickedId, dispatchProviderSetup]);

  /* ---- 收尾 ---- */
  const demoNow = (): void => {
    setChoice('demo');
    if (bridge !== undefined) void bridge.wizardComplete('demo');
    onClose();
  };
  const finish = (): void => {
    if (bridge !== undefined) void bridge.wizardComplete(choice, choiceEntry.current);
    onClose();
  };
  /** 配置页保存的 Provider:之前没有可用模型时已顺手选用(完成页写明);跳过配置时为 null。 */
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const saveProvider = async (): Promise<void> => {
    if (bridge === undefined) return;
    const input = providerInputOf(providerSetup);
    if (input === null) { setFormHint(L.settings.required); return; }
    const { name, baseUrl, model, apiKey } = input;
    const r = await saveProviderThenSelect(bridge, apiKey === '' ? { name, baseUrl, model } : { name, baseUrl, model, apiKey });
    if (r.ok) {
      setSavedNote(providerSavedHint(L.settings, r));
      // 保存并选用只动了 host 的配置:主界面(顶栏模型名、Provider 列表、发送前的拦截)要跟着重读
      onProviderSaved?.();
      // 表单清空(密钥不留在内存里的表单上),与设置页保存后的做法一致
      dispatchProviderSetup({ type: 'reset' });
      go('done');
    } else setFormHint(L.settings.saveFailed(r.error));
  };

  const confirmDetect = (v: DetectPick): void => {
    setDetectChoice(v);
    if (v === 'use') {
      setChoice('external');
      choiceEntry.current = detect?.entry ?? '';
      go('config');
    } else if (v === 'new') {
      setOpt('install');
      go('select');
    } else {
      setChoice('bundled');
      go('config');
    }
  };
  const confirmSelect = (v: SelectPick): void => {
    setOpt(v);
    if (v === 'install') {
      setChoice('install');
      setAutoInstalled(false);
      go('install');
      startInstall(mirrorFirst);
    } else if (v === 'bundled') {
      setChoice('bundled');
      go('config');
    } else {
      demoNow();
    }
  };
  /** 单击选项 = 选中并自动前进(整栏可点;连点 300ms 内只改选中不重复前进)。 */
  const pickDetect = (v: DetectPick): void => {
    if (advanceGuard()) confirmDetect(v);
    else setDetectChoice(v);
  };
  const pickSelect = (v: SelectPick): void => {
    if (advanceGuard()) confirmSelect(v);
    else setOpt(v);
  };
  const switchMirror = (): void => {
    const m: 'npmjs' | 'npmmirror' = mirrorFirst === 'npmjs' ? 'npmmirror' : 'npmjs';
    setMirrorFirst(m);
    startInstall(m);
  };
  const useBundled = (): void => { setChoice('bundled'); go('config'); };

  const W = L.wizard;
  const stepNames = [W.stepWelcome, W.stepDetect, W.stepSelect, W.stepInstall, W.stepConfig, W.stepDone];
  const p = install.p;
  const installFailed = p?.phase === 'error';

  /* 底部操作条:左 =「‹ 上一步」+「取消」(+ 配置页「跳过」);右 = 次要 + prominent(完成页只有右侧)。 */
  const start = page !== 'done' && (
    <>
      <WizardBack label={W.back} onBack={back} disabled={backDisabled} />
      <button type="button" className="btn ghost" onClick={onClose}>{W.cancel}</button>
      {page === 'config' && providersReady === false && <button type="button" className="btn ghost" onClick={() => go('done')}>{W.skipConfig}</button>}
    </>
  );
  const end: ReactElement | undefined =
    page === 'welcome' ? (
      <>
        <button type="button" className="btn ghost" onClick={demoNow}>{W.demoFirst}</button>
        <button type="button" className="btn primary" autoFocus onClick={() => go('detect')}>{W.start}</button>
      </>
    ) : page === 'detect' && detect?.found === true ? (
      <button type="button" className="btn primary" onClick={() => confirmDetect(detectChoice)}>{W.next}</button>
    ) : page === 'select' ? (
      <button type="button" className="btn primary" onClick={() => confirmSelect(opt)}>{opt === 'install' ? W.startInstall : W.next}</button>
    ) : page === 'install' && installFailed ? (
      <>
        <button type="button" className="btn" onClick={useBundled}>{W.fallbackBundled}</button>
        <button type="button" className="btn" onClick={switchMirror}>{W.switchMirror}</button>
        <button type="button" className="btn primary" onClick={() => startInstall(mirrorFirst)}>{W.retry}</button>
      </>
    ) : page === 'config' && providersReady === false ? (
      <button type="button" className="btn primary" data-testid="wizard-save-provider" disabled={providerInputOf(providerSetup) === null} onClick={() => void saveProvider()}>{W.saveAndContinue}</button>
    ) : page === 'done' ? (
      <button type="button" className="btn primary" onClick={finish}>{W.begin}</button>
    ) : undefined;

  return (
    <div className="wizard-overlay" role="dialog" aria-modal="true" aria-label={W.dialogAria}>
      <div className={`wizard-card wizard-page-${page}`}>
        <div className="wizard-brand" aria-hidden="true"><Icon name="hexagon" size={20} /></div>
        <WizardDots W={W} names={stepNames} current={PAGE_ORDER.indexOf(page)} />

        {page === 'welcome' && (
          <section className="wizard-body">
            <h2 className="wizard-title lead">{W.welcomeTitle}</h2>
            <p className="wizard-text">{W.welcomeText}</p>
          </section>
        )}

        {page === 'detect' && (
          <section className="wizard-body">
            <h2 className="wizard-title">{W.stepDetect}</h2>
            {detect === null && <p className="wizard-text">{W.detecting}</p>}
            {detect?.found === true && (
              <>
                <div className="wizard-detect-found">
                  <div className="wizard-opt-title">{W.detectFound(detect.version !== '' ? `v${detect.version}` : '')}</div>
                  <p className="wizard-opt-note">{W.detectFoundNote} · {detect.entry}</p>
                </div>
                <div className="wizard-opt-list" role="radiogroup" aria-label={W.stepDetect}>
                  <WizardOpt on={detectChoice === 'use'} title={W.useDetected} onPick={() => pickDetect('use')} />
                  <WizardOpt on={detectChoice === 'new'} title={W.downloadNew} onPick={() => pickDetect('new')} />
                  <WizardOpt on={detectChoice === 'bundled'} title={W.useBundled} onPick={() => pickDetect('bundled')} />
                </div>
              </>
            )}
          </section>
        )}

        {page === 'select' && (
          <section className="wizard-body">
            <h2 className="wizard-title">{W.selectTitle}</h2>
            <div className="wizard-opt-list" role="radiogroup" aria-label={W.selectTitle}>
              <WizardOpt on={opt === 'install'} title={W.optInstall} note={W.optInstallNote} onPick={() => pickSelect('install')} />
              <WizardOpt on={opt === 'bundled'} title={W.optBundled} note={W.optBundledNote(detect?.bundled.version !== '' ? `v${detect?.bundled.version}` : '')} onPick={() => pickSelect('bundled')} />
              <WizardOpt on={opt === 'demo'} title={W.optDemo} note={W.optDemoNote} onPick={() => pickSelect('demo')} />
            </div>
            <p className="wizard-note">{W.globalHomeNote}</p>
          </section>
        )}

        {page === 'install' && (
          <section className="wizard-body">
            <h2 className="wizard-title">{installFailed ? W.installFailed : p?.phase === 'done' ? W.installDone : W.installing}</h2>
            {autoInstalled && !installFailed && p?.phase !== 'done' && (
              <div className="wizard-note wizard-auto" role="status">
                <span className="wizard-auto-text">{W.autoInstallNote}</span>
                <span className="wizard-alt">
                  <button type="button" className="wizard-alt-link" onClick={useBundled}>{W.fallbackBundled}</button>
                  <button type="button" className="wizard-alt-link" onClick={demoNow}>{W.useDemo}</button>
                </span>
              </div>
            )}
            {!installFailed && (
              <>
                <div className={`wizard-progress${p?.pct === undefined ? ' indeterminate' : ''}`}>
                  <div className="wizard-progress-fill" style={p?.pct !== undefined ? { width: `${Math.min(100, Math.max(0, p.pct))}%` } : undefined} />
                </div>
                <p className="wizard-text left">{p?.text ?? W.detecting}</p>
                {install.lines.length > 0 && <pre className="wizard-install-log">{install.lines.join('\n')}</pre>}
              </>
            )}
            {installFailed && <div className="wizard-error">{p.error ?? p.text}</div>}
          </section>
        )}

        {page === 'config' && (
          <section className="wizard-body">
            <h2 className="wizard-title">{W.configTitle}</h2>
            <p className="wizard-note">{W.configNote}</p>
            {providersReady === null && <p className="wizard-text">{hostState === 'ready' ? L.dock.loading : L.status.starting}…</p>}
            {providersReady === false && (
              <>
                <ProviderSetup L={L} locale={locale} state={providerSetup} dispatch={dispatchProviderSetup} compact />
                {formHint !== '' && <div className="wizard-note" role="status">{formHint}</div>}
              </>
            )}
          </section>
        )}

        {page === 'done' && (
          <section className="wizard-body">
            <h2 className="wizard-title lead">{W.doneTitle}</h2>
            <p className="wizard-text">{W.doneText}</p>
            {savedNote !== null && <p className="wizard-note" role="status" data-testid="wizard-saved-provider">{savedNote}</p>}
            <p className="wizard-note">{W.globalHomeNote}</p>
          </section>
        )}

        <WizardBar start={start} end={end} />
      </div>
    </div>
  );
}
