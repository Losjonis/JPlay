'use strict';
const { app, BrowserWindow, ipcMain, powerSaveBlocker, screen, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const dgram = require('node:dgram');
const { pathToFileURL } = require('node:url');

const { AirPlayReceiver, createIdentity, lanAddresses } = require('./airplay/receiver.cjs');
const { NativeHelper } = require('./airplay/helper.cjs');
const { MdnsResponder } = require('./airplay/mdns.cjs');

const page = pathToFileURL(path.join(__dirname, '../src/index.html')).href;
const QUALITIES = {
  '720p60': { width: 1280, height: 720, fps: 60 },
  '1080p30': { width: 1920, height: 1080, fps: 30 },
  '1080p60': { width: 1920, height: 1080, fps: 60 },
  '1440p60': { width: 2560, height: 1440, fps: 60 },
};

// Development only: a separate profile so tests can run next to an open JPlay
if (!app.isPackaged && process.env.JPLAY_USER_DATA) app.setPath('userData', process.env.JPLAY_USER_DATA);
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
}

let win = null;
let blocker;
let receiver = null;
let helper = null;
let responder = null;
let settings = null;
let status = { state: 'starting', name: '', address: '', port: 0, discovery: '' };
let currentClient = null;
let lastAddress = null;
let recording = null;
let preFitBounds = null;
let stats = { pcm: 0, frames: 0 };

const userFile = (name) => path.join(app.getPath('userData'), name);
let logStream = null;
const log = (...args) => {
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  if (!app.isPackaged) console.log('[jplay]', line);
  try {
    if (!logStream) logStream = fs.createWriteStream(path.join(app.getPath('userData'), 'jplay.log'), { flags: 'w' });
    logStream.write(new Date().toISOString().slice(11, 23) + ' ' + line + '\n');
  } catch { /* ignore */ }
};

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function defaultName() {
  const host = os.hostname().replace(/[^\p{L}\p{N} _-]/gu, '').trim();
  return host ? `JPlay ${host}`.slice(0, 40) : 'JPlay';
}

function loadSettings() {
  const s = readJson(userFile('settings.json'), {});
  return {
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 40) : defaultName(),
    quality: QUALITIES[s.quality] ? s.quality : '1080p60',
    fullscreenOnConnect: s.fullscreenOnConnect === true,
    fitWindow: s.fitWindow !== false,
    volume: Number.isFinite(s.volume) ? Math.min(1, Math.max(0, s.volume)) : 0.8,
    muted: s.muted === true,
    captureFolder: typeof s.captureFolder === 'string' ? s.captureFolder : '',
  };
}

function loadIdentity() {
  const file = userFile('identity.json');
  let id = readJson(file, null);
  if (!id || !id.seed || !id.publicKey || !/^[0-9a-f]{12}$/.test(id.mac || '')) {
    id = createIdentity();
    writeJson(file, id);
  }
  return id;
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}
function setStatus(patch) {
  status = { ...status, ...patch };
  send('jplay:status', status);
}

function captureFolder() {
  return settings.captureFolder || path.join(app.getPath('videos'), 'JPlay');
}

// Address of the interface used for the default route (no packet is sent).
function defaultRouteAddress() {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const done = (v) => { try { sock.close(); } catch { /* ignore */ } resolve(v); };
    sock.on('error', () => done(null));
    try {
      sock.connect(53, '8.8.8.8', () => {
        try { done(sock.address().address); } catch { done(null); }
      });
    } catch { done(null); }
    setTimeout(() => done(null), 1000);
  });
}

async function pickAddress() {
  const route = await defaultRouteAddress();
  const list = lanAddresses();
  if (route && list.some((a) => a.address === route)) return route;
  return list.length ? list[0].address : null;
}

