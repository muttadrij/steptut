const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    simulateCtrlV: () => ipcRenderer.invoke('simulate-action', 'ctrl-v'),
    simulateBackspace: () => ipcRenderer.invoke('simulate-action', 'backspace'),
    getMediumData: () => ipcRenderer.invoke('get-medium-data'),
    writeImageToClipboard: (dataUrl) => ipcRenderer.invoke('write-image-clipboard', dataUrl)
});
