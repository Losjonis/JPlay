// Renders the TikTok promo (1080x1920, 30 fps) from promo.html.
// Usage: npx electron promo/render.cjs            -> promo/out/JPlay-TikTok.mp4
//        npx electron promo/render.cjs 1.2 5 9.5  -> preview PNGs of those seconds
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const previews = process.argv.slice(2).filter((a) => /^\d+(\.\d+)?$/.test(a));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 540,
    height: 960,
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
  });
  ipcMain.on('log', (_e, ...a) => console.log('[promo]', ...a));
  ipcMain.on('done', (_e, code) => { app.exit(code || 0); });
  await win.loadFile(path.join(__dirname, 'promo.html'), { query: { previews: previews.join(','), export: process.argv.includes('--export') ? '1' : '' } });
});
