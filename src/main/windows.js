'use strict';
/**
 * Window management.
 *
 * v1 created a new BrowserWindow for every screen switch (dashboard → editor → …) and tracked
 * them in loose globals. Now a single main window navigates between pages (instant switches,
 * one renderer), plus the recording widget, the license dialog and the composer windows.
 * Every window is sandboxed with context isolation, and navigation is locked to our origin.
 */
const path = require('path');
const { BrowserWindow, screen, shell } = require('electron');
const { pageUrl, ORIGIN } = require('./protocol');

const PRELOAD_DIR = path.join(__dirname, '..', 'preload');

function secureWebPreferences(preload, extra = {}) {
    return Object.assign({
        preload: path.join(PRELOAD_DIR, preload),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
    }, extra);
}

/** Keep app windows on our origin; open web links in the system browser. */
function lockNavigation(win) {
    win.webContents.on('will-navigate', (e, url) => {
        if (url.startsWith(ORIGIN + '/')) return;
        e.preventDefault();
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
}

class WindowManager {
    /** @param {{ icon?: string, settings: import('./services/settings').Settings, logger: any }} deps */
    constructor(deps) {
        this.icon = deps.icon;
        this.settings = deps.settings;
        this.log = deps.logger;
        this.main = null;
        this.widget = null;
        this.license = null;
        this._boundsTimer = null;
    }

    // ---------- main window ----------
    _createMain() {
        const saved = this.settings.getOne('windowBounds', null);
        const opts = {
            width: 1280, height: 820, minWidth: 900, minHeight: 600,
            show: false,
            icon: this.icon,
            backgroundColor: '#f8fafc',
            title: 'Steptut',
            webPreferences: secureWebPreferences('app.js'),
        };
        if (saved && saved.width && saved.height && this._boundsVisible(saved)) Object.assign(opts, { x: saved.x, y: saved.y, width: saved.width, height: saved.height });
        const win = new BrowserWindow(opts);
        win.setMenuBarVisibility(false);
        lockNavigation(win);
        if (saved && saved.maximized) win.maximize();
        win.once('ready-to-show', () => {
            this.log.info('[Boot] main window ready in ' + Math.round(process.uptime() * 1000) + ' ms');
            if (!this._hiddenForRecording) win.show();
        });
        const remember = () => {
            clearTimeout(this._boundsTimer);
            this._boundsTimer = setTimeout(() => {
                if (win.isDestroyed()) return;
                const b = win.getNormalBounds();
                this.settings.set({ windowBounds: Object.assign(b, { maximized: win.isMaximized() }) });
            }, 600);
        };
        win.on('resize', remember);
        win.on('move', remember);
        win.on('closed', () => { if (this.main === win) this.main = null; });
        win.webContents.on('render-process-gone', (_e, details) => this.log.error('[Window] renderer gone:', JSON.stringify(details)));
        this.main = win;
        return win;
    }

    _boundsVisible(b) {
        return screen.getAllDisplays().some((d) => {
            const a = d.workArea;
            return b.x < a.x + a.width - 50 && b.x + b.width > a.x + 50 && b.y < a.y + a.height - 50 && b.y + b.height > a.y;
        });
    }

    /** Show a page in the main window (creating it on demand). */
    showPage(page, query) {
        const win = this.main && !this.main.isDestroyed() ? this.main : this._createMain();
        win.loadURL(pageUrl(page, query));
        if (win.isVisible()) { win.focus(); } else if (!this._hiddenForRecording && win.webContents.getURL()) { win.show(); }
        return win;
    }

    showDashboard() { return this.showPage('dashboard.html'); }
    showEditor(guideId) { return this.showPage('editor.html', guideId ? { id: guideId } : { new: '1' }); }

    hideMainForRecording() {
        this._hiddenForRecording = true;
        if (this.main && !this.main.isDestroyed()) this.main.hide();
    }

    restoreMainAfterRecording() {
        this._hiddenForRecording = false;
    }

    // ---------- recording widget ----------
    openWidget(offset) {
        this.closeWidget();
        const { width, height } = screen.getPrimaryDisplay().workAreaSize;
        const win = new BrowserWindow({
            width: 380, height: 80, x: width - 400, y: height - 110,
            alwaysOnTop: true, frame: false, transparent: true, resizable: false, skipTaskbar: true,
            focusable: true, show: false, icon: this.icon,
            webPreferences: secureWebPreferences('app.js'),
        });
        win.setMenu(null);
        win.setAlwaysOnTop(true, 'screen-saver');
        lockNavigation(win);
        win.loadURL(pageUrl('widget.html'));
        win.webContents.once('did-finish-load', () => {
            if (!win.isDestroyed()) {
                win.webContents.send('recording-init', { offset });
                win.showInactive();
            }
        });
        win.on('closed', () => { if (this.widget === win) this.widget = null; });
        this.widget = win;
    }

    closeWidget() {
        if (this.widget && !this.widget.isDestroyed()) this.widget.destroy();
        this.widget = null;
    }

    /** Adapter consumed by the Recorder service. */
    widgetPort() {
        const w = () => (this.widget && !this.widget.isDestroyed() ? this.widget : null);
        return {
            open: (offset) => this.openWidget(offset),
            close: () => this.closeWidget(),
            hide: () => { const x = w(); if (x) x.hide(); },
            show: () => { const x = w(); if (x) x.showInactive(); },
            isFocused: () => { const x = w(); return !!(x && x.isFocused()); },
            send: (ch, v) => { const x = w(); if (x) x.webContents.send(ch, v); },
        };
    }

    // ---------- license ----------
    openLicense() {
        if (this.license && !this.license.isDestroyed()) { this.license.focus(); return this.license; }
        const win = new BrowserWindow({
            width: 520, height: 640, resizable: false, icon: this.icon, show: false, title: 'Steptut',
            webPreferences: secureWebPreferences('license.js'),
        });
        win.setMenu(null);
        lockNavigation(win);
        win.loadURL(pageUrl('license.html'));
        win.once('ready-to-show', () => win.show());
        win.on('closed', () => { if (this.license === win) this.license = null; });
        this.license = win;
        return win;
    }

    closeLicense() {
        if (this.license && !this.license.isDestroyed()) this.license.close();
        this.license = null;
    }

    closeAllAppWindows() {
        for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch (e) { /* ignore */ } }
        this.main = null; this.widget = null; this.license = null;
    }

    // ---------- external composer windows (Medium / Notion) ----------
    openComposer(url) {
        const win = new BrowserWindow({
            width: 1200, height: 800, icon: this.icon,
            // Default session on purpose: keeps the user's existing Medium/Notion logins from v1.
            webPreferences: secureWebPreferences('composer.js'),
        });
        win.webContents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36');
        win.webContents.setWindowOpenHandler(({ url: u }) => {
            if (/^https?:\/\//i.test(u)) shell.openExternal(u);
            return { action: 'deny' };
        });
        win.loadURL(url);
        return win;
    }
}

module.exports = { WindowManager };
