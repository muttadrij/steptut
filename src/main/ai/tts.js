'use strict';
/** Mistral Voxtral text-to-speech, including Voxtral TTS 3 and Arabic preset voices. */
const fs = require('fs');
const path = require('path');
const logger = require('../logger');

function logLine(level, msg) {
    if (level === 'ERROR') logger.error(msg); else if (level === 'WARN') logger.warn(msg); else logger.info(msg);
}

const VOXTRAL_TTS_MODEL = 'voxtral-mini-tts-3-0';
const LEGACY_VOXTRAL_TTS_MODEL = 'voxtral-mini-tts-2603';
const DEFAULT_VOICE_ID = 'voice_478'; // Sheila — English (US)
const ARABIC_VOICE_ID = 'voice_479'; // Maryam — Arabic
const VOXTRAL_TTS_MODELS = [
    { id: VOXTRAL_TTS_MODEL, name: 'Voxtral Mini TTS 3 Preview', deprecated: false },
    { id: LEGACY_VOXTRAL_TTS_MODEL, name: 'Voxtral Mini TTS 2 (deprecated)', deprecated: true }
];

// Documented Voxtral 3 presets. These are merged with the API result so new presets remain
// selectable even when an older voices endpoint/account response only lists Voxtral 2 voices.
const VOXTRAL_3_PRESETS = [
    ['voice_478', 'Sheila', 'en_US', 'female'], ['voice_447', 'Margaret', 'en_US', 'female'],
    ['voice_485', 'Rob', 'en_US', 'male'], ['voice_3150', 'James', 'en_US', 'male'],
    ['voice_1787', 'Mary', 'en_GB', 'female'], ['voice_1786', 'Sky', 'en_GB', 'female'],
    ['voice_1788', 'David', 'en_GB', 'male'], ['voice_590', 'Harriet', 'en_GB', 'female'],
    ['voice_591', 'Fred', 'en_GB', 'male'], ['voice_3149', 'Hugo', 'en_GB', 'male'],
    ['voice_3147', 'Howard', 'en_GB', 'male'], ['voice_592', 'Marie', 'fr', 'female'],
    ['voice_3137', 'Manon', 'fr', 'female'], ['voice_589', 'Lea', 'fr', 'female'],
    ['voice_3141', 'Camille', 'fr', 'female'], ['voice_483', 'Elena', 'es', 'female'],
    ['voice_481', 'Heidi', 'de', 'female'], ['voice_482', 'Lorenzo', 'it', 'male'],
    ['voice_480', 'Gabriela', 'pt', 'female'], ['voice_479', 'Maryam', 'ar', 'female'],
    ['voice_3143', 'Jordi', 'ca', 'male'], ['voice_3139', 'Ananya', 'hi', 'female'],
    ['voice_3153', 'Himanshu', 'hi', 'male'], ['voice_3146', 'Olivia', 'hu', 'female'],
    ['voice_3133', 'Haruto', 'ja', 'male'], ['voice_3136', 'Sung', 'ko', 'male'],
    ['voice_3135', 'Jin', 'ko', 'male'], ['voice_3145', 'Lotte', 'nl', 'female'],
    ['voice_3134', 'Lars', 'no', 'male'], ['voice_3154', 'Leon', 'pl', 'male'],
    ['voice_3155', 'Irina', 'ro', 'female'], ['voice_3132', 'Tatiana', 'ru', 'female'],
    ['voice_3138', 'Oran', 'tr', 'male'], ['voice_3140', 'Taras', 'uk', 'male'],
    ['voice_3144', 'Huong', 'vi', 'female'], ['voice_3142', 'Mei', 'zh', 'female']
].map(v => ({ id: v[0], slug: v[0], name: v[1], languages: [v[2]], gender: v[3], type: 'preset', generation: 3 }));

let VOICEOVER_DIR = null;
function init(voiceoverDir) { VOICEOVER_DIR = voiceoverDir; }
function ensureVoiceoverDir() {
    try { fs.mkdirSync(VOICEOVER_DIR, { recursive: true }); } catch (e) { }
    return VOICEOVER_DIR;
}

function mistralHttpsRequest(opts, body) {
    const https = require('https');
    return new Promise((resolve, reject) => {
        try {
            const req = https.request(opts, (res) => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
                res.on('error', reject);
            });
            req.on('error', reject);
            req.on('timeout', () => req.destroy(new Error('Mistral request timed out')));
            req.setTimeout(opts.timeout || 30000);
            if (body) req.write(body);
            req.end();
        } catch (e) { reject(e); }
    });
}

