'use strict';
/**
 * Free Google Translate endpoint with cache, rate limiting and retries.
 * Ported from v1 main.js; logic unchanged apart from module boundaries.
 */
const logger = require('../logger');
const appConfig = require('../../../app.config.js');

function logLine(level, msg) {
    if (level === 'ERROR') logger.error(msg); else if (level === 'WARN') logger.warn(msg); else logger.info(msg);
}
const translateCache = new Map(); // Simple in-memory cache
let lastTranslateTime = 0;


async function translateText(text, fromLang, toLang) {
    if (!text || !text.trim()) return '';

    const cacheKey = `${fromLang}:${toLang}:${text}`;
    if (translateCache.has(cacheKey)) {
        return translateCache.get(cacheKey);
    }

    // Rate limiting: minimum 100ms between requests
    const now = Date.now();
    if (now - lastTranslateTime < 100) {
        await new Promise(r => setTimeout(r, 100 - (now - lastTranslateTime)));
    }
    lastTranslateTime = Date.now();

    const https = require('https');
    const encodedText = encodeURIComponent(text);
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${fromLang || 'ar'}&tl=${toLang || 'en'}&dt=t&q=${encodedText}`;

    const maxRetries = 3;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            const result = await new Promise((resolve, reject) => {
                https.get(url, (res) => {
                    let data = '';
                    res.on('data', chunk => data += chunk);
                    res.on('end', () => resolve({ statusCode: res.statusCode, data }));
                }).on('error', reject);
            });

            if (result.statusCode === 429) {
                // Rate limited - wait and retry
                await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
                continue;
            }

            if (result.statusCode !== 200) {
                throw new Error(`HTTP ${result.statusCode}`);
            }

            const parsed = JSON.parse(result.data);
            let translated = '';
            if (parsed && parsed[0]) {
                parsed[0].forEach(segment => {
                    if (segment && segment[0]) translated += segment[0];
                });
            }
            const finalText = translated || text;
            translateCache.set(cacheKey, finalText);
            return finalText;
        } catch (e) {
            console.error(`[Translate] Attempt ${attempt + 1} failed:`, e.message);
            if (attempt === maxRetries - 1) return text; // Return original on final failure
            await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
        }
    }
    return text;
}

module.exports = { translateText };
