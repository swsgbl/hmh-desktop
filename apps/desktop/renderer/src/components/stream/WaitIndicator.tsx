/**
 * 助手占位(「等待 / 思考 / 出错」):发送后立刻出现在会话流末尾,直到第一段正文 / 思考 / 工具活动到来。
 * 浅色圆点呼吸 + 一行状态文字(排队中… / 正在连接模型… / 模型响应较慢,已等待 N 秒…)。
 * 安静、克制:不弹窗、不遮挡;计时器只在占位存在期间运行,占位撤下即停。
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { Strings } from '../../i18n.ts';
import { waitLabel, type WaitState } from '../../run-feedback.ts';

export function WaitIndicator({ wait, S }: { wait: WaitState; S: Strings['stream'] }): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const { phase, seconds } = waitLabel(wait, now);
  const text = phase === 'queued' ? S.waitQueued : phase === 'connecting' ? S.waitConnecting : S.waitSlow(seconds);
  return (
    <div className="turn assistant wait" data-testid="assistant-wait" data-phase={phase} role="status">
      <span className="wait-dots" aria-hidden="true"><i /><i /><i /></span>
      {/* 秒数每秒在变:读屏不逐秒播报,只听一次「模型响应较慢」 */}
      <span className="wait-text" aria-hidden={phase === 'slow'}>{text}</span>
      {phase === 'slow' && <span className="sr-only">{S.waitSlowLabel}</span>}
    </div>
  );
}
