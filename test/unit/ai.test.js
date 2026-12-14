'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');

const providers = require('../../src/renderer/shared/ai-providers');
const tts = require('../../src/main/ai/tts');

function mockMistral(t, handler) {
    const original = https.request;
    const requests = [];
    https.request = (opts, callback) => {
        const req = new EventEmitter();
        const record = { opts, body: '', timeout: null };
        requests.push(record);
        req.write = (chunk) => { record.body += String(chunk); };
        req.setTimeout = (ms) => { record.timeout = ms; };
        req.destroy = (error) => { if (error) process.nextTick(() => req.emit('error', error)); };
        req.end = () => {
            let reply;
            try { reply = handler(record, requests.length); } catch (e) {
                process.nextTick(() => req.emit('error', e));
                return;
            }
            const res = new EventEmitter();
            res.statusCode = reply.statusCode || 200;
            res.headers = reply.headers || { 'content-type': 'application/json' };
            const body = Buffer.isBuffer(reply.body) ? reply.body : Buffer.from(String(reply.body || ''));
            callback(res);
            process.nextTick(() => { res.emit('data', body); res.emit('end'); });
        };
        return req;
    };
    t.after(() => { https.request = original; });
    return requests;
}

test('shared provider catalog has unique ids and centralized endpoints', () => {
    const ids = providers.PROVIDERS.map(p => p.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(providers.providerEndpoint('mistral', 'models'), 'https://api.mistral.ai/v1/models');
    assert.equal(providers.providerEndpoint('openai', 'chat'), 'https://api.openai.com/v1/chat/completions');
    assert.equal(providers.providerEndpoint('custom', 'models', 'http://localhost:11434/v1/'), 'http://localhost:11434/v1/models');
    assert.equal(providers.providerEndpoint('custom', 'chat', 'http://localhost:11434/v1/chat/completions'), 'http://localhost:11434/v1/chat/completions');
    assert.throws(() => providers.providerEndpoint('custom', 'models', 'file:///tmp/models'), /Invalid API URL/);
    assert.equal(providers.requiresApiKey('custom'), false);
    assert.equal(providers.requiresApiKey('opencode'), false);
    assert.equal(providers.requiresApiKey('mistral'), true);
});

test('model filtering removes non-chat audio models but keeps chat and future models', () => {
    assert.equal(providers.isChatModel({ id: 'voxtral-mini-tts-3-0' }), false);
    assert.equal(providers.isChatModel({ id: 'voxtral-small-transcribe-3-0' }), false);
    assert.equal(providers.isChatModel({ id: 'text-embedding-3-large' }), false);
    assert.equal(providers.isChatModel({ id: 'voxtral-mini-latest' }), true);
    assert.equal(providers.isChatModel({ id: 'provider/a-future-chat-model' }), true);
    assert.equal(providers.isChatModel({ id: 'audio-output', output_modalities: ['audio'] }), false);
    assert.equal(providers.isChatModel({ id: 'text-output', output_modalities: ['text'] }), true);
});

test('vision metadata is tri-state and model sorting prefers vision', () => {
    assert.equal(providers.detectVisionFromCatalog('openai/gpt-4o'), true);
    assert.equal(providers.detectVisionFromCatalog('voxtral-mini-tts-3-0'), false);
    assert.equal(providers.detectVisionFromCatalog('unknown-future-model'), null);
    const sorted = providers.sortModels([
        { id: 'a-text', vision: false },
        { id: 'z-vision', vision: true },
        { id: 'b-unknown', vision: null },
    ], 'openrouter');
    assert.deepEqual(sorted.map(m => m.id), ['z-vision', 'a-text', 'b-unknown']);
});

test('voice normalization prefers preset slug and preserves language metadata', () => {
    const voice = tts.normalizeVoice({
        id: 'internal-uuid', slug: 'gb_jane_neutral', name: 'Jane',
        languages: ['en-GB'], gender: 'Female', type: 'preset',
    });
    assert.equal(voice.id, 'gb_jane_neutral');
    assert.deepEqual(voice.languages, ['en_gb']);
    assert.equal(voice.gender, 'female');
    assert.equal(voice.type, 'preset');
    const custom = tts.normalizeVoice({ voice_id: 'saved-uuid', name: 'Arabic clone', languages: [{ code: 'ar' }] });
    assert.equal(custom.id, 'saved-uuid');
    assert.deepEqual(custom.languages, ['ar']);
});

test('Voxtral 3 catalog includes Arabic Maryam and enriches API voices', () => {
    const voices = tts.mergePresetVoices([
        { id: 'uuid-479', slug: 'voice_479', name: 'Maryam', type: 'preset' },
        { id: 'custom-ar', name: 'My Arabic voice', languages: ['ar'], type: 'custom' },
    ], tts.VOXTRAL_TTS_MODEL);
    const maryam = voices.find(v => v.id === tts.ARABIC_VOICE_ID);
    assert.equal(maryam.name, 'Maryam');
    assert.deepEqual(maryam.languages, ['ar']);
    assert.equal(maryam.gender, 'female');
    assert.equal(maryam.generation, 3);
    assert.ok(voices.some(v => v.id === 'custom-ar'));
    assert.equal(tts.mergePresetVoices([], tts.LEGACY_VOXTRAL_TTS_MODEL).length, 0);
});

test('Voxtral defaults migrate to TTS 3 and select Arabic voice from text', () => {
    assert.equal(tts.normalizeTtsModel(), tts.VOXTRAL_TTS_MODEL);
    assert.equal(tts.normalizeTtsModel('voxtral-mini-tts-2603'), tts.LEGACY_VOXTRAL_TTS_MODEL);
    assert.equal(tts.VOXTRAL_TTS_MODEL, 'voxtral-mini-tts-3-0');
    assert.equal(tts.defaultVoiceForText('مرحباً، هذا شرح صوتي'), 'voice_479');
    assert.equal(tts.defaultVoiceForText('Hello, this is a tutorial'), 'voice_478');
});

test('voice discovery uses V2 cursor pagination and merges Arabic presets', async (t) => {
    const requests = mockMistral(t, (record, index) => {
        if (index === 1) {
            return { body: JSON.stringify({
                data: [{ id: 'jane-uuid', slug: 'gb_jane_neutral', name: 'Jane', languages: ['en_GB'], gender: 'female', type: 'preset' }],
                next_page_token: 'next page/token',
            }) };
        }
        return { body: JSON.stringify({
            data: [{ id: 'custom-ar', name: 'Arabic clone', languages: ['ar'], gender: 'neutral', type: 'custom' }],
            next_page_token: null,
        }) };
    });
    const result = await tts.listVoices({ apiKey: 'test-key', model: tts.VOXTRAL_TTS_MODEL });
    assert.equal(result.error, undefined);
    assert.equal(requests.length, 2);
    assert.match(requests[0].opts.path, /^\/v2\/audio\/voices\?page_size=100&type=all$/);
    assert.match(requests[1].opts.path, /page_token=next%20page%2Ftoken/);
    assert.equal(result.voices.find(v => v.slug === 'gb_jane_neutral').id, 'gb_jane_neutral');
    assert.deepEqual(result.voices.find(v => v.id === 'custom-ar').languages, ['ar']);
    assert.equal(result.voices.find(v => v.id === 'voice_479').name, 'Maryam');
});

test('voice discovery falls back to V1 only for an unavailable V2 endpoint', async (t) => {
    const requests = mockMistral(t, (record) => {
        if (record.opts.path.startsWith('/v2/')) return { statusCode: 404, body: '{"message":"not found"}' };
        return { body: JSON.stringify({ items: [{ id: 'jane-uuid', slug: 'gb_jane_neutral', name: 'Jane', languages: ['en_GB'] }] }) };
    });
    const result = await tts.listVoices({ apiKey: 'test-key' });
    assert.equal(result.error, undefined);
    assert.equal(requests.length, 2);
    assert.match(requests[1].opts.path, /^\/v1\/audio\/voices\?limit=100&offset=0&type=all$/);
    assert.equal(result.voices.find(v => v.slug === 'gb_jane_neutral').id, 'gb_jane_neutral');
});

test('speech generation sends Voxtral 3 Arabic payload and honors the 120s timeout', async (t) => {
    const audio = Buffer.alloc(256, 7);
    const requests = mockMistral(t, () => ({
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ audio_data: audio.toString('base64') }),
    }));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steptut-tts-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    tts.init(dir);
    const result = await tts.generate({ apiKey: 'test-key', text: 'مرحباً بكم في هذا الشرح', voiceId: '' });
    assert.equal(result.ok, true);
    assert.equal(result.model, 'voxtral-mini-tts-3-0');
    assert.equal(result.voiceId, 'voice_479');
    assert.equal(result.bytes, audio.length);
    assert.deepEqual(fs.readFileSync(result.filePath), audio);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].opts.path, '/v1/audio/speech');
    assert.equal(requests[0].opts.timeout, 120000);
    assert.equal(requests[0].timeout, 120000);
    const payload = JSON.parse(requests[0].body);
    assert.equal(payload.model, 'voxtral-mini-tts-3-0');
    assert.equal(payload.voice_id, 'voice_479');
    assert.equal(payload.response_format, 'mp3');
    assert.equal(Number(requests[0].opts.headers['Content-Length']), Buffer.byteLength(requests[0].body));
});

