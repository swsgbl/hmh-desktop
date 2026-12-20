/**
 * UI 主题(Desktop 本地偏好,与 runtime 的 web 主题互不干涉)。
 * 无本地偏好时默认跟随系统(system → prefers-color-scheme,并监听变化);
 * 用户在设置里显式选过 浅色/深色 才持久覆盖。
 */
import { useEffect, useState } from 'react';
import { bridge } from './bridge.ts';

export type Theme = 'system' | 'dark' | 'light';

function resolve(theme: Theme): 'dark' | 'light' {
  if (theme !== 'system') return theme;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

export function getTheme(): Theme {
  try {
    const v = window.localStorage.getItem('hmh.theme');
    if (v === 'dark' || v === 'light' || v === 'system') return v;
  } catch { /* 私有模式 */ }
  return 'system';
}

export function useTheme(): { theme: Theme; resolved: 'dark' | 'light'; setTheme: (t: Theme) => void } {
  const [theme, set] = useState<Theme>(getTheme);
  const [resolved, setResolved] = useState<'dark' | 'light'>(() => resolve(getTheme()));
  useEffect(() => {
    const apply = (): void => {
      const r = resolve(theme);
      setResolved(r);
      document.documentElement.dataset.theme = r;
      // 原生标题栏 overlay 同步(浅色模式不再有黑条)
      void bridge?.chromeTheme(r === 'dark');
    };
    apply();
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  return {
    theme,
    resolved,
    setTheme: (t: Theme): void => {
      try { window.localStorage.setItem('hmh.theme', t); } catch { /* 私有模式 */ }
      set(t);
    },
  };
}

/**
 * 应用内"减弱动效"开关(蓝本 §6 / §5.13):<html data-reduce-motion='true'> 时动效时长归零、
 * 指示器静止,与系统 prefers-reduced-motion 等价(两条规则并存)。
 */
export function useReduceMotion(): { reduceMotion: boolean; setReduceMotion: (on: boolean) => void } {
  const read = (): boolean => {
    try { return window.localStorage.getItem('hmh.reduceMotion') === '1'; } catch { return false; }
  };
  const [reduceMotion, set] = useState<boolean>(read);
  useEffect(() => { document.documentElement.dataset.reduceMotion = String(reduceMotion); }, [reduceMotion]);
  return {
    reduceMotion,
    setReduceMotion: (on: boolean): void => {
      try { window.localStorage.setItem('hmh.reduceMotion', on ? '1' : '0'); } catch { /* 私有模式 */ }
      set(on);
    },
  };
}
