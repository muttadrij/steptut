'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { composerUserAgent } = require('../../src/main/user-agent');

// What Chromium reports in navigator.platform on each host. The user agent has to agree with it:
// when the header says one operating system and navigator.platform says another, Cloudflare treats
// the window as a bot and walls the Medium export.
const HOSTS = [
    { platform: 'win32', arch: 'x64', navigatorPlatform: 'Win32', token: /\(Windows NT 10\.0; Win64; x64\)/ },
    { platform: 'darwin', arch: 'arm64', navigatorPlatform: 'MacIntel', token: /\(Macintosh; Intel Mac OS X 10_15_7\)/ },
    { platform: 'linux', arch: 'x64', navigatorPlatform: 'Linux x86_64', token: /\(X11; Linux x86_64\)/ },
    { platform: 'linux', arch: 'arm64', navigatorPlatform: 'Linux aarch64', token: /\(X11; Linux aarch64\)/ },
];

test('every host gets a Chrome-shaped user agent that matches its own navigator.platform', () => {
    for (const host of HOSTS) {
        const ua = composerUserAgent({ platform: host.platform, arch: host.arch, chromeVersion: '142.0.7444.60' });
        const where = host.platform + '/' + host.arch;
        assert.match(ua, host.token, where + ' should describe its own platform');
        assert.ok(ua.startsWith('Mozilla/5.0 ('), where + ' should start like a browser');
        assert.ok(ua.endsWith('Safari/537.36'), where + ' should end like a browser');
        assert.match(ua, /AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/142\.0\.0\.0 Safari\/537\.36$/, where + ' should carry the Chromium major');
        // The token that Medium reads as "unsupported browser".
        assert.doesNotMatch(ua, /Electron/i, where + ' must not advertise Electron');
        // And no other host's platform token leaks in.
        for (const other of HOSTS) {
            if (other.token.source === host.token.source) continue;
            if (other.platform === host.platform) continue;
            assert.doesNotMatch(ua, other.token, where + ' should not claim ' + other.platform);
        }
    }
});

test('the agent built for this machine matches the platform it is running on', () => {
    // Runs on the Linux, Windows and macOS CI runners: whatever the host, the default call has to
    // describe that host rather than a fixed one. Only Electron sets process.versions.chrome, so a
    // plain `npm test` process supplies one.
    const ua = composerUserAgent({ chromeVersion: process.versions.chrome || '142.0.7444.60' });
    const host = HOSTS.find((h) => h.platform === process.platform && h.arch === process.arch)
        || HOSTS.find((h) => h.platform === process.platform);
    assert.ok(host, 'no expectation recorded for ' + process.platform + '/' + process.arch);
    assert.match(ua, host.token);
    assert.doesNotMatch(ua, /Electron/i);
});

test('the Chromium major comes from the running process, not a constant', () => {
    // Electron hands the module the Chromium it is actually running; the major has to come from there.
    assert.match(composerUserAgent({ platform: 'linux', arch: 'x64', chromeVersion: process.versions.chrome || '142.0.7444.60' }), /Chrome\/\d+\.0\.0\.0 /);
    // A version of any shape yields its major; the trailing zeros are what Chrome itself sends.
    assert.match(composerUserAgent({ platform: 'linux', arch: 'x64', chromeVersion: '140' }), /Chrome\/140\.0\.0\.0 /);
    assert.match(composerUserAgent({ platform: 'linux', arch: 'x64', chromeVersion: '141.0.7390.54' }), /Chrome\/141\.0\.0\.0 /);
});

test('an unknown platform or a missing Chromium version fails loudly instead of inventing one', () => {
    assert.throws(() => composerUserAgent({ platform: 'freebsd', arch: 'x64', chromeVersion: '142.0.0.0' }), /platform/);
    assert.throws(() => composerUserAgent({ platform: 'linux', arch: 'x64', chromeVersion: '' }), /Chromium version/);
    assert.throws(() => composerUserAgent({ platform: 'linux', arch: 'x64', chromeVersion: undefined }), /Chromium version/);
});

test('unusual Linux architectures fall back to the common token rather than breaking', () => {
    assert.match(composerUserAgent({ platform: 'linux', arch: 'arm', chromeVersion: '142.0.0.0' }), /\(X11; Linux armv7l\)/);
    assert.match(composerUserAgent({ platform: 'linux', arch: 'ia32', chromeVersion: '142.0.0.0' }), /\(X11; Linux i686\)/);
    assert.match(composerUserAgent({ platform: 'linux', arch: 'riscv64', chromeVersion: '142.0.0.0' }), /\(X11; Linux x86_64\)/);
});
