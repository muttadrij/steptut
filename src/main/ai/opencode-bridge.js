'use strict';
/**
 * OpenCode local bridge: free-tier models only work from inside OpenCode, so requests are proxied through a local `opencode serve`.
 * Ported from v1 main.js; logic unchanged apart from module boundaries.
 */
const logger = require('../logger');
const appConfig = require('../../../app.config.js');

function logLine(level, msg) {
    if (level === 'ERROR') logger.error(msg); else if (level === 'WARN') logger.warn(msg); else logger.info(msg);
}
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

/** Locate the opencode CLI (async: never blocks the main process). */
let _ocBinCache;
async function resolveOpencodeBin() {
    if (_ocBinCache !== undefined && (_ocBinCache === null || fs.existsSync(_ocBinCache))) return _ocBinCache;
    const candidates = [];
    if (process.env.OPENCODE_BIN) candidates.push(process.env.OPENCODE_BIN);
    const home = os.homedir();
    candidates.push(path.join(home, '.opencode', 'bin', 'opencode'));
    candidates.push(path.join(home, '.local', 'bin', 'opencode'));
    const found = await new Promise((resolve) => {
        const { execFile } = require('child_process');
        const which = process.platform === 'win32' ? 'where' : 'which';
        execFile(which, ['opencode'], { encoding: 'utf8', timeout: 3000, windowsHide: true }, (err, out) => resolve(err ? '' : String(out).split(/\r?\n/)[0].trim()));
    });
    if (found) candidates.push(found);
    for (const c of candidates) {
        try { if (c && fs.existsSync(c)) { _ocBinCache = c; return c; } } catch (e) { }
    }
    _ocBinCache = null;
    return null;
}

let _ocServe = null; // { url, password, proc, readyAt, apiVersion }

/** Detect the V2 HTTP API, while retaining compatibility with the V1 local server. */
async function opencodeHealth(serve, timeoutMs = 3000) {
    const v2 = await ocHttp(serve, 'GET', '/api/info', null, timeoutMs);
    if (v2 && !v2.error) return { ok: true, apiVersion: 2 };
    // Connection failures mean there is no server to probe with the legacy route yet.
    if (!v2 || !v2.status) return { error: (v2 && v2.error) || 'no response' };
    const v1 = await ocHttp(serve, 'GET', '/global/health', null, timeoutMs);
    if (v1 && !v1.error) return { ok: true, apiVersion: 1 };
    return { error: (v1 && v1.error) || v2.error, status: (v1 && v1.status) || v2.status };
}

async function ensureOpencodeServe(timeoutMs = 45000) {
    if (_ocServe && _ocServe.proc && !_ocServe.proc.killed) {
        try {
            const health = await opencodeHealth(_ocServe);
            if (health.ok) {
                _ocServe.apiVersion = health.apiVersion;
                return _ocServe;
            }
        } catch (e) { /* restart below */ }
        try { _ocServe.proc.kill(); } catch (e) { }
        _ocServe = null;
    }
    const bin = await resolveOpencodeBin();
    if (!bin) return { error: 'opencode CLI not found — install from https://opencode.ai' };

    const password = process.env.OPENCODE_SERVER_PASSWORD || require('crypto').randomBytes(18).toString('base64');
    // Prefer an ephemeral high port to avoid clashing with a user-started server
    const port = 43000 + (Date.now() % 2000);
    const env = Object.assign({}, process.env, { OPENCODE_SERVER_PASSWORD: password });
    delete env.OPENCODE_CLIENT;
    // If OPENCODE_CLIENT was set, drop related bits that can confuse serve
    const proc = spawn(bin, ['serve', '--port', String(port), '--hostname', '127.0.0.1'], {
        env: env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false
    });
    let stderrBuf = '';
    proc.stderr.on('data', (d) => { stderrBuf += String(d); if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000); });
    proc.stdout.on('data', () => { });
    proc.on('error', (e) => { logLine('ERROR', '[OpenCode] serve spawn error: ' + e.message); });
    proc.on('exit', (code) => {
        logLine('WARN', '[OpenCode] serve exited code=' + code + (stderrBuf ? ' err=' + stderrBuf.slice(-300) : ''));
        if (_ocServe && _ocServe.proc === proc) _ocServe = null;
    });

    const candidate = { url: 'http://127.0.0.1:' + port, password, proc, port };
    let lastHealth = '';
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 400));
        if (proc.killed || proc.exitCode != null) {
            return { error: 'opencode serve failed to start: ' + (stderrBuf.slice(-400) || 'exit ' + proc.exitCode) };
        }
        try {
            const health = await opencodeHealth(candidate);
            if (health.ok) {
                candidate.apiVersion = health.apiVersion;
                _ocServe = candidate;
                logLine('INFO', '[OpenCode] local serve ready at ' + candidate.url + ' (API v' + health.apiVersion + ')');
                return _ocServe;
            }
            if (health && health.status) lastHealth = health.status + ':' + String(health.error || '').slice(0, 80);
        } catch (e) { /* not up yet */ }
    }
    try { proc.kill(); } catch (e) { }
    return { error: 'opencode serve timed out: ' + (lastHealth || stderrBuf.slice(-400) || 'no response') };
}

