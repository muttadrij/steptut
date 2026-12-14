'use strict';
/**
 * User agent for the external composer windows (Medium / Notion).
 *
 * Why there is an override at all: Medium treats a user agent carrying an `Electron/…` token as an
 * unsupported browser and bounces /new-story to /m-write, so the composer window has to look like
 * plain Chrome. v1 called this "spoof to bypass Medium's unsupported browser restriction".
 *
 * Why it is built from the running process instead of a constant: Chromium keeps reporting the
 * real machine in navigator.platform and in the Sec-CH-UA client hints whatever we put in the
 * header. A constant Windows string therefore leaves a Linux window claiming two different
 * operating systems at once, and Cloudflare answers that mismatch with a bot challenge — which is
 * where the Medium export died on Linux. The Chromium major comes from the same process for the
 * same reason: the header has to agree with the client hints Chromium computes for itself, and a
 * hard-coded major goes stale as soon as Electron's Chromium moves on.
 */

/** Frozen platform tokens, as Chrome's reduced user agent reports them. */
const PLATFORM_TOKENS = {
    // Windows and macOS put no architecture in the string, and navigator.platform is "Win32" /
    // "MacIntel" on every CPU, so there is nothing to vary here.
    win32: () => 'Windows NT 10.0; Win64; x64',
    darwin: () => 'Macintosh; Intel Mac OS X 10_15_7',
    // Linux is the one platform whose token carries the CPU, and navigator.platform carries it
    // too ("Linux x86_64"), so the two have to say the same thing.
    linux: (arch) => 'X11; Linux ' + linuxCpu(arch),
};

function linuxCpu(arch) {
    return { x64: 'x86_64', arm64: 'aarch64', arm: 'armv7l', ia32: 'i686' }[arch] || 'x86_64';
}

/**
 * Chrome-shaped user agent for this machine.
 * @param {{ platform?: string, arch?: string, chromeVersion?: string }} [opts] defaults to the running process
 */
function composerUserAgent(opts) {
    const o = opts || {};
    const platform = o.platform || process.platform;
    const arch = o.arch || process.arch;
    const version = o.chromeVersion || process.versions.chrome;
    const token = PLATFORM_TOKENS[platform];
    // No shipped target reaches this, and inventing a platform string would be the same lie in a
    // new place: say so and let the caller decide.
    if (!token) throw new Error('No composer user agent for platform ' + JSON.stringify(platform));
    const major = String(version || '').split('.')[0];
    if (!/^\d+$/.test(major)) throw new Error('No Chromium version to build a composer user agent from (got ' + JSON.stringify(version) + ')');
    return 'Mozilla/5.0 (' + token(arch) + ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + major + '.0.0.0 Safari/537.36';
}

module.exports = { composerUserAgent };
