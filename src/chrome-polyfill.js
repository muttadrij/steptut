/**
 * Maps chrome.storage.local to the main-process store (steptut-data.json).
 * Data is real persistence, not an in-memory mock — large guides still load/save as one JSON blob.
 */
window.chrome = window.chrome || {};

window.chrome.runtime = {
    getURL: (path) => path,
    sendMessage: (msg, cb) => {
        return new Promise((resolve) => {
            if (msg.action === 'exportPdf' || msg.action === 'exportHtml') {
                window.electronAPI.openExport().then(() => {
                    if (cb) cb({ ok: true });
                    resolve({ ok: true });
                });
            } else if (msg.action === 'openDesigner') {
                window.location.href = 'designer.html' + (window.location.search || '');
                if (cb) cb({ ok: true });
                resolve({ ok: true });
            } else if (msg.action === 'saveProject') {
                window.electronAPI.saveProject(msg.data).then(() => {
                    if (cb) cb({ ok: true });
                    resolve({ ok: true });
                });
            } else {
                const res = { ok: true };
                if (cb) cb(res);
                resolve(res);
            }
        });
    },
    onMessage: {
        addListener: (cb) => { console.log('Mock runtime.onMessage.addListener'); }
    }
};

let storageChain = Promise.resolve();

window.chrome.storage = {
    onChanged: {
        addListener: (cb) => { console.log('Mock storage.onChanged.addListener'); }
    },
    local: {
        get: (keys, cb) => {
            return new Promise((resolve) => {
                storageChain = storageChain.then(async () => {
                    let data = await window.electronAPI.getGlobalSteps() || {};
                    console.log('[Polyfill] storage.get called. keys:', keys);

                    // If "continue recording" is active, skip pulling recorded data —
                    // the editor's loadGuide() handles appending steps directly.
                    if (!data.continueGuideId) {
                        const recSteps = await window.electronAPI.getRecordedData();
                        console.log('[Polyfill] getRecordedData returned:', recSteps ? recSteps.length : 0, 'steps');

                        if (recSteps && recSteps.length > 0) {
                            if (!data.currentRecording) {
                                data.currentRecording = {
                                    id: Date.now().toString(),
                                    name: 'شرح جديد (' + new Date().toLocaleTimeString('ar-EG') + ')',
                                    steps: []
                                };
                            }
                            data.currentRecording.steps = data.currentRecording.steps.concat(recSteps);
                            await window.electronAPI.saveGlobalSteps(data);
                        }
                    } else {
                        console.log('[Polyfill] continueGuideId set — skipping getRecordedData (editor handles it)');
                    }

                    let result = {};
                    if (keys === null) {
                        result = data;
                    } else if (typeof keys === 'string') {
                        result[keys] = data[keys];
                    } else if (Array.isArray(keys)) {
                        keys.forEach(k => {
                            if (data[k] !== undefined) result[k] = data[k];
                        });
                    } else if (typeof keys === 'object' && keys !== null) {
                        for (let k in keys) {
                            result[k] = data[k] !== undefined ? data[k] : keys[k];
                        }
                    }

                    console.log('[Polyfill] Resolving storage.get with:', Object.keys(result));
                    if (cb) cb(result);
                    resolve(result);
                });
            });
        },
        set: (obj, cb) => {
            return new Promise((resolve) => {
                storageChain = storageChain.then(async () => {
                    let data = await window.electronAPI.getGlobalSteps() || {};
                    Object.assign(data, obj);
                    await window.electronAPI.saveGlobalSteps(data);
                    if (cb) cb();
                    resolve();
                });
            });
        },
        remove: (keys, cb) => {
            return new Promise((resolve) => {
                storageChain = storageChain.then(async () => {
                    let data = await window.electronAPI.getGlobalSteps() || {};
                    if (typeof keys === 'string') {
                        delete data[keys];
                    } else if (Array.isArray(keys)) {
                        keys.forEach(k => delete data[k]);
                    }
                    await window.electronAPI.saveGlobalSteps(data);
                    if (cb) cb();
                    resolve();
                });
            });
        },
        clear: (cb) => {
            return new Promise((resolve) => {
                storageChain = storageChain.then(async () => {
                    await window.electronAPI.saveGlobalSteps({});
                    if (cb) cb();
                    resolve();
                });
            });
        }
    }
};
