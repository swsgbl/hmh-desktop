/**
 * 失败卡(蓝本「等待 / 思考 / 出错」):符号 + 一句人话标题;原始错误(可含内核子进程的内部警告)只在
 * 「查看详情」里,默认折叠。地址无效 / 连不上时给「去配置」(打开设置 › 模型服务),地址无效另有一行说明。
 * 错误码笼统的(UNKNOWN 之类)不再单独显示成标签。
 */
import type { ReactElement } from 'react';
import type { Strings } from '../../i18n.ts';
import { failureKind } from '../../failures.ts';
import type { ErrorItem } from './types.ts';

export function ErrorCard({ it, S, goSetup, setupModel }: {
  it: ErrorItem;
  S: Strings['stream'];
  goSetup: string;
  setupModel: (() => void) | undefined;
}): ReactElement {
  const kind = failureKind(it.failures, it.stopped === true);
  return (
    <>
      <div className={`status-chip ${kind === 'stopped' ? 'status-stopped' : 'status-failed'}`} data-kind={kind}>
        <span className="dot" aria-hidden="true" />{S.errKind(kind)}
      </div>
      {kind === 'invalid_url' && <p className="err-hint">{S.errModelHint}</p>}
      <div className="err-actions">
        {(kind === 'invalid_url' || kind === 'unreachable') && setupModel !== undefined && (
          <button type="button" className="btn sm err-setup" onClick={setupModel}>{goSetup}</button>
        )}
        <details className="err-raw" data-testid="error-raw">
          <summary>{S.errDetails}</summary>
          {it.failures.map((f, i) => <pre key={i}>{`${f.code}\n${f.message}`}</pre>)}
        </details>
      </div>
    </>
  );
}
