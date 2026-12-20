/**
 * 配置模型服务(KEY1):选服务商 →(没有密钥就点链接去官网创建)→ 粘贴密钥 → 保存。
 * 设置 › 模型服务与首启向导的配置页共用这一个组件。状态在 App(contracts 的 providerSetupReducer):这里只派发事件、按计划发探测。
 * 复杂留给系统:接口地址取自预设、密钥对应哪家由系统识别、模型列表由系统拉取并默认选好;用户只看到 chips、一个密钥框和一个保存。
 * 硬规则:密钥框是密码框,没有显示明文的按钮;密钥只发往预设地址或用户自己填的地址,不落盘、不进日志。
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react';
import {
  PROVIDER_PRESETS, presetLabel, presetOf, providerInputOf, providerNameAccepted,
  type ProviderId, type ProviderSetupEvent, type ProviderSetupState, type ProbeResult, type ProbeResultFor, type ProbeStatus, type ProbeSubject, type ProbeTarget,
} from '@hmh-desktop/contracts';
import { bridge, type ProviderProbeDto } from '../bridge.ts';
import type { Locale, Strings } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { PopupButton } from '../ui/Menu.tsx';

/** 最后一次改动之后停这么久再探测;粘贴 / 失焦 / 点 chip 不等。 */
const PROBE_DEBOUNCE_MS = 600;
/** 边打边识别没有意义:密钥短于这个长度不触发防抖探测(粘贴 / 失焦不看长度)。 */
const PROBE_MIN_KEY_LENGTH = 16;
/** 主进程的探测自带 8 秒超时;桥本身迟迟不回话时在这里兜底。 */
const IPC_TIMEOUT_MS = 15_000;
const NETWORK: ProbeResult = { ok: false, reason: 'network' };
const CHIPS: readonly ProviderId[] = [...PROVIDER_PRESETS.map((p) => p.id), 'custom'];

/** 桥的回执 → 探测结果。探测结果原样透传(成功的与带 reason 的失败);只有守卫拒掉的那种 { error, code } 才算没连上。 */
function probeResultOf(r: ProviderProbeDto): ProbeResult {
  return r.ok || 'reason' in r ? r : NETWORK;
}

function withTimeout(p: Promise<ProbeResult>): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve({ ok: false, reason: 'timeout' }), IPC_TIMEOUT_MS);
    p.then((r) => { window.clearTimeout(timer); resolve(r); });
  });
}

function subjectName(subject: ProbeSubject, locale: Locale): string {
  if (subject.kind === 'custom') return subject.host;
  const preset = presetOf(subject.id);
  return preset !== undefined ? presetLabel(preset, locale) : subject.id;
}

function statusText(S: Strings['settings'], status: ProbeStatus, locale: Locale): string {
  switch (status.kind) {
    case 'idle': return '';
    case 'checking': return S.setupChecking;
    case 'ok': return S.setupRecognized(subjectName(status.subject, locale), status.count);
    case 'rejected': return S.setupRejected(subjectName(status.subject, locale));
    case 'unreachable': return S.setupUnreachable(subjectName(status.subject, locale));
    case 'unrecognized': return S.setupUnrecognized;
    case 'unsafe': return status.host === '' ? S.setupBadUrl : S.setupUnsafe(status.host);
  }
}

export interface ProviderSetupProps {
  L: Strings;
  locale: Locale;
  state: ProviderSetupState;
  dispatch: (e: ProviderSetupEvent) => void;
  /** 向导里的紧凑布局(分组底、圆角)。 */
  compact?: boolean | undefined;
  /** 传入 = 组件自己画「保存」(设置页);不传 = 保存按钮在外面(向导底部的「保存并继续」)。 */
  save?: { label: string; run: () => void } | undefined;
}