test('explicit Voxtral 2 requests keep the legacy model and compatible fallback voice', async (t) => {
    const audio = Buffer.alloc(256, 9);
    const requests = mockMistral(t, () => ({
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ audio_data: audio.toString('base64') }),
    }));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steptut-tts-legacy-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    tts.init(dir);
    const result = await tts.generate({
        apiKey: 'test-key', text: 'Legacy compatibility', voiceId: '', model: tts.LEGACY_VOXTRAL_TTS_MODEL,
    });
    assert.equal(result.ok, true);
    assert.equal(result.model, 'voxtral-mini-tts-2603');
    assert.equal(result.voiceId, 'Ferran');
    const payload = JSON.parse(requests[0].body);
    assert.equal(payload.model, 'voxtral-mini-tts-2603');
    assert.equal(payload.voice_id, 'Ferran');
});

test('Mistral errors expose actionable API detail without HTML noise', async (t) => {
    mockMistral(t, () => ({
        statusCode: 422,
        body: JSON.stringify({ detail: [{ msg: 'Voice does not support this language' }] }),
    }));
    const result = await tts.generate({ apiKey: 'bad', text: 'hello', voiceId: 'voice_478' });
    assert.match(result.error, /^HTTP 422:/);
    assert.match(result.error, /Voice does not support this language/);
    assert.equal(tts.apiErrorMessage('<html>  <b>Bad gateway</b> </html>'), 'Bad gateway');
});
