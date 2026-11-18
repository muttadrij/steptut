#!/usr/bin/env node
'use strict';
/**
 * Recording end-to-end test (Linux/X11 only): starts a recording through the real IPC, injects
 * system-level mouse clicks with XTest, stops, and checks the guide that the main process persisted
 * (screenshots on disk, click coordinates, video with step timestamps).
 *
 *   xvfb-run -a -s "-screen 0 1920x1080x24" node test/e2e/recording.js
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..', '..');
const PORT = 9800 + Math.floor(Math.random() * 100);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Real X server click via libXtst (what a user's mouse would generate). */
function xClick(x, y) {
    const py = `
import ctypes, time
x11 = ctypes.CDLL('libX11.so.6'); xt = ctypes.CDLL('libXtst.so.6')
x11.XOpenDisplay.restype = ctypes.c_void_p
d = x11.XOpenDisplay(None)
xt.XTestFakeMotionEvent(ctypes.c_void_p(d), -1, ${Math.round(x)}, ${Math.round(y)}, 0)
xt.XTestFakeButtonEvent(ctypes.c_void_p(d), 1, 1, 0)
x11.XFlush(ctypes.c_void_p(d)); time.sleep(0.05)
xt.XTestFakeButtonEvent(ctypes.c_void_p(d), 1, 0, 0)
x11.XFlush(ctypes.c_void_p(d)); x11.XCloseDisplay(ctypes.c_void_p(d))
`;
    execFileSync('python3', ['-c', py]);
}

async function main() {
    if (process.platform !== 'linux' || !process.env.DISPLAY) { console.log('skip: needs Linux + X display'); return; }
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'steptut-rec-'));
    const electronBin = require(path.join(ROOT, 'node_modules', 'electron'));
    const proc = spawn(electronBin, ['.', `--remote-debugging-port=${PORT}`, '--no-sandbox'], {
        cwd: ROOT, env: Object.assign({}, process.env, { STEPTUT_DEV: '1', STEPTUT_USER_DATA: userData }), stdio: ['ignore', 'pipe', 'pipe'],
    });
    let mainLog = '';
    proc.stdout.on('data', (d) => { mainLog += d; });
    proc.stderr.on('data', (d) => { mainLog += d; });
    const puppeteer = require('puppeteer-core');
    let ok = true;
    const fail = (m) => { ok = false; console.log('✗', m); };
    try {
        for (let i = 0; i < 100; i++) {
            const up = await new Promise((r) => http.get(`http://127.0.0.1:${PORT}/json/version`, () => r(true)).on('error', () => r(false)));
            if (up) break;
            await sleep(200);
        }
        const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${PORT}`, defaultViewport: null });
        let page;
        for (let i = 0; i < 100 && !page; i++) {
            const t = browser.targets().find((x) => x.type() === 'page' && /dashboard\.html/.test(x.url()));
            if (t) page = await t.page();
            else await sleep(200);
        }
        await page.waitForSelector('#btnRecord');

        await page.evaluate(() => window.electronAPI.startRecording({ defaultName: 'Recorded guide', stepTitleTpl: 'Step {n}: Click on {app}', clickLabelTpl: 'Click on {app}', desktopLabel: 'Desktop' }));
        await sleep(2500); // widget + ffmpeg spin-up
        const clicks = [[400, 300], [900, 500], [1500, 800]];
        for (const [x, y] of clicks) { xClick(x, y); await sleep(1200); }
        await sleep(800);

        // stop via the widget's IPC, like the Stop button
        const widgetTarget = browser.targets().find((x) => x.type() === 'page' && /widget\.html/.test(x.url()));
        if (!widgetTarget) fail('recording widget not shown');
        const widget = widgetTarget && await widgetTarget.page();
        const counter = widget ? await widget.$eval('#stepCount', (el) => el.textContent) : '';
        if (widget) await widget.evaluate(() => { window.electronAPI.stopRecording(); });

        // the main window navigates to the new guide
        let guide = null;
        for (let i = 0; i < 60 && !guide; i++) {
            await sleep(300);
            const t = browser.targets().find((x) => x.type() === 'page' && /editor\.html\?id=/.test(x.url()));
            if (t) {
                const ed = await t.page();
                await ed.waitForFunction(() => window.editorCtrl && editorCtrl.guide, { timeout: 15000 });
                guide = await ed.evaluate(() => editorCtrl.guide);
            }
        }
        if (!guide) throw new Error('editor did not open the recorded guide');

        console.log('widget counter:', counter);
        if (guide.steps.length !== clicks.length) fail(`expected ${clicks.length} steps, got ${guide.steps.length}`); else console.log('✓', guide.steps.length, 'steps captured');
        guide.steps.forEach((s, i) => {
            const name = (s.screenshot || '').replace('steptut://app/media/', '');
            const file = path.join(userData, 'media', name);
            if (!fs.existsSync(file)) fail('screenshot file missing for step ' + (i + 1));
            const ci = s.clickInfo || {};
            const [ex, ey] = clicks[i];
            if (Math.abs(ci.x - ex) > 2 || Math.abs(ci.y - ey) > 2) fail(`step ${i + 1} click at ${ci.x},${ci.y} expected ${ex},${ey}`);
        });
        if (ok) console.log('✓ screenshots stored as files, click coordinates exact');
        if (!guide.video || !guide.video.filePath || !fs.existsSync(guide.video.filePath)) fail('video missing');
        else {
            const mb = fs.statSync(guide.video.filePath).size / 1048576;
            console.log('✓ video', path.basename(guide.video.filePath), mb.toFixed(2) + ' MB,', guide.video.stepTimestamps.length, 'step timestamps');
            if (guide.video.stepTimestamps.length !== clicks.length) fail('timestamps ' + guide.video.stepTimestamps.length);
        }
        if (!/^Step 1: Click on/.test(guide.steps[0].title)) fail('title ' + guide.steps[0].title);
        await browser.disconnect();
    } catch (e) {
        fail(e.stack || e.message);
    } finally {
        proc.kill('SIGTERM');
        await sleep(1000);
        try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    }
    if (!ok) console.log('--- main log ---\n' + mainLog.split('\n').filter((l) => /Recorder|ERROR|WARN/.test(l)).slice(-30).join('\n'));
    console.log(ok ? '\nrecording test passed' : '\nrecording test FAILED');
    fs.rmSync(userData, { recursive: true, force: true });
    process.exit(ok ? 0 : 1);
}

main();
