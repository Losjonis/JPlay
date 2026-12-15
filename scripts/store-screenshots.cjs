'use strict';
// Microsoft Store screenshots (1920x1080) of the real app in the 6 languages.
// Needs the mirrored-screen artwork first: npx electron promo/render.cjs --export
// Run: node scripts/store-screenshots.cjs
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const electron = require('electron'); // path to electron.exe when required from Node
const art = (f) => 'file:///' + path.join(root, 'promo', 'out', f).replace(/\\/g, '/');
for (const f of ['screen-portrait.png', 'screen-landscape.png']) {
  if (!fs.existsSync(path.join(root, 'promo', 'out', f))) throw new Error(`Missing ${f}: run npx electron promo/render.cjs --export`);
}

const DEVICE = {
  es: 'iPhone de Laura', en: 'Laura’s iPhone', fr: 'iPhone de Laura', de: 'iPhone von Laura', sv: 'Lauras iPhone', ru: 'iPhone Лауры',
};

function draw(file, w, h, extra = '') {
  return `(async () => {
    const img = new Image(); img.src = ${JSON.stringify(art(file))}; await img.decode();
    const c = document.getElementById('screen'); c.width = ${w}; c.height = ${h};
    c.getContext('2d').drawImage(img, 0, 0, ${w}, ${h});
    document.getElementById('stream-info').textContent = '${w} × ${h}';
    ${extra}
  })()`;
}

const SHOTS = [
  { name: '1-inicio', fake: false, eval: '' },
  { name: '2-vertical', fake: true, eval: draw('screen-portrait.png', 886, 1920) },
  { name: '3-horizontal', fake: true, eval: draw('screen-landscape.png', 1920, 886) },
  { name: '4-ajustes', fake: true, eval: draw('screen-portrait.png', 886, 1920, "document.getElementById('settings-btn').click();") },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jplay-shots-'));
// Neutral receiver name instead of this computer's name
fs.mkdirSync(path.join(tmp, 'profile'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'profile', 'settings.json'), JSON.stringify({ name: 'JPlay PC' }));
for (const lang of Object.keys(DEVICE)) {
  const dir = path.join(root, 'store', 'screenshots', lang);
  fs.mkdirSync(dir, { recursive: true });
  for (const shot of SHOTS) {
    const file = path.join(dir, `${shot.name}.png`);
    const env = {
      ...process.env,
      JPLAY_USER_DATA: path.join(tmp, 'profile'),
      JPLAY_OFFLINE: '1',
      JPLAY_LOCALE: lang,
      JPLAY_CONTENT_SIZE: '1920x1080',
      JPLAY_SCREENSHOTS: `7.5:${file}`,
      JPLAY_QUIT_AFTER: '8.5',
    };
    if (shot.fake) env.JPLAY_FAKE_CLIENT = DEVICE[lang];
    if (shot.eval) env.JPLAY_EVAL = shot.eval;
    spawnSync(electron, [root], { env, stdio: 'ignore', timeout: 40000 });
    const ok = fs.existsSync(file);
    const size = ok ? fs.readFileSync(file).subarray(16, 24) : null;
    console.log(lang, shot.name, ok ? `${size.readUInt32BE(0)}x${size.readUInt32BE(4)}` : 'MISSING');
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