function apiErrorMessage(body) {
    const raw = Buffer.isBuffer(body) ? body.toString('utf8') : String(body || '');
    try {
        const json = JSON.parse(raw);
        const error = json.error;
        let message = (error && (error.message || error.msg)) || json.message || json.detail || error;
        if (Array.isArray(message)) message = message.map(d => d && (d.msg || d.message) || String(d)).join('; ');
        if (message && typeof message === 'object') message = message.msg || message.message || JSON.stringify(message);
        return String(message || raw).slice(0, 500);
    } catch (e) {
        return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
    }
}

function normalizeLanguage(code) {
    return String(code && (code.code || code.language) || code || '').trim().replace('-', '_').toLowerCase();
}

function normalizeVoice(v) {
    if (!v || typeof v !== 'object') return null;
    const slug = v.slug || v.voice_slug || '';
    const id = slug || v.id || v.voice_id || v.name || '';
    if (!id) return null;
    const languages = Array.isArray(v.languages) ? v.languages.map(normalizeLanguage).filter(Boolean)
        : (v.language ? [normalizeLanguage(v.language)] : []);
    const v3Preset = VOXTRAL_3_PRESETS.some(preset => preset.id === String(id));
    return {
        id: String(id),
        slug: slug || undefined,
        name: String(v.name || slug || v.id || id),
        gender: String(v.gender || v.sex || '').toLowerCase(),
        languages: languages,
        type: v.type || 'preset',
        generation: v.generation === 3 || v3Preset ? 3 : null
    };
}

