#!/usr/bin/env node
'use strict';
/**
 * End-to-end test: launches the real Electron app (under Xvfb on Linux CI) against a temporary
 * data directory seeded with a v1 store, then drives it through puppeteer-core.
 *
 *   node test/e2e/run.js            (Linux: wrap with `xvfb-run -a` when no display)
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..', '..');
const PORT = 9300 + Math.floor(Math.random() * 400);
const results = [];
const consoleErrors = [];

function log(...a) { console.log('[e2e]', ...a); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(page, name) {
    if (!process.env.E2E_SHOTS) return;
    fs.mkdirSync(process.env.E2E_SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(process.env.E2E_SHOTS, name + '.png') });
}

async function check(name, fn) {
    const t0 = Date.now();
    try {
        const detail = await fn();
        results.push({ name, ok: true, ms: Date.now() - t0, detail });
        log('✓', name, detail ? '— ' + detail : '');
    } catch (e) {
        results.push({ name, ok: false, ms: Date.now() - t0, detail: e.message });
        log('✗', name, '—', e.message);
    }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

// ---------------------------------------------------------------- fixtures
async function makeFixtures(userData) {
    const sharp = require('sharp');
    const shots = [];
    for (let i = 1; i <= 3; i++) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="100%" height="100%" fill="#${['eef2ff', 'fef3c7', 'dcfce7'][i - 1]}"/>` +
            `<rect x="120" y="120" width="900" height="120" rx="16" fill="#6366f1"/><text x="160" y="200" font-size="64" font-family="sans-serif" fill="#fff">Screen ${i}</text>` +
            `<text x="160" y="400" font-size="40" font-family="sans-serif" fill="#334155">user${i}@example.com — 192.168.1.${i}</text></svg>`;
        const buf = await sharp(Buffer.from(svg)).png().toBuffer();
        shots.push('data:image/png;base64,' + buf.toString('base64'));
    }
    const videosDir = path.join(userData, 'videos');
    fs.mkdirSync(videosDir, { recursive: true });
    const video = path.join(videosDir, 'fixture.mkv');
    execFileSync(require('ffmpeg-static'), ['-y', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=10', '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-f', 'matroska', video], { stdio: 'ignore' });

    const legacy = {
        guides: [
            {
                id: '1700000000001', name: 'Guide with video', language: 'en', createdAt: '2026-01-02T10:00:00Z',
                steps: shots.map((s, i) => ({
                    id: 's' + (i + 1), number: i + 1, title: 'Step ' + (i + 1) + ': Click on App', screenshot: s, annotatedScreenshot: '',
                    pageUrl: 'Desktop/App', timestamp: new Date(Date.UTC(2026, 0, 2, 10, 0, i * 5)).toISOString(), annotations: [],
                    clickInfo: { x: 300 + i * 100, y: 180, viewportWidth: 1920, viewportHeight: 1080, element: { tag: 'desktop', text: 'Click' } },
                })),
                video: { filePath: video, stepTimestamps: [{ stepNumber: 1, time: 1000 }, { stepNumber: 2, time: 3000 }, { stepNumber: 3, time: 5000 }], duration: 5000, hasVideo: true },
            },
            { id: '1700000000002', name: 'Second guide', createdAt: '2026-01-01T10:00:00Z', steps: [{ id: 'x1', number: 1, title: 'Only step', screenshot: shots[0] }] },
        ],
        designerBlocks: { '1700000000001_cover': [{ id: 'blk_1', type: 'hero', content: { title: 'Cover title', subtitle: 'Sub' }, style: { bg: '#312e81', color: '#fff', subtitleColor: '#c7d2fe', fontSize: '32', subtitleSize: '16', padding: '60', align: 'center' } }] },
        designerPages: {},
        ai_config: { provider: 'openrouter', model: 'demo' },
    };
    fs.writeFileSync(path.join(userData, 'steptut-data.json'), JSON.stringify(legacy));
    const size = fs.statSync(path.join(userData, 'steptut-data.json')).size;
    return { legacySize: size };
}

// ---------------------------------------------------------------- app
function waitForDevtools(timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs;
    return new Promise((resolve, reject) => {
        const tryOnce = () => {
            http.get(`http://127.0.0.1:${PORT}/json/version`, (res) => {
                let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve(JSON.parse(d)));
            }).on('error', () => {
                if (Date.now() > deadline) reject(new Error('devtools endpoint not reachable'));
                else setTimeout(tryOnce, 300);
            });
        };
        tryOnce();
    });
}

async function findPage(browser, re, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        for (const t of browser.targets()) {
            if (t.type() === 'page' && re.test(t.url())) {
                const p = await t.page();
                if (p) return p;
            }
        }
        await sleep(200);
    }
    throw new Error('page not found: ' + re);
}

function watch(page, label) {
    page.on('console', (m) => {
        if (m.type() === 'error') {
            const text = m.text();
            if (/fonts\.(googleapis|gstatic)|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(text)) return;
            consoleErrors.push(label + ': ' + text);
        }
    });
    page.on('pageerror', (e) => consoleErrors.push(label + ' pageerror: ' + e.message));
}

async function main() {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'steptut-e2e-'));
    log('userData', userData);
    const fx = await makeFixtures(userData);
    log('v1 store size', (fx.legacySize / 1024).toFixed(0), 'KB');

    const electronBin = require(path.join(ROOT, 'node_modules', 'electron'));
    const t0 = Date.now();
    const proc = spawn(electronBin, ['.', `--remote-debugging-port=${PORT}`, '--no-sandbox'], {
        cwd: ROOT,
        env: Object.assign({}, process.env, { STEPTUT_DEV: '1', STEPTUT_USER_DATA: userData, ELECTRON_ENABLE_LOGGING: '1' }),
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let mainLog = '';
    proc.stdout.on('data', (d) => { mainLog += d; });
    proc.stderr.on('data', (d) => { mainLog += d; });

    const puppeteer = require('puppeteer-core');
    let browser;
    try {
        await waitForDevtools();
        browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${PORT}`, defaultViewport: null });

        // ---------------- dashboard
        const page = await findPage(browser, /dashboard\.html/);
        watch(page, 'main');
        await page.waitForSelector('.project-card', { timeout: 15000 });
        const startupMs = Date.now() - t0;
        const readyMatch = /\[Boot\] main window ready in (\d+) ms/.exec(mainLog);

        await check('v1 data migrated and dashboard lists guides', async () => {
            const n = await page.$$eval('.project-card', (els) => els.length);
            assert(n === 2, 'expected 2 cards, got ' + n);
            assert(fs.existsSync(path.join(userData, 'steptut-data.v1-backup.json')), 'v1 backup kept');
            return `${n} cards; app-reported window ready ${readyMatch ? readyMatch[1] + ' ms' : '?'} (harness incl. devtools attach ${startupMs} ms)`;
        });

        await check('dashboard uses generated thumbnails (not full screenshots)', async () => {
            await page.waitForFunction(() => [...document.querySelectorAll('.card-thumb img')].every((i) => i.complete && i.naturalWidth > 0), { timeout: 10000 });
            const info = await page.$$eval('.card-thumb img', (imgs) => imgs.map((i) => ({ src: i.src, w: i.naturalWidth })));
            assert(info.every((i) => /\/media\/thumbs\//.test(i.src)), 'thumb URLs');
            assert(info.every((i) => i.w <= 360), 'thumb width ' + info.map((i) => i.w));
            await shot(page, '1-dashboard');
            return info.map((i) => i.w + 'px').join(', ');
        });

        await check('search filters guides', async () => {
            await page.type('#guideSearch', 'second');
            const n = await page.$$eval('.project-card', (els) => els.length);
            await page.$eval('#guideSearch', (el) => { el.value = ''; el.dispatchEvent(new Event('input')); });
            assert(n === 1, 'filtered to ' + n);
        });

        // ---------------- editor
        const tOpen = Date.now();
        await page.click('.project-card[data-id="1700000000001"]');
        await page.waitForFunction(() => location.pathname.endsWith('editor.html') && window.editorCtrl && editorCtrl.guide && document.querySelectorAll('.step-card').length === 3, { timeout: 15000 });
        const openMs = Date.now() - tOpen;

        await check('editor opens guide; screenshots are media URLs', async () => {
            const g = await page.evaluate(() => editorCtrl.guide);
            assert(g.steps.every((s) => /^steptut:\/\/app\/media\//.test(s.screenshot)), 'urls');
            await page.waitForFunction(() => { const i = document.querySelector('.main-screenshot'); return i && i.complete && i.naturalWidth === 1920; }, { timeout: 10000 }); // others are lazy-loaded on scroll
            await shot(page, '2-editor');
            return `opened in ${openMs} ms`;
        });

        await check('heavy libraries are not loaded at startup', async () => {
            const libs = await page.evaluate(() => ({ jspdf: !!window.jspdf, pptx: !!window.PptxGenJS, tess: !!window.Tesseract }));
            assert(!libs.pptx && !libs.tess, JSON.stringify(libs));
            return JSON.stringify(libs);
        });

        await check('selecting a step does not rebuild the page', async () => {
            await page.evaluate(() => { window.__marker = document.querySelector('.main-screenshot'); });
            await page.click('.step-thumb[data-id="s2"]');
            const r = await page.evaluate(() => ({
                same: window.__marker === document.querySelector('.main-screenshot'),
                active: document.querySelector('#step-s2').classList.contains('active'),
                props: !!document.getElementById('propTitle'),
            }));
            assert(r.same && r.active && r.props, JSON.stringify(r));
        });

        await check('recording video streams through steptut:// with seeking', async () => {
            const r = await page.evaluate(async () => {
                const v = document.getElementById('videoPlayer');
                if (v.readyState < 1) await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('video error ' + (v.error && v.error.code))); setTimeout(() => rej(new Error('timeout')), 8000); });
                v.currentTime = 4;
                await new Promise((res) => { v.onseeked = res; setTimeout(res, 3000); });
                return { dur: v.duration, t: v.currentTime, src: v.src.slice(0, 30) };
            });
            assert(r.dur > 5, 'duration ' + r.dur);
            return `duration ${r.dur.toFixed(1)}s, seeked to ${r.t.toFixed(1)}s`;
        });

        await check('annotation saved at native resolution, then autosaved as a file', async () => {
            await page.evaluate(() => editorCtrl.openAnnotation('s1'));
            await page.waitForFunction(() => document.getElementById('annModalOverlay').classList.contains('show'));
            const box = await (await page.$('#annotationCanvas')).boundingBox();
            await page.evaluate(() => { editorCtrl.annTool = 'rect'; });
            await page.mouse.move(box.x + 40, box.y + 40);
            await page.mouse.down();
            for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 40 + i * 20, box.y + 40 + i * 10);
            await page.mouse.up();
            await page.evaluate(() => { editorCtrl.annTool = 'blur'; });
            await page.mouse.move(box.x + 60, box.y + 150);
            await page.mouse.down();
            await page.mouse.move(box.x + 300, box.y + 200, { steps: 8 });
            await page.mouse.up();
            await shot(page, '3-annotate');
            await page.click('#annSave');
            const dims = await page.evaluate(() => new Promise((res) => {
                const s = editorCtrl.guide.steps[0];
                const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight, anns: s.annotations.length }); im.src = s.annotatedScreenshot;
            }));
            assert(dims.w === 1920 && dims.h === 1080, 'annotated size ' + dims.w + 'x' + dims.h);
            await page.waitForFunction(() => /^steptut:\/\/app\/media\//.test(editorCtrl.guide.steps[0].annotatedScreenshot), { timeout: 8000 });
            const stored = await page.evaluate(() => window.electronAPI.getGuide('1700000000001'));
            assert(/^steptut:\/\/app\/media\//.test(stored.steps[0].annotatedScreenshot), 'persisted as media URL');
            return `${dims.w}x${dims.h}, ${dims.anns} annotations`;
        });

        await check('undo reverts an image edit (v1 could not)', async () => {
            const r = await page.evaluate(() => {
                const before = editorCtrl.guide.steps[0].annotatedScreenshot;
                editorCtrl.undo();
                const after = editorCtrl.guide.steps[0].annotatedScreenshot;
                editorCtrl.redo();
                return { before: !!before, after, redo: editorCtrl.guide.steps[0].annotatedScreenshot === before };
            });
            assert(r.before && !r.after && r.redo, JSON.stringify(r));
        });

        await check('title edits autosave without manual save', async () => {
            await page.$eval('#guideTitle', (el) => { el.focus(); el.select(); });
            await page.keyboard.press('Backspace');
            await page.type('#guideTitle', 'Renamed guide');
            await page.waitForFunction(async () => (await window.electronAPI.getGuide('1700000000001')).name === 'Renamed guide', { timeout: 6000, polling: 300 });
        });

        await check('PDF export renders all pages', async () => {
            const r = await page.evaluate(async () => {
                await SteptutLibs.load('jspdf', 'html2canvas');
                window.jspdf.jsPDF.API.save = function (name) { window.__pdf = { name, pages: this.getNumberOfPages(), bytes: this.output('arraybuffer').byteLength }; };
                await editorCtrl.exportPDF();
                return window.__pdf;
            });
            assert(r && r.pages >= 3 && r.bytes > 50000, JSON.stringify(r));
            return `${r.pages} pages, ${(r.bytes / 1024).toFixed(0)} KB`;
        });

        await check('PPTX export builds slides with embedded images', async () => {
            const r = await page.evaluate(async () => {
                await SteptutLibs.load('pptx');
                window.PptxGenJS.prototype.writeFile = async function () {
                    const blob = await this.write({ outputType: 'blob' });
                    window.__pptx = { slides: this.slides.length, bytes: blob.size };
                };
                await editorCtrl.exportPPTX();
                return window.__pptx;
            });
            assert(r && r.slides >= 3 && r.bytes > 50000, JSON.stringify(r));
            return `${r.slides} slides, ${(r.bytes / 1024).toFixed(0)} KB`;
        });

        await check('HTML / Markdown exports are self-contained (no steptut:// links)', async () => {
            const r = await page.evaluate(async () => {
                const map = await editorCtrl.bakeAllClickDots(true);
                const html = editorCtrl.buildFullHtml(editorCtrl.gatherThemeConfig(), map);
                return { allData: Object.values(map).every((v) => v.startsWith('data:image/')), leaks: (html.match(/steptut:\/\/app\/media/g) || []).length, size: html.length };
            });
            assert(r.allData, 'baked images must be data URLs');
            assert(r.leaks === 0, 'html references media URLs: ' + r.leaks);
            return `${(r.size / 1024).toFixed(0)} KB HTML`;
        });

        await check('GIF frame rendering works (lazy-loaded encoder)', async () => {
            const r = await page.evaluate(async () => {
                const settings = editorCtrl._getGifSettings();
                const out = await editorCtrl._renderStepGif(1, settings);
                return { ok: typeof out === 'string' && out.startsWith('data:image/gif'), len: out ? out.length : 0 };
            });
            assert(r.ok, JSON.stringify(r));
            return `${(r.len / 1024).toFixed(0)} KB`;
        });

        await check('translation copy shares screenshots (no duplicated files)', async () => {
            const before = fs.readdirSync(path.join(userData, 'media')).filter((f) => f.endsWith('.png')).length;
            await page.evaluate(async () => {
                const g = JSON.parse(JSON.stringify(editorCtrl.guide));
                g.id = 'copy-1'; g.name = 'Copy';
                await window.electronAPI.saveGuide(g);
            });
            const after = fs.readdirSync(path.join(userData, 'media')).filter((f) => f.endsWith('.png')).length;
            assert(after === before, `${before} -> ${after}`);
        });

        // ---------------- designer
        await check('designer loads migrated blocks, edits persist, back to editor', async () => {
            await page.evaluate(() => editorCtrl.openDesigner());
            await page.waitForFunction(() => location.pathname.endsWith('designer.html') && document.querySelectorAll('.ds-block').length === 1, { timeout: 10000 });
            await page.evaluate(() => {
                const dt = new DataTransfer();
                dt.setData('block-type', 'text');
                document.getElementById('designCanvas').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
            });
            await page.waitForFunction(() => document.querySelectorAll('.ds-block').length === 2);
            await shot(page, '4-designer');
            // inline edit of the hero title
            await page.evaluate(() => {
                const el = document.querySelector('.ds-block [contenteditable][data-field="title"]');
                el.focus(); el.innerText = 'Edited inline'; el.blur();
            });
            await sleep(700);
            const d = await page.evaluate(() => window.electronAPI.getDesigner('1700000000001'));
            assert(d.blocks.cover.length === 2, 'blocks ' + d.blocks.cover.length);
            assert(d.blocks.cover[0].content.title === 'Edited inline', 'inline edit lost: ' + d.blocks.cover[0].content.title);
            await page.click('#backToEditor');
            await page.waitForFunction(() => location.pathname.endsWith('editor.html') && window.editorCtrl && editorCtrl.guide, { timeout: 10000 });
        });

        // ---------------- language
        await check('language choice persists across windows/pages', async () => {
            await page.evaluate(() => AppI18n.toggleLanguage());
            const lang = await page.evaluate(() => AppI18n.currentLang);
            await Promise.all([
                page.waitForNavigation({ waitUntil: 'load', timeout: 15000 }),
                page.evaluate(() => { window.electronAPI.openDashboard(); }),
            ]);
            await page.waitForSelector('.project-card', { timeout: 10000 });
            const after = await page.evaluate(() => ({ lang: AppI18n.currentLang, dir: document.documentElement.dir }));
            await shot(page, '5-dashboard-ar');
            await page.evaluate(() => AppI18n.toggleLanguage());
            assert(after.lang === lang, JSON.stringify({ lang, after }));
            return `${lang} / dir=${after.dir}`;
        });

        await check('deleting a guide removes it and its unshared files', async () => {
            const mediaBefore = fs.readdirSync(path.join(userData, 'media')).filter((f) => f.endsWith('.png')).length;
            await page.evaluate(() => window.electronAPI.deleteGuide('1700000000002'));
            const list = await page.evaluate(() => window.electronAPI.listGuides());
            const mediaAfter = fs.readdirSync(path.join(userData, 'media')).filter((f) => f.endsWith('.png')).length;
            assert(!list.some((g) => g.id === '1700000000002'), 'still listed');
            assert(mediaAfter === mediaBefore - 1, `media ${mediaBefore} -> ${mediaAfter}`);
            return `media files ${mediaBefore} -> ${mediaAfter}`;
        });

        await check('renderer memory after full session', async () => {
            const m = await page.metrics();
            return `JS heap ${(m.JSHeapUsedSize / 1048576).toFixed(1)} MB`;
        });

        await check('no uncaught renderer errors', async () => {
            assert(consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));
        });

        await check('security: page cannot read arbitrary files via steptut://app/file', async () => {
            const status = await page.evaluate(async () => (await fetch('steptut://app/file?p=' + encodeURIComponent('/etc/passwd'))).status);
            assert(status === 403, 'status ' + status);
        });

    } catch (e) {
        log('FATAL', e.stack || e.message);
        results.push({ name: 'harness', ok: false, detail: e.message });
    } finally {
        try { if (browser) await browser.disconnect(); } catch (e) { /* ignore */ }
        proc.kill('SIGTERM');
        await sleep(1000);
        try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    }

    const failed = results.filter((r) => !r.ok);
    console.log('\n' + results.map((r) => (r.ok ? '  ✓ ' : '  ✗ ') + r.name + (r.detail ? '  (' + r.detail + ')' : '')).join('\n'));
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
    if (failed.length) {
        console.log('\n--- main process log (tail) ---\n' + mainLog.split('\n').filter((l) => !/^\s*$/.test(l)).slice(-40).join('\n'));
    }
    if (!process.env.KEEP_E2E_DATA) fs.rmSync(userData, { recursive: true, force: true });
    process.exit(failed.length ? 1 : 0);
}

main();
