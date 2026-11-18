'use strict';
/**
 * The `steptut://app/` protocol.
 *
 *   steptut://app/<page>.html          renderer pages & assets (src/renderer)
 *   steptut://app/media/<uuid>.png     screenshots (immutable, cached)
 *   steptut://app/media/thumbs/<id>.jpg  lazily generated thumbnails
 *   steptut://app/file?p=<abs path>    local recordings with HTTP Range support (video seeking)
 *
 * Serving pages and media from one origin keeps canvases untainted (annotation, PDF, GIF export)
 * and lets Chromium stream/decode images itself instead of shuttling base64 through IPC.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Readable } = require('stream');
const { isInside } = require('./paths');

const SCHEME = 'steptut';
const ORIGIN = 'steptut://app';

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
    '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webm': 'video/webm',
    '.mkv': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.traineddata': 'application/octet-stream',
};

const CSP = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://unpkg.com",
    "worker-src 'self' blob: https://cdn.jsdelivr.net https://unpkg.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https: http:",
    "media-src 'self' data: blob:",
    "connect-src 'self' data: blob: https:",
    "frame-src 'self' data: blob: https:",
    "object-src 'none'",
    "base-uri 'self'",
].join('; ');

/** Must run before app 'ready'. */
function registerPrivileged(protocol) {
    protocol.registerSchemesAsPrivileged([{
        scheme: SCHEME,
        privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
    }]);
}

function notFound() { return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } }); }
function forbidden() { return new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain' } }); }

/** Stream a file, honouring `Range` requests. */
async function serveFile(request, absPath, extraHeaders = {}) {
    const st = await fsp.stat(absPath).catch(() => null);
    if (!st || !st.isFile()) return notFound();
    const size = st.size;
    const type = MIME[path.extname(absPath).toLowerCase()] || 'application/octet-stream';
    const range = request.headers.get('range');
    const base = Object.assign({ 'Content-Type': type, 'Accept-Ranges': 'bytes' }, extraHeaders);
    if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range);
        let start = 0;
        let end = size - 1;
        if (m) {
            if (m[1] === '' && m[2] !== '') { start = Math.max(0, size - parseInt(m[2], 10)); }
            else {
                start = parseInt(m[1] || '0', 10);
                if (m[2] !== '') end = Math.min(size - 1, parseInt(m[2], 10));
            }
        }
        if (start >= size || start > end) {
            return new Response(null, { status: 416, headers: Object.assign(base, { 'Content-Range': `bytes */${size}` }) });
        }
        const stream = fs.createReadStream(absPath, { start, end });
        return new Response(Readable.toWeb(stream), {
            status: 206,
            headers: Object.assign(base, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) }),
        });
    }
    if (size < 8 * 1024 * 1024) {
        const buf = await fsp.readFile(absPath);
        return new Response(buf, { status: 200, headers: Object.assign(base, { 'Content-Length': String(size) }) });
    }
    return new Response(Readable.toWeb(fs.createReadStream(absPath)), { status: 200, headers: Object.assign(base, { 'Content-Length': String(size) }) });
}

/**
 * @param {Electron.Protocol} protocol
 * @param {{ rendererRoot: string, media: import('./services/media-store').MediaStore, fileRoots: () => string[] }} deps
 */
function handleProtocol(protocol, deps) {
    const rendererRoot = path.resolve(deps.rendererRoot);
    const IMMUTABLE = { 'Cache-Control': 'public, max-age=31536000, immutable' };

    protocol.handle(SCHEME, async (request) => {
        try {
            const url = new URL(request.url);
            if (url.host !== 'app') return notFound();
            const pathname = decodeURIComponent(url.pathname);

            if (pathname.startsWith('/media/thumbs/')) {
                const p = deps.media.thumbPathFor(pathname.slice('/media/thumbs/'.length));
                return p ? serveFile(request, p, IMMUTABLE) : notFound();
            }
            if (pathname.startsWith('/media/')) {
                const p = deps.media.pathFor(pathname.slice('/media/'.length));
                return p ? serveFile(request, p, IMMUTABLE) : notFound();
            }
            if (pathname === '/file') {
                const p = url.searchParams.get('p') || '';
                if (!p || !isInside(p, deps.fileRoots())) return forbidden();
                return serveFile(request, path.resolve(p), { 'Cache-Control': 'no-cache' });
            }

            const rel = pathname === '/' ? 'dashboard.html' : pathname.replace(/^\/+/, '');
            const abs = path.resolve(rendererRoot, rel);
            if (!isInside(abs, [rendererRoot])) return forbidden();
            const headers = { 'Cache-Control': 'no-cache' };
            if (abs.endsWith('.html')) headers['Content-Security-Policy'] = CSP;
            return serveFile(request, abs, headers);
        } catch (e) {
            return new Response('Error: ' + e.message, { status: 500 });
        }
    });
}

function pageUrl(page, query) {
    const qs = query && Object.keys(query).length
        ? '?' + Object.entries(query).filter(([, v]) => v != null && v !== '').map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&')
        : '';
    return `${ORIGIN}/${page}${qs === '?' ? '' : qs}`;
}

module.exports = { registerPrivileged, handleProtocol, pageUrl, ORIGIN, SCHEME };