async function announce() {
  const ipv4 = await pickAddress();
  lastAddress = ipv4;
  // Windows mDNS only answers address queries for the computer's own name, so the services point to it.
  // The built-in responder answers its own JPlay-XXXXXX.local address record instead.
  const systemHost = `${os.hostname()}.local`;
  const host = `JPlay-${receiver.identity.mac.slice(6).toUpperCase()}.local`;
  const services = [
    { instance: settings.name, type: '_airplay._tcp', txt: receiver.airplayTxt() },
    { instance: receiver.raopInstance(), type: '_raop._tcp', txt: receiver.raopTxt() },
  ];
  if (responder) { responder.stop(); responder = null; }
  if (helper) await helper.unregisterAll();
  if (!ipv4) {
    setStatus({ state: 'no-network', name: settings.name, address: '', port: receiver.port, discovery: '' });
    return;
  }
  let discovery = 'windows';
  if (!app.isPackaged && process.env.JPLAY_OFFLINE) {
    // Development only: show the normal ready state without announcing anything on the network
    setStatus({ state: currentClient ? status.state : 'ready', name: settings.name, address: ipv4, port: receiver.port, discovery });
    return;
  }
  try {
    if (!helper) throw new Error('no helper');
    for (const svc of services) await helper.registerService({ ...svc, host: systemHost, ipv4, port: receiver.port });
  } catch (err) {
    log('Windows mDNS registration failed, using built-in responder:', err.message);
    if (helper) await helper.unregisterAll();
    discovery = 'builtin';
    try {
      responder = new MdnsResponder(log);
      await responder.start({ host, ipv4 });
      for (const svc of services) responder.addService({ ...svc, port: receiver.port });
    } catch (e) {
      log('mDNS responder failed:', e.message);
      discovery = 'error';
    }
  }
  log('announced', discovery, settings.name, 'at', ipv4, 'port', receiver.port, 'host', discovery === 'windows' ? systemHost : host);
  setStatus({
    state: currentClient ? status.state : 'ready', name: settings.name, address: ipv4, port: receiver.port, discovery,
  });
}

function applyQuality() {
  receiver.options = { ...receiver.options, ...QUALITIES[settings.quality], name: settings.name };
}

function volumeToDb(v, muted) {
  if (muted || v <= 0) return -144;
  return Math.max(-30, 20 * Math.log10(v));
}

