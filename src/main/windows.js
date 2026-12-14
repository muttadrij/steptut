'use strict';
/**
 * Window management.
 *
 * v1 created a new BrowserWindow for every screen switch (dashboard → editor → …) and tracked
 * them in loose globals. Now a single main window navigates between pages (instant switches,
 * one renderer), plus the recording widget and the composer windows.
 * Every window is sandboxed with context isolation, and navigation is locked to our origin.
 */
const path = require('path');
const { BrowserWindow, screen, shell } = require('electron');
const { pageUrl, ORIGIN } = require('./protocol');
const { composerUserAgent } = require('./user-agent');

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

    // ---------- external composer windows (Medium / Notion) ----------
    openComposer(url) {
        const win = new BrowserWindow({
            width: 1200, height: 800, icon: this.icon,
            // Default session on purpose: keeps the user's existing Medium/Notion logins from v1.
            webPreferences: secureWebPreferences('composer.js'),
        });
        // Look like plain Chrome (Medium refuses the Electron token) but stay honest about this
        // machine: a Windows string on Linux contradicts navigator.platform and the client hints,
        // and Cloudflare walls the export for it. See user-agent.js.
        try {
            win.webContents.setUserAgent(composerUserAgent());
        } catch (e) {
            this.log.warn('[Composer] keeping Electron\'s user agent:', e.message);
        }
        win.webContents.setWindowOpenHandler(({ url: u }) => {
            if (/^https?:\/\//i.test(u)) shell.openExternal(u);
            return { action: 'deny' };
        });
        win.loadURL(url);
        return win;
    }
}

module.exports = { WindowManager };
