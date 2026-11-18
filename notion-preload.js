const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    simulateCtrlV: () => ipcRenderer.invoke('simulate-action', 'ctrl-v'),
    simulateBackspace: () => ipcRenderer.invoke('simulate-action', 'backspace'),
    simulateEnter: () => ipcRenderer.invoke('simulate-action', 'enter'),
    simulateEscape: () => ipcRenderer.invoke('simulate-action', 'escape'),
    getNotionData: () => ipcRenderer.invoke('get-notion-data'),
    writeImageToClipboard: (dataUrl) => ipcRenderer.invoke('write-image-clipboard', dataUrl)
});
