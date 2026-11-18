'use strict';
/**
 * Key/value settings (AI config, logo, language, window bounds…).
 * Only the requested keys cross IPC — v1 shipped the entire data store on every read.
 */
class Settings {
    /** @param {import('./db').Database} db */
    constructor(db) {
        this.db = db;
        this.listeners = new Set();
    }

    /** @param {string[]|string} keys @returns {Record<string, any>} */
    get(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        const out = {};
        for (const k of list) {
            const row = this.db.stmt('SELECT value FROM settings WHERE key = ?').get(String(k));
            if (row) {
                try { out[k] = JSON.parse(row.value); } catch (e) { /* ignore corrupt */ }
            }
        }
        return out;
    }

    getOne(key, fallback) {
        const r = this.get([key]);
        return Object.prototype.hasOwnProperty.call(r, key) ? r[key] : fallback;
    }

    /** @param {Record<string, any>} obj */
    set(obj) {
        if (!obj || typeof obj !== 'object') return;
        this.db.tx(() => {
            for (const k of Object.keys(obj)) {
                if (obj[k] === undefined) continue;
                this.db.stmt('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
                    .run(String(k), JSON.stringify(obj[k]));
            }
        });
        this._emit(Object.keys(obj));
    }

    remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        this.db.tx(() => { for (const k of list) this.db.stmt('DELETE FROM settings WHERE key = ?').run(String(k)); });
        this._emit(list);
    }

    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    _emit(keys) { for (const fn of this.listeners) { try { fn(keys); } catch (e) { /* ignore */ } } }
}

/**
 * Visual-designer documents, one per guide:
 *   { pages: [{ id, name }], blocks: { cover: [...], conclusion: [...], <pageId>: [...] } }
 */
class DesignerStore {
    /** @param {import('./db').Database} db */
    constructor(db) { this.db = db; }

    get(guideId) {
        const row = this.db.stmt('SELECT data FROM designer WHERE guide_id = ?').get(String(guideId));
        let doc = null;
        if (row) { try { doc = JSON.parse(row.data); } catch (e) { doc = null; } }
        if (!doc || typeof doc !== 'object') doc = {};
        if (!Array.isArray(doc.pages)) doc.pages = [];
        if (!doc.blocks || typeof doc.blocks !== 'object') doc.blocks = {};
        return doc;
    }

    save(guideId, doc) {
        const clean = {
            pages: Array.isArray(doc && doc.pages) ? doc.pages : [],
            blocks: doc && doc.blocks && typeof doc.blocks === 'object' ? doc.blocks : {},
        };
        this.db.stmt('INSERT INTO designer (guide_id, data) VALUES (?, ?) ON CONFLICT(guide_id) DO UPDATE SET data = excluded.data')
            .run(String(guideId), JSON.stringify(clean));
        return true;
    }
}

module.exports = { Settings, DesignerStore };
