'use strict';
/**
 * Mistral Voxtral text-to-speech (voiceover). Ported from v1 main.js.
 */
const fs = require('fs');
const path = require('path');
const logger = require('../logger');

function logLine(level, msg) {
    if (level === 'ERROR') logger.error(msg); else if (level === 'WARN') logger.warn(msg); else logger.info(msg);
}

const VOXTRAL_TTS_MODEL = 'voxtral-mini-tts-2603';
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
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => resolve({
                    statusCode: res.statusCode,
                    headers: res.headers,
                    body: Buffer.concat(chunks)
                }));
            });
            req.on('error', reject);
            req.on('timeout', () => { req.destroy(new Error('timeout')); });
            req.setTimeout(30000);
            if (body) req.write(body);
            req.end();
        } catch (e) { reject(e); }
    });
}

async function listVoices({ apiKey } = {}) {
    if (!apiKey) return { error: 'no api key' };
    try {
        const res = await mistralHttpsRequest({
            hostname: 'api.mistral.ai',
            path: '/v1/audio/voices?type=preset',
            method: 'GET',
            headers: { 'Authorization': 'Bearer ' + apiKey, 'Accept': 'application/json' },
            timeout: 15000
        });
        if (res.statusCode !== 200) {
            const raw = res.body.toString('utf8').slice(0, 300);
            logLine('WARN', '[TTS] list-voices HTTP ' + res.statusCode + ': ' + raw);
            return { error: 'HTTP ' + res.statusCode + (raw ? ': ' + raw : '') };
        }
        let json;
        try { json = JSON.parse(res.body.toString('utf8')); } catch (e) { return { error: 'bad voices payload' }; }
        const items = Array.isArray(json) ? json : (json.items || json.data || []);
        const voices = items.map(v => ({
            id: v.id || v.voice_id || v.name,
            name: v.name || v.id || v.voice_id,
            gender: v.gender || v.sex || ''
        })).filter(v => v.id);
        logLine('INFO', '[TTS] loaded ' + voices.length + ' preset voices');
        return { voices };
    } catch (e) {
        logLine('ERROR', '[TTS] list-voices failed: ' + e.message);
        return { error: e.message };
    }
}

async function generate({ apiKey, text, voiceId, model } = {}) {
    if (!apiKey) return { error: 'no api key' };
    if (!text || !String(text).trim()) return { error: 'empty script' };
    try {
        const payload = JSON.stringify({
            input: String(text),
            model: model || VOXTRAL_TTS_MODEL,
            voice_id: voiceId || 'Ferran',
            response_format: 'mp3',
            stream: false
        });
        logLine('INFO', '[TTS] generate: model=' + (model || VOXTRAL_TTS_MODEL) + ' voice=' + (voiceId || 'Ferran') + ' chars=' + String(text).length);
        const res = await mistralHttpsRequest({
            hostname: 'api.mistral.ai',
            path: '/v1/audio/speech',
            method: 'POST',
            headers: {
                'Authorization': 'Bearer ' + apiKey,
                'Content-Type': 'application/json',
                'Accept': 'application/json, audio/mpeg'
            },
            timeout: 120000
        }, payload);
        if (res.statusCode !== 200) {
            const raw = res.body.toString('utf8').slice(0, 400);
            logLine('WARN', '[TTS] generate HTTP ' + res.statusCode + ': ' + raw);
            if (res.statusCode === 401) return { error: 'HTTP 401: Invalid Mistral API key' };
            if (res.statusCode === 403) return { error: 'HTTP 403: Content blocked by moderation — rephrase the script' };
            if (res.statusCode === 404) return { error: 'HTTP 404: TTS model/endpoint not available on this key' };
            if (res.statusCode === 429) return { error: 'HTTP 429: Rate limited — wait a moment and retry' };
            return { error: 'HTTP ' + res.statusCode + ': ' + (raw || 'Unknown error') };
        }

        const ct = String(res.headers['content-type'] || '');
        let audioBuf;
        if (ct.includes('application/json')) {
            let json;
            try { json = JSON.parse(res.body.toString('utf8')); } catch (e) { return { error: 'bad TTS payload' }; }
            const b64 = json.audio_data || json.audio || (json.data && (json.data.audio_data || json.data)) || '';
            if (!b64) return { error: 'TTS response missing audio_data' };
            audioBuf = Buffer.from(String(b64), 'base64');
        } else {
            audioBuf = res.body;
        }
        if (!audioBuf || audioBuf.length < 100) return { error: 'TTS returned empty audio' };

        const outPath = path.join(ensureVoiceoverDir(), 'last_voiceover.mp3');
        await fs.promises.writeFile(outPath, audioBuf);
        const audioDataUrl = 'data:audio/mpeg;base64,' + audioBuf.toString('base64');
        logLine('INFO', '[TTS] generated ' + audioBuf.length + ' bytes -> ' + outPath);
        return { ok: true, filePath: outPath, audioDataUrl, bytes: audioBuf.length };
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

module.exports = { init, listVoices, generate, status };
