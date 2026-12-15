'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const localeArg = process.argv.find((a) => a.startsWith('--jplay-locale='));
const channels = ['jplay:status', 'jplay:video-config', 'jplay:video-frame', 'jplay:video-stopped', 'jplay:audio',
  'jplay:audio-format', 'jplay:volume', 'jplay:disconnected', 'jplay:fullscreen'];

contextBridge.exposeInMainWorld('jplay', {
  locale: localeArg ? localeArg.split('=')[1] : 'es',
  init: () => ipcRenderer.invoke('jplay:init'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  disconnect: () => ipcRenderer.invoke('receiver:disconnect'),
  restart: () => ipcRenderer.invoke('receiver:restart'),
  fullscreen: (value) => ipcRenderer.invoke('window:fullscreen', value),
  pin: (value) => ipcRenderer.invoke('window:pin', value),
  fitWindow: (size) => ipcRenderer.invoke('window:fit', size),
  saveImage: (data) => ipcRenderer.invoke('capture:image', data),
  recordStart: (ext) => ipcRenderer.invoke('record:start', ext),
  recordChunk: (data) => ipcRenderer.invoke('record:chunk', data),
  recordStop: () => ipcRenderer.invoke('record:stop'),
  openFolder: (file) => ipcRenderer.invoke('folder:open', file),
  on: (channel, callback) => {
    if (!channels.includes(channel)) return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});
