'use strict';
/**
 * Gumroad licensing.
 *
 * v1 re-verified online *before* showing any window and deleted the license on any failure —
 * including "no internet", which forced paying users to re-activate when offline.
 * Now: a saved license opens the app instantly, verification runs in the background, and only a
 * definitive answer from Gumroad (invalid / refunded / disputed) revokes it.
 */
const fs = require('fs');
const fsp = fs.promises;
const https = require('https');

const GUMROAD_PRODUCT_ID = 'FpJLXvcmJUCfMv-RfnDgwQ==';

class License {
    /** @param {{ file: string, logger: any }} deps */
    constructor(deps) {
        this.file = deps.file;
        this.log = deps.logger;
    }

    load() {
        try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { return null; }
    }

    async save(key, purchase) {
        await fsp.writeFile(this.file, JSON.stringify({ key, activatedAt: new Date().toISOString(), purchase: purchase || {} }), 'utf8');
    }

    async revoke() {
        await fsp.unlink(this.file).catch(() => { });
    }

    /**
     * @returns {Promise<{ success: boolean, purchase?: object, error?: string, network?: boolean }>}
     */
    verify(licenseKey, incrementUses = true) {
        const postData = `product_id=${encodeURIComponent(GUMROAD_PRODUCT_ID)}&license_key=${encodeURIComponent(String(licenseKey || '').trim())}&increment_uses_count=${incrementUses}`;
        return new Promise((resolve) => {
            const req = https.request({
                hostname: 'api.gumroad.com',
                path: '/v2/licenses/verify',
                method: 'POST',
                timeout: 15000,
                headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(postData) },
            }, (res) => {
                let data = '';
                res.on('data', (c) => { data += c; });
                res.on('end', () => {
                    let json;
                    try { json = JSON.parse(data); } catch (e) {
                        resolve({ success: false, network: res.statusCode >= 500, error: 'Server returned an unexpected response.' });
                        return;
                    }
                    if (!json.success) { resolve({ success: false, error: json.message || 'Invalid license key.' }); return; }
                    const purchase = json.purchase || {};
                    if (purchase.refunded) resolve({ success: false, error: 'This license has been refunded.' });
                    else if (purchase.disputed) resolve({ success: false, error: 'This license is under dispute.' });
                    else resolve({ success: true, purchase });
                });
            });
            req.on('timeout', () => req.destroy(new Error('timeout')));
            req.on('error', (e) => resolve({ success: false, network: true, error: 'Connection failed: ' + e.message }));
            req.write(postData);
            req.end();
        });
    }
}

module.exports = { License };
