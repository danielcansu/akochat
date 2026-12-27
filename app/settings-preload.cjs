const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settings', {
  state: () => ipcRenderer.invoke('settings-state'),
  onState: (listener) => ipcRenderer.on('state', (_event, state) => listener(state)),
  save: (keys) => ipcRenderer.invoke('settings-save', keys),
  look: (look) => ipcRenderer.send('settings-look', look),
  report: () => ipcRenderer.invoke('report'),
  open: (name) => ipcRenderer.send('settings-open', name),
});
