'use strict';
/**
 * Steptut — main process entry.
 *
 * Composition root: builds the services, registers the protocol and IPC, then shows either the
 * license dialog or the dashboard. See ARCHITECTURE.md for the overall design.
 */
const path = require('path');
const fs = require('fs');
const electron = require('electron');
const { app, protocol, nativeImage, safeStorage, dialog } = electron;

const { createPaths } = require('./paths');
const logger = require('./logger');
const { registerPrivileged, handleProtocol } = require('./protocol');

// Test / portable override for the data directory (must happen before 'ready').
if (process.env.STEPTUT_USER_DATA) app.setPath('userData', path.resolve(process.env.STEPTUT_USER_DATA));
registerPrivileged(protocol);

const DEV_MODE = !app.isPackaged && /^(1|true)$/i.test(String(process.env.STEPTUT_DEV || ''));
const ROOT = path.join(__dirname, '..', '..');
const RENDERER_ROOT = path.join(__dirname, '..', 'renderer');

function resolveAppIcon() {
    const packaged = path.join(process.resourcesPath || '', 'app-icon.png');
    const dev = path.join(ROOT, 'build', 'icon.png');
    if (app.isPackaged && fs.existsSync(packaged)) return packaged;
    if (fs.existsSync(dev)) return dev;
    return undefined;
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        const w = ctx && ctx.windows && ctx.windows.main;
        if (w && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
    });
    app.whenReady().then(boot).catch((e) => {
        logger.error('[Boot] fatal:', e);
        dialog.showErrorBox('Steptut', 'Failed to start: ' + (e && e.message));
        app.quit();
    });
}

/** @type {any} */
let ctx = null;

async function boot() {
    const paths = createPaths(app.getPath('userData'));
    logger.init(paths.logs);
    logger.info('[Boot] Steptut', app.getVersion(), 'electron', process.versions.electron, process.platform);

    const { Database } = require('./services/db');
    const { MediaStore } = require('./services/media-store');
    const { Library } = require('./services/library');
    const { Settings, DesignerStore } = require('./services/settings');
    const { migrateLegacyStore } = require('./services/legacy-migration');
    const { MediaTools } = require('./services/media-tools');
    const { Recorder } = require('./services/recorder');
    const { SecureKeys } = require('./services/secure-keys');
    const { License } = require('./services/license');
    const { Composers } = require('./services/composers');
    const { WindowManager } = require('./windows');
    const { registerIpc } = require('./ipc');
    const tts = require('./ai/tts');

    fs.mkdirSync(paths.userData, { recursive: true });
    const db = new Database(paths.db);
    const media = new MediaStore({
        dir: paths.media,
        thumbsDir: paths.thumbs,
        thumbnailer: (buf, width) => {
            const img = nativeImage.createFromBuffer(buf);
            if (img.isEmpty()) return null;
            const size = img.getSize();
            return (size.width > width ? img.resize({ width, quality: 'good' }) : img).toJPEG(82);
        },
    });
    const settings = new Settings(db);
    const designer = new DesignerStore(db);
    const library = new Library({ db, media, videosDir: paths.videos, logger });
    const windows = new WindowManager({ icon: resolveAppIcon(), settings, logger });
    const mediaTools = new MediaTools({ paths, logger });
    const recorder = new Recorder({ electron, media, library, paths, logger, widget: windows.widgetPort() });
    const secureKeys = new SecureKeys({ file: paths.secureKeys, keyFile: paths.encryptionKey, safeStorage, logger });
    const license = new License({ file: paths.license, logger });
    const composers = new Composers({ windows, media, logger });
    tts.init(paths.voiceover);

    ctx = { paths, db, media, settings, designer, library, windows, mediaTools, recorder, secureKeys, license, composers, logger, rendererRoot: RENDERER_ROOT };

    handleProtocol(protocol, {
        rendererRoot: RENDERER_ROOT,
        media,
        fileRoots: () => [paths.userData, paths.temp, require('os').tmpdir()],
    });
    registerIpc(ctx);

    // One-time import of the v1 JSON store (keeps a backup of the original file).
    const mig = await migrateLegacyStore({ paths, library, settings, designer, logger });
    if (mig.error) {
        dialog.showMessageBox({ type: 'warning', title: 'Steptut', message: 'Could not import data from the previous version.', detail: mig.error });
    }

    await presentLicenseOrDashboard();

    app.on('activate', () => {
        if (!windows.main || windows.main.isDestroyed()) presentLicenseOrDashboard();
    });

    // Background housekeeping: unreferenced screenshots and stale temp files.
    setTimeout(() => housekeeping().catch((e) => logger.warn('[Housekeeping]', e.message)), 30000);
    setupAutoUpdate();
}

async function presentLicenseOrDashboard() {
    const { windows, license } = ctx;
    if (DEV_MODE) {
        logger.info('[License] unpackaged dev build — license check skipped (STEPTUT_DEV)');
        windows.showDashboard();
        return;
    }
    const saved = license.load();
    if (!saved || !saved.key) { windows.openLicense(); return; }

    // Open instantly; verify in the background. Only a definitive "invalid" revokes the license.
    windows.showDashboard();
    const result = await license.verify(saved.key, false);
    if (!result.success && !result.network) {
        logger.warn('[License] revoked:', result.error);
        await license.revoke();
        windows.closeAllAppWindows();
        windows.openLicense();
    }
}

async function housekeeping() {
    const { media, library, paths, logger: log } = ctx;
    const removed = await media.collectGarbage(library.referencedMedia());
    const fsp = fs.promises;
    const tmpFiles = await fsp.readdir(paths.temp).catch(() => []);
    const dayAgo = Date.now() - 24 * 3600 * 1000;
    for (const f of tmpFiles) {
        const p = path.join(paths.temp, f);
        const st = await fsp.stat(p).catch(() => null);
        if (st && st.mtimeMs < dayAgo && !(ctx.recorder.isRecording && f.startsWith('steptut-rec-'))) await fsp.rm(p, { recursive: true, force: true }).catch(() => { });
    }
    if (removed) log.info('[Housekeeping] removed', removed, 'unreferenced media files');
}

function setupAutoUpdate() {
    const appConfig = require('../../app.config.js');
    if (!app.isPackaged || !appConfig.UPDATE_FEED_URL) return;
    try {
        const { autoUpdater } = require('electron-updater');
        autoUpdater.setFeedURL({ provider: 'generic', url: appConfig.UPDATE_FEED_URL });
        autoUpdater.autoDownload = false;
        autoUpdater.checkForUpdatesAndNotify().catch((err) => logger.warn('[Updater]', err.message));
    } catch (e) {
        logger.warn('[Updater] disabled:', e.message);
    }
}

app.on('window-all-closed', () => {
    if (ctx && ctx.recorder && ctx.recorder.isRecording) return; // widget may be the only window
    if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
    try { if (ctx) { ctx.recorder.dispose(); require('./ai/opencode-bridge').shutdownOpencode(); ctx.db.close(); } } catch (e) { /* ignore */ }
    logger.flushSync();
});
