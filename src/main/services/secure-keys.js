'use strict';
/**
 * API keys encrypted at rest: OS keychain via Electron safeStorage when available,
 * otherwise AES-256-GCM with a per-install random key (v1's AES-CBC entries are still readable).
 */
const fs = require('fs');
const fsp = fs.promises;
const crypto = require('crypto');

class SecureKeys {
    /** @param {{ file: string, keyFile: string, safeStorage: Electron.SafeStorage, logger: any }} deps */
    constructor(deps) {
        this.file = deps.file;
        this.keyFile = deps.keyFile;
        this.safeStorage = deps.safeStorage;
        this.log = deps.logger;
        this.cache = null;
        this.writing = Promise.resolve();
    }

    _load() {
        if (this.cache) return this.cache;
        try { this.cache = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { this.cache = {}; }
        return this.cache;
    }

    _key() {
        try { return Buffer.from(fs.readFileSync(this.keyFile, 'utf8').trim(), 'hex'); } catch (e) { /* create */ }
        const k = crypto.randomBytes(32);
        try { fs.writeFileSync(this.keyFile, k.toString('hex'), { mode: 0o600 }); } catch (e) { /* ignore */ }
        return k;
    }

    _encryptFallback(plain) {
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', this._key(), iv);
        const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
        return JSON.stringify({ v: 3, data: Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64') });
    }

    _decryptFallback(stored) {
        try {
            const parsed = JSON.parse(stored);
            const raw = Buffer.from(parsed.data, 'base64');
            if (parsed.v === 3) {
                const d = crypto.createDecipheriv('aes-256-gcm', this._key(), raw.subarray(0, 12));
                d.setAuthTag(raw.subarray(12, 28));
                return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
            }
            if (parsed.v === 2) {
                const d = crypto.createDecipheriv('aes-256-cbc', this._key(), raw.subarray(0, 16));
                return Buffer.concat([d.update(raw.subarray(16)), d.final()]).toString('utf8');
            }
        } catch (e) { /* not a fallback entry */ }
        return null;
    }

    get(provider) {
        const stored = this._load()[provider];
        if (!stored) return '';
        if (typeof stored === 'string' && stored.startsWith('{')) return this._decryptFallback(stored) || '';
        if (this.safeStorage.isEncryptionAvailable()) {
            try { return this.safeStorage.decryptString(Buffer.from(stored, 'base64')); } catch (e) {
                this.log.warn('[SecureKeys] safeStorage decrypt failed for', provider);
            }
        }
        return '';
    }

    async set(provider, key) {
        const cfg = this._load();
        if (key) {
            cfg[provider] = this.safeStorage.isEncryptionAvailable()
                ? this.safeStorage.encryptString(String(key)).toString('base64')
                : this._encryptFallback(String(key));
        } else {
            delete cfg[provider];
        }
        const snapshot = JSON.stringify(cfg);
        this.writing = this.writing.then(() => fsp.writeFile(this.file + '.tmp', snapshot, { mode: 0o600 })
            .then(() => fsp.rename(this.file + '.tmp', this.file))
            .catch((e) => this.log.error('[SecureKeys] write failed:', e.message)));
        await this.writing;
        return true;
    }
}

module.exports = { SecureKeys };