async function ocHttp(serve, method, pathname, body, timeoutMs = 30000) {
    const http = require('http');
    return new Promise((resolve) => {
        try {
            const payload = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8');
            const headers = { 'Content-Type': 'application/json' };
            if (serve.password) headers['Authorization'] = 'Basic ' + Buffer.from('opencode:' + serve.password).toString('base64');
            if (payload) headers['Content-Length'] = payload.length;
            const u = new URL(serve.url + pathname);
            const req = http.request({
                hostname: u.hostname,
                port: u.port,
                path: u.pathname + u.search,
                method: method,
                headers: headers,
                timeout: timeoutMs
            }, (res) => {
                let data = '';
                res.setEncoding('utf8');
                res.on('data', (c) => { data += c; if (data.length > 8 * 1024 * 1024) { try { res.destroy(); } catch (e) { } } });
                res.on('end', () => {
                    if (res.statusCode && res.statusCode >= 400) {
                        let msg = data.slice(0, 400);
                        try { const j = JSON.parse(data); msg = j.message || j.error || msg; } catch (e) { }
                        resolve({ error: 'HTTP ' + res.statusCode + ': ' + msg, status: res.statusCode, data: data });
                        return;
                    }
                    try { resolve({ ok: true, json: JSON.parse(data), data, status: res.statusCode }); }
                    catch (e) { resolve({ ok: true, json: null, data, status: res.statusCode }); }
                });
            });
            req.on('error', (e) => resolve({ error: e.message }));
            req.on('timeout', () => { try { req.destroy(); } catch (e) { } resolve({ error: 'timeout' }); });
            if (payload) req.write(payload);
            req.end();
        } catch (e) {
            resolve({ error: e.message });
        }
    });
}

/** Parse a full OpenAI-compatible completion body → text + diagnostics (never silent-empty). */
function extractOpenAiChatResult(json) {
    const choice = json && json.choices && json.choices[0];
    if (!choice) {
        return { text: '', finishReason: null, usage: json && json.usage, emptyReason: 'no_choices', rawKeys: json ? Object.keys(json).slice(0, 20) : [] };
    }
    const msg = choice.message || {};
    let text = '';
    const content = msg.content;
    if (Array.isArray(content)) {
        text = content.map((p) => (typeof p === 'string' ? p : (p && p.text) || '')).join('');
    } else if (typeof content === 'string') {
        text = content;
    }
    const finishReason = choice.finish_reason || choice.stop_reason || null;
    const reasoning = String(msg.reasoning_content || msg.reasoning || '');
    const textStr = String(text || '');
    if (!textStr.trim()) {
        let emptyReason = 'empty_content';
        if (finishReason === 'length') emptyReason = 'max_tokens_hit';
        else if (reasoning && reasoning.trim()) emptyReason = 'reasoning_only';
        else if (msg.refusal) emptyReason = 'refusal:' + msg.refusal;
        else if (!choice) emptyReason = 'no_choices';
        return {
            text: '',
            finishReason,
            usage: json && json.usage,
            emptyReason,
            reasoningChars: reasoning.length,
            messageKeys: Object.keys(msg),
            rawSnippet: JSON.stringify(json).slice(0, 400)
        };
    }
    return { text: textStr.trim(), finishReason, usage: json && json.usage, emptyReason: null };
}

