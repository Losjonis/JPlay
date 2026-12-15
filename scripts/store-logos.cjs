'use strict';
// AppX tile assets (build/appx) and Partner Center store logos (store/logos), same style as Jonis View.
// Run: npx electron scripts/store-logos.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
// [file, width, height, style]: tile = dark rounded tile with the mark; mark = transparent mark only
const OUTPUTS = [
  ['build/appx/StoreLogo.png', 50, 50, 'tile'],
  ['build/appx/Square44x44Logo.png', 44, 44, 'mark'],
  ['build/appx/Square150x150Logo.png', 150, 150, 'tile'],
  ['build/appx/Wide310x150Logo.png', 310, 150, 'wide'],
  ['build/appx/icon.png', 256, 256, 'tile'],
  ['store/logos/JPlay-300x300.png', 300, 300, 'tile'],
  ['store/logos/JPlay-150x150.png', 150, 150, 'tile'],
  ['store/logos/JPlay-71x71.png', 71, 71, 'tile'],
];

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(root, 'src', 'logo.svg'), 'utf8');
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const svgUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  for (const [file, w, h, style] of OUTPUTS) {
    const dataUrl = await win.webContents.executeJavaScript(`(async () => {
      const img = new Image(); img.src = '${svgUrl}'; await img.decode();
      const S = 4, W = ${w} * S, H = ${h} * S;
      const big = document.createElement('canvas'); big.width = W; big.height = H;
      const c = big.getContext('2d');
      const tile = (x, y, s) => {
        c.fillStyle = '#211b23'; c.beginPath(); c.roundRect(x + s * 4 / 256, y + s * 4 / 256, s * 248 / 256, s * 248 / 256, s * 55 / 256); c.fill();
        c.strokeStyle = '#58404f'; c.lineWidth = Math.max(1, s * 2 / 256); c.beginPath(); c.roundRect(x + s * 5 / 256, y + s * 5 / 256, s * 246 / 256, s * 246 / 256, s * 54 / 256); c.stroke();
        const m = s * 206 / 256; c.drawImage(img, x + (s - m) / 2, y + (s - m) / 2, m, m);
      };
      if ('${style}' === 'tile') tile(0, 0, W);
      else if ('${style}' === 'mark') c.drawImage(img, 0, 0, W, H);
      else { c.fillStyle = '#180e16'; c.fillRect(0, 0, W, H); const s = H * 0.8; tile((W - s) / 2, (H - s) / 2, s); }
      // downscale in steps for crisp small sizes
      let src = big, cw = W, ch = H;
      while (cw / 2 >= ${w}) {
        const n = document.createElement('canvas'); n.width = cw / 2; n.height = ch / 2;
        const nc = n.getContext('2d'); nc.imageSmoothingQuality = 'high'; nc.drawImage(src, 0, 0, cw / 2, ch / 2);
        src = n; cw /= 2; ch /= 2;
      }
      return src.toDataURL('image/png');
    })()`);
    const out = path.join(root, file);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log(file, `${w}x${h}`);
  }
  app.quit();
});
