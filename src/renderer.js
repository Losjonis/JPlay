(function () {
  const { t, apply } = window.JPlayI18n;
  const api = window.jplay;
  const $ = (id) => document.getElementById(id);
  const all = (sel) => [...document.querySelectorAll(sel)];

  const stage = $('stage');
  const canvas = $('screen');
  const pill = $('status-pill');
  let settings = {};
  let status = {};
  let live = false;
  let fitted = false;
  let toastTimer = null;
  let recorder = null;
  let recTimer = null;

  const video = new window.JPlayPlayer.VideoPlayer(canvas, {
    onSize: (w, h) => {
      $('stream-info').textContent = `${w} × ${h}`;
      if (settings.fitWindow && !fitted) fitWindow();
      fitted = true;
    },
    onError: () => toast(t('Este equipo no puede decodificar el vídeo recibido')),
  });
  const audio = new window.JPlayPlayer.AudioPlayer();

  // ---------- status ----------
  function deviceLabel(client) {
    return (client && client.name) || t('un dispositivo');
  }

  function render() {
    const s = status.state;
    pill.dataset.state = s;
    let text = t('Iniciando…');
    if (s === 'ready') text = t('Listo · {name}', { name: status.name });
    else if (s === 'connecting') text = t('Conectando con {device}…', { device: deviceLabel(status.client) });
    else if (s === 'streaming') text = t('Conectado · {device}', { device: deviceLabel(status.client) });
    else if (s === 'no-network') text = t('Sin red');
    else if (s === 'error') text = t('Error al iniciar');
    $('status-text').textContent = text;
    pill.title = text;

    $('step-name').textContent = status.name || settings.name || 'JPlay';
    let net = '';
    if (s === 'no-network') net = t('Conecta el ordenador a una red Wi-Fi o por cable');
    else if (s === 'error') net = status.error === 'port' ? t('El puerto de red está ocupado. Cierra otras apps AirPlay y reinicia JPlay.') : t('Falta el componente jplay-helper.exe');
    else if (status.address) net = t('Red {ip}', { ip: status.address });
    if (status.discovery === 'error') net += ` · ${t('No se pudo anunciar en la red')}`;
    $('network-line').textContent = net;
    $('discovery-info').textContent = status.discovery === 'windows' ? t('Anuncio: servicio mDNS de Windows')
      : status.discovery === 'builtin' ? t('Anuncio: respondedor integrado')
        : status.discovery === 'error' ? t('No se pudo anunciar en la red') : '';

    const connected = s === 'connecting' || s === 'streaming';
    $('idle').hidden = connected;
    $('connecting').hidden = s !== 'connecting';
    $('connecting-text').textContent = text;
    canvas.hidden = s !== 'streaming';
    stage.classList.toggle('live', s === 'streaming');
    $('status-dot').classList.toggle('on', s === 'streaming');
    $('device-name').textContent = connected ? deviceLabel(status.client) : t('Sin conexión');
    if (!connected) $('stream-info').textContent = '';
    $('overlay-name').textContent = deviceLabel(status.client);
    for (const b of all('[data-action=image],[data-action=record],[data-action=fit]')) b.disabled = s !== 'streaming';
    all('[data-action=disconnect]').forEach((b) => { b.disabled = !connected; });
    live = s === 'streaming';
  }

  // ---------- receiver events ----------
  api.on('jplay:status', (s) => {
    const was = status.state;
    status = s;
    if (s.state === 'connecting' && was !== 'connecting') { fitted = false; audio.start(); }
    render();
  });
  api.on('jplay:video-config', async (cfg) => {
    $('paused').hidden = !cfg.suspended;
    if (cfg.suspended) return;
    if (status.state !== 'streaming') { status = { ...status, state: 'streaming' }; render(); }
    await video.configure(cfg);
  });
  api.on('jplay:video-frame', (f) => { $('paused').hidden = true; video.push(f); });
  api.on('jplay:video-stopped', () => { video.reset(); });
  api.on('jplay:audio', (pcm) => audio.push(pcm));
  api.on('jplay:audio-format', () => audio.reset());
  api.on('jplay:volume', (db) => audio.setRemoteDb(db));
  api.on('jplay:disconnected', () => {
    console.info('session stats: frames drawn', video.frames, 'audio', audio.ctx ? audio.ctx.state : 'none', 'audio frames', audio.node ? 'worklet ok' : 'no worklet');
    stopRecording();
    video.clear();
    audio.reset();
    $('paused').hidden = true;
    toast(t('Desconectado'));
  });
  api.on('jplay:fullscreen', (on) => {
    document.body.classList.toggle('fullscreen', on);
    for (const b of all('[data-action=fullscreen] svg')) window.JPlayIcons.paint(b, on ? 'fullscreen-exit' : 'fullscreen');
    if (on) showOverlay();
  });

  // ---------- controls ----------
  function setVolume(v, persist = true) {
    settings.volume = v;
    for (const r of all('[data-volume]')) r.value = Math.round(v * 100);
    $('volume-label').textContent = `${Math.round(v * 100)}%`;
    audio.setLocal(v, settings.muted);
    if (persist) api.setSettings({ volume: v });
  }
  function setMuted(m, persist = true) {
    settings.muted = m;
    audio.setLocal(settings.volume, m);
    for (const b of all('.mute-btn')) {
      b.classList.toggle('muted', m);
      window.JPlayIcons.paint(b.querySelector('svg'), m ? 'volume-off' : 'volume');
      b.title = m ? t('Activar sonido · M') : t('Silenciar · M');
    }
    if (persist) api.setSettings({ muted: m });
  }

  function fitWindow() {
    if (!video.width) return;
    const chrome = document.body.classList.contains('fullscreen') ? 0 : 56 + 48;
    const panel = $('settings-panel').hidden ? 0 : 300;
    api.fitWindow({ width: video.width + 0, height: video.height, chrome, extraWidth: panel });
  }

  async function captureImage() {
    if (!live || !video.width) return;
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) return;
    const file = await api.saveImage(new Uint8Array(await blob.arrayBuffer()));
    if (file) toast(t('Imagen guardada'), file);
  }

  async function toggleRecording() {
    if (recorder) { stopRecording(); return; }
    if (!live) return;
    await audio.start();
    const stream = canvas.captureStream(60);
    if (audio.stream) for (const tr of audio.stream.getAudioTracks()) stream.addTrack(tr);
    const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
    const mimeType = types.find((m) => MediaRecorder.isTypeSupported(m));
    let rec;
    try { rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 16_000_000 }); } catch { toast(t('No se pudo grabar')); return; }
    const file = await api.recordStart(mimeType.startsWith('video/mp4') ? 'mp4' : 'webm');
    if (!file) return;
    let pending = Promise.resolve();
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      pending = pending.then(async () => api.recordChunk(new Uint8Array(await e.data.arrayBuffer())));
    };
    rec.onstop = async () => {
      await pending;
      const saved = await api.recordStop();
      if (saved) toast(t('Vídeo guardado'), saved);
    };
    rec.start(1000);
    recorder = rec;
    const started = Date.now();
    $('rec-badge').hidden = false;
    const tick = () => {
      const s = Math.floor((Date.now() - started) / 1000);
      $('rec-time').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    };
    tick();
    recTimer = setInterval(tick, 500);
    for (const b of all('.record-btn')) { b.classList.add('active'); b.title = t('Detener grabación · R'); }
  }

  function stopRecording() {
    if (!recorder) return;
    const rec = recorder;
    recorder = null;
    clearInterval(recTimer);
    $('rec-badge').hidden = true;
    for (const b of all('.record-btn')) { b.classList.remove('active'); b.title = t('Grabar vídeo · R'); }
    try { rec.stop(); } catch { /* already stopped */ }
  }

  function toast(message, file) {
    const el = $('toast');
    el.textContent = message;
    if (file) {
      const b = document.createElement('button');
      b.textContent = t('Mostrar');
      b.onclick = () => api.openFolder(file);
      el.append(b);
    }
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3800);
  }

  // overlay in full screen: appears on mouse move, hides after a moment
  let overlayTimer = null;
  function showOverlay() {
    $('overlay').classList.add('show');
    document.body.classList.remove('hide-cursor');
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(() => {
      if ($('overlay').matches(':hover')) return showOverlay();
      $('overlay').classList.remove('show');
      document.body.classList.add('hide-cursor');
    }, 2500);
  }
  document.addEventListener('mousemove', () => { if (document.body.classList.contains('fullscreen')) showOverlay(); });

  const actions = {
    image: captureImage,
    record: toggleRecording,
    mute: () => setMuted(!settings.muted),
    fit: fitWindow,
    fullscreen: () => api.fullscreen(),
    'exit-fullscreen': () => api.fullscreen(false),
    disconnect: () => api.disconnect(),
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    if (b && !b.disabled && actions[b.dataset.action]) actions[b.dataset.action]();
  });
  for (const r of all('[data-volume]')) {
    r.addEventListener('input', () => setVolume(r.value / 100, false));
    r.addEventListener('change', () => setVolume(r.value / 100, true));
  }
  stage.addEventListener('dblclick', () => { if (live) api.fullscreen(); });

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input[type=text],select,dialog') || e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.code;
    if (k === 'KeyF') api.fullscreen();
    else if (k === 'Escape' && document.body.classList.contains('fullscreen')) api.fullscreen(false);
    else if (k === 'KeyM') setMuted(!settings.muted);
    else if (k === 'KeyP') captureImage();
    else if (k === 'KeyR') toggleRecording();
    else return;
    e.preventDefault();
  });

  // ---------- settings panel ----------
  function openSettings(open, focusName) {
    $('settings-panel').hidden = !open;
    $('settings-btn').setAttribute('aria-expanded', String(open));
    if (open && focusName) { $('name-input').focus(); $('name-input').select(); }
  }
  $('settings-btn').onclick = () => openSettings($('settings-panel').hidden);
  $('close-settings').onclick = () => openSettings(false);
  $('rename-btn').onclick = () => openSettings(true, true);
  async function saveName() {
    const name = $('name-input').value.trim();
    if (!name || name === settings.name) return;
    settings = await api.setSettings({ name });
    $('name-input').value = settings.name;
    toast(t('Nombre guardado'));
  }
  $('name-save').onclick = saveName;
  $('name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveName(); });
  $('quality').onchange = async () => { settings = await api.setSettings({ quality: $('quality').value }); };
  function applyLanguage() {
    window.JPlayI18n.setLanguage('auto');
    setMuted(settings.muted, false);
    for (const b of all('.record-btn')) b.title = recorder ? t('Detener grabación · R') : t('Grabar vídeo · R');
    render();
  }
  $('fit-window').onchange = async () => { settings = await api.setSettings({ fitWindow: $('fit-window').checked }); };
  $('fullscreen-connect').onchange = async () => { settings = await api.setSettings({ fullscreenOnConnect: $('fullscreen-connect').checked }); };
  $('pin').onchange = async () => { $('pin').checked = await api.pin($('pin').checked); };
  $('open-captures').onclick = () => api.openFolder();
  $('reannounce').onclick = () => api.restart();
  $('help-btn').onclick = () => $('help-dialog').showModal();
  $('close-help').onclick = () => $('help-dialog').close();

  // ---------- init ----------
  (async () => {
    const init = await api.init();
    settings = init.settings;
    status = init.status;
    $('version').textContent = init.version;
    $('name-input').value = settings.name;
    $('quality').value = settings.quality;
    $('fit-window').checked = settings.fitWindow;
    $('fullscreen-connect').checked = settings.fullscreenOnConnect;
    setVolume(settings.volume, false);
    applyLanguage();
    render();
  })();
})();
