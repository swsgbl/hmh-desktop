/**
 * 窗口 chrome 状态(主进程推送):材质档位 → <html data-material>,窗口激活态 →
 * <html data-window-active>。首帧前同步拿到材质档位(preload 读建窗参数),
 * 避免启动时"不透明 → 半透明"闪一下;之后的变化走 chrome:material 事件。
 */
import { useEffect, useState } from 'react';
import { bridge, type MaterialStateDto } from './bridge.ts';

const OPAQUE: MaterialStateDto = { tier: 'off', reduceTransparency: false, systemReduced: false, supported: false };

function initialMaterial(): MaterialStateDto {
  const tier = bridge?.getMaterialTier() ?? 'off';
  document.documentElement.dataset.material = tier;
  return tier === 'acrylic' ? { ...OPAQUE, tier, supported: true } : OPAQUE;
}

export function useChrome(): { material: MaterialStateDto; windowActive: boolean } {
  const [material, setMaterial] = useState<MaterialStateDto>(initialMaterial);
  const [windowActive, setWindowActive] = useState<boolean>(() => document.hasFocus());
  useEffect(() => {
    document.documentElement.dataset.material = material.tier;
  }, [material.tier]);
  useEffect(() => {
    document.documentElement.dataset.windowActive = String(windowActive);
  }, [windowActive]);
  useEffect(() => {
    if (bridge === undefined) return;
    // 快照兜底:did-finish-load 的广播可能早于本页订阅
    void bridge.getState().then((s) => { if (s.material !== undefined) setMaterial(s.material); });
    const offMaterial = bridge.onMaterialChange(setMaterial);
    const offActive = bridge.onWindowActive(setWindowActive);
    return () => { offMaterial(); offActive(); };
  }, []);
  return { material, windowActive };
}