async function startReceiver() {
  const identity = loadIdentity();
  helper = new NativeHelper(log);
  try { helper.start(); } catch (err) { log(err.message); helper = null; }
  const ffmpegPath = (() => {
    try { return require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked'); } catch { return null; }
  })();
  receiver = new AirPlayReceiver({
    identity, helper, ffmpegPath, log,
  });
  applyQuality();
  receiver.volumeDb = volumeToDb(settings.volume, settings.muted);
  if (!app.isPackaged && process.env.JPLAY_TEST_FAIRPLAY_KEY && helper) {
    // Development only: the simulated sender in tests/ cannot produce real FairPlay keys.
    helper.fairplayDecrypt = async () => Buffer.from(process.env.JPLAY_TEST_FAIRPLAY_KEY, 'hex');
  }
  if (!helper) {
    setStatus({ state: 'error', error: 'helper' });
    return;
  }

  receiver.on('client', (client) => {
    currentClient = client;
    setStatus({ state: 'connecting', client });
  });
  receiver.on('video-config', (cfg) => {
    send('jplay:video-config', { ...cfg, description: new Uint8Array(cfg.description) });
    if (status.state !== 'streaming') {
      setStatus({ state: 'streaming', client: currentClient });
      keepAwake(true);
      if (settings.fullscreenOnConnect && win) win.setFullScreen(true);
    }
  });
  receiver.on('video-frame', (f) => { stats.frames++; send('jplay:video-frame', { data: new Uint8Array(f.data), key: f.key }); });
  receiver.on('video-stopped', () => send('jplay:video-stopped'));
  receiver.on('audio-format', (f) => send('jplay:audio-format', f));
  receiver.on('audio-pcm', (pcm) => { stats.pcm += pcm.length; send('jplay:audio', new Uint8Array(pcm)); });
  receiver.on('volume', (db) => send('jplay:volume', db));
  receiver.on('disconnected', () => {
    currentClient = null;
    keepAwake(false);
    log('session ended: video frames', stats.frames, 'pcm bytes', stats.pcm);
    stats = { pcm: 0, frames: 0 };
    if (preFitBounds && win && !win.isFullScreen() && !win.isMaximized()) win.setBounds(preFitBounds, true);
    preFitBounds = null;
    send('jplay:disconnected');
    if (win && win.isFullScreen()) win.setFullScreen(false);
    setStatus({ state: 'ready', client: null });
  });

  try {
    await receiver.listen(7000);
  } catch (err) {
    log('listen failed', err.message);
    setStatus({ state: 'error', error: 'port' });
    return;
  }
  await announce();
  // Re-announce if the computer changes network (Wi-Fi switch, cable, VPN...)
  setInterval(async () => {
    const ip = await pickAddress();
    if (ip !== lastAddress) { log('network changed', lastAddress, '->', ip); await announce(); }
  }, 8000).unref();
}

function keepAwake(active) {
  if (active && blocker === undefined) blocker = powerSaveBlocker.start('prevent-display-sleep');
  if (!active && blocker !== undefined) { powerSaveBlocker.stop(blocker); blocker = undefined; }
}

function trusted(event) { return win && event.sender === win.webContents; }

function registerIpc() {
  ipcMain.handle('jplay:init', (event) => {
    if (!trusted(event)) return null;
    return { status, settings, qualities: Object.keys(QUALITIES), version: app.getVersion() };
  });
  ipcMain.handle('settings:set', async (event, patch) => {
    if (!trusted(event) || !patch || typeof patch !== 'object') return settings;
    const before = { ...settings };
    if (typeof patch.name === 'string') {
      const n = patch.name.replace(/[\u0000-\u001f@.]/g, '').trim().slice(0, 40);
      settings.name = n || defaultName();
    }
    if (QUALITIES[patch.quality]) settings.quality = patch.quality;
    for (const k of ['fullscreenOnConnect', 'fitWindow', 'muted']) if (typeof patch[k] === 'boolean') settings[k] = patch[k];
    if (Number.isFinite(patch.volume)) settings.volume = Math.min(1, Math.max(0, patch.volume));
    writeJson(userFile('settings.json'), settings);
    if (receiver) receiver.volumeDb = volumeToDb(settings.volume, settings.muted);
    if (receiver && (before.name !== settings.name || before.quality !== settings.quality)) {
      applyQuality();
      await announce();
    }
    return settings;
  });
  ipcMain.handle('receiver:disconnect', (event) => { if (trusted(event) && receiver) receiver.disconnect(); });
  ipcMain.handle('receiver:restart', async (event) => { if (trusted(event) && receiver) await announce(); });
  ipcMain.handle('window:fullscreen', (event, value) => {
    if (!trusted(event)) return false;
    win.setFullScreen(value === undefined ? !win.isFullScreen() : Boolean(value));
    return win.isFullScreen();
  });
  ipcMain.handle('window:pin', (event, value) => {
    if (!trusted(event)) return false;
    win.setAlwaysOnTop(Boolean(value), 'floating');
    return win.isAlwaysOnTop();
  });
  ipcMain.handle('window:fit', (event, size) => {
    // Resize the window so the video fills it (keeps it inside the work area)
    if (!trusted(event) || !size || win.isFullScreen() || win.isMaximized()) return;
    const w = Number(size.width), h = Number(size.height), chrome = Number(size.chrome) || 0;
    const extra = Number(size.extraWidth) || 0;
    if (!(w > 0 && h > 0)) return;
    const bounds = win.getBounds();
    if (!preFitBounds) preFitBounds = bounds;
    const { workArea } = screen.getDisplayMatching(bounds);
    const [cw, ch] = win.getContentSize();
    const [ww, wh] = win.getSize();
    const frameW = ww - cw, frameH = wh - ch;
    const maxW = workArea.width * 0.92 - frameW - extra, maxH = workArea.height * 0.92 - frameH - chrome;
    const scale = Math.min(maxW / w, maxH / h, 1.5);
    const vw = Math.max(560 - extra, Math.round(w * scale));
    const vh = Math.round(h * scale);
    win.setContentSize(vw + extra, Math.max(420, vh + chrome), true);
    const nb = win.getBounds();
    const x = Math.min(Math.max(workArea.x, nb.x), workArea.x + workArea.width - nb.width);
    const y = Math.min(Math.max(workArea.y, nb.y), workArea.y + workArea.height - nb.height);
    win.setPosition(Math.round(x), Math.round(y));
  });
  ipcMain.handle('capture:image', async (event, data) => {
    if (!trusted(event) || !(data instanceof Uint8Array)) return null;
    const dir = captureFolder();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `JPlay ${stamp()}.png`);
    await fs.promises.writeFile(file, data);
    return file;
  });
  ipcMain.handle('record:start', (event, ext) => {
    if (!trusted(event) || recording) return null;
    const dir = captureFolder();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `JPlay ${stamp()}.${ext === 'mp4' ? 'mp4' : 'webm'}`);
    recording = { file, stream: fs.createWriteStream(file) };
    return file;
  });
  ipcMain.handle('record:chunk', (event, data) => {
    if (!trusted(event) || !recording || !(data instanceof Uint8Array)) return;
    recording.stream.write(Buffer.from(data));
  });
  ipcMain.handle('record:stop', (event) => {
    if (!trusted(event) || !recording) return null;
    const { file, stream } = recording;
    recording = null;
    return new Promise((resolve) => stream.end(() => resolve(file)));
  });
  ipcMain.handle('folder:open', (event, file) => {
    if (!trusted(event)) return;
    if (typeof file === 'string' && file.startsWith(captureFolder())) shell.showItemInFolder(file);
    else { fs.mkdirSync(captureFolder(), { recursive: true }); shell.openPath(captureFolder()); }
  });
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
}

