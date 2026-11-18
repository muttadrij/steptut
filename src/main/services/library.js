'use strict';
/**
 * Guide library (repository over SQLite + MediaStore).
 *
 * A guide document looks like v1's (`{ id, name, language, createdAt, steps: [...], video, videoBlurRegions }`)
 * so the renderer code keeps working, but every embedded image is externalised to the media store
 * on save and replaced by its `steptut://app/media/...` URL.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { MediaStore } = require('./media-store');
const { isInside } = require('../paths');

const INLINE_LIMIT = 2048; // data URLs smaller than this stay inline (tiny icons etc.)
const TRANSIENT_KEYS = new Set(['_bakedImg', '_composerUi']);

class Library {
    /**
     * @param {{ db: import('./db').Database, media: MediaStore, videosDir: string, logger?: any }} deps
     */
    constructor(deps) {
        this.db = deps.db;
        this.media = deps.media;
        this.videosDir = deps.videosDir;
        this.log = deps.logger || console;
        fs.mkdirSync(this.videosDir, { recursive: true });
    }

    /** Lightweight summaries for the dashboard (no step data). */
    list() {
        return this.db.stmt('SELECT id, name, language, created_at, updated_at, step_count, cover, has_video FROM guides ORDER BY updated_at DESC').all()
            .map((r) => ({
                id: r.id,
                name: r.name,
                language: r.language,
                createdAt: r.created_at,
                updatedAt: r.updated_at,
                stepCount: r.step_count,
                cover: r.cover,
                hasVideo: !!r.has_video,
            }));
    }

    exists(id) {
        return !!this.db.stmt('SELECT 1 AS x FROM guides WHERE id = ?').get(String(id));
    }

    get(id) {
        const row = this.db.stmt('SELECT data FROM guides WHERE id = ?').get(String(id));
        if (!row) return null;
        try { return JSON.parse(row.data); } catch (e) { this.log.error('[Library] corrupt guide', id, e.message); return null; }
    }

    /** All guide documents (used for GC / reference counting — documents are small now). */
    _allDocs() {
        return this.db.stmt('SELECT id, data FROM guides').all();
    }

    static newId() { return crypto.randomUUID(); }

    /**
     * Persist a guide. Embedded images are written to the media store.
     * @param {object} guide
     * @param {{ sync?: boolean }} [opts] sync=true for shutdown flushes
     * @returns {Promise<object>|object} the normalised guide (media URLs instead of data URLs)
     */
    save(guide, opts = {}) {
        if (!guide || typeof guide !== 'object') throw new Error('Invalid guide');
        if (opts.sync) {
            const doc = this._externalizeSync(guide);
            this._write(doc);
            return doc;
        }
        return this._externalize(guide).then((doc) => { this._write(doc); return doc; });
    }

    _write(doc) {
        if (!doc.id) doc.id = Library.newId();
        if (!doc.createdAt) doc.createdAt = new Date().toISOString();
        if (!Array.isArray(doc.steps)) doc.steps = [];
        const now = new Date().toISOString();
        doc.updatedAt = now;
        const first = doc.steps.find((s) => s && (s.annotatedScreenshot || s.screenshot));
        const firstImg = first ? (first.annotatedScreenshot || first.screenshot) : '';
        const coverName = MediaStore.nameFromUrl(firstImg);
        const cover = coverName ? MediaStore.thumbUrlFor(coverName) : '';
        const hasVideo = !!(doc.video && (doc.video.filePath || doc.video.dataUrl));
        this.db.stmt(`INSERT INTO guides (id, name, language, created_at, updated_at, step_count, cover, has_video, data)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                      ON CONFLICT(id) DO UPDATE SET name = excluded.name, language = excluded.language,
                        updated_at = excluded.updated_at, step_count = excluded.step_count, cover = excluded.cover,
                        has_video = excluded.has_video, data = excluded.data`)
            .run(String(doc.id), String(doc.name || ''), String(doc.language || ''), String(doc.createdAt), now,
                doc.steps.length, cover, hasVideo ? 1 : 0, JSON.stringify(doc));
    }

    /** Deep clone + externalise data URLs (async file writes). */
    async _externalize(value, key) {
        if (typeof value === 'string') {
            if (value.length > INLINE_LIMIT && MediaStore.isDataImageUrl(value)) return this.media.putDataUrl(value);
            return value;
        }
        if (Array.isArray(value)) {
            const out = [];
            for (const v of value) out.push(await this._externalize(v));
            return out;
        }
        if (value && typeof value === 'object') {
            const out = {};
            for (const k of Object.keys(value)) {
                if (TRANSIENT_KEYS.has(k)) continue;
                if (k === 'video' && value.video && value.video.dataUrl) {
                    out.video = await this._externalizeVideo(value.video);
                    continue;
                }
                out[k] = await this._externalize(value[k], k);
            }
            return out;
        }
        return value;
    }

    _externalizeSync(value) {
        if (typeof value === 'string') {
            if (value.length > INLINE_LIMIT && MediaStore.isDataImageUrl(value)) return this.media.putDataUrlSync(value);
            return value;
        }
        if (Array.isArray(value)) return value.map((v) => this._externalizeSync(v));
        if (value && typeof value === 'object') {
            const out = {};
            for (const k of Object.keys(value)) {
                if (TRANSIENT_KEYS.has(k)) continue;
                out[k] = this._externalizeSync(value[k]);
            }
            return out;
        }
        return value;
    }

    /** Legacy guides embedded the whole recording as a data URL — move it to a file. */
    async _externalizeVideo(video) {
        const out = Object.assign({}, video);
        try {
            const m = /^data:([^;]+);base64,/.exec(String(video.dataUrl).slice(0, 80));
            const ext = m && /mp4/.test(m[1]) ? '.mp4' : m && /matroska/.test(m[1]) ? '.mkv' : '.webm';
            const file = path.join(this.videosDir, 'legacy-' + crypto.randomUUID() + ext);
            const comma = video.dataUrl.indexOf(',');
            await fsp.writeFile(file, Buffer.from(video.dataUrl.slice(comma + 1), 'base64'));
            out.filePath = file;
            out.hasVideo = true;
            delete out.dataUrl;
        } catch (e) {
            this.log.warn('[Library] could not externalise legacy video:', e.message);
            delete out.dataUrl;
        }
        return out;
    }

    /** Create a new guide from recorded steps. */
    async create({ name, language, steps, video }) {
        const guide = {
            id: Library.newId(),
            name: name || 'Guide',
            language: language || '',
            createdAt: new Date().toISOString(),
            url: '',
            steps: steps || [],
        };
        if (video) guide.video = video;
        return this.save(guide);
    }

    /** Append recorded steps (and replace the video) of an existing guide. */
    async appendSteps(id, steps, video) {
        const guide = this.get(id);
        if (!guide) return this.create({ steps, video });
        guide.steps = (guide.steps || []).concat(steps || []);
        guide.steps.forEach((s, i) => { s.number = i + 1; });
        if (video) guide.video = video;
        return this.save(guide);
    }

    /** Delete a guide and every file only it references. */
    async delete(id) {
        const doc = this.get(id);
        this.db.tx(() => {
            this.db.stmt('DELETE FROM guides WHERE id = ?').run(String(id));
            this.db.stmt('DELETE FROM designer WHERE guide_id = ?').run(String(id));
        });
        if (!doc) return true;

        const stillUsed = new Set();
        const stillUsedVideos = new Set();
        for (const row of this._allDocs()) {
            MediaStore.collectNames(row.data, stillUsed);
            try {
                const g = JSON.parse(row.data);
                if (g.video && g.video.filePath) stillUsedVideos.add(path.resolve(g.video.filePath));
            } catch (e) { /* ignore */ }
        }
        const mine = [...MediaStore.collectNames(doc)].filter((n) => !stillUsed.has(n));
        await this.media.remove(mine);

        const vp = doc.video && doc.video.filePath;
        if (vp && !stillUsedVideos.has(path.resolve(vp)) && isInside(vp, [this.videosDir])) {
            await fsp.unlink(vp).catch(() => { });
        }
        return true;
    }

    /** Media names referenced by any guide (for garbage collection). */
    referencedMedia() {
        const set = new Set();
        for (const row of this._allDocs()) MediaStore.collectNames(row.data, set);
        return set;
    }
}

module.exports = { Library };
