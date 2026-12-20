// Material-evidence backdrop: a frameless window with saturated color stripes, placed
// exactly under the app window so a transparent (acrylic) region shows a visible blur.
// Always-on-top at level 'floating' (the app window captures at 'pop-up-menu', above it):
// without this the backdrop hides behind other windows and the acrylic blurs those instead.
// Usage (spawned by the app's material-shots hook): electron scripts/material-backdrop.cjs x y w h
const { app, BrowserWindow } = require('electron');

const nums = process.argv.slice(2).map(Number);
const [x, y, w, h] = nums.map((n) => (Number.isFinite(n) ? n : 0));
// Safety net: never outlive the capture run.
setTimeout(() => app.exit(0), 60_000);

const colors = ['#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4', '#46f0f0', '#f032e6', '#bcf60c', '#fabebe'];
const rows = [];
for (let i = 0; i < 16; i++) {
  rows.push(`<div style="flex:1;background:${colors[i % colors.length]};display:flex;align-items:center;padding-left:28px;font:600 30px 'Segoe UI',sans-serif;color:#fff;white-space:nowrap">stripe ${i} · backdrop for material evidence · 0123456789</div>`);
}
const html = `<!doctype html><html><body style="margin:0;overflow:hidden;background:#203040"><div style="position:absolute;inset:0;display:flex;flex-direction:column">${rows.join('')}</div></body></html>`;

app.whenReady().then(() => {
  const win = new BrowserWindow({ x, y, width: Math.max(w, 200), height: Math.max(h, 200), frame: false, show: false, resizable: false, movable: false, skipTaskbar: true, focusable: false, hasShadow: false, alwaysOnTop: true, backgroundColor: '#203040' });
  win.setAlwaysOnTop(true, 'floating');
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).then(() => win.showInactive());
});
