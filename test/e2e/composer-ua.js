#!/usr/bin/env node
'use strict';
/**
 * Composer user-agent check: opens a real composer window through WindowManager.openComposer()
 * and compares the identity the page sees with the identity its own Chromium reports.
 *
 * This is the regression guard for the Medium export: the window has to look like plain Chrome
 * (no `Electron/` token, which Medium refuses) without claiming an operating system other than the
 * one it is running on (a mismatch there is what Cloudflare walls on Linux).
 *
 * Offline on purpose — the window loads a local page, not medium.com — so it runs on every CI
 * runner. Linux needs a display: the script re-execs itself under xvfb-run when DISPLAY is unset.
 *
 *   node test/e2e/composer-ua.js
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const RESULT_PREFIX = 'COMPOSER-UA ';

// The string the composer window sent before this fix, kept here only to show what the check
// catches on a non-Windows machine.
const LEGACY_WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

function log(...a) { console.log('[composer-ua]', ...a); }
function fail(msg) { console.error('[composer-ua] ✗ ' + msg); process.exitCode = 1; }

/** Which operating system an identity claims, as the parts that must agree. */
function uaFamily(ua) {
    if (/Windows NT/.test(ua)) return 'windows';
    if (/Macintosh/.test(ua)) return 'mac';
    const linux = /X11; Linux (\S+?)[);]/.exec(ua);
    if (linux) return 'linux:' + linux[1];
    return 'unknown';
}
function navigatorFamily(platform) {
    if (/^Win/i.test(platform)) return 'windows';
    if (/^Mac/i.test(platform)) return 'mac';
    if (/^Linux/i.test(platform)) return 'linux:' + String(platform).split(/\s+/)[1];
    return 'unknown';
}

function startServer() {
    const seen = { headers: null };
    const server = http.createServer((req, res) => {
        seen.headers = req.headers;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<!doctype html><title>composer user agent</title><p>local composer page</p>');
    });
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: 'http://127.0.0.1:' + server.address().port + '/' }));
    });
}

/**
 * The Electron side: build a composer window exactly the way the app does, then read back what the
 * page sees. Prints one RESULT line with JSON and quits.
 */
function electronMain() {
    // Written out to a temp directory and run by Electron, so everything it needs comes from the
    // environment or a require inside the function.
    const path = require('path');
    const RESULT_PREFIX = 'COMPOSER-UA ';
    const { app } = require('electron');
    const root = process.env.COMPOSER_UA_ROOT;
    const { WindowManager } = require(path.join(root, 'src/main/windows'));
    const { composerUserAgent } = require(path.join(root, 'src/main/user-agent'));

    const pageUrl = process.env.COMPOSER_UA_URL;
    const legacy = process.env.COMPOSER_UA_LEGACY === '1';
    const legacyUa = process.env.COMPOSER_UA_LEGACY_STRING;

    app.whenReady().then(async () => {
        const windows = new WindowManager({ icon: undefined, settings: { getOne: () => null }, logger: console });
        // Legacy run: park the window on about:blank so the old string is in place before the real
        // navigation starts.
        const win = windows.openComposer(legacy ? 'about:blank' : pageUrl);
        if (legacy) {
            win.webContents.setUserAgent(legacyUa);
            win.loadURL(pageUrl);
        }
        win.webContents.on('did-finish-load', async () => {
            if (!String(win.webContents.getURL()).startsWith('http://127.0.0.1')) return;
            try {
                const page = await win.webContents.executeJavaScript(
                    '({ ua: navigator.userAgent, platform: navigator.platform,' +
                    ' hints: navigator.userAgentData ? { platform: navigator.userAgentData.platform, brands: navigator.userAgentData.brands.map(b => b.brand + " " + b.version) } : null })'
                );
                const expected = legacy ? legacyUa : composerUserAgent();
                console.log(RESULT_PREFIX + JSON.stringify({ page, expected, electron: process.versions.electron, chrome: process.versions.chrome }));
            } catch (e) {
                console.log(RESULT_PREFIX + JSON.stringify({ error: e.message }));
            }
            app.quit();
        });
    }).catch((e) => {
        console.log(RESULT_PREFIX + JSON.stringify({ error: e.message }));
        app.quit();
    });
}

