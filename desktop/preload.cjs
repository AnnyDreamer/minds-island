const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('companion', {
  open: () => ipcRenderer.send('island:open'),
  menu: () => ipcRenderer.send('island:menu'),
  togglePassthrough: () => ipcRenderer.send('island:toggle-passthrough'),
  move: (x, y) => ipcRenderer.send('island:move', x, y),
  onSelect: callback => ipcRenderer.on('island:select', (_, id) => callback(id)),
  ready: islands => ipcRenderer.send('island:ready', islands),
});
