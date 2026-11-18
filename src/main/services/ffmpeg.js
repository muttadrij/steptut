'use strict';
/**
 * Async ffmpeg runner. Every invocation uses spawn() with an argument array:
 * no shell (no injection), and the main process event loop keeps running while
 * ffmpeg works (v1 used execSync, freezing every window for up to 10 minutes).
 */
const { spawn } = require('child_process');
const fs = require('fs');

let FFMPEG_PATH = 'ffmpeg';
try {
    let ff = require('ffmpeg-static');
    // Inside a packaged app the binary is unpacked next to app.asar.
    if (ff && ff.includes('app.asar' + require('path').sep)) ff = ff.replace('app.asar', 'app.asar.unpacked');
    if (ff && fs.existsSync(ff)) FFMPEG_PATH = ff;
} catch (e) { /* use PATH */ }

function ffmpegPath() { return FFMPEG_PATH; }

/**
 * Run ffmpeg and resolve when it exits successfully.
 * @param {string[]} args
 * @param {{ timeoutMs?: number, onProgress?: (line: string) => void }} [opts]
 * @returns {Promise<{ stderr: string }>}
 */
function runFfmpeg(args, opts = {}) {
    const timeoutMs = opts.timeoutMs || 10 * 60 * 1000;
    return new Promise((resolve, reject) => {
        let stderr = '';
        let done = false;
        const proc = spawn(FFMPEG_PATH, ['-hide_banner', '-nostdin', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        const timer = setTimeout(() => {
            if (done) return;
            try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
            finish(new Error('ffmpeg timed out after ' + Math.round(timeoutMs / 1000) + 's'));
        }, timeoutMs);
        function finish(err) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (err) { err.stderr = stderr; reject(err); } else resolve({ stderr });
        }
        proc.stderr.on('data', (d) => {
            const s = d.toString();
            stderr = (stderr + s).slice(-20000);
            if (opts.onProgress) opts.onProgress(s);
        });
        proc.on('error', (e) => finish(e));
        proc.on('close', (code) => {
            if (code === 0) finish(null);
            else finish(new Error('ffmpeg exited with code ' + code + ': ' + stderr.slice(-600)));
        });
    });
}

/** Media duration in seconds, parsed from `ffmpeg -i` (ffprobe is not bundled). */
function probeDurationSec(file) {
    return new Promise((resolve) => {
        let stderr = '';
        const proc = spawn(FFMPEG_PATH, ['-hide_banner', '-i', file], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ } }, 15000);
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        proc.on('error', () => { clearTimeout(timer); resolve(0); });
        proc.on('close', () => {
            clearTimeout(timer);
            const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.?\d*)/);
            resolve(m ? (parseInt(m[1], 10) * 3600) + (parseInt(m[2], 10) * 60) + parseFloat(m[3]) : 0);
        });
    });
}

/**
 * ffmpeg filter that scales to even dimensions and paints opaque boxes over sensitive regions.
 * Regions are fractions of the frame; timed regions (start/end in seconds) are only drawn while visible.
 */
function buildBlurFilterChain(blurRegions, scaleFilter, clipStartSec) {
    if (!Array.isArray(blurRegions) || blurRegions.length === 0) return scaleFilter;
    const clipStart = Number.isFinite(Number(clipStartSec)) ? Number(clipStartSec) : 0;
    let filters = scaleFilter;
    for (const r of blurRegions) {
        const num = (v) => { const n = Number(v); return Number.isFinite(n) ? parseFloat(n.toFixed(4)) : 0; };
        let enable = '';
        if (Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start) {
            const s = Math.max(0, r.start - clipStart);
            const e = Math.max(s + 0.05, r.end - clipStart);
            enable = `:enable='between(t,${s.toFixed(3)},${e.toFixed(3)})'`;
        }
        filters += `,drawbox=x=iw*${num(r.x)}:y=ih*${num(r.y)}:w=iw*${num(r.w)}:h=ih*${num(r.h)}:color=black:t=fill${enable}`;
    }
    return filters;
}

module.exports = { ffmpegPath, runFfmpeg, probeDurationSec, buildBlurFilterChain };