async function runWindow({ legacy, url }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steptut-composer-ua-'));
    const mainPath = path.join(dir, 'main.js');
    fs.writeFileSync(mainPath, '(' + electronMain.toString() + ')();\n');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'composer-ua-check', main: 'main.js' }));

    const child = spawn(require('electron'), [dir], {
        cwd: ROOT,
        env: Object.assign({}, process.env, {
            COMPOSER_UA_URL: url,
            COMPOSER_UA_ROOT: ROOT,
            COMPOSER_UA_LEGACY: legacy ? '1' : '0',
            COMPOSER_UA_LEGACY_STRING: LEGACY_WINDOWS_UA,
        }),
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { out += c; });

    const code = await new Promise((resolve) => {
        const timer = setTimeout(() => { child.kill('SIGKILL'); resolve('timeout'); }, 60000);
        child.on('exit', (c) => { clearTimeout(timer); resolve(c); });
    });
    fs.rmSync(dir, { recursive: true, force: true });

    const line = out.split('\n').find((l) => l.startsWith(RESULT_PREFIX));
    if (!line) throw new Error('the composer window never reported back (exit ' + code + ')\n' + out.slice(-2000));
    const parsed = JSON.parse(line.slice(RESULT_PREFIX.length));
    if (parsed.error) throw new Error(parsed.error);
    return parsed;
}

async function main() {
    if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.STEPTUT_UA_UNDER_XVFB) {
        const r = spawnSync('xvfb-run', ['-a', process.execPath, __filename], {
            stdio: 'inherit',
            env: Object.assign({}, process.env, { STEPTUT_UA_UNDER_XVFB: '1' }),
        });
        process.exit(r.status === null ? 1 : r.status);
    }

    const { server, seen, url } = await startServer();
    try {
        log('host', process.platform + '/' + process.arch);

        const shipped = await runWindow({ legacy: false, url });
        const header = seen.headers && seen.headers['user-agent'];
        log('header  ', header);
        log('page    ', shipped.page.ua);
        log('platform', shipped.page.platform, shipped.page.hints ? '(client hints: ' + shipped.page.hints.platform + '; ' + shipped.page.hints.brands.join(', ') + ')' : '(no client hints)');
        log('chromium', 'app ' + shipped.chrome + ', user agent says ' + (/Chrome\/(\d+)/.exec(shipped.page.ua) || [])[1]);

        if (!header) fail('the window made no request to the local page');
        if (header !== shipped.expected) fail('the request header is not the user agent the app builds');
        if (shipped.page.ua !== shipped.expected) fail('navigator.userAgent is not the user agent the app builds');
        if (/Electron/i.test(shipped.page.ua)) fail('navigator.userAgent still advertises Electron, which Medium refuses');
        if (/Electron/i.test(header || '')) fail('the request header still advertises Electron, which Medium refuses');

        const claimed = uaFamily(shipped.page.ua);
        const real = navigatorFamily(shipped.page.platform);
        if (claimed !== real) fail('the window claims ' + claimed + ' while its Chromium reports ' + real + ' (navigator.platform ' + shipped.page.platform + ')');
        if (shipped.page.hints && shipped.page.hints.platform && !claimed.startsWith(shipped.page.hints.platform.toLowerCase())) {
            fail('the window claims ' + claimed + ' while its client hints say ' + shipped.page.hints.platform);
        }

        const major = (/Chrome\/(\d+)/.exec(shipped.page.ua) || [])[1];
        if (major !== String(shipped.chrome).split('.')[0]) fail('the user agent says Chrome/' + major + ' but the app runs Chromium ' + shipped.chrome);

        // The old constant, for contrast: coherent on Windows, a lie everywhere else.
        const before = await runWindow({ legacy: true, url });
        const beforeClaim = uaFamily(before.page.ua);
        const beforeReal = navigatorFamily(before.page.platform);
        log('before  ', beforeClaim === beforeReal
            ? 'the old Windows string agreed with this host too (' + beforeReal + ')'
            : 'the old Windows string claimed ' + beforeClaim + ' on a ' + beforeReal + ' host');

        if (!process.exitCode) log('✓ the composer window presents one coherent Chrome identity on ' + process.platform);
    } finally {
        server.close();
    }
}

main().catch((e) => { console.error('[composer-ua] ✗ ' + (e && e.stack || e)); process.exit(1); });
