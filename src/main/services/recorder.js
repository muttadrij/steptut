'use strict';
/**
 * Step recorder: global click hook → screenshot → media file, plus an ffmpeg screen recording.
 *
 * Differences from v1:
 *  - screenshots are written straight to disk (no base64 kept in memory);
 *  - the global mouse hook only runs while recording (v1 hooked every click system-wide all the time);
 *  - the active window title is resolved asynchronously;
 *  - on stop the steps are persisted directly into the guide library (no polyfill side-channel);
 *  - video capture scales instead of cropping (v1's x11grab -video_size cut 1080p screens to 1280×720),
 *    and works on Windows (gdigrab) and macOS (avfoundation) too.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { ffmpegPath } = require('./ffmpeg');
const { getActiveWindowTitle } = require('./active-window');

const MIN_CAPTURE_INTERVAL = 300;

/** Width/height from a PNG header without decoding the image. */
function pngSize(buf) {
    if (buf && buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString('ascii', 12, 16) === 'IHDR') {
        return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    return null;
}

class Recorder {
    /**
     * @param {{ electron: typeof import('electron'), media: import('./media-store').MediaStore,
     *           library: import('./library').Library, paths: any, logger: any,
     *           widget: { open: (offset:number)=>void, close: ()=>void, hide: ()=>void, show: ()=>void, isFocused: ()=>boolean, send: (ch:string, v:any)=>void } }} deps
     */
    constructor(deps) {
        this.electron = deps.electron;
        this.media = deps.media;
        this.library = deps.library;
        this.paths = deps.paths;
        this.log = deps.logger;
        this.widget = deps.widget;
        this.session = null;
        this.hookStarted = false;
        this._onMouseDown = this._onMouseDown.bind(this);
        this._uiohook = null;
    }

    get isRecording() { return !!this.session; }

    _hook() {
        if (!this._uiohook) {
            const { uIOhook } = require('uiohook-napi');
            this._uiohook = uIOhook;
            uIOhook.on('mousedown', this._onMouseDown);
        }
        return this._uiohook;
    }

    /**
     * @param {{ guideId?: string|null, existingCount?: number, defaultName?: string, language?: string,
     *           stepTitleTpl?: string, desktopLabel?: string, clickLabelTpl?: string }} opts
     */
    start(opts = {}) {
        if (this.session) return false;
        const offset = Math.max(0, Number(opts.existingCount) || 0);
        this.session = {
            guideId: opts.guideId || null,
            offset,
            defaultName: opts.defaultName || 'Guide',
            language: opts.language || '',
            stepTitleTpl: opts.stepTitleTpl || 'Step {n}: Click on {app}',
            clickLabelTpl: opts.clickLabelTpl || 'Click on {app}',
            desktopLabel: opts.desktopLabel || 'Desktop',
            steps: [],
            pending: new Set(),
            paused: false,
            lastCapture: 0,
            video: null,
        };
        this.widget.open(offset);
        this._startVideo();
        try {
            if (!this.hookStarted) { this._hook().start(); this.hookStarted = true; }
        } catch (e) {
            this.log.error('[Recorder] global hook failed:', e.message);
        }
        this.log.info('[Recorder] started', JSON.stringify({ guideId: this.session.guideId, offset }));
        return true;
    }

    pause() {
        if (!this.session) return false;
        this.session.paused = true;
        this.widget.send('recording-paused', true);
        return true;
    }

    resume() {
        if (!this.session) return false;
        this.session.paused = false;
        this.widget.send('recording-paused', false);
        return true;
    }

    async _onMouseDown(e) {
        const s = this.session;
        if (!s || s.paused) return;
        if (this.widget.isFocused()) return;
        const now = Date.now();
        if (now - s.lastCapture < MIN_CAPTURE_INTERVAL) return;
        s.lastCapture = now;

        const job = this._capture(s, e, now).catch((err) => this._captureFailed(s, err));
        s.pending.add(job);
        job.finally(() => s.pending.delete(job));
    }

    /** A failed capture used to be silent: the widget kept counting and the guide ended up empty. */
    _captureFailed(s, err) {
        this.log.error('[Recorder] capture error:', err && err.message);
        if (s.captureErrorShown) return;
        s.captureErrorShown = true;
        this.widget.send('recording-error', (err && err.message) || 'capture failed');
    }

    async _capture(s, e, now) {
        const { screen } = this.electron;
        const hookX = e.x;
        const hookY = e.y;
        const stepNumber = s.offset + s.steps.length + s.pending.size; // reserve the number right away
        const titlePromise = getActiveWindowTitle();
        const videoTime = s.video ? now - s.video.startedAt : null;

        const cursorPos = screen.getCursorScreenPoint();
        const display = screen.getDisplayNearestPoint(cursorPos);

        this.widget.hide();
        await new Promise((r) => setTimeout(r, 80));
        let buf;
        try {
            const screenshot = require('screenshot-desktop');
            buf = await screenshot({ screen: display.id, format: 'png' });
        } finally {
            if (this.session === s) this.widget.show();
        }

        let size = pngSize(buf);
        let ext = 'png';
        if (!size) {
            const img = this.electron.nativeImage.createFromBuffer(buf);
            size = img.getSize();
            ext = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpg' : 'png';
        }
        const url = await this.media.putBuffer(buf, ext);

        // Map the native hook coordinates (physical pixels) into the screenshot's pixel space.
        const scale = display.scaleFactor || 1;
        const expectedW = display.bounds.width * scale;
        let clickX;
        let clickY;
        if (Math.abs(size.width - expectedW) > 50 && size.width > expectedW + 100) {
            clickX = hookX; clickY = hookY; // whole multi-monitor root captured
        } else {
            clickX = hookX - display.bounds.x * scale;
            clickY = hookY - display.bounds.y * scale;
        }
        clickX = Math.max(0, Math.min(clickX, size.width));
        clickY = Math.max(0, Math.min(clickY, size.height));

        const app = (await titlePromise) || s.desktopLabel;
        if (this.session !== s && !s.stopping) return;
        const number = stepNumber + 1;
        const fill = (tpl) => tpl.replace('{n}', String(number)).replace('{app}', app);
        s.steps.push({
            id: crypto.randomUUID(),
            number,
            screenshot: url,
            title: fill(s.stepTitleTpl),
            pageTitle: app,
            pageUrl: 'Desktop/' + app,
            timestamp: new Date(now).toISOString(),
            annotations: [],
            clickInfo: {
                x: clickX,
                y: clickY,
                viewportWidth: size.width,
                viewportHeight: size.height,
                element: { tag: 'desktop', text: fill(s.clickLabelTpl) },
            },
            visibleInputs: [],
            _t: videoTime,
        });
        s.steps.sort((a, b) => a.number - b.number);
        this.widget.send('recording-step', s.offset + s.steps.length);
    }

    _videoArgs() {
        const { screen } = this.electron;
        const primary = screen.getPrimaryDisplay();
        const sf = primary.scaleFactor || 1;
        const w = Math.round(primary.size.width * sf);
        const h = Math.round(primary.size.height * sf);
        let input;
        if (process.platform === 'win32') {
            input = ['-f', 'gdigrab', '-framerate', '10', '-draw_mouse', '1', '-i', 'desktop'];
        } else if (process.platform === 'darwin') {
            input = ['-f', 'avfoundation', '-framerate', '10', '-capture_cursor', '1', '-i', 'Capture screen 0:none'];
        } else {
            const display = process.env.DISPLAY;
            if (!display) return null; // pure Wayland without XWayland: no screen grabber available
            input = ['-f', 'x11grab', '-framerate', '10', '-video_size', `${w}x${h}`, '-draw_mouse', '1', '-i', `${display}+0,0`];
        }
        return input.concat([
            '-vf', "scale='min(1280,iw)':-2",
            '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26', '-pix_fmt', 'yuv420p', '-g', '30',
            '-f', 'matroska',
        ]);
    }

    _startVideo() {
        const s = this.session;
        const args = this._videoArgs();
        if (!args) { this.log.warn('[Recorder] no screen grabber for this session type — steps only'); return; }
        fs.mkdirSync(this.paths.temp, { recursive: true });
        const file = path.join(this.paths.temp, 'steptut-rec-' + Date.now() + '.mkv');
        let stderr = '';
        try {
            const proc = spawn(ffmpegPath(), ['-hide_banner', '-y', ...args, file], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
            proc.stderr.on('data', (d) => { if (stderr.length < 4000) stderr += d.toString(); });
            proc.on('error', (err) => { this.log.error('[Recorder] ffmpeg spawn error:', err.message); if (s.video && s.video.proc === proc) s.video = null; });
            proc.on('exit', (code) => {
                if (s.video && s.video.proc === proc && !s.video.stopping) {
                    this.log.error('[Recorder] ffmpeg exited early (code ' + code + '):', stderr.slice(-800));
                    s.video = null;
                }
            });
            s.video = { proc, file, startedAt: Date.now(), stopping: false };
        } catch (e) {
            this.log.error('[Recorder] ffmpeg failed to start:', e.message);
        }
    }

    async _stopVideo(s) {
        const v = s.video;
        if (!v) return null;
        v.stopping = true;
        const proc = v.proc;
        await new Promise((resolve) => {
            let resolved = false;
            const done = () => { if (!resolved) { resolved = true; resolve(); } };
            proc.once('close', done);
            try { proc.stdin.write('q\n'); } catch (e) { /* ignore */ }
            setTimeout(() => { if (!resolved) { try { proc.kill('SIGINT'); } catch (e) { /* ignore */ } } }, 1500);
            setTimeout(() => { if (!resolved) { try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ } } }, 5000);
            setTimeout(done, 6000);
        });
        const st = await fsp.stat(v.file).catch(() => null);
        if (!st || st.size < 4096) {
            this.log.warn('[Recorder] recorded video missing or empty — discarded');
            await fsp.unlink(v.file).catch(() => { });
            return null;
        }
        await fsp.mkdir(this.paths.videos, { recursive: true });
        const target = path.join(this.paths.videos, path.basename(v.file));
        try {
            await fsp.rename(v.file, target);
        } catch (e) {
            await fsp.copyFile(v.file, target);
            await fsp.unlink(v.file).catch(() => { });
        }
        this.log.info('[Recorder] video saved', target, (st.size / 1048576).toFixed(1) + ' MB');
        return { file: target, startedAt: v.startedAt };
    }

    /**
     * Stop recording and persist everything.
     * @returns {Promise<{ guideId: string|null }>}
     */
    async stop() {
        const s = this.session;
        if (!s) return { guideId: null };
        s.stopping = true;
        this.session = null;
        try { if (this.hookStarted) { this._hook().stop(); this.hookStarted = false; } } catch (e) { this.log.warn('[Recorder] hook stop:', e.message); }

        await Promise.allSettled([...s.pending]);
        const videoStartedAt = s.video ? s.video.startedAt : 0;
        const vid = await this._stopVideo(s);
        this.widget.close();

        // Renumber contiguously (a failed capture must not leave a gap).
        s.steps.sort((a, b) => a.number - b.number);
        s.steps.forEach((st, i) => {
            const n = s.offset + i + 1;
            if (st.number !== n) {
                st.title = st.title.replace(String(st.number), String(n));
                st.number = n;
            }
        });
        const steps = s.steps.map((st) => { const c = Object.assign({}, st); delete c._t; return c; });
        let video = null;
        if (vid) {
            const stepTimestamps = s.steps.filter((st) => st._t != null).map((st) => ({ stepNumber: st.number, time: st._t }));
            video = {
                filePath: vid.file,
                stepTimestamps,
                duration: stepTimestamps.length ? stepTimestamps[stepTimestamps.length - 1].time : Date.now() - videoStartedAt,
                hasVideo: true,
            };
        }

        if (!steps.length && !video) return { guideId: s.guideId };
        let doc;
        if (s.guideId && this.library.exists(s.guideId)) doc = await this.library.appendSteps(s.guideId, steps, video);
        else doc = await this.library.create({ name: s.defaultName, language: s.language, steps, video });
        this.log.info('[Recorder] persisted', steps.length, 'steps to guide', doc.id);
        return { guideId: doc.id };
    }

    dispose() {
        try { if (this.hookStarted) this._hook().stop(); } catch (e) { /* ignore */ }
        if (this.session && this.session.video) { try { this.session.video.proc.kill('SIGKILL'); } catch (e) { /* ignore */ } }
    }
}

module.exports = { Recorder, pngSize };
