'use strict';
// Renders src/logo.svg into src/icon.ico and build/icon.ico (PNG-compressed ICO, 16-256 px).
// Run with: npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SIZES = [16, 24, 32, 48, 64, 128, 256];

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir[o] = size >= 256 ? 0 : size; dir[o + 1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '..', 'src', 'logo.svg'), 'utf8');
  const win = new BrowserWindow({ show: false, width: 300, height: 300 });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const svgUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  const pngs = [];
  for (const size of SIZES) {
    const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        // draw large first, then downscale in steps for crisp small sizes
        let src = document.createElement('canvas'); src.width = src.height = 1024;
        src.getContext('2d').drawImage(img, 0, 0, 1024, 1024);
        let cur = 1024;
        while (cur / 2 >= ${size}) {
          const next = document.createElement('canvas'); next.width = next.height = cur / 2;
          const c = next.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(src, 0, 0, cur / 2, cur / 2);
          src = next; cur = cur / 2;
        }
        const out = document.createElement('canvas'); out.width = out.height = ${size};
        const c = out.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(src, 0, 0, ${size}, ${size});
        resolve(out.toDataURL('image/png'));
      };
      img.onerror = reject;
      img.src = '${svgUrl}';
    })`);
    pngs.push({ size, data: Buffer.from(dataUrl.split(',')[1], 'base64') });
  }
  const out = ico(pngs);
  fs.mkdirSync(path.join(__dirname, '..', 'build'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.ico'), out);
  fs.writeFileSync(path.join(__dirname, '..', 'src', 'icon.ico'), out);
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon-256.png'), pngs[pngs.length - 1].data);
  console.log('icon written', out.length, 'bytes');
  app.quit();
});
