/**
 * 设置面板(蓝本 §5.13):窗内浮层面板(宽 600,高度随内容、最高 = 窗口高 − 64,圆角 14,shadow-lg,轻遮罩);
 * 页头 = 图标页签条(通用 / 外观 / 内核 / 审批 / 模型服务 / 关于)+ 右上关闭;
 * 主体 = 分组底 + 白色单元格,行 = 左标签 body 13 / 右控件(分段 · 开关 · 弹出按钮 · 按钮);
 * 分组标题 body 13 semibold secondary、句首大写(不全大写)。主体可滚动——内容超出时在面板里滚,底部不再被窗口裁掉。
 * 不透明表面(sheet 层不给玻璃)。Esc / Ctrl+, 关闭。
 */
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import type { ProviderSetupEvent, ProviderSetupState } from '@hmh-desktop/contracts';
import type { BridgeState, MaterialStateDto, ProviderDetailDto } from '../bridge.ts';
import type { Locale, Strings } from '../i18n.ts';
import { Icon, type IconName } from '../icons.tsx';
import { Segmented, Toggle, IconTabs } from '../ui/controls.tsx';
import { trapTab, useDialogFocus } from '../ui/dialog.ts';
import { useEscapeLayer } from '../ui/layers.ts';
import { Tip } from '../ui/Tooltip.tsx';
import type { Theme } from '../theme.ts';
import { runtimeFallbackDetail } from '../runtime-fallback.ts';
import { ProviderSetup } from './ProviderSetup.tsx';
import interOfl from '../../public/licenses/Inter-OFL.txt?raw';
import lucideIsc from '../../public/licenses/Lucide-ISC.txt?raw';

export type SettingsTab = 'general' | 'appearance' | 'kernel' | 'approval' | 'providers' | 'about';
type TabLabel = 'tabGeneral' | 'tabAppearance' | 'tabKernel' | 'tabApproval' | 'tabProviders' | 'tabAbout';
const TABS: ReadonlyArray<{ value: SettingsTab; label: TabLabel; icon: IconName }> = [
  { value: 'general', label: 'tabGeneral', icon: 'sliders' },
  { value: 'appearance', label: 'tabAppearance', icon: 'palette' },
  { value: 'kernel', label: 'tabKernel', icon: 'cog' },
  { value: 'approval', label: 'tabApproval', icon: 'shield-check' },
  { value: 'providers', label: 'tabProviders', icon: 'model' },
  { value: 'about', label: 'tabAbout', icon: 'info' },
];

export interface SettingsPanelProps {
  L: Strings;
  open: boolean;
  tab: SettingsTab;
  setTab: (t: SettingsTab) => void;
  close: () => void;
  locale: Locale;
  setLocale: (l: Locale) => void;
  enterSends: boolean;
  setEnterBehavior: (sends: boolean) => void;
  reduceMotion: boolean;
  setReduceMotion: (on: boolean) => void;
  material: MaterialStateDto;
  setReduceTransparency: (on: boolean) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  state: BridgeState | null;
  runtimeBusy: boolean;
  pickRuntime: () => void;
  resetRuntimeAuto: () => void;
  rerunWizard: () => void;
  approvalMode: 'ask' | 'auto';
  switchApproval: (m: 'ask' | 'auto') => void;
  providers: ProviderDetailDto[];
  /** 配置模型服务的表单状态(与向导共用;状态机在 contracts)。 */
  providerSetup: ProviderSetupState;
  dispatchProviderSetup: (e: ProviderSetupEvent) => void;
  /** 「添加模型服务」:展开表单;一个服务商都没有时不管它,一律展开(用户是从「去配置」横幅进来的)。 */
  providerAdding: boolean;
  addProvider: () => void;
  saveProvider: () => void;
  providerHint: string;
  /** 每加一,配置表单的密钥框拿到焦点一次(KEY5:从「去配置」横幅进来时)。 */
  providerFocusKey: number;
  appVersion: string;
  checkingUpdate: boolean;
  checkUpdate: () => void;
}

