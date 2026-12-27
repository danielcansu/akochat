const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('akochat', {
  onCaption: (listener) => ipcRenderer.on('caption', (_event, message) => listener(message.caption)),
  onSpeaking: (listener) => ipcRenderer.on('speaking', (_event, message) => listener(message.speaking)),
  onSilence: (listener) => ipcRenderer.on('silence', () => listener()),
  onStatus: (listener) => ipcRenderer.on('status', (_event, message) => listener(message.text, message.problem)),
  onState: (listener) => ipcRenderer.on('state', (_event, state) => listener(state)),
  correct: (wrong, right, always) => ipcRenderer.invoke('correct', { wrong, right, always }),
  correctTexts: (texts) => ipcRenderer.invoke('correct-texts', texts),
  isCommon: (text) => ipcRenderer.invoke('is-common', text),
  report: () => ipcRenderer.invoke('report'),
  settings: () => ipcRenderer.send('settings'),
  lock: () => ipcRenderer.send('lock'),
  resize: (width, height) => ipcRenderer.send('resize', { width, height }),
});