function createWindow() {
  const locale = (!app.isPackaged && process.env.JPLAY_LOCALE) || app.getPreferredSystemLanguages()[0] || app.getLocale();
  win = new BrowserWindow({
    width: 1120, height: 720, minWidth: 560, minHeight: 420, backgroundColor: '#180e16', title: 'JPlay', show: false,
    autoHideMenuBar: true, icon: path.join(__dirname, '../src/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false, additionalArguments: [`--jplay-locale=${locale}`],
    },
  });
  win.setMenu(null);
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (url !== page) e.preventDefault(); });
  win.on('enter-full-screen', () => send('jplay:fullscreen', true));
  win.on('leave-full-screen', () => send('jplay:fullscreen', false));
  win.on('closed', () => { win = null; keepAwake(false); });
  win.loadURL(page);
  if (!app.isPackaged) win.webContents.on('console-message', (e) => log('renderer:', e.message));
  if (!app.isPackaged && process.env.JPLAY_SCREENSHOTS) {
    // Development only: JPLAY_SCREENSHOTS="seconds:file.png,seconds:file.png"
    for (const item of process.env.JPLAY_SCREENSHOTS.split(',')) {
      const [secs, file] = item.split(/:(.+)/);
      setTimeout(async () => {
        if (!win) return;
        const img = await win.webContents.capturePage();
        fs.writeFileSync(file, img.toPNG());
        console.log('[jplay] screenshot', file);
      }, Number(secs) * 1000);
    }
  }
  if (!app.isPackaged && process.env.JPLAY_CONTENT_SIZE) {
    // Development only: JPLAY_CONTENT_SIZE=1920x1080 in physical pixels (store screenshots)
    const [w, h] = process.env.JPLAY_CONTENT_SIZE.split('x').map(Number);
    const f = screen.getPrimaryDisplay().scaleFactor;
    win.setContentSize(Math.round(w / f), Math.round(h / f));
  }
  if (!app.isPackaged && process.env.JPLAY_FAKE_CLIENT) {
    // Development only: pretend a device is streaming (no video is received)
    setTimeout(() => { currentClient = { name: process.env.JPLAY_FAKE_CLIENT }; setStatus({ state: 'streaming', client: currentClient }); }, 3000);
  }
  if (!app.isPackaged && process.env.JPLAY_EVAL) setTimeout(() => win && win.webContents.executeJavaScript(process.env.JPLAY_EVAL).catch(() => {}), 4500);
  if (!app.isPackaged && process.env.JPLAY_QUIT_AFTER) setTimeout(() => app.quit(), Number(process.env.JPLAY_QUIT_AFTER) * 1000);
}

if (app.hasSingleInstanceLock()) {
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(false));
    settings = loadSettings();
    registerIpc();
    createWindow();
    await startReceiver();
  });
}

let quitting = false;
app.on('before-quit', async (e) => {
  if (quitting) return;
  quitting = true;
  e.preventDefault();
  try {
    if (receiver) receiver.close();
    if (responder) responder.stop();
    if (helper) { await helper.unregisterAll(); helper.stop(); }
  } finally {
    setTimeout(() => app.exit(0), 150);
  }
});
app.on('window-all-closed', () => app.quit());
