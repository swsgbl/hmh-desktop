/** 首启向导(蓝本 §5.13)的步骤圆点、选项行与底部操作条。纯渲染:状态与动作全部来自 SetupWizard。 */
import type { ReactElement, ReactNode } from 'react';
import type { Strings } from '../i18n.ts';
import { Icon } from '../icons.tsx';

type WizardStrings = Strings['wizard'];

/** 步骤指示:一页一个圆点,页名只给读屏;当前页 = accent。 */
export function WizardDots({ W, names, current }: { W: WizardStrings; names: ReadonlyArray<string>; current: number }): ReactElement {
  return (
    <ol className="wizard-steps" aria-label={W.stepsAria}>
      {names.map((name, i) => (
        <li
          key={name}
          className={`wizard-step${i === current ? ' on' : i < current ? ' past' : ''}`}
          aria-current={i === current ? 'step' : undefined}
          aria-label={W.stepOf(i + 1, names.length, name)}
        >
          <span className="wizard-step-name" aria-hidden="true">{name}</span>
        </li>
      ))}
    </ol>
  );
}

/** 选项行:14px 单选圆 + 13 medium 标题 + 12 secondary 说明;整行为按钮。 */
export function WizardOpt({ on, title, note, onPick }: { on: boolean; title: ReactNode; note?: ReactNode; onPick: () => void }): ReactElement {
  return (
    <button type="button" role="radio" aria-checked={on} className={`wizard-opt${on ? ' on' : ''}`} onClick={onPick}>
      <span className="wizard-radio" aria-hidden="true" />
      <span className="wizard-opt-title">{title}</span>
      {note !== undefined && <span className="wizard-opt-note">{note}</span>}
    </button>
  );
}

/** 「‹ 上一步」:borderless。 */
export function WizardBack({ label, onBack, disabled }: { label: string; onBack: () => void; disabled: boolean }): ReactElement {
  return (
    <button type="button" className="btn ghost wizard-back" onClick={onBack} disabled={disabled}>
      <Icon name="chevron-left" size={12} />{label}
    </button>
  );
}

/** 底部操作条(顶部发丝线):左 = 后退 / 取消 / 跳过(borderless),右 = 次要(bordered)+ prominent。 */
export function WizardBar({ start, end }: { start?: ReactNode; end?: ReactNode }): ReactElement {
  return (
    <footer className="wizard-footer">
      <div className="wizard-footer-side">{start}</div>
      <div className="wizard-actions">{end}</div>
    </footer>
  );
}
