'use strict';
/**
 * AI chat completion across providers (OpenAI-compatible, Anthropic, Gemini, OpenCode), with SSE streaming.
 * Ported from v1 main.js; logic unchanged apart from module boundaries.
 */
const logger = require('../logger');
const appConfig = require('../../../app.config.js');

function logLine(level, msg) {
    if (level === 'ERROR') logger.error(msg); else if (level === 'WARN') logger.warn(msg); else logger.info(msg);
}
const { opencodeBridgeChat, extractOpenAiChatResult, emptyCompletionError } = require('./opencode-bridge');

/**
 * @param {Electron.IpcMainInvokeEvent} event  used to stream deltas back ('ai-article-stream')
 * @param {object} opts
 */
async function chatCompletion(event, { provider, apiKey, model, messages, customBaseUrl, maxTokens, temperature, timeoutMs, stream }) {
    const https = require('https');
    const http = require('http');

    // Count images in the payload for logging
    let imgCount = 0;
    try {
        (messages || []).forEach(m => {
            if (Array.isArray(m.content)) m.content.forEach(p => { if (p.type === 'image_url') imgCount++; });
        });
    } catch (e) { }
    const payloadKB = Math.round((JSON.stringify(messages || {}).length) / 1024);
    logLine('INFO', '[AI] request start: provider=' + provider + ' model=' + model + ' stream=' + !!stream + ' images=' + imgCount + ' payloadKB=' + payloadKB);
    const t0 = Date.now();

    // OpenCode free-tier only works from within OpenCode — bridge via local `opencode serve`
    if (provider === 'opencode') {
        try {
            const bridged = await opencodeBridgeChat({
                messages: messages || [],
                model: model,
                maxTokens: maxTokens,
                temperature: temperature,
                timeoutMs: timeoutMs || 180000,
                stream: !!stream,
                event: event,
                imgCount: imgCount
            });
            if (bridged && !bridged.error) return bridged;
            if (bridged && bridged.error && !/HTTP 403|FreeTier|free tier/i.test(String(bridged.error))) {
                return bridged;
            }
            logLine('WARN', '[OpenCode] bridge failed (' + (bridged && bridged.error) + ') — falling back to direct Zen API');
        } catch (e) {
            logLine('WARN', '[OpenCode] bridge exception: ' + e.message + ' — falling back to direct Zen API');
        }
    }

    // Drop extra images down to keepN (in place) — for models that accept a limited number of images per prompt
    function throttleImages(msgs, keepN) {
        let kept = 0;
        (msgs || []).forEach(m => {
            if (!Array.isArray(m.content)) return;
            m.content = m.content.filter(p => {
                if (p.type !== 'image_url') return true;
                if (kept < keepN) { kept++; return true; }
                return false;
            });
        });
        let lastText = null;
        (msgs || []).forEach(m => {
            if (Array.isArray(m.content)) m.content.forEach(p => { if (p.type === 'text' && p.text) lastText = p; });
        });
        if (lastText) lastText.text += '\n\n(Note: screenshots from some steps were omitted due to model image limits — the step titles/descriptions below still describe the full workflow.)';
        return kept;
    }

    // Known per-prompt image limits: NVIDIA llama-3.2 vision models accept at most 1 image
    const IMAGE_LIMITS = {
        'meta/llama-3.2-11b-vision-instruct': 1,
        'meta/llama-3.2-90b-vision-instruct': 1
    };
    const knownLimit = IMAGE_LIMITS[String(model)];
    if (knownLimit && imgCount > knownLimit) {
        const kept = throttleImages(messages, knownLimit);
        logLine('INFO', '[AI] model ' + model + ' accepts ' + knownLimit + ' image(s)/prompt — sending ' + kept + ' of ' + imgCount + ' (others described textually)');
    }

    // --- Google Gemini: completely different API format ---
    if (provider === 'gemini') {
        return new Promise((resolve) => {
            try {
                // Translate OpenAI messages to Gemini parts format
                const parts = [];
                (messages || []).forEach(msg => {
                    if (Array.isArray(msg.content)) {
                        msg.content.forEach(item => {
                            if (item.type === 'text') {
                                parts.push({ text: item.text });
                            } else if (item.type === 'image_url' && item.image_url && item.image_url.url) {
                                const match = item.image_url.url.match(/^data:(image\/[a-z]+);base64,(.+)$/);
                                if (match) {
                                    parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
                                }
                            }
                        });
                    } else if (typeof msg.content === 'string') {
                        parts.push({ text: msg.content });
                    }
                });

                const body = JSON.stringify({
                    contents: [{ parts: parts }],
                    generationConfig: { maxOutputTokens: (maxTokens || 1024), temperature: (temperature != null ? temperature : 0.3) }
                });

                const gemPath = stream
                    ? `/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`
                    : `/v1beta/models/${model}:generateContent?key=${apiKey}`;

                function pushDelta(delta) {
                    try { event.sender.send('ai-article-stream', { text: delta, done: false }); } catch (e) { }
                }

                const req = https.request({
                    hostname: 'generativelanguage.googleapis.com',
                    path: gemPath,
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
                    timeout: (timeoutMs || 30000)
                }, (res) => {
                    if (stream && res.statusCode === 200) {
                        // SSE streaming — deltas flow continuously, so no idle-timeout issues
                        let acc = '';
                        let buf = '';
                        res.setEncoding('utf8');
                        res.on('data', (chunk) => {
                            buf += chunk;
                            let idx;
                            while ((idx = buf.indexOf('\n')) >= 0) {
                                const line = buf.slice(0, idx).replace(/\r$/, '');
                                buf = buf.slice(idx + 1);
                                if (!line || line.charAt(0) === ':') continue;
                                if (line.indexOf('data:') !== 0) continue;
                                const payload = line.slice(5).trim();
                                if (!payload || payload === '[DONE]') continue;
                                try {
                                    const j = JSON.parse(payload);
                                    let delta = '';
                                    if (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) {
                                        delta = j.candidates[0].content.parts.map(p => p.text || '').join('');
                                    }
                                    if (delta) { acc += delta; pushDelta(delta); }
                                } catch (e) { /* ignore malformed line */ }
                            }
                        });
                        res.on('end', () => {
                            logLine('INFO', '[AI] gemini stream done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's, chars=' + acc.length);
                            resolve({ text: acc.trim() });
                        });
                        res.on('error', (e) => {
                            if (acc.trim()) { logLine('WARN', '[AI] gemini stream interrupted: ' + e.message + ' — returning partial text'); resolve({ text: acc.trim(), partial: true }); }
                            else resolve({ error: e.message });
                        });
                        return;
                    }
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => {
                        try {
                            const json = JSON.parse(data);
                            if (res.statusCode !== 200) {
                                const raw = json.error?.message || JSON.stringify(json).slice(0, 200);
                                logLine('ERROR', '[AI] gemini ' + model + ' -> HTTP ' + res.statusCode + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's: ' + String(raw).slice(0, 300));
                                resolve({ error: 'HTTP ' + res.statusCode + ': ' + raw });
                                return;
                            }
                            const text = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts)
                                ? json.candidates[0].content.parts.map(p => p.text || '').join('')
                                : '';
                            logLine('INFO', '[AI] gemini done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's, chars=' + text.length);
                            resolve({ text: text.trim() });
                        } catch (e) {
                            resolve({ error: 'فشل تحليل رد Gemini: ' + data.slice(0, 200) });
                        }
                    });
                });
                req.on('error', (e) => { logLine('ERROR', '[AI] gemini request error: ' + e.message); resolve({ error: e.message }); });
                req.on('timeout', () => {
                    req.destroy();
                    logLine('ERROR', '[AI] gemini timeout after ' + ((timeoutMs || 30000) / 1000) + 's idle');
                    resolve({ error: 'انتهت مهلة الاتصال (لا استجابة لمدة ' + Math.round((timeoutMs || 30000) / 1000) + ' ثانية) — جرّب موديل أسرع أو بروفايدر تاني' });
                });
                req.write(body);
                req.end();
            } catch (e) {
                resolve({ error: e.message });
            }
        });
    }

    // --- All other providers (OpenAI-compatible + Anthropic) ---
    const endpoints = {
        openai:    'https://api.openai.com/v1/chat/completions',
        openrouter:'https://openrouter.ai/api/v1/chat/completions',
        groq:      'https://api.groq.com/openai/v1/chat/completions',
        anthropic: 'https://api.anthropic.com/v1/messages',
        deepseek:  'https://api.deepseek.com/chat/completions',
        mistral:   'https://api.mistral.ai/v1/chat/completions',
        together:  'https://api.together.xyz/v1/chat/completions',
        fireworks: 'https://api.fireworks.ai/inference/v1/chat/completions',
        cerebras:  'https://api.cerebras.ai/v1/chat/completions',
        deepinfra: 'https://api.deepinfra.com/v1/openai/chat/completions',
        novita:    'https://api.novita.ai/v3/openai/chat/completions',
        nvidia:    'https://integrate.api.nvidia.com/v1/chat/completions',
        opencode:  'https://opencode.ai/zen/v1/chat/completions'
    };

    let url = endpoints[provider];
    if (!url) {
        // Custom URL: append /chat/completions
        if (customBaseUrl) {
            try {
                const parsed = new URL(customBaseUrl);
                url = parsed.origin + parsed.pathname.replace(/\/+$/, '') + '/chat/completions';
            } catch (e) {
                return { error: 'رابط غير صالح' };
            }
        } else {
            return { error: 'رابط غير صالح' };
        }
    }

    return new Promise((resolve, reject) => {
        try {
            const parsedUrl = new URL(url);
            const isAnthropic = provider === 'anthropic';

            // Translate OpenAI vision format to Anthropic vision format
            if (isAnthropic && Array.isArray(messages)) {
                messages = messages.map(msg => {
                    if (Array.isArray(msg.content)) {
                        const newContent = msg.content.map(part => {
                            if (part.type === 'image_url' && part.image_url && part.image_url.url) {
                                const match = part.image_url.url.match(/^data:(image\/[a-z]+);base64,(.+)$/);
                                if (match) {
                                    return {
                                        type: 'image',
                                        source: { type: 'base64', media_type: match[1], data: match[2] }
                                    };
                                }
                            }
                            return part;
                        });
                        return { ...msg, content: newContent };
                    }
                    return msg;
                });
            }

            // Build request body (flags allow auto-retry variants)
            const effTemp = (temperature != null ? temperature : 0.3);
            const effMax = (maxTokens || 1024);

            function buildBody(useTemp, useMaxComp, withStream) {
                if (isAnthropic) {
                    const b = { model: model, max_tokens: effMax, messages: messages };
                    if (useTemp) b.temperature = effTemp;
                    if (withStream) b.stream = true;
                    return JSON.stringify(b);
                }
                const b = { model: model, messages: messages };
                if (useMaxComp) b.max_completion_tokens = effMax;
                else b.max_tokens = effMax;
                if (useTemp) b.temperature = effTemp;
                if (withStream) b.stream = true;
                return JSON.stringify(b);
            }

            function buildHeaders() {
                const headers = {
                    'Content-Type': 'application/json',
                    'Content-Length': 0
                };
                if (isAnthropic) {
                    headers['x-api-key'] = apiKey;
                    headers['anthropic-version'] = '2023-06-01';
                } else {
                    headers['Authorization'] = 'Bearer ' + apiKey;
                }
                if (provider === 'openrouter') {
                    headers['HTTP-Referer'] = appConfig.APP_PUBLIC_URL;
                    headers['X-Title'] = appConfig.PRODUCT_NAME;
                }
                return headers;
            }

            // Human-friendly error with actionable hints (esp. OpenRouter-style errors)
            function friendlyError(status, rawMsg) {
                const m = String(rawMsg || '');
                // OpenCode Zen free-tier blocks external (non-OpenCode) callers
                if (/FreeTierError|free tier can only be used from within OpenCode/i.test(m)) {
                    return 'موديلات OpenCode المجانية متاحة جوه تطبيق OpenCode بس — مش من بره. الحل: استخدم Google Gemini (ممتاز للفيديو/الصور) أو غيّر الموديل، أو جيب مفتاح OpenCode مدفوع من opencode.ai/auth';
                }
                if (/Invalid API key/i.test(m) && /opencode/i.test(m)) {
                    return 'مفتاح OpenCode غير صالح — جيب مفتاح جديد من opencode.ai/auth أو استخدم مزوّد تاني (Gemini مثلاً)';
                }
                let hint = '';
                if (status === 401) hint = ' — تحقق من مفتاح الـ API';
                else if (status === 402) hint = ' — لا يوجد رصيد كافٍ (اشحن حسابك)';
                else if (status === 404) hint = ' — الموديل غير موجود أو لا توجد endpoints متاحة له';
                else if (status === 429) hint = ' — تم تجاوز حد الاستخدام، انتظر قليلاً وحاول مجدداً';
                else if (/provider returned error/i.test(m)) hint = ' — مزوّد النموذج نفسه فشل مؤقتاً، جرّب موديل آخر';
                else if (/image|vision/i.test(m)) hint = ' — يبدو أن الموديل لا يدعم الصور، اختر موديل 👓 Vision';
                return 'HTTP ' + status + ': ' + (m.slice(0, 300) || 'Unknown error') + hint;
            }

            function pushDelta(delta) {
                try { event.sender.send('ai-article-stream', { text: delta, done: false }); } catch (e) { }
            }

            const reqModule = parsedUrl.protocol === 'https:' ? https : http;

            // SSE streaming — deltas flow continuously, so no idle-timeout / proxy-kill issues.
            // If the stream breaks mid-way, the partial text is returned instead of being lost.
            // NOTE: uses the OUTER promise's resolve directly (same pattern as attemptRequest) —
            // wrapping in its own new Promise would resolve an inner promise nobody awaits.
            function streamRequest(body, retriesLeft) {
                let acc = '';
                let buf = '';
                let settled = false; // guards against timeout->destroy()->error() racing the retry
                let lastFinishReason = null;
                const headers = buildHeaders();
                headers['Content-Length'] = Buffer.byteLength(body);
                headers['Accept'] = 'text/event-stream';

                const req = reqModule.request({
                    hostname: parsedUrl.hostname,
                    port: parsedUrl.port,
                    path: parsedUrl.pathname + parsedUrl.search,
                    method: 'POST',
                    headers: headers,
                    timeout: (timeoutMs || 30000)
                }, (res) => {
                    if (res.statusCode !== 200) {
                        let errData = '';
                        res.on('data', (c) => errData += c);
                        res.on('end', () => {
                            let raw = '';
                            try { const j = JSON.parse(errData); raw = j.error?.message || j.message || ''; } catch (e) { raw = errData.slice(0, 300); }
                            logLine('ERROR', '[AI-stream] ' + provider + ' ' + model + ' -> HTTP ' + res.statusCode + ': ' + String(raw).slice(0, 300));
                            // Retry on transient upstream failures
                            if (!settled && retriesLeft > 0 && res.statusCode >= 500) {
                                settled = true;
                                setTimeout(() => streamRequest(body, retriesLeft - 1), 1500);
                                return;
                            }
                            if (settled) return;
                            settled = true;
                            resolve({ error: friendlyError(res.statusCode, raw) });
                        });
                        return;
                    }
                    res.setEncoding('utf8');
                    res.on('data', (chunk) => {
                        buf += chunk;
                        let idx;
                        while ((idx = buf.indexOf('\n')) >= 0) {
                            const line = buf.slice(0, idx).replace(/\r$/, '');
                            buf = buf.slice(idx + 1);
                            if (!line || line.charAt(0) === ':') continue;
                            if (line.indexOf('data:') !== 0) continue;
                            const payload = line.slice(5).trim();
                            if (!payload || payload === '[DONE]') continue;
                            try {
                                const j = JSON.parse(payload);
                                let delta = '';
                                if (isAnthropic) {
                                    if (j.type === 'content_block_delta' && j.delta && j.delta.text) delta = j.delta.text;
                                }
                                if (j.choices && j.choices[0] && j.choices[0].finish_reason) lastFinishReason = j.choices[0].finish_reason;
                                if (!delta && j.choices && j.choices[0] && j.choices[0].delta && typeof j.choices[0].delta.content === 'string') {
                                    delta = j.choices[0].delta.content;
                                } else if (!delta && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) {
                                    delta = j.candidates[0].content.parts.map(p => p.text || '').join('');
                                }
                                if (delta) { acc += delta; pushDelta(delta); }
                            } catch (e) { /* ignore malformed line */ }
                        }
                    });
                    res.on('end', () => {
                        if (settled) return;
                        settled = true;
                        logLine('INFO', '[AI] stream done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's, chars=' + acc.length);
                        if (!acc.trim()) {
                            const err = emptyCompletionError({ emptyReason: 'stream_empty', finishReason: lastFinishReason }, provider, model);
                            logLine('WARN', '[AI] empty stream completion: ' + err);
                            resolve({ error: err, empty: true, finishReason: lastFinishReason });
                            return;
                        }
                        resolve({ text: acc.trim() });
                    });
                    res.on('error', (e) => {
                        if (settled) return;
                        settled = true;
                        if (acc.trim()) { logLine('WARN', '[AI] stream interrupted: ' + e.message + ' — returning partial text (' + acc.length + ' chars)'); resolve({ text: acc.trim(), partial: true }); }
                        else resolve({ error: e.message });
                    });
                });
                req.on('error', (e) => {
                    if (settled) return; // timeout path already handled this (destroy() triggers ECONNRESET)
                    settled = true;
                    if (acc.trim()) { logLine('WARN', '[AI] stream request error mid-way: ' + e.message + ' — returning partial text'); resolve({ text: acc.trim(), partial: true }); }
                    else { logLine('ERROR', '[AI] stream request error: ' + e.message); resolve({ error: e.message }); }
                });
                req.on('timeout', () => {
                    req.destroy();
                    logLine('ERROR', '[AI] stream timeout after ' + ((timeoutMs || 30000) / 1000) + 's idle, chars=' + acc.length);
                    if (settled) return;
                    if (acc.trim()) { settled = true; resolve({ text: acc.trim(), partial: true }); return; }
                    // Model never sent anything — often means the provider queue is busy. Retry once.
                    if (retriesLeft > 0) {
                        settled = true;
                        logLine('INFO', '[AI] stream timed out with no data (model likely busy/queued) — auto-retrying (' + retriesLeft + ' left)');
                        setTimeout(() => streamRequest(body, retriesLeft - 1), 2000);
                        return;
                    }
                    settled = true;
                    resolve({ error: 'انتهت مهلة الاتصال (لا استجابة لمدة ' + Math.round((timeoutMs || 30000) / 1000) + ' ثانية) — غالباً الموديل مزدحم؛ جرّب موديل آخر أو أعد المحاولة' });
                });
                req.write(body);
                req.end();
            }

            function attemptRequest(useTemp, useMaxComp, retriesLeft) {
                const body = buildBody(useTemp, useMaxComp, false);

                const headers = buildHeaders();
                headers['Content-Length'] = Buffer.byteLength(body);

                const req = reqModule.request({
                    hostname: parsedUrl.hostname,
                    port: parsedUrl.port,
                    path: parsedUrl.pathname + parsedUrl.search,
                    method: 'POST',
                    headers: headers,
                    timeout: (timeoutMs || 30000)
                }, (res) => {
                    let data = '';
                    res.on('data', (chunk) => data += chunk);
                    res.on('end', () => {
                        try {
                            const json = JSON.parse(data);
                            if (res.statusCode !== 200) {
                                const raw = json.error?.message || json.message || JSON.stringify(json).slice(0, 300);
                                logLine('ERROR', '[AI] ' + provider + ' ' + model + ' -> HTTP ' + res.statusCode + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's: ' + String(raw).slice(0, 300));
                                // Auto-retry: some reasoning models reject custom temperature
                                if (retriesLeft > 0 && useTemp && /temperature|unsupported parameter/i.test(String(raw))) {
                                    return attemptRequest(false, useMaxComp, retriesLeft - 1);
                                }
                                // Auto-retry: some models want max_completion_tokens instead of max_tokens
                                if (retriesLeft > 0 && !useMaxComp && /max_tokens|max_completion_tokens/i.test(String(raw))) {
                                    return attemptRequest(useTemp, true, retriesLeft - 1);
                                }
                                // Auto-retry: model image limit exceeded — drop extra images and retry
                                if (retriesLeft > 0 && imgCount > 0 && /image[s]?\s*(limit|may be provided|exceed)|too many images|multiple images/i.test(String(raw))) {
                                    const kept = throttleImages(messages, 1);
                                    logLine('INFO', '[AI] image-limit error — dropped to ' + kept + ' image(s), retrying');
                                    return attemptRequest(useTemp, useMaxComp, retriesLeft - 1);
                                }
                                resolve({ error: friendlyError(res.statusCode, raw) });
                                return;
                            }
                            // Extract text from response (with finish_reason diagnostics — never silent-empty)
                            let text = '';
                            let emptyDiag = null;
                            if (isAnthropic && json.content) {
                                text = json.content.map(c => c.text || '').join('');
                                if (!String(text).trim()) {
                                    emptyDiag = { finishReason: json.stop_reason || null, emptyReason: 'empty_content', usage: json.usage };
                                }
                            } else {
                                const ex = extractOpenAiChatResult(json);
                                text = ex.text || '';
                                if (ex.emptyReason) emptyDiag = ex;
                            }
                            logLine('INFO', '[AI] ' + provider + ' ' + model + ' done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's, chars=' + String(text).length +
                                (emptyDiag ? ' emptyReason=' + emptyDiag.emptyReason + ' finish=' + (emptyDiag.finishReason || 'null') : '') +
                                (emptyDiag && emptyDiag.reasoningChars ? ' reasoningChars=' + emptyDiag.reasoningChars : ''));
                            if (!String(text).trim()) {
                                const err = emptyCompletionError(emptyDiag || { emptyReason: 'empty_content' }, provider, model);
                                logLine('WARN', '[AI] empty completion: ' + err);
                                // Non-stream empty — one auto-retry via SSE often recovers free/reasoning models
                                if (retriesLeft > 0) {
                                    logLine('INFO', '[AI] empty non-stream completion — auto-retrying with stream');
                                    return streamRequest(buildBody(useTemp, useMaxComp, true), 1);
                                }
                                resolve({ error: err, empty: true, finishReason: emptyDiag && emptyDiag.finishReason, usage: emptyDiag && emptyDiag.usage });
                                return;
                            }
                            resolve({ text: String(text).trim() });
                        } catch (e) {
                            resolve({ error: 'فشل تحليل الرد: ' + data.slice(0, 200) });
                        }
                    });
                });
                req.on('error', (e) => { logLine('ERROR', '[AI] request error: ' + e.message); resolve({ error: e.message }); });
                req.on('timeout', () => {
                    req.destroy();
                    logLine('ERROR', '[AI] timeout after ' + ((timeoutMs || 30000) / 1000) + 's idle (non-streaming)');
                    resolve({ error: 'انتهت مهلة الاتصال (لا استجابة لمدة ' + Math.round((timeoutMs || 30000) / 1000) + ' ثانية) — جرّب موديل أسرع أو بروفايدر تاني' });
                });
                req.write(body);
                req.end();
            }

            if (stream) {
                streamRequest(buildBody(true, false, true), 1);
            } else {
                attemptRequest(true, false, 2);
            }
        } catch (e) {
            resolve({ error: e.message });
        }
    });
}

module.exports = { chatCompletion };
