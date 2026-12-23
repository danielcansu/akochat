const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('akochat', {
  onCaption: (listener) => ipcRenderer.on('caption', (_event, message) => listener(message.caption)),
  onStatus: (listener) => ipcRenderer.on('status', (_event, message) => listener(message.text)),
  onState: (listener) => ipcRenderer.on('state', (_event, state) => listener(state)),
  correct: (wrong, right, always) => ipcRenderer.invoke('correct', { wrong, right, always }),
  settings: () => ipcRenderer.send('settings'),
  lock: () => ipcRenderer.send('lock'),
  font: (step) => ipcRenderer.send('font', step),
  opacity: (step) => ipcRenderer.send('opacity', step),
  resize: (width, height) => ipcRenderer.send('resize', { width, height }),
});
