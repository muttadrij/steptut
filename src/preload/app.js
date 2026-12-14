'use strict';
/**
 * Bridge for the app's own pages (dashboard, editor, designer, widget).
 * Runs sandboxed: only `contextBridge` / `ipcRenderer` are used.
 */
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
/** Subscribe to a main→renderer event; returns an unsubscribe function. */
const on = (channel, callback) => {
    const handler = (_event, value) => callback(value);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
};

let initialLang = 'en';
try { initialLang = ipcRenderer.sendSync('app:initial-lang') || 'en'; } catch (e) { /* default */ }

contextBridge.exposeInMainWorld('electronAPI', {
    // ---- app / navigation ----
    initialLang,
    setLanguage: (lang) => invoke('app:set-language', lang),
    getPublicConfig: () => invoke('app:public-config'),
    getBrandLogoDataUrl: () => invoke('app:brand-logo'),
    openEditor: (guideId) => invoke('nav:editor', guideId || null),
    openDashboard: () => invoke('nav:dashboard'),
    openExternalUrl: (url) => invoke('app:open-external', url),
    /** steptut:// URL that streams a local recording (supports seeking). */
    fileUrl: (absPath) => 'steptut://app/file?p=' + encodeURIComponent(String(absPath || '')),

    // ---- library (guides) ----
    listGuides: () => invoke('library:list'),
    getGuide: (id) => invoke('library:get', id),
    saveGuide: (guide) => invoke('library:save', guide),
    /** Synchronous save — only for window unload, when async IPC would be cut off. */
    saveGuideSync: (guide) => ipcRenderer.sendSync('library:save-sync', guide),
    deleteGuide: (id) => invoke('library:delete', id),

    // ---- settings / designer ----
    getSettings: (keys) => invoke('settings:get', keys),
    setSettings: (obj) => invoke('settings:set', obj),
    removeSettings: (keys) => invoke('settings:remove', keys),
    getDesigner: (guideId) => invoke('designer:get', guideId),
    saveDesigner: (guideId, doc) => invoke('designer:save', guideId, doc),
    saveDesignerSync: (guideId, doc) => ipcRenderer.sendSync('designer:save-sync', guideId, doc),

    // ---- media ----
    mediaToDataUrl: (url) => invoke('media:to-data-url', url),

    // ---- recording ----
    startRecording: (opts) => invoke('recording:start', opts || {}),
    continueRecording: (opts) => invoke('recording:start', opts || {}),
    pauseRecording: () => invoke('recording:pause'),
    resumeRecording: () => invoke('recording:resume'),
    stopRecording: () => invoke('recording:stop'),
    onRecordingStep: (cb) => on('recording-step', cb),
    onRecordingInit: (cb) => on('recording-init', cb),
    onRecordingPaused: (cb) => on('recording-paused', cb),
    onRecordingError: (cb) => on('recording-error', cb),

    // ---- files / export ----
    selectSavePath: (opts) => invoke('file:select-save-path', opts || {}),
    saveTextFile: (opts) => invoke('file:save-text', opts),
    getTempPath: (name) => invoke('file:temp-path', name),
    readFileBase64: (filePath) => invoke('file:read-base64', filePath),
    writeClipboardHtml: (opts) => invoke('clipboard:write-html', opts),
    articleExportPdf: (opts) => invoke('export:article-pdf', opts),
    openMediumComposer: (data) => invoke('composer:open', 'medium', data),
    openNotionComposer: (data) => invoke('composer:open', 'notion', data),

    // ---- video ----
    exportFfmpeg: (opts) => invoke('video:encode-frames', opts),
    extractVideoClip: (opts) => invoke('video:extract-clip', opts),
    extractVideoFrame: (videoPath, timestampMs, maxWidth) => invoke('video:extract-frame', videoPath, timestampMs, maxWidth),
    saveVideoFile: (srcPath, defaultName, blurRegions) => invoke('video:save', srcPath, defaultName, blurRegions),

    // ---- AI / translation / TTS ----
    translateText: (text, from, to) => invoke('ai:translate', text, from, to),
    aiChatCompletion: (opts) => invoke('ai:chat', opts),
    onAiArticleStream: (cb) => on('ai-article-stream', cb),
    fetchAiModels: (opts) => invoke('ai:models', opts),
    saveSecureKey: (provider, key) => invoke('keys:set', provider, key),
    getSecureKey: (provider) => invoke('keys:get', provider),
    ttsListVoices: (opts) => invoke('tts:voices', opts),
    ttsGenerate: (opts) => invoke('tts:generate', opts),
    voiceoverAttach: (opts) => invoke('tts:attach', opts),
    voiceoverStatus: () => invoke('tts:status'),
});
