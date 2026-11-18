'use strict';
/**
 * Bridge for the Medium / Notion windows (remote sites). Exposes only what the injected
 * composer script needs — never the app's main API.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    simulateCtrlV: () => ipcRenderer.invoke('composer:key', 'ctrl-v'),
    simulateBackspace: () => ipcRenderer.invoke('composer:key', 'backspace'),
    simulateEnter: () => ipcRenderer.invoke('composer:key', 'enter'),
    simulateEscape: () => ipcRenderer.invoke('composer:key', 'escape'),
    getMediumData: () => ipcRenderer.invoke('composer:data'),
    getNotionData: () => ipcRenderer.invoke('composer:data'),
    writeImageToClipboard: (dataUrl) => ipcRenderer.invoke('composer:clipboard-image', dataUrl),
});