export function ProviderSetup({ L, locale, state, dispatch, compact, save }: ProviderSetupProps): ReactElement {
  const S = L.settings;
  const preset = presetOf(state.pickedId);
  const savable = providerInputOf(state) !== null;
  /** 名称框里填了内核收不下的名称;名称框空着时不算(用户还在输入,这时不出提示)。 */
  const nameBad = state.name.trim() !== '' && !providerNameAccepted(state.name.trim());
  const debounce = useRef<number | null>(null);
  /** 同一组(接口地址, 密钥)在组件存活期间只探测一次;只在内存里。 */
  const cache = useRef(new Map<string, ProbeResult>());
  const [advanced, setAdvanced] = useState<{ picked: ProviderId | null; open: boolean }>({ picked: null, open: false });
  const advancedOpen = advanced.picked === state.pickedId ? advanced.open : state.pickedId === 'custom';

  const clearDebounce = (): void => {
    if (debounce.current !== null) { window.clearTimeout(debounce.current); debounce.current = null; }
  };
  const probeSoon = (): void => {
    clearDebounce();
    debounce.current = window.setTimeout(() => { debounce.current = null; dispatch({ type: 'probe/start' }); }, PROBE_DEBOUNCE_MS);
  };
  /** onPaste 之后紧跟一次 input 事件(文字这时才进输入框):粘贴已经安排了立刻探测,那次 input 不再排防抖把它挤掉。 */
  const pasted = useRef(false);
  /** 粘贴 / 失焦:输入事件落地之后立刻探测。 */
  const probeNow = (): void => {
    clearDebounce();
    debounce.current = window.setTimeout(() => { debounce.current = null; pasted.current = false; dispatch({ type: 'probe/start' }); }, 0);
  };
  useEffect(() => () => clearDebounce(), []);

  /* 按计划探测:各目标并行;结果一次性交回状态机(它负责丢弃过期的)。 */
  const probe = state.probe;
  useEffect(() => {
    if (probe === null) return;
    let alive = true;
    const ask = (target: ProbeTarget): Promise<ProbeResultFor> => {
      const cacheKey = `${target.baseUrl}\n${probe.key}`;
      const cached = cache.current.get(cacheKey);
      if (cached !== undefined) return Promise.resolve({ id: target.id, result: cached });
      if (bridge === undefined) return Promise.resolve({ id: target.id, result: NETWORK });
      return withTimeout(bridge.providerProbe({ baseUrl: target.baseUrl, apiKey: probe.key }).then(probeResultOf, () => NETWORK))
        .then((result) => { cache.current.set(cacheKey, result); return { id: target.id, result }; });
    };
    void Promise.all(probe.targets.map(ask)).then((results) => {
      if (alive) dispatch({ type: 'probe/done', key: probe.key, pickedId: probe.pickedId, results });
    });
    return () => { alive = false; };
  }, [probe, dispatch]);

  const onChipsKey = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const at = state.pickedId === null ? -1 : CHIPS.indexOf(state.pickedId);
    const next = (at + dir + CHIPS.length) % CHIPS.length;
    const id = CHIPS[next];
    if (id === undefined) return;
    dispatch({ type: 'pick', id });
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };
  const openKeyPage = (): void => { if (preset !== undefined) void bridge?.providerKeyPage(preset.id); };

  const body = (
    <>
      <div className="setup-row setup-chips-row">
        <span className="settings-k" id="provider-chips-label">{S.setupProvider}</span>
        <div className="setup-chips" role="radiogroup" aria-labelledby="provider-chips-label" data-testid="provider-chips" onKeyDown={onChipsKey}>
          {CHIPS.map((id) => {
            const on = id === state.pickedId;
            return (
              <button key={id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} data-testid={`provider-chip-${id}`}
                className={`setup-chip${on ? ' on' : ''}`} onClick={() => dispatch({ type: 'pick', id })}>
                {id === 'custom' ? S.setupCustom : presetLabel(presetOf(id)!, locale)}
              </button>
            );
          })}
        </div>
      </div>
      {preset !== undefined && (
        <button type="button" className="setup-keypage" data-testid="provider-key-page" onClick={openKeyPage}>
          {S.setupKeyPage(presetLabel(preset, locale))}<Icon name="external-link" size={12} />
        </button>
      )}
      <label className="setup-row">
        <span className="settings-k">{S.setupApiKey}</span>
        <input type="password" className="text-field" data-testid="provider-api-key" aria-label={S.setupApiKey} autoComplete="off" spellCheck={false}
          placeholder={S.setupKeyPh} value={state.apiKey}
          onChange={(e) => {
            dispatch({ type: 'key', value: e.target.value });
            if (pasted.current) return;
            if (e.target.value.trim().length >= PROBE_MIN_KEY_LENGTH) probeSoon(); else clearDebounce();
          }}
          onBlur={probeNow} onPaste={() => { pasted.current = true; probeNow(); }} />
      </label>
      <div className="setup-row">
        <span className="settings-k">{S.setupModel}</span>
        {state.models.length > 0 ? (
          <PopupButton ariaLabel={S.setupModel} value={state.model} options={state.models.map((m) => ({ value: m, label: m }))}
            onChange={(m) => dispatch({ type: 'model', value: m })} testId="provider-model" />
        ) : (
          <input className="text-field" data-testid="provider-model" aria-label={S.setupModel} autoComplete="off" spellCheck={false}
            placeholder={S.setupModelPh} value={state.model} onChange={(e) => dispatch({ type: 'model', value: e.target.value })} />
        )}
      </div>
      <div className="setup-status" role="status" data-testid="provider-setup-status">{statusText(S, state.status, locale)}</div>
      <div className="setup-foot">
        {/* 「高级」默认收起;选「自定义」时默认展开(接口地址必填);换一家 = 重新按默认来 */}
        <details className="setup-advanced" data-testid="provider-advanced" open={advancedOpen} onToggle={(e) => setAdvanced({ picked: state.pickedId, open: e.currentTarget.open })}>
          <summary><Icon name="chevron-right" size={12} />{S.setupAdvanced}</summary>
          <div className="setup-advanced-body">
            <label className="setup-row">
              <span className="settings-k">{S.setupName}</span>
              <input className="text-field" data-testid="provider-name" aria-label={S.setupName} autoComplete="off" spellCheck={false}
                aria-invalid={nameBad} aria-describedby={nameBad ? 'provider-name-note' : undefined}
                value={state.name} onChange={(e) => dispatch({ type: 'name', value: e.target.value })} />
            </label>
            {nameBad && (
              <div className="setup-field-note" id="provider-name-note" data-testid="provider-name-note">{S.setupNameRule}</div>
            )}
            <label className="setup-row">
              <span className="settings-k">{S.setupBaseUrl}</span>
              <input className="text-field" data-testid="provider-base-url" aria-label={S.setupBaseUrl} autoComplete="off" spellCheck={false}
                placeholder={S.setupBaseUrlPh} value={state.baseUrl}
                onChange={(e) => { dispatch({ type: 'baseUrl', value: e.target.value }); probeSoon(); }} />
            </label>
          </div>
        </details>
        {save !== undefined && (
          <button type="submit" className="btn primary provider-save" data-testid="provider-save" disabled={!savable}>{save.label}</button>
        )}
      </div>
    </>
  );
  const className = `provider-setup${compact === true ? ' compact' : ''}`;
  if (save === undefined) return <div className={className} data-testid="provider-setup">{body}</div>;
  const onSubmit = (e: FormEvent): void => { e.preventDefault(); if (savable) save.run(); };
  return <form className={className} data-testid="provider-setup" onSubmit={onSubmit}>{body}</form>;
}