function mergePresetVoices(voices, model) {
    const merged = [];
    const seen = new Set();
    (voices || []).map(normalizeVoice).filter(Boolean).forEach(v => {
        if (seen.has(v.id)) return;
        seen.add(v.id);
        merged.push(v);
    });
    if (normalizeTtsModel(model) !== LEGACY_VOXTRAL_TTS_MODEL) {
        VOXTRAL_3_PRESETS.forEach(preset => {
            const existing = merged.find(v => v.id === preset.id);
            if (existing) {
                if (!existing.languages.length) existing.languages = preset.languages.slice();
                if (!existing.gender) existing.gender = preset.gender;
                existing.generation = 3;
                return;
            }
            seen.add(preset.id);
            merged.push(Object.assign({}, preset, { languages: preset.languages.slice() }));
        });
    }
    return merged.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function normalizeTtsModel(model) {
    return String(model || '') === LEGACY_VOXTRAL_TTS_MODEL ? LEGACY_VOXTRAL_TTS_MODEL : VOXTRAL_TTS_MODEL;
}

function defaultVoiceForText(text) {
    return /[\u0600-\u06ff]/.test(String(text || '')) ? ARABIC_VOICE_ID : DEFAULT_VOICE_ID;
}

async function listVoicesV1(apiKey) {
    const voices = [];
    for (let page = 0; page < 20; page++) {
        const res = await mistralHttpsRequest({
            hostname: 'api.mistral.ai', path: '/v1/audio/voices?limit=100&offset=' + (page * 100) + '&type=all',
            method: 'GET', headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' }, timeout: 15000
        });
        if (res.statusCode !== 200) return { error: 'HTTP ' + res.statusCode + ': ' + (apiErrorMessage(res.body) || 'Unable to list Mistral voices') };
        let json;
        try { json = JSON.parse(res.body.toString('utf8')); } catch (e) { return { error: 'Invalid Mistral voices response' }; }
        const items = Array.isArray(json) ? json : (json.items || json.data || []);
        voices.push(...items);
        if (items.length < 100 || (json.total_pages && page + 1 >= json.total_pages)) break;
    }
    return { voices };
}

async function listVoices({ apiKey, model } = {}) {
    if (!apiKey) return { error: 'Enter your Mistral API key first' };
    try {
        const items = [];
        let pageToken = '';
        let fallback = false;
        for (let page = 0; page < 20; page++) {
            const query = 'page_size=100&type=all' + (pageToken ? '&page_token=' + encodeURIComponent(pageToken) : '');
            const res = await mistralHttpsRequest({
                hostname: 'api.mistral.ai', path: '/v2/audio/voices?' + query, method: 'GET',
                headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' }, timeout: 15000
            });
            if ((res.statusCode === 404 || res.statusCode === 405) && page === 0) { fallback = true; break; }
            if (res.statusCode !== 200) {
                const raw = apiErrorMessage(res.body);
                logLine('WARN', '[TTS] list-voices HTTP ' + res.statusCode + ': ' + raw);
                return { error: 'HTTP ' + res.statusCode + ': ' + (raw || 'Unable to list Mistral voices') };
            }
            let json;
            try { json = JSON.parse(res.body.toString('utf8')); } catch (e) { return { error: 'Invalid Mistral voices response' }; }
            const result = json.result || json;
            const pageItems = Array.isArray(result) ? result : (result.data || result.items || []);
            items.push(...pageItems);
            pageToken = result.next_page_token || json.next_page_token || '';
            if (!pageToken) break;
        }
        let source = items;
        if (fallback) {
            const old = await listVoicesV1(apiKey);
            if (old.error) return old;
            source = old.voices;
        }
        const voices = mergePresetVoices(source, model);
        logLine('INFO', '[TTS] loaded ' + voices.length + ' voices (including Voxtral 3 presets)');
        return { voices, model: normalizeTtsModel(model) };
    } catch (e) {
        logLine('ERROR', '[TTS] list-voices failed: ' + e.message);
        return { error: e.message };
    }
}

async function generate({ apiKey, text, voiceId, model } = {}) {
    if (!apiKey) return { error: 'Enter your Mistral API key first' };
    if (!text || !String(text).trim()) return { error: 'Write or generate a script first' };
    const selectedModel = normalizeTtsModel(model);
    const selectedVoice = String(voiceId || '').trim() ||
        (selectedModel === LEGACY_VOXTRAL_TTS_MODEL ? 'Ferran' : defaultVoiceForText(text));
    try {
        const payload = JSON.stringify({
            input: String(text), model: selectedModel, voice_id: selectedVoice,
            response_format: 'mp3', stream: false
        });
        logLine('INFO', '[TTS] generate: model=' + selectedModel + ' voice=' + selectedVoice + ' chars=' + String(text).length);
        const res = await mistralHttpsRequest({
            hostname: 'api.mistral.ai', path: '/v1/audio/speech', method: 'POST',
            headers: {
                Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload), Accept: 'application/json, audio/mpeg'
            },
            timeout: 120000
        }, payload);
        if (res.statusCode !== 200) {
            const raw = apiErrorMessage(res.body);
            logLine('WARN', '[TTS] generate HTTP ' + res.statusCode + ': ' + raw);
            if (res.statusCode === 401) return { error: 'HTTP 401: Invalid Mistral API key' };
            if (res.statusCode === 403) return { error: 'HTTP 403: ' + (raw || 'Content blocked by moderation — rephrase the script') };
            if (res.statusCode === 404) return { error: 'HTTP 404: ' + (raw || 'Voice or TTS model not found. Refresh voices and select Voxtral TTS 3.') };
            if (res.statusCode === 429) return { error: 'HTTP 429: Rate limited — wait a moment and retry' };
            return { error: 'HTTP ' + res.statusCode + ': ' + (raw || 'Unknown Mistral error') };
        }

        const ct = String(res.headers['content-type'] || '');
        let audioBuf;
        if (ct.includes('json') || res.body[0] === 123) {
            let json;
            try { json = JSON.parse(res.body.toString('utf8')); } catch (e) { return { error: 'Invalid TTS response payload' }; }
            let b64 = json.audio_data || json.audio || (json.data && (json.data.audio_data || json.data)) || '';
            if (typeof b64 !== 'string') return { error: 'TTS response missing audio_data' };
            b64 = b64.replace(/^data:audio\/[^;]+;base64,/, '');
            if (!b64) return { error: 'TTS response missing audio_data' };
            audioBuf = Buffer.from(b64, 'base64');
        } else {
            audioBuf = res.body;
        }
        if (!audioBuf || audioBuf.length < 100) return { error: 'TTS returned empty audio' };

        const outPath = path.join(ensureVoiceoverDir(), 'last_voiceover.mp3');
        await fs.promises.writeFile(outPath, audioBuf);
        logLine('INFO', '[TTS] generated ' + audioBuf.length + ' bytes -> ' + outPath);
        return {
            ok: true, filePath: outPath, audioDataUrl: 'data:audio/mpeg;base64,' + audioBuf.toString('base64'),
            bytes: audioBuf.length, model: selectedModel, voiceId: selectedVoice
        };
    } catch (e) {
        logLine('ERROR', '[TTS] generate failed: ' + e.message);
        return { error: e.message };
    }
}

async function status() {
    const audioPath = path.join(VOICEOVER_DIR, 'last_voiceover.mp3');
    const st = await fs.promises.stat(audioPath).catch(() => null);
    return { audioPath, exists: !!st, bytes: st ? st.size : 0, dir: VOICEOVER_DIR };
}

module.exports = {
    init, listVoices, generate, status,
    VOXTRAL_TTS_MODEL, LEGACY_VOXTRAL_TTS_MODEL, VOXTRAL_TTS_MODELS,
    DEFAULT_VOICE_ID, ARABIC_VOICE_ID, VOXTRAL_3_PRESETS,
    normalizeTtsModel, normalizeVoice, mergePresetVoices, defaultVoiceForText, apiErrorMessage
};
