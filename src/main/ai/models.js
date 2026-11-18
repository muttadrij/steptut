'use strict';
/**
 * Model catalogue per provider, with tri-state vision detection (API metadata → curated catalogue → unknown).
 * Ported from v1 main.js; logic unchanged apart from module boundaries.
 */
const logger = require('../logger');
const appConfig = require('../../../app.config.js');

function logLine(level, msg) {
    if (level === 'ERROR') logger.error(msg); else if (level === 'WARN') logger.warn(msg); else logger.info(msg);
}
const { resolveOpencodeBin } = require('./opencode-bridge');

async function fetchModels({ provider, apiKey, customBaseUrl }) {
    if (!apiKey && provider !== 'custom' && provider !== 'opencode') return { error: 'Please provide an API key' };

    const https = require('https');
    const http = require('http');

    // ---- Verified vision detection (tri-state) ----
    // vision: true | false | null (null = unknown → no 👓 badge, no hard guard)
    // visionSource: 'api' | 'catalog' | null

    // Curated high-confidence VISION patterns (provider-agnostic, name-based)
    const VISION_CATALOG = [
        /(^|[^a-z])vision([^a-z]|$)/,
        /-vl\b/, /-vl-/, /\.vl\b/,
        /multimodal/,
        /llava/, /cogvlm/, /molmo/, /internvl/,
        /pixtral/,
        /qwen.*-vl/, /qwen\d*\.?\d*-vl/,
        /deepseek-vl/,
        /gpt-4o/, /gpt-4-turbo/, /gpt-4\.1/, /gpt-4\.5/, /gpt-5/,
        /claude-3/, /claude-4/, /claude-5/,
        /claude-(sonnet|opus|haiku|fable)/,
        /gemini-(1\.5|2\.|flash|pro)/,
        /gemma/,
        /llama-4/, /llama4/,
        /llama-3\.2-.*vision/,
        /glm-4v/,
        /kimi-k2/,
        /minimax-m2/,
        /grok-4/, /grok-vision/,
        /muse-spark/,
        /scout/, /maverick/
    ];

    // Curated hard NEGATIVE patterns (these are definitively NOT vision)
    const NON_VISION_CATALOG = [
        /embedding/, /embeddings/,
        /whisper/, /tts/, /audio/,
        /dall-e/, /dall-e/, /image-search/,
        /moderation/,
        /rerank/,
        /guard/,
        /realtime/,
        /transcribe/,
        /speech/
    ];

    // Parse API metadata → true | false | null
    function visionFromApiMeta(m) {
        if (!m || typeof m !== 'object') return null;
        // OpenRouter architecture
        if (m.architecture) {
            const im = m.architecture.input_modalities;
            if (Array.isArray(im)) {
                if (im.includes('image')) return true;
                if (im.length > 0 && !im.includes('image')) return false;
            }
            const mod = String(m.architecture.modality || '');
            if (mod) {
                if (/image/i.test(mod)) return true;
                if (mod.includes('text') && !mod.includes('image')) return false;
            }
        }
        // Common boolean / array fields
        for (const key of ['modalities', 'input_modalities', 'capabilities', 'supports_vision', 'vision']) {
            const v = m[key];
            if (typeof v === 'boolean') return v;
            if (Array.isArray(v)) {
                if (v.some(x => typeof x === 'string' && /image|vision/i.test(x))) return true;
                if (v.length > 0) return false;
            }
            if (typeof v === 'string') {
                if (/image|vision/i.test(v)) return true;
                if (v === 'text' || v === 'text-only') return false;
            }
        }
        return null;
    }

    // Catalog check → true | false | null
    function visionFromCatalog(modelId) {
        const lower = String(modelId || '').toLowerCase();
        if (!lower) return null;
        if (NON_VISION_CATALOG.some(re => re.test(lower))) return false;
        if (VISION_CATALOG.some(re => re.test(lower))) return true;
        return null;
    }

    // Resolve vision: API meta first, then curated catalog, else unknown
    function resolveVision(modelId, apiModel) {
        const fromApi = visionFromApiMeta(apiModel);
        if (fromApi !== null) return { vision: fromApi, visionSource: 'api' };
        const fromCatalog = visionFromCatalog(modelId);
        if (fromCatalog !== null) return { vision: fromCatalog, visionSource: 'catalog' };
        return { vision: null, visionSource: null };
    }

    // Provider endpoint mapping
    const endpoints = {
        openai:    'https://api.openai.com/v1/models',
        openrouter:'https://openrouter.ai/api/v1/models',
        groq:      'https://api.groq.com/openai/v1/models',
        deepseek:  'https://api.deepseek.com/models',
        mistral:   'https://api.mistral.ai/v1/models',
        together:  'https://api.together.xyz/v1/models',
        fireworks: 'https://api.fireworks.ai/inference/v1/models',
        cerebras:  'https://api.cerebras.ai/v1/models',
        deepinfra: 'https://api.deepinfra.com/v1/openai/models',
        novita:    'https://api.novita.ai/v3/openai/models',
        nvidia:    'https://integrate.api.nvidia.com/v1/models',
        opencode:  'https://opencode.ai/zen/v1/models'
    };

    // --- Anthropic: uses x-api-key header and anthropic-version ---
    if (provider === 'anthropic') {
        return new Promise((resolve) => {
            try {
                const req = https.request({
                    hostname: 'api.anthropic.com',
                    path: '/v1/models?limit=100',
                    method: 'GET',
                    headers: {
                        'x-api-key': apiKey,
                        'anthropic-version': '2023-06-01'
                    },
                    timeout: 12000
                }, (res) => {
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => {
                        if (res.statusCode !== 200) {
                            resolve({ error: `Anthropic HTTP ${res.statusCode}` });
                            return;
                        }
                        try {
                            const json = JSON.parse(data);
                            let models = (json.data || []).map(m => {
                                const v = resolveVision(m.id, m);
                                return {
                                    id: m.id,
                                    name: m.display_name || m.id,
                                    vision: v.vision,
                                    visionSource: v.visionSource
                                };
                            }).sort((a,b) => a.id.localeCompare(b.id));
                            resolve({ models });
                        } catch (e) {
                            resolve({ error: 'Failed to parse Anthropic models' });
                        }
                    });
                });
                req.on('error', (e) => resolve({ error: e.message }));
                req.on('timeout', () => { req.destroy(); resolve({ error: 'Timeout' }); });
                req.end();
            } catch (e) {
                resolve({ error: e.message });
            }
        });
    }

    // --- Google Gemini: uses separate endpoint structure ---
    if (provider === 'gemini') {
        return new Promise((resolve) => {
            try {
                const req = https.request({
                    hostname: 'generativelanguage.googleapis.com',
                    path: `/v1beta/models?key=${apiKey}&pageSize=200`,
                    method: 'GET',
                    timeout: 12000
                }, (res) => {
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => {
                        if (res.statusCode !== 200) {
                            resolve({ error: `Gemini HTTP ${res.statusCode}` });
                            return;
                        }
                        try {
                            const json = JSON.parse(data);
                            let models = (json.models || [])
                                .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
                                .map(m => {
                                    const id = (m.name || '').replace('models/', '');
                                    const v = resolveVision(id, m);
                                    return {
                                        id: id,
                                        name: m.displayName || id,
                                        vision: v.vision,
                                        visionSource: v.visionSource
                                    };
                                })
                                .sort((a,b) => a.id.localeCompare(b.id));
                            resolve({ models });
                        } catch (e) {
                            resolve({ error: 'Failed to parse Gemini models' });
                        }
                    });
                });
                req.on('error', (e) => resolve({ error: e.message }));
                req.on('timeout', () => { req.destroy(); resolve({ error: 'Timeout' }); });
                req.end();
            } catch (e) {
                resolve({ error: e.message });
            }
        });
    }

    // --- OpenCode: list free models via local CLI (Zen HTTP API blocks external free-tier) ---
    if (provider === 'opencode') {
        try {
            const bin = await resolveOpencodeBin();
            if (bin) {
                const { execFile } = require('child_process');
                const out = await new Promise((resolve, reject) => {
                    execFile(bin, ['models', 'opencode', '--verbose'], { encoding: 'utf8', timeout: 20000, env: process.env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
                        (err, stdout) => (err ? reject(err) : resolve(stdout)));
                });
                // Format: bare ids interleaved with optional JSON blobs (one model each)
                const lines = String(out || '').split(/\r?\n/);
                const models = [];
                let pendingId = null;
                let jsonBuf = '';
                for (const line of lines) {
                    const t = line.trim();
                    if (!t) continue;
                    if (t.startsWith('{') || jsonBuf) {
                        jsonBuf += (jsonBuf ? '\n' : '') + line;
                        let depth = 0, done = false;
                        for (const ch of jsonBuf) {
                            if (ch === '{') depth++;
                            else if (ch === '}') { depth--; if (depth === 0) { done = true; break; } }
                        }
                        if (!done) continue;
                        try {
                            const obj = JSON.parse(jsonBuf);
                            const id = obj.id ? ('opencode/' + obj.id) : pendingId;
                            if (id) {
                                const img = obj.capabilities && obj.capabilities.input && obj.capabilities.input.image;
                                const v = img === true ? true : (img === false ? false : resolveVision(id, obj).vision);
                                models.push({
                                    id: id,
                                    name: (obj.name || obj.id || id),
                                    vision: v,
                                    visionSource: (img != null) ? 'api' : resolveVision(id, obj).visionSource
                                });
                            }
                        } catch (e) { /* partial */ }
                        jsonBuf = '';
                        pendingId = null;
                        continue;
                    }
                    if (/^opencode\//.test(t) || /^[a-z0-9._-]+$/i.test(t)) {
                        // bare model line: keep as id (prefer opencode/ prefix form)
                        pendingId = t.includes('/') ? t : ('opencode/' + t);
                        // don't push yet — wait for optional JSON that may follow; if next is another bare id, push previous
                        // handled by checking below when we see another bare id without JSON
                        if (models.length && models[models.length - 1].id !== pendingId) {
                            // fall through: if no JSON arrives, the loop won't push — so push bare ids immediately
                        }
                        // Push immediately as fallback; JSON overwrite if follows
                        const bare = pendingId;
                        if (!models.some(m => m.id === bare)) {
                            const v = resolveVision(bare, null);
                            models.push({ id: bare, name: bare.replace(/^opencode\//, ''), vision: v.vision, visionSource: v.visionSource });
                        }
                    }
                }
                if (models.length) {
                    logLine('INFO', '[OpenCode] loaded ' + models.length + ' models via CLI');
                    return { models: models.sort((a, b) => a.id.localeCompare(b.id)) };
                }
            }
        } catch (e) {
            logLine('WARN', '[OpenCode] CLI models failed: ' + e.message + ' — falling back to HTTP');
        }
    }

    // --- All other OpenAI-compatible providers ---
    let urlStr = endpoints[provider];
    if (!urlStr) {
        // Custom URL
        if (customBaseUrl) {
            try {
                const parsed = new URL(customBaseUrl);
                urlStr = parsed.origin + (parsed.pathname.replace(/\/+$/, '')) + '/models';
            } catch (e) {
                return { error: 'رابط غير صالح' };
            }
        } else {
            return { error: 'رجاءً أدخل رابط الـ API' };
        }
    }

    return new Promise((resolve) => {
        try {
            const parsedUrl = new URL(urlStr);
            const headers = {};
            if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
            if (provider === 'openrouter') {
                headers['HTTP-Referer'] = appConfig.APP_PUBLIC_URL;
                headers['X-Title'] = appConfig.PRODUCT_NAME;
            }

            const reqModule = parsedUrl.protocol === 'https:' ? https : http;
            const req = reqModule.request({
                hostname: parsedUrl.hostname,
                port: parsedUrl.port,
                path: parsedUrl.pathname + parsedUrl.search,
                method: 'GET',
                headers: headers,
                timeout: 15000
            }, (res) => {
                let data = '';
                res.on('data', (chunk) => data += chunk);
                res.on('end', () => {
                    if (res.statusCode !== 200) {
                        resolve({ error: `HTTP Error ${res.statusCode}` });
                        return;
                    }
                    try {
                        const json = JSON.parse(data);
                        let modelsList = [];
                        if (json.data && Array.isArray(json.data)) {
                            modelsList = json.data.map(m => {
                                const v = resolveVision(m.id, m);
                                return {
                                    id: m.id,
                                    name: m.name || m.id,
                                    vision: v.vision,
                                    visionSource: v.visionSource
                                };
                            }).sort((a,b) => a.id.localeCompare(b.id));
                        }
                        resolve({ models: modelsList });
                    } catch (e) {
                        resolve({ error: 'فشل تحليل الموديلات المتاحة' });
                    }
                });
            });
            req.on('error', (e) => resolve({ error: e.message }));
            req.on('timeout', () => { req.destroy(); resolve({ error: 'انتهت مهلة جلب الموديلات' }); });
            req.end();
        } catch (e) {
            resolve({ error: e.message });
        }
    });
}

module.exports = { fetchModels };