function Group({ heading, className, children }: { heading: string; className?: string | undefined; children: ReactNode }): ReactElement {
  return (
    <div className={className === undefined ? 'settings-group' : `settings-group ${className}`}>
      <div className="settings-section">{heading}</div>
      <div className="settings-cell">{children}</div>
    </div>
  );
}
function SettingRow({ k, children, testId }: { k: ReactNode; children: ReactNode; testId?: string }): ReactElement {
  return (
    <div className="settings-row" data-testid={testId}>
      <span className="settings-k">{k}</span>
      <div className="settings-v">{children}</div>
    </div>
  );
}
export function SettingsPanel(p: SettingsPanelProps): ReactElement | null {
  const S = p.L.settings;
  const ref = useRef<HTMLElement>(null);
  const tabs = TABS.map((t) => ({ value: t.value, label: S[t.label], icon: t.icon }));
  useEscapeLayer(p.open, p.close);
  useDialogFocus(ref, p.open, () => ref.current?.querySelector<HTMLElement>('.sheet-tab.active') ?? null);
  // 「添加模型服务」把表单展开的这一次:这一组滚进视野(顶部对到滚动区顶部,留 16 —— 见 .provider-add-group 的 scroll-margin)。
  // 服务商列表长的时候表单画在按钮下面,只露出几像素。收起时不动;之后用户自己滚动也不打扰。
  const wasAdding = useRef(false);
  useEffect(() => {
    if (p.providerAdding && !wasAdding.current) ref.current?.querySelector('.provider-add-group')?.scrollIntoView({ block: 'start' });
    wasAdding.current = p.providerAdding;
  }, [p.providerAdding]);
  // 页签切换后把焦点落到新页签上(键盘连续操作);记录当前页签按钮。
  // 这一帧里焦点已经落到别处(紧接着点开了「添加模型服务」,密钥框拿到了焦点)就不再抢回来:迟到的这一下只补没被接手的情况
  const onTabChange = (t: SettingsTab): void => {
    const before = document.activeElement;
    p.setTab(t);
    window.requestAnimationFrame(() => {
      if (document.activeElement === before) ref.current?.querySelector<HTMLElement>('.sheet-tab.active')?.focus({ preventScroll: true });
    });
  };
  if (!p.open) return null;
  const real = p.state?.mode === 'real';
  return (
    <div className="sheet-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) p.close(); }}>
      <section ref={ref} className="settings settings-panel" role="dialog" aria-modal="true" aria-label={S.title} tabIndex={-1} onMouseDown={(e) => e.stopPropagation()} onKeyDown={trapTab} data-testid="settings-panel">
        <header className="sheet-head">
          <IconTabs tabs={tabs} value={p.tab} onChange={onTabChange} ariaLabel={S.tabsAria} itemClassName="sheet-tab" />
          <Tip label={S.closeAria}>
            <button type="button" className="icon-btn" aria-label={S.closeAria} data-testid="settings-close" onClick={p.close}><Icon name="x" /></button>
          </Tip>
        </header>
        <div className="sheet-body" data-testid="settings-body" key={p.tab}>
          {p.tab === 'general' && (
            <>
              <Group heading={S.groupGeneral}>
                <SettingRow k={S.language} testId="set-language">
                  <Segmented ariaLabel={S.language} value={p.locale} onChange={p.setLocale} options={[{ value: 'zh', label: '中文' }, { value: 'en', label: 'English' }]} />
                </SettingRow>
                <SettingRow k={S.enterBehavior} testId="set-enter">
                  <Segmented ariaLabel={S.enterBehavior} value={p.enterSends ? 'send' : 'newline'} onChange={(v) => p.setEnterBehavior(v === 'send')} options={[{ value: 'send', label: S.send }, { value: 'newline', label: S.newline }]} />
                </SettingRow>
                <SettingRow k={S.reduceMotion} testId="set-reduce-motion">
                  <Toggle ariaLabel={S.reduceMotion} checked={p.reduceMotion} onChange={p.setReduceMotion} />
                </SettingRow>
                <SettingRow k={S.reduceTransparency} testId="set-reduce-transparency">
                  <Toggle ariaLabel={S.reduceTransparency} checked={p.material.reduceTransparency} disabled={!p.material.supported || p.material.systemReduced} onChange={p.setReduceTransparency} />
                </SettingRow>
              </Group>
              {!p.material.supported && <div className="settings-note">{S.transparencyUnsupported}</div>}
              {p.material.supported && p.material.systemReduced && <div className="settings-note">{S.transparencyOffBySystem}</div>}
            </>
          )}
          {p.tab === 'appearance' && (
            <Group heading={S.groupAppearance}>
              <SettingRow k={S.appearance} testId="set-theme">
                <Segmented ariaLabel={S.appearance} value={p.theme} onChange={p.setTheme} options={[{ value: 'system', label: S.themeSystem }, { value: 'light', label: S.themeLight }, { value: 'dark', label: S.themeDark }]} />
              </SettingRow>
            </Group>
          )}
          {p.tab === 'kernel' && (
            <>
              <Group heading={S.runtimeSection}>
                <SettingRow k={S.mode} testId="set-mode"><span className="settings-value">{real ? S.modeReal : S.modeFake}</span></SettingRow>
                {p.state?.runtimeEntry != null && (
                  <SettingRow k={S.entry}>
                    <Tip label={p.state.runtimeEntry}><code className="runtime-entry">{p.state.runtimeEntry}</code></Tip>
                  </SettingRow>
                )}
                <div className="settings-actions">
                  <button type="button" className="btn sm" disabled={p.runtimeBusy} onClick={p.pickRuntime}>{S.pickEntry}</button>
                  <button type="button" className="btn sm" disabled={p.runtimeBusy} onClick={p.resetRuntimeAuto}>{S.resetAuto}</button>
                  <button type="button" className="btn sm" data-testid="rerun-wizard" onClick={p.rerunWizard}>{S.rerunWizard}</button>
                </div>
              </Group>
              {p.state?.runtimeFallback != null && (
                <div className="settings-note warning" role="status" data-testid="runtime-fallback-note">
                  <Icon name="triangle-alert" size={12} />
                  {runtimeFallbackDetail(p.L, p.state.runtimeFallback)}
                </div>
              )}
              <div className="settings-note">{S.shareNote}</div>
            </>
          )}
          {p.tab === 'approval' && (
            <>
              <Group heading={S.approvalMode}>
                <SettingRow k={S.approvalMode} testId="set-approval">
                  <Segmented ariaLabel={S.approvalMode} value={p.approvalMode} onChange={p.switchApproval} options={[{ value: 'ask', label: S.ask }, { value: 'auto', label: S.auto }]} />
                </SettingRow>
                <SettingRow k={S.autoState}>
                  <span className={`settings-state${p.approvalMode === 'auto' ? ' warn' : ''}`} role="status">
                    <Icon name={p.approvalMode === 'auto' ? 'triangle-alert' : 'shield-check'} size={12} />
                    {p.approvalMode === 'auto' ? S.stateOn : S.stateOff}
                  </span>
                </SettingRow>
              </Group>
              <div className={`settings-note${p.approvalMode === 'auto' ? ' warning' : ''}`} role={p.approvalMode === 'auto' ? 'alert' : undefined}>
                {p.approvalMode === 'auto' && <Icon name="triangle-alert" size={12} />}
                {S.autoNote}
              </div>
              <div className="settings-note">{S.runtimeWriteSection}</div>
            </>
          )}
          {p.tab === 'providers' && (
            <>
              <Group heading={S.providerSection}>
                {p.providers.map((pr) => (
                  <div key={pr.name} className="provider-row">
                    <span className="provider-name">{pr.name}</span>
                    <span className="provider-model">{pr.model}</span>
                    <span className={`provider-key${pr.hasKey ? ' ok' : ''}`}>{pr.hasKey ? S.hasKey(pr.keyTail ?? '????') : S.noKey}</span>
                  </div>
                ))}
                {p.providers.length === 0 && <div className="settings-row"><span className="settings-k secondary">{S.noProvider}</span></div>}
              </Group>
              {p.providerAdding || p.providers.length === 0 ? (
                <Group heading={S.setupAdd} className="provider-add-group">
                  <ProviderSetup L={p.L} locale={p.locale} state={p.providerSetup} dispatch={p.dispatchProviderSetup} focusKey={p.providerFocusKey} save={{ label: S.setupSave, run: p.saveProvider }} />
                </Group>
              ) : (
                <div className="provider-add-row">
                  <button type="button" className="btn sm" data-testid="provider-add" onClick={p.addProvider}>
                    <Icon name="plus" size={12} />{S.setupAdd}
                  </button>
                </div>
              )}
              {p.providerHint !== '' && <div className="settings-note" role="status">{p.providerHint}</div>}
            </>
          )}
          {p.tab === 'about' && (
            <>
              <Group heading={S.groupAbout}>
                <SettingRow k={S.aboutVersion} testId="about-version"><span className="settings-value">v{p.appVersion}</span></SettingRow>
                <div className="settings-actions">
                  <button type="button" className="btn sm" data-testid="check-updates" disabled={p.checkingUpdate} onClick={p.checkUpdate}>{p.checkingUpdate ? S.checking : S.checkUpdates}</button>
                </div>
              </Group>
              <Group heading={S.licenses}>
                <details className="license" data-testid="license-inter">
                  <summary>{S.licenseInter}</summary>
                  <pre>{interOfl}</pre>
                </details>
                <details className="license" data-testid="license-lucide">
                  <summary>{S.licenseLucide}</summary>
                  <pre>{lucideIsc}</pre>
                </details>
                <div className="settings-note">{S.licenseNote}</div>
              </Group>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
