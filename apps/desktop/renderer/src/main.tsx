import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
// Inter(OFL-1.1)本地打包:只从 'self' 加载,许可证随包在 licenses/Inter-OFL.txt
import '@fontsource-variable/inter/index.css';
import '@hmh-desktop/ui-tokens/tokens.css';
import './app.css';
import './stream.css';
import './ui.css';
import './panels.css';
import './wizard.css';
import './composer.css';

// 蓝本 §7 覆盖式滚动条:滚动中的容器带 is-scrolling,静止 800ms 后移除(thumb 淡出)
const scrollIdle = new WeakMap<Element, number>();
document.addEventListener('scroll', (e) => {
  const el = e.target;
  if (!(el instanceof Element)) return;
  el.classList.add('is-scrolling');
  window.clearTimeout(scrollIdle.get(el));
  scrollIdle.set(el, window.setTimeout(() => el.classList.remove('is-scrolling'), 800));
}, true);

const rootEl = document.getElementById('root');
if (rootEl !== null) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
