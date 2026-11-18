'use strict';
/**
 * All IPC endpoints, grouped by domain. Handlers are thin: they validate input and delegate
 * to services. Nothing here blocks the event loop (no execSync / sync fs on hot paths).
 */
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { ipcMain, dialog, BrowserWindow, clipboard, nativeImage, shell, app } = require('electron');
const appConfig = require('../../app.config.js');
const { isInside } = require('./paths');
const { MediaStore } = require('./services/media-store');
const { chatCompletion } = require('./ai/chat');
const { fetchModels } = require('./ai/models');
const { translateText } = require('./ai/translate');
const tts = require('./ai/tts');

/**
 * @param {object} ctx  service container built in index.js
 */
function registerIpc(ctx) {
    const { paths, library, settings, designer, media, mediaTools, recorder, windows, composers, secureKeys, license, logger } = ctx;
    const handle = (channel, fn) => ipcMain.handle(channel, async (event, ...args) => {
        try { return await fn(event, ...args); } catch (e) {
            logger.error('[IPC] ' + channel + ' failed:', e);
            throw e;
        }
    });
    const winOf = (event) => BrowserWindow.fromWebContents(event.sender) || undefined;
    const readableRoots = () => [paths.userData, paths.temp, os.tmpdir()];
    /** Output paths the user picked in a save dialog (renderer may only write there or to temp). */
    const approvedOutputs = new Set();
    const writableOutput = (p) => !!p && (approvedOutputs.has(path.resolve(p)) || isInside(p, [paths.temp, os.tmpdir()]));

    // ---------------- app ----------------
    ipcMain.on('app:initial-lang', (event) => {
        const lang = settings.getOne('appLang', null);
        event.returnValue = lang === 'ar' || lang === 'en' ? lang : 'en';
    });
    handle('app:set-language', (_e, lang) => { if (lang === 'ar' || lang === 'en') settings.set({ appLang: lang }); return true; });
    handle('app:public-config', () => ({
        productName: appConfig.PRODUCT_NAME,
        appPublicUrl: appConfig.APP_PUBLIC_URL,
        supportEmail: appConfig.SUPPORT_EMAIL,
        authorName: appConfig.AUTHOR_NAME,
        authorSite: appConfig.AUTHOR_SITE,
        gumroadProductUrl: appConfig.GUMROAD_PRODUCT_URL,
        version: app.getVersion(),
    }));
    let brandLogoCache = null;
    handle('app:brand-logo', async () => {
        if (brandLogoCache == null) {
            try { brandLogoCache = 'data:image/png;base64,' + (await fsp.readFile(path.join(ctx.rendererRoot, 'assets', 'logo.png'))).toString('base64'); } catch (e) { brandLogoCache = ''; }
        }
        return brandLogoCache;
    });
    const openExternal = (url) => { if (/^(https?:|mailto:)/i.test(String(url))) shell.openExternal(String(url)); return true; };
    handle('app:open-external', (_e, url) => openExternal(url));
    ipcMain.on('app:open-external-send', (_e, url) => openExternal(url));

    // ---------------- navigation ----------------
    handle('nav:editor', (_e, guideId) => { windows.showEditor(guideId); return true; });
    handle('nav:dashboard', () => { windows.showDashboard(); return true; });

    // ---------------- library ----------------
    handle('library:list', () => library.list());
    handle('library:get', (_e, id) => library.get(id));
    handle('library:save', (_e, guide) => library.save(guide));
    ipcMain.on('library:save-sync', (event, guide) => {
        try { library.save(guide, { sync: true }); event.returnValue = true; } catch (e) {
            logger.error('[IPC] library:save-sync failed:', e);
            event.returnValue = false;
        }
    });
    handle('library:delete', (_e, id) => library.delete(id));

    // ---------------- settings / designer ----------------
    handle('settings:get', (_e, keys) => settings.get(keys));
    handle('settings:set', (_e, obj) => { settings.set(obj); return true; });
    handle('settings:remove', (_e, keys) => { settings.remove(keys); return true; });
    handle('designer:get', (_e, guideId) => designer.get(guideId));
    handle('designer:save', (_e, guideId, doc) => designer.save(guideId, doc));
    ipcMain.on('designer:save-sync', (event, guideId, doc) => {
        try { event.returnValue = designer.save(guideId, doc); } catch (e) { logger.error('[IPC] designer:save-sync', e); event.returnValue = false; }
    });

    // ---------------- media ----------------
    handle('media:to-data-url', (_e, url) => media.toDataUrl(url));

    // ---------------- recording ----------------
    handle('recording:start', async (_e, opts) => {
        if (recorder.isRecording) return false;
        windows.hideMainForRecording();
        return recorder.start(opts || {});
    });
    handle('recording:pause', () => recorder.pause());
    handle('recording:resume', () => recorder.resume());
    handle('recording:stop', async () => {
        const { guideId } = await recorder.stop();
        windows.restoreMainAfterRecording();
        if (guideId) windows.showEditor(guideId); else windows.showDashboard();
        return true;
    });

    // ---------------- files / export ----------------
    handle('file:select-save-path', async (event, opts = {}) => {
        const r = await dialog.showSaveDialog(winOf(event), {
            title: opts.title || 'Save',
            defaultPath: opts.defaultPath || path.join(app.getPath('documents'), 'export'),
            filters: opts.filters || [{ name: 'All Files', extensions: ['*'] }],
        });
        if (r.canceled || !r.filePath) return null;
        approvedOutputs.add(path.resolve(r.filePath));
        return r.filePath;
    });
    handle('file:save-text', async (event, { content, defaultName, filters, inlineMedia } = {}) => {
        const r = await dialog.showSaveDialog(winOf(event), {
            title: 'Save',
            defaultPath: path.join(app.getPath('documents'), String(defaultName || 'export.html').replace(/[\\/:*?"<>|]/g, '_')),
            filters: filters || [{ name: 'HTML', extensions: ['html'] }, { name: 'All Files', extensions: ['*'] }],
        });
        if (r.canceled || !r.filePath) return null;
        // Exports must be self-contained: inline any steptut:// media references.
        const text = inlineMedia === false ? String(content) : await media.inlineUrls(String(content));
        await fsp.writeFile(r.filePath, text, 'utf8');
        return r.filePath;
    });
    handle('file:temp-path', (_e, name) => mediaTools.tempPath(name));
    handle('file:read-base64', async (_e, filePath) => {
        if (!filePath || !isInside(filePath, readableRoots())) return null;
        const mimeMap = { '.gif': 'image/gif', '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
        try {
            const buf = await fsp.readFile(filePath);
            if (isInside(filePath, [paths.temp])) fsp.unlink(filePath).catch(() => { });
            return 'data:' + (mimeMap[path.extname(filePath).toLowerCase()] || 'application/octet-stream') + ';base64,' + buf.toString('base64');
        } catch (e) { return null; }
    });
    handle('clipboard:write-html', async (_e, { html, text } = {}) => {
        clipboard.write({ html: await media.inlineUrls(String(html || '')), text: String(text || '') });
        return true;
    });
    handle('export:article-pdf', async (event, { html, suggestedName } = {}) => {
        if (!html) return { error: 'no content' };
        const tmp = mediaTools.tempPath('article.html');
        let win = null;
        try {
            await fsp.writeFile(tmp, await media.inlineUrls(String(html)), 'utf8');
            win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
            await win.loadFile(tmp);
            const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } });
            const r = await dialog.showSaveDialog(winOf(event), { defaultPath: suggestedName || 'article.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
            if (r.canceled || !r.filePath) return { canceled: true };
            await fsp.writeFile(r.filePath, pdf);
            return { ok: true, filePath: r.filePath };
        } catch (e) {
            logger.error('[Export] article PDF failed:', e.message);
            return { error: e.message };
        } finally {
            if (win && !win.isDestroyed()) win.destroy();
            fsp.unlink(tmp).catch(() => { });
        }
    });

    // ---------------- composers (Medium / Notion) ----------------
    handle('composer:open', (_e, kind, data) => composers.open(kind, data));
    handle('composer:data', (event) => composers.dataFor(event.sender.id));
    handle('composer:key', (event, action) => composers.sendKey(event.sender, action));
    handle('composer:clipboard-image', async (_e, dataUrl) => {
        const src = MediaStore.isMediaUrl(dataUrl) ? await media.toDataUrl(dataUrl) : dataUrl;
        clipboard.writeImage(nativeImage.createFromDataURL(String(src)));
        return true;
    });

    // ---------------- video ----------------
    handle('video:encode-frames', (_e, opts = {}) => {
        if (!writableOutput(opts.outputPath)) return { success: false, error: 'Output path not allowed' };
        return mediaTools.encodeFrames(opts);
    });
    handle('video:extract-clip', (_e, opts = {}) => {
        if (opts.outputPath && !writableOutput(opts.outputPath)) opts.outputPath = null;
        return mediaTools.extractClip(opts);
    });
    handle('video:extract-frame', (_e, videoPath, ts, maxWidth) => mediaTools.extractFrame(videoPath, ts, maxWidth));
    handle('video:save', async (event, srcPath, defaultName, blurRegions) => {
        if (!srcPath || !fs.existsSync(srcPath)) return null;
        const ext = path.extname(srcPath).toLowerCase();
        const filters = ext === '.mkv'
            ? [{ name: 'Matroska Video', extensions: ['mkv'] }, { name: 'MP4 Video', extensions: ['mp4'] }]
            : [{ name: 'MP4 Video', extensions: ['mp4'] }, { name: 'Matroska Video', extensions: ['mkv'] }];
        const r = await dialog.showSaveDialog(winOf(event), { title: 'Save video', defaultPath: defaultName || ('video' + ext), filters });
        if (r.canceled || !r.filePath) return null;
        try { return await mediaTools.exportVideo(srcPath, r.filePath, blurRegions); } catch (e) {
            logger.error('[Video] save failed:', e.message);
            return null;
        }
    });

    // ---------------- AI / translation / TTS ----------------
    handle('ai:translate', (_e, text, from, to) => translateText(text, from, to));
    handle('ai:chat', async (event, opts = {}) => {
        // Screenshots are referenced by steptut:// URL in the renderer; providers need base64.
        if (Array.isArray(opts.messages)) opts.messages = await media.inlineDeep(opts.messages);
        return chatCompletion(event, opts);
    });
    handle('ai:models', (_e, opts) => fetchModels(opts || {}));
    handle('keys:get', (_e, provider) => secureKeys.get(String(provider)));
    handle('keys:set', (_e, provider, key) => secureKeys.set(String(provider), key));
    handle('tts:voices', (_e, opts) => tts.listVoices(opts || {}));
    handle('tts:generate', (_e, opts) => tts.generate(opts || {}));
    handle('tts:status', () => tts.status());
    handle('tts:attach', (_e, opts = {}) => {
        if (!writableOutput(opts.outputPath)) return { error: 'Output path not allowed' };
        return mediaTools.attachVoiceover(opts);
    });

    // ---------------- license ----------------
    handle('license:verify', (_e, key) => license.verify(key, true));
    ipcMain.on('license:activated', async (_e, key) => {
        await license.save(key, {});
        windows.closeLicense();
        windows.showDashboard();
    });
}

module.exports = { registerIpc };
