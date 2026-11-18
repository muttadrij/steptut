const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    verifyLicense: (key) => ipcRenderer.invoke('verify-license', key),
    licenseActivated: (key) => ipcRenderer.send('license-activated', key),
    openExternal: (url) => ipcRenderer.send('open-external', url),
    getPublicConfig: () => ipcRenderer.invoke('get-public-config')
});
