'use strict';
/**
 * Medium / Notion publishing: opens the real site in a window and injects the composer script,
 * which pastes the guide text and images into the editor.
 * Data is keyed per window (v1 kept one global, so two exports could clobber each other).
 */
const fs = require('fs');
const path = require('path');

const INJECTED_DIR = path.join(__dirname, '..', 'injected');
const TARGETS = {
    medium: { url: 'https://medium.com/new-story', script: 'medium-composer.js', panelId: null },
    notion: { url: 'https://www.notion.so/', script: 'notion-composer.js', panelId: 'st-panel' },
};

class Composers {
    /** @param {{ windows: import('../windows').WindowManager, media: import('./media-store').MediaStore, logger: any }} deps */
    constructor(deps) {
        this.windows = deps.windows;
        this.media = deps.media;
        this.log = deps.logger;
        this.dataByContents = new Map();
        this.scriptCache = new Map();
    }

    _script(name) {
        if (!this.scriptCache.has(name)) this.scriptCache.set(name, fs.readFileSync(path.join(INJECTED_DIR, name), 'utf8'));
        return this.scriptCache.get(name);
    }

    /** Payload requested by the injected script of the calling window. */
    dataFor(webContentsId) {
        return this.dataByContents.get(webContentsId) || null;
    }

    async open(kind, data) {
        const target = TARGETS[kind];
        if (!target) throw new Error('Unknown composer: ' + kind);
        const payload = await this.media.inlineDeep(data || {});
        if (payload && typeof payload.aiArticleHtml === 'string') payload.aiArticleHtml = await this.media.inlineUrls(payload.aiArticleHtml);
        const win = this.windows.openComposer(target.url);
        const wcId = win.webContents.id;
        this.dataByContents.set(wcId, payload);
        win.on('closed', () => this.dataByContents.delete(wcId));

        const inject = () => {
            if (win.isDestroyed()) return;
            win.webContents.executeJavaScript(this._script(target.script)).catch((e) => this.log.warn('[Composer] inject failed:', e.message));
        };

        if (kind === 'medium') {
            win.webContents.on('did-finish-load', inject);
            return true;
        }

        // Notion is a SPA that renders late: retry until the panel exists (max ~60 s).
        let confirmed = false;
        let tries = 0;
        const schedule = () => { if (!confirmed) setTimeout(inject, 2500); };
        win.webContents.on('did-finish-load', schedule);
        win.webContents.on('did-navigate-in-page', schedule);
        const interval = setInterval(() => {
            if (win.isDestroyed() || confirmed || tries >= 15) { clearInterval(interval); return; }
            tries++;
            win.webContents.executeJavaScript(`!!document.getElementById(${JSON.stringify(target.panelId)})`).then((exists) => {
                if (exists) { confirmed = true; clearInterval(interval); } else inject();
            }).catch(() => { });
        }, 4000);
        win.on('closed', () => clearInterval(interval));
        return true;
    }

    /** Native key events for the composer (paste/delete inside the remote editor). */
    sendKey(webContents, action) {
        const seq = {
            'ctrl-v': [{ type: 'keyDown', keyCode: 'V', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] },
                { type: 'char', keyCode: 'V', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] },
                { type: 'keyUp', keyCode: 'V', modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] }],
            backspace: [{ type: 'keyDown', keyCode: 'Backspace' }, { type: 'char', keyCode: 'Backspace' }, { type: 'keyUp', keyCode: 'Backspace' }],
            enter: [{ type: 'keyDown', keyCode: 'Return' }, { type: 'char', keyCode: 'Return' }, { type: 'keyUp', keyCode: 'Return' }],
            escape: [{ type: 'keyDown', keyCode: 'Escape' }, { type: 'keyUp', keyCode: 'Escape' }],
        }[action];
        if (!seq) return false;
        for (const ev of seq) webContents.sendInputEvent(ev);
        return true;
    }
}

module.exports = { Composers };
