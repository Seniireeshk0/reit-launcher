const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('reitOverlayAPI', {
  onPayload: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('overlay:payload', handler);
    return () => ipcRenderer.removeListener('overlay:payload', handler);
  },
  onHide: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('overlay:hide', handler);
    return () => ipcRenderer.removeListener('overlay:hide', handler);
  },
  getPayload: () => ipcRenderer.invoke('overlay:getPayload'),
  action: (payload) => ipcRenderer.send('overlay:clientAction', payload)
});
