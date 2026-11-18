'use strict';
/**
 * Video / image processing on top of ffmpeg — all asynchronous.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { runFfmpeg, probeDurationSec, buildBlurFilterChain } = require('./ffmpeg');

const EVEN_SCALE = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

class MediaTools {
    /** @param {{ paths: any, logger: any }} deps */
    constructor(deps) {
        this.paths = deps.paths;
        this.log = deps.logger;
        fs.mkdirSync(this.paths.temp, { recursive: true });
    }

    /** Safe path inside the app temp dir. */
    tempPath(name) {
        const clean = String(name || 'tmp').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'tmp';
        return path.join(this.paths.temp, crypto.randomUUID().slice(0, 8) + '-' + clean);
    }

    /**
     * Cut [startMs, endMs] out of a recording as GIF or MP4, with optional blur boxes.
     * @returns {Promise<{success: boolean, path?: string, error?: string}>}
     */
    async extractClip({ videoPath, startMs, endMs, outputPath, format, blurRegions }) {
        if (!videoPath || !fs.existsSync(videoPath)) return { success: false, error: 'ملف الفيديو غير موجود: ' + (videoPath || '(فارغ)') };
        const st = await fsp.stat(videoPath).catch(() => null);
        if (!st || st.size < 4096) return { success: false, error: 'ملف الفيديو فارغ أو تالف. سجّل مرة أخرى.' };
        const out = outputPath || this.tempPath('clip.' + (format === 'gif' ? 'gif' : 'mp4'));
        const startSec = (Math.max(0, Number(startMs) || 0) / 1000).toFixed(3);
        const durSec = (Math.max(50, (Number(endMs) || 0) - (Number(startMs) || 0)) / 1000).toFixed(3);
        const filter = buildBlurFilterChain(blurRegions, EVEN_SCALE, Number(startSec));
        try {
            if (format === 'gif') {
                const palette = this.tempPath('palette.png');
                await runFfmpeg(['-y', '-ss', startSec, '-t', durSec, '-i', videoPath, '-vf', `fps=10,${filter},palettegen`, palette], { timeoutMs: 60000 });
                await runFfmpeg(['-y', '-ss', startSec, '-t', durSec, '-i', videoPath, '-i', palette,
                    '-lavfi', `fps=10,${filter}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5`, out], { timeoutMs: 120000 });
                fsp.unlink(palette).catch(() => { });
            } else {
                await runFfmpeg(['-y', '-ss', startSec, '-t', durSec, '-i', videoPath, '-vf', filter,
                    '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', out], { timeoutMs: 120000 });
            }
            const os = await fsp.stat(out).catch(() => null);
            if (!os || os.size < 1024) return { success: false, error: 'فشل إنتاج ملف التصدير — حاول مرة أخرى' };
            return { success: true, path: out };
        } catch (err) {
            const stderr = String(err.stderr || '');
            this.log.error('[Media] extractClip failed:', err.message);
            if (/moov atom not found|Invalid data/.test(stderr)) return { success: false, error: 'ملف الفيديو تالف. سجّل شرح جديد وسيعمل بشكل سليم.' };
            return { success: false, error: 'خطأ في التصدير: ' + String(err.message || err).slice(0, 200) };
        }
    }

    /** One frame as a PNG data URL (used for OCR and AI vision). */
    async extractFrame(videoPath, timestampMs, maxWidth) {
        if (!videoPath || !fs.existsSync(videoPath)) return null;
        const out = this.tempPath('frame.png');
        const args = ['-y', '-ss', (Math.max(0, Number(timestampMs) || 0) / 1000).toFixed(3), '-i', videoPath, '-frames:v', '1'];
        if (maxWidth) args.push('-vf', `scale='min(${Math.round(Number(maxWidth))},iw)':-2`);
        args.push(out);
        try {
            await runFfmpeg(args, { timeoutMs: 20000 });
            const buf = await fsp.readFile(out);
            return 'data:image/png;base64,' + buf.toString('base64');
        } catch (e) {
            this.log.warn('[Media] extractFrame failed:', e.message);
            return null;
        } finally {
            fsp.unlink(out).catch(() => { });
        }
    }

    /** Copy / remux / blur-render a recording to a user-chosen destination. */
    async exportVideo(srcPath, destPath, blurRegions) {
        const ext = path.extname(srcPath).toLowerCase();
        const destExt = path.extname(destPath).toLowerCase();
        if (Array.isArray(blurRegions) && blurRegions.length) {
            await runFfmpeg(['-y', '-i', srcPath, '-vf', buildBlurFilterChain(blurRegions, EVEN_SCALE, 0),
                '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', destPath]);
        } else if (destExt === ext) {
            await fsp.copyFile(srcPath, destPath);
        } else {
            await runFfmpeg(['-y', '-i', srcPath, '-c', 'copy', destPath]);
        }
        return destPath;
    }

    /** Encode a list of PNG data-URL frames as GIF or MP4. */
    async encodeFrames({ frames, outputPath, format, fps, width }) {
        if (!outputPath) return { success: false, error: 'Output path required' };
        if (!Array.isArray(frames) || !frames.length) return { success: false, error: 'No frames' };
        const dir = await fsp.mkdtemp(path.join(this.paths.temp, 'export-'));
        try {
            await Promise.all(frames.map((f, i) => {
                const b64 = String(f).replace(/^data:image\/\w+;base64,/, '');
                return fsp.writeFile(path.join(dir, `frame_${String(i).padStart(5, '0')}.png`), Buffer.from(b64, 'base64'));
            }));
            const pattern = path.join(dir, 'frame_%05d.png');
            const rate = String(fps || 1);
            const w = width ? String(Math.round(Number(width))) : '-1';
            if (format === 'gif') {
                const palette = path.join(dir, 'palette.png');
                await runFfmpeg(['-y', '-framerate', rate, '-i', pattern, '-vf', `fps=${rate},scale=${w}:-1:flags=lanczos,palettegen=max_colors=256:stats_mode=diff`, palette], { timeoutMs: 120000 });
                await runFfmpeg(['-y', '-framerate', rate, '-i', pattern, '-i', palette,
                    '-lavfi', `fps=${rate},scale=${w}:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`, outputPath], { timeoutMs: 300000 });
            } else {
                await runFfmpeg(['-y', '-framerate', rate, '-i', pattern, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-crf', '18',
                    '-vf', `scale=${w}:-2:flags=lanczos,pad=ceil(iw/2)*2:ceil(ih/2)*2`, outputPath], { timeoutMs: 300000 });
            }
            return { success: true, path: outputPath };
        } catch (err) {
            this.log.error('[Media] encodeFrames failed:', err.message);
            return { success: false, error: err.message || String(err) };
        } finally {
            fsp.rm(dir, { recursive: true, force: true }).catch(() => { });
        }
    }

    /** Attach a voiceover to a recording (replace or mix the audio track). */
    async attachVoiceover({ videoPath, audioPath, outputPath, mode }) {
        if (!videoPath || !fs.existsSync(videoPath)) return { error: 'video not found' };
        if (!audioPath || !fs.existsSync(audioPath)) return { error: 'audio not found' };
        if (!outputPath) return { error: 'no output path' };
        try {
            let args;
            if (mode === 'mix') {
                args = ['-y', '-i', videoPath, '-i', audioPath, '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=first:dropout_transition=2,volume=1.15[a]',
                    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outputPath];
            } else {
                // Pad the voiceover with silence to the exact video length (`apad -shortest` deadlocks ffmpeg-static).
                const dur = await probeDurationSec(videoPath);
                if (dur > 0) {
                    const d3 = dur.toFixed(3);
                    args = ['-y', '-i', videoPath, '-i', audioPath, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', `apad=whole_dur=${d3}`, '-t', d3,
                        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outputPath];
                } else {
                    args = ['-y', '-i', videoPath, '-i', audioPath, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-shortest',
                        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outputPath];
                }
            }
            await runFfmpeg(args, { timeoutMs: 15 * 60 * 1000 });
            const st = await fsp.stat(outputPath).catch(() => null);
            if (!st) return { error: 'ffmpeg produced no output' };
            this.log.info('[Media] voiceover attached ->', outputPath);
            return { ok: true, path: outputPath, size: st.size };
        } catch (e) {
            this.log.error('[Media] voiceover attach failed:', e.message);
            return { error: String(e.stderr || e.message).slice(-500) };
        }
    }
}

module.exports = { MediaTools };