function emptyCompletionError(diag, provider, model) {
    const fr = diag && diag.finishReason;
    const reason = (diag && diag.emptyReason) || 'empty';
    let hint = '';
    if (reason === 'max_tokens_hit') hint = ' — كل الـ tokens راحت على التفكير/الإجابة قصّت. جرّب maxTokens أعلى أو موديل أسرع.';
    else if (reason === 'reasoning_only') hint = ' — الموديل رجّع thinking بس من غير نص. جرّب stream أو موديل تاني.';
    else if (reason === 'refusal') hint = ' — الموديل رفض الإجابة.';
    else hint = ' — الاتصال نجح بس الموديل مرجّع نص فاضي. جرّب موديل 👓 تاني أو أعد المحاولة.';
    const usage = diag && diag.usage;
    let usageBit = '';
    if (usage) {
        const pt = usage.prompt_tokens != null ? usage.prompt_tokens : '?';
        const ct = usage.completion_tokens != null ? usage.completion_tokens : '?';
        usageBit = ' usage=p' + pt + '/c' + ct;
    }
    return 'رد فاضي من ' + provider + '/' + model + ' (finish_reason=' + (fr || 'null') + usageBit + ')' + hint;
}

/** Bridge OpenCode free models through a local `opencode serve` process (free tier blocks external callers). */
async function opencodeBridgeChat({ messages, model, maxTokens, temperature, timeoutMs, stream, event, imgCount }) {
    const serve = await ensureOpencodeServe(45000);
    if (serve && serve.error) return { error: serve.error };

    // Normalize model id → { providerID, modelID }
    let providerID = 'opencode';
    let modelID = String(model || '');
    if (modelID.includes('/')) {
        const slash = modelID.indexOf('/');
        providerID = modelID.slice(0, slash);
        modelID = modelID.slice(slash + 1);
    }
    if (!modelID) return { error: 'No model selected for OpenCode bridge' };

    // Flatten chat → system + user text + image parts (data URLs)
    let systemText = '';
    const textChunks = [];
    const fileParts = [];
    (messages || []).forEach((m) => {
        const role = m.role || 'user';
        const pushText = (t) => {
            if (!t) return;
            if (role === 'system') systemText += (systemText ? '\n\n' : '') + t;
            else textChunks.push('[' + role + '] ' + t);
        };
        if (Array.isArray(m.content)) {
            m.content.forEach((p) => {
                if (p.type === 'text' && p.text) pushText(p.text);
                else if (p.type === 'image_url' && p.image_url && p.image_url.url) {
                    // No hard cap — send every frame/screenshot the UI provided
                    fileParts.push({
                        type: 'file',
                        mime: 'image/png',
                        filename: 'frame-' + (fileParts.length + 1) + '.png',
                        url: p.image_url.url
                    });
                }
            });
        } else if (typeof m.content === 'string' && m.content) {
            pushText(m.content);
        }
    });
    const prompt = textChunks.join('\n\n');
    if (!prompt && !fileParts.length) return { error: 'Empty prompt for OpenCode bridge' };

    // Default system: free models love meta preambles — force final output only
    const defaultSystem = 'You produce the FINAL requested output directly and completely.\n' +
        'Never announce the task. Never say "I will", "I\'ll draft", "Here is", or ask questions.\n' +
        'If the user is asking for a voiceover/narration script for a how-to / tutorial video:\n' +
        '- You are writing high-quality spoken narration the voice actor will read over the screen recording.\n' +
        '- Cover every step the user is learning, in order, at natural speaking pace — no fixed word budget, no artificial shortening.\n' +
        '- Friendly, clear, professional; concrete actions (what to click and why); use the language requested by the user.\n' +
        '- No markdown, no headings, no emojis, no stage directions, no timestamps in the output.\n' +
        'Output only the finished content — no meta commentary before or after.';
    const sys = (systemText ? systemText + '\n\n' : '') + defaultSystem;

    const parts = [];
    if (prompt) parts.push({ type: 'text', text: prompt });
    fileParts.forEach((f) => parts.push(f));

    function isMetaOnly(text) {
        const t = String(text || '').trim();
        if (!t) return true;
        const startsIntent = /^(i['’]?ll|i will|let me|allow me|sure[,\s]|of course[,\s]|okay[,\s]|ok[,\s])/i.test(t);
        if (startsIntent) {
            // Intent line with no real body after it
            const stripped = stripMetaPreamble(t);
            if (stripped.length < 40) return true;
            // Single-sentence "I'll …" plan (no newline, short)
            if (!/\n/.test(t) && t.split(/\s+/).length < 50) return true;
            // Still leading with another intent phrase
            if (/^(i['’]?ll|i will|let me)\b/i.test(stripped) && stripped.split(/\s+/).length < 40) return true;
        }
        if (t.length < 80) {
            if (startsIntent) return true;
            if (/\b(draft|write|create|generate|prepare)\b[\s\S]{0,80}\b(script|article|response|answer|voiceover)\b/i.test(t) && t.split(/\s+/).length < 40) return true;
        }
        return false;
    }

    function stripMetaPreamble(text) {
        let t = String(text || '').trim();
        // Drop leading intent sentence(s) if a real body follows
        const m = t.match(/^(?:i['’]?ll|i will|let me|allow me|sure[,\s]+|of course[,\s]+|okay[,\s]+|ok[,\s]+)[^\n]{0,200}[.:]\s*(?:\n|$)/i);
        if (m && t.length > m[0].length + 40) t = t.slice(m[0].length).trim();
        else {
            // one-line intent covering the whole string → empty (meta-only)
            const mWhole = t.match(/^(?:i['’]?ll|i will|let me|allow me)\b[^\n]{0,200}[.:]\s*$/i);
            if (mWhole) return '';
        }
        const m2 = t.match(/^(?:here(?:'s| is)|the (?:script|article|output)(?: is)?|below is)[\s:]+\n?/i);
        if (m2 && t.length > m2[0].length + 40) t = t.slice(m2[0].length).trim();
        return t;
    }

    function v2Attachment(file) {
        const url = String(file.url || '');
        if (!/^data:[^;]+;base64,[\s\S]+$/.test(url)) return null;
        return {
            uri: url,
            source: { type: 'inline' },
            name: file.filename || 'image'
        };
    }

    async function runOnce(systemOverride) {
        let apiVersion = serve.apiVersion === 1 ? 1 : 2;
        async function createSession(version) {
            if (version === 2) {
                return ocHttp(serve, 'POST', '/api/session', {
                    title: 'steptut-ai', model: { providerID: providerID, id: modelID }
                }, 15000);
            }
            return ocHttp(serve, 'POST', '/session', { title: 'steptut-ai' }, 15000);
        }

        let created = await createSession(apiVersion);
        // Some development/transitional servers expose the old health route but the new sessions API.
        if (created.error && (created.status === 404 || created.status === 405)) {
            apiVersion = apiVersion === 2 ? 1 : 2;
            created = await createSession(apiVersion);
        }
        if (created.error || !created.json) {
            return { error: 'OpenCode session create failed: ' + (created.error || 'no body') };
        }
        serve.apiVersion = apiVersion;
        const sessionInfo = created.json.data || created.json;
        const sessionID = sessionInfo.id || sessionInfo.sessionID || sessionInfo;
        if (!sessionID || typeof sessionID !== 'string') {
            return { error: 'OpenCode session create returned no id: ' + JSON.stringify(created.json).slice(0, 200) };
        }
        const sessionPath = (apiVersion === 2 ? '/api/session/' : '/session/') + encodeURIComponent(sessionID);

        let sent;
        if (apiVersion === 2) {
            const files = fileParts.map(v2Attachment);
            if (files.some(function (file) { return !file; })) {
                try { await ocHttp(serve, 'DELETE', sessionPath, null, 5000); } catch (e) { }
                return { error: 'OpenCode V2 image attachments must use base64 data URLs' };
            }
            sent = await ocHttp(serve, 'POST', sessionPath + '/prompt', {
                text: (systemOverride || sys) + '\n\n' + prompt,
                files: files
            }, 30000);
        } else {
            sent = await ocHttp(serve, 'POST', sessionPath + '/prompt_async', {
                model: { providerID: providerID, modelID: modelID },
                system: systemOverride || sys,
                parts: parts,
                tools: {}
            }, 30000);
        }
        if (sent.error) {
            try { await ocHttp(serve, 'DELETE', sessionPath, null, 5000); } catch (e) { }
            return { error: 'OpenCode prompt failed: ' + sent.error };
        }

        const messagesPath = sessionPath + '/message?limit=20' + (apiVersion === 2 ? '&order=asc' : '');
        let lastText = '';
        let sawError = null;
        const deadline = Date.now() + Math.min(timeoutMs || 180000, Math.max(30000, (timeoutMs || 180000)));
        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 900));
            const list = await ocHttp(serve, 'GET', messagesPath, null, 15000);
            if (list.error) { sawError = list.error; continue; }
            const parsed = parseBridgeMessages(list.json);
            if (parsed.err) sawError = parsed.err;
            if (parsed.acc) {
                if (stream && event && parsed.acc !== lastText) {
                    try { event.sender.send('ai-article-stream', { text: parsed.acc, done: false }); } catch (e) { }
                }
                lastText = parsed.acc;
            }
            if (lastText.trim() && parsed.completed) break;
            if (parsed.done && lastText.trim()) break;
            if (parsed.done && !lastText.trim() && sawError) break;
            if (parsed.done && !lastText.trim()) {
                await new Promise((r) => setTimeout(r, 500));
                const list2 = await ocHttp(serve, 'GET', messagesPath, null, 15000);
                if (!list2.error) {
                    const p2 = parseBridgeMessages(list2.json);
                    if (p2.acc) lastText = p2.acc;
                    if (p2.err) sawError = p2.err;
                }
                break;
            }
        }

        try { await ocHttp(serve, 'DELETE', sessionPath, null, 5000); } catch (e) { /* keep server */ }
        return { text: lastText, sawError: sawError };
    }

    function parseBridgeMessages(listJson) {
        const arr = Array.isArray(listJson) ? listJson
            : (listJson && (listJson.data || listJson.messages || listJson.items)) || [];
        let acc = '';
        let done = false;
        let err = null;
        let completed = false;
        for (const item of arr) {
            const info = item.info || item;
            const role = info.role || item.role || (info.type === 'assistant' || item.type === 'assistant' ? 'assistant' : '');
            if (role !== 'assistant') continue;
            const partsArr = item.parts || info.parts || item.content || info.content || [];
            for (const part of partsArr) {
                if (part.type === 'text' && part.text) acc += part.text;
            }
            const e = info.error || item.error;
            if (e) {
                done = true;
                let msg = e;
                if (typeof e === 'object') {
                    msg = (e.data && (e.data.message || e.data.error)) || e.message || e.name || JSON.stringify(e);
                }
                err = String(msg).slice(0, 500);
            }
            const st = info.status || item.status;
            const time = info.time || item.time;
            if (st === 'completed' || st === 'error' || st === 'idle') {
                done = true;
                if (st === 'completed' || st === 'idle') completed = true;
            }
            if (time && time.completed) { done = true; completed = true; }
        }
        return { acc, done, err, completed, count: arr.length };
    }

    const t0 = Date.now();
    let result = await runOnce();
    if (result.error) return result;

    let lastText = stripMetaPreamble(result.text);
    let sawError = result.sawError;

    // If model returned only "I'll draft…" meta — retry with a harder system
    if (isMetaOnly(lastText) || !lastText.trim()) {
        logLine('WARN', '[OpenCode] bridge meta/empty (' + String(result.text || '').trim().length + ' chars) — retrying');
        const hardSystem = defaultSystem + '\n' +
            'CRITICAL: Your FIRST words must be real content from the task itself, not a plan.\n' +
            'If asked for a script or article, start immediately with the first sentence of that text.\n' +
            'Never describe the task. Never say "I\'ll draft/prepare/write". Just output the finished text.';
        for (let attempt = 0; attempt < 2 && (isMetaOnly(lastText) || !lastText.trim()); attempt++) {
            const retry = await runOnce(hardSystem + (attempt ? '\nAttempt ' + (attempt + 2) + ': still emit only final content.' : ''));
            if (retry && !retry.error) {
                const stripped = stripMetaPreamble(retry.text);
                if (stripped.trim() && !isMetaOnly(stripped)) {
                    lastText = stripped;
                    sawError = retry.sawError || sawError;
                } else if (!lastText.trim()) {
                    lastText = stripped || lastText;
                    sawError = retry.sawError || sawError;
                }
            } else if (retry && retry.text && !lastText.trim()) {
                lastText = stripMetaPreamble(retry.text);
                sawError = retry.sawError || sawError;
            } else if (retry && retry.error && !lastText.trim()) {
                return retry;
            }
        }
    }

    lastText = stripMetaPreamble(lastText);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (lastText && lastText.trim()) {
        logLine('INFO', '[OpenCode] bridge ok model=' + providerID + '/' + modelID + ' in ' + secs + 's chars=' + lastText.trim().length);
        if (stream && event) {
            try { event.sender.send('ai-article-stream', { text: lastText.trim(), done: true }); } catch (e) { }
        }
        return { text: lastText.trim(), bridge: 'opencode-serve' };
    }
    const errMsg = sawError || 'no assistant text in ' + secs + 's';
    logLine('ERROR', '[OpenCode] bridge empty/error: ' + errMsg);
    const prettyErr = sawError
        ? 'OpenCode bridge فشل: ' + errMsg
        : emptyCompletionError({ emptyReason: 'bridge_empty' }, 'opencode', providerID + '/' + modelID);
    return { error: prettyErr, empty: true };
}

function shutdownOpencode() {
    if (_ocServe && _ocServe.proc) { try { _ocServe.proc.kill(); } catch (e) { /* ignore */ } }
    _ocServe = null;
}

module.exports = { resolveOpencodeBin, opencodeBridgeChat, extractOpenAiChatResult, emptyCompletionError, shutdownOpencode };
