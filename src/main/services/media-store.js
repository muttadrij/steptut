'use strict';
/**
 * Content store for images (screenshots, annotated images).
 *
 * - Files live in userData/media/<uuid>.<ext>; the renderer references them by URL
 *   (steptut://app/media/<name>) so images are streamed by Chromium instead of being
 *   copied around as base64 strings through IPC and JSON.
 * - Thumbnails are generated lazily on first request and cached in media/thumbs.
 * - Media files are shared between guides (e.g. translated copies); garbage collection
 *   removes files that no guide references any more.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const MEDIA_URL_PREFIX = 'steptut://app/media/';
const NAME_RE = /^[a-f0-9-]{36}\.(png|jpg|jpeg|webp|gif)$/;
const MEDIA_URL_RE = /steptut:\/\/app\/media\/([a-f0-9-]{36}\.(?:png|jpg|jpeg|webp|gif))/g;
const DATA_URL_RE = /^data:(image\/[a-z0-9.+-]+);base64,/i;

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const EXT_FOR_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

class MediaStore {
    /**
     * @param {{ dir: string, thumbsDir: string, thumbnailer?: (buf: Buffer, width: number) => Buffer|null }} opts
     */
    constructor(opts) {
        this.dir = opts.dir;
        this.thumbsDir = opts.thumbsDir;
        this.thumbnailer = opts.thumbnailer || null;
        fs.mkdirSync(this.dir, { recursive: true });
        fs.mkdirSync(this.thumbsDir, { recursive: true });
    }

    static isMediaUrl(v) { return typeof v === 'string' && v.startsWith(MEDIA_URL_PREFIX); }
    static isDataImageUrl(v) { return typeof v === 'string' && DATA_URL_RE.test(v.slice(0, 64)); }
    static nameFromUrl(url) {
        if (!MediaStore.isMediaUrl(url)) return null;
        const name = url.slice(MEDIA_URL_PREFIX.length).split(/[?#]/)[0];
        return NAME_RE.test(name) ? name : null;
    }
    static urlFor(name) { return MEDIA_URL_PREFIX + name; }
    static thumbUrlFor(name) { return MEDIA_URL_PREFIX + 'thumbs/' + name.replace(/\.[a-z]+$/, '.jpg'); }

    /** Absolute path of a media file (validated name) or null. */
    pathFor(name) {
        return NAME_RE.test(String(name || '')) ? path.join(this.dir, name) : null;
    }

    _newName(ext) {
        return crypto.randomUUID() + '.' + (ext === 'jpeg' ? 'jpg' : ext);
    }

    /** Store a buffer, returns its media URL. */
    async putBuffer(buffer, ext = 'png') {
        const name = this._newName(ext);
        const target = path.join(this.dir, name);
        const tmp = target + '.tmp';
        await fsp.writeFile(tmp, buffer);
        await fsp.rename(tmp, target);
        return MediaStore.urlFor(name);
    }

    putBufferSync(buffer, ext = 'png') {
        const name = this._newName(ext);
        const target = path.join(this.dir, name);
        fs.writeFileSync(target + '.tmp', buffer);
        fs.renameSync(target + '.tmp', target);
        return MediaStore.urlFor(name);
    }

    static decodeDataUrl(dataUrl) {
        const m = DATA_URL_RE.exec(String(dataUrl).slice(0, 64));
        if (!m) return null;
        const mime = m[1].toLowerCase();
        const ext = EXT_FOR_MIME[mime] || 'png';
        const comma = dataUrl.indexOf(',');
        return { ext, buffer: Buffer.from(dataUrl.slice(comma + 1), 'base64') };
    }

    /** Store an image data URL, returns its media URL. */
    async putDataUrl(dataUrl) {
        const d = MediaStore.decodeDataUrl(dataUrl);
        if (!d) throw new Error('Not an image data URL');
        return this.putBuffer(d.buffer, d.ext);
    }

    putDataUrlSync(dataUrl) {
        const d = MediaStore.decodeDataUrl(dataUrl);
        if (!d) throw new Error('Not an image data URL');
        return this.putBufferSync(d.buffer, d.ext);
    }

    /** Read a media URL back as a data URL (for exports / AI payloads). */
    async toDataUrl(url) {
        const name = MediaStore.nameFromUrl(url);
        const p = name && this.pathFor(name);
        if (!p) return url;
        try {
            const buf = await fsp.readFile(p);
            return 'data:' + MIME[path.extname(name).slice(1)] + ';base64,' + buf.toString('base64');
        } catch (e) {
            return '';
        }
    }

    /** Replace every media URL inside a text blob (HTML, Markdown, JSON) by an inline data URL. */
    async inlineUrls(text) {
        if (typeof text !== 'string' || text.indexOf(MEDIA_URL_PREFIX) === -1) return text;
        const names = new Set();
        let m;
        MEDIA_URL_RE.lastIndex = 0;
        while ((m = MEDIA_URL_RE.exec(text))) names.add(m[1]);
        const map = new Map();
        await Promise.all([...names].map(async (n) => { map.set(n, await this.toDataUrl(MediaStore.urlFor(n))); }));
        return text.replace(MEDIA_URL_RE, (_, n) => map.get(n) || '');
    }

    /** Deep-walk a JSON-able value and resolve media URLs to data URLs. */
    async inlineDeep(value) {
        if (typeof value === 'string') return MediaStore.isMediaUrl(value) ? this.toDataUrl(value) : value;
        if (Array.isArray(value)) return Promise.all(value.map((v) => this.inlineDeep(v)));
        if (value && typeof value === 'object') {
            const out = {};
            for (const k of Object.keys(value)) out[k] = await this.inlineDeep(value[k]);
            return out;
        }
        return value;
    }

    /**
     * Path of the (lazily generated) JPEG thumbnail for a media file.
     * Falls back to the original file if thumbnails cannot be generated.
     */
    thumbPathFor(thumbName) {
        const base = String(thumbName || '').replace(/\.jpg$/, '');
        if (!/^[a-f0-9-]{36}$/.test(base)) return null;
        const thumb = path.join(this.thumbsDir, base + '.jpg');
        if (fs.existsSync(thumb)) return thumb;
        const original = ['png', 'jpg', 'jpeg', 'webp', 'gif'].map((e) => path.join(this.dir, base + '.' + e)).find((p) => fs.existsSync(p));
        if (!original) return null;
        if (!this.thumbnailer) return original;
        try {
            const out = this.thumbnailer(fs.readFileSync(original), 360);
            if (out && out.length) {
                fs.writeFileSync(thumb, out);
                return thumb;
            }
        } catch (e) { /* fall back to original */ }
        return original;
    }

    /** Collect media names referenced anywhere inside a value (string scan of its JSON). */
    static collectNames(value, into = new Set()) {
        const text = typeof value === 'string' ? value : JSON.stringify(value || '');
        let m;
        MEDIA_URL_RE.lastIndex = 0;
        while ((m = MEDIA_URL_RE.exec(text))) into.add(m[1]);
        return into;
    }

    /**
     * Delete media files that are not in `referenced`.
     * Files younger than `minAgeMs` are kept (they may belong to an in-flight edit).
     */
    async collectGarbage(referenced, minAgeMs = 24 * 3600 * 1000) {
        let removed = 0;
        const now = Date.now();
        const files = await fsp.readdir(this.dir).catch(() => []);
        for (const f of files) {
            if (!NAME_RE.test(f) || referenced.has(f)) continue;
            const p = path.join(this.dir, f);
            const st = await fsp.stat(p).catch(() => null);
            if (!st || now - st.mtimeMs < minAgeMs) continue;
            await fsp.unlink(p).catch(() => { });
            await fsp.unlink(path.join(this.thumbsDir, f.replace(/\.[a-z]+$/, '.jpg'))).catch(() => { });
            removed++;
        }
        return removed;
    }

    /** Delete specific media files immediately (used when a guide is deleted). */
    async remove(names) {
        for (const n of names) {
            const p = this.pathFor(n);
            if (!p) continue;
            await fsp.unlink(p).catch(() => { });
            await fsp.unlink(path.join(this.thumbsDir, n.replace(/\.[a-z]+$/, '.jpg'))).catch(() => { });
        }
    }
}

MediaStore.MIME = MIME;
MediaStore.MEDIA_URL_PREFIX = MEDIA_URL_PREFIX;
module.exports = { MediaStore };
