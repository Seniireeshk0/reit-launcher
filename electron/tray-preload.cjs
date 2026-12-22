const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('reitTrayAPI', {
  onState: (cb) => {
    const handler = (_event, state) => cb(state);
    ipcRenderer.on('tray-popup:state', handler);
    return () => ipcRenderer.removeListener('tray-popup:state', handler);
  },
  getState: () => ipcRenderer.invoke('tray-popup:getState'),
  action: (payload) => ipcRenderer.send('tray-popup:action', payload),
  closePopup: () => ipcRenderer.send('tray-popup:close')
});
