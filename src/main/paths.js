'use strict';
/**
 * Central filesystem layout. Everything the app persists lives under userData.
 * Kept free of Electron imports so services can be unit-tested with plain Node.
 */
const path = require('path');
const os = require('os');

/** @param {string} userData */
function createPaths(userData) {
    const media = path.join(userData, 'media');
    return {
        userData,
        db: path.join(userData, 'steptut.db'),
        media,
        thumbs: path.join(media, 'thumbs'),
        videos: path.join(userData, 'videos'),
        voiceover: path.join(userData, 'voiceover'),
        logs: path.join(userData, 'logs'),
        temp: path.join(os.tmpdir(), 'steptut'),
        license: path.join(userData, 'license.json'),
        secureKeys: path.join(userData, 'secure-ai-keys.json'),
        encryptionKey: path.join(userData, '.encryption-key'),
        /** v1 single-file store (migrated once, then renamed). */
        legacyData: path.join(userData, 'steptut-data.json'),
        legacyBackup: path.join(userData, 'steptut-data.v1-backup.json'),
    };
}

/** True when `target` is inside one of `roots` (after resolving `..`). */
function isInside(target, roots) {
    const resolved = path.resolve(String(target || ''));
    return roots.some((root) => {
        const r = path.resolve(root);
        return resolved === r || resolved.startsWith(r + path.sep);
    });
}

module.exports = { createPaths, isInside };
