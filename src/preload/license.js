'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    verifyLicense: (key) => ipcRenderer.invoke('license:verify', key),
    licenseActivated: (key) => ipcRenderer.send('license:activated', key),
    openExternal: (url) => ipcRenderer.send('app:open-external-send', url),
    getPublicConfig: () => ipcRenderer.invoke('app:public-config'),
});
