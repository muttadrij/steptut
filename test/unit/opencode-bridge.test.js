'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const childProcess = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const bridgePath = require.resolve('../../src/main/ai/opencode-bridge');

function loadBridge(t) {
    const originalSpawn = childProcess.spawn;
    // The bridge resolves the CLI from OPENCODE_BIN, ~/.opencode/bin, ~/.local/bin and finally
    // `which`/`where`. Point OPENCODE_BIN at a throwaway file so resolution never depends on a real
    // opencode install being present on the machine running the tests.
    const originalBin = process.env.OPENCODE_BIN;
    const fakeBin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'steptut-oc-')), 'opencode');
    fs.writeFileSync(fakeBin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    process.env.OPENCODE_BIN = fakeBin;
    const proc = new EventEmitter();
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();
    proc.killed = false;
    proc.exitCode = null;
    proc.kill = () => { proc.killed = true; proc.exitCode = 0; };
    childProcess.spawn = () => proc;
    delete require.cache[bridgePath];
    const bridge = require(bridgePath);
    childProcess.spawn = originalSpawn;
    t.after(() => {
        bridge.shutdownOpencode();
        childProcess.spawn = originalSpawn;
        if (originalBin === undefined) delete process.env.OPENCODE_BIN;
        else process.env.OPENCODE_BIN = originalBin;
        delete require.cache[bridgePath];
    });
    return bridge;
}

function mockServer(t, handler) {
    const original = http.request;
    const requests = [];
    http.request = (opts, callback) => {
        const req = new EventEmitter();
        const record = { opts, body: '' };
        requests.push(record);
        req.write = (chunk) => { record.body += String(chunk); };
        req.setTimeout = () => { };
        req.destroy = (error) => { if (error) process.nextTick(() => req.emit('error', error)); };
        req.end = () => {
            let reply;
            try { reply = handler(record, requests.length); } catch (e) {
                process.nextTick(() => req.emit('error', e));
                return;
            }
            const res = new EventEmitter();
            res.statusCode = reply.statusCode || 200;
            res.setEncoding = () => { };
            callback(res);
            process.nextTick(() => {
                if (reply.body !== undefined) res.emit('data', String(reply.body));
                res.emit('end');
            });
        };
        return req;
    };
    t.after(() => { http.request = original; });
    return requests;
}

function json(value, statusCode = 200) {
    return { statusCode, body: statusCode === 204 ? '' : JSON.stringify(value) };
}

const imagePart = {
    type: 'image_url',
    image_url: { url: 'data:image/png;base64,' + Buffer.from('test-image').toString('base64') },
};
const messages = [{ role: 'user', content: [{ type: 'text', text: 'Write the requested Arabic article.' }, imagePart] }];

test('OpenCode bridge creates and completes a V2 session with inline image attachments', async (t) => {
    const bridge = loadBridge(t);
    const requests = mockServer(t, ({ opts }) => {
        if (opts.method === 'GET' && opts.path === '/api/info') return json({ version: '2.3.0' });
        if (opts.method === 'POST' && opts.path === '/api/session') {
            return json({ data: { id: 'ses_v2_test', title: 'steptut-ai' } });
        }
        if (opts.method === 'POST' && opts.path === '/api/session/ses_v2_test/prompt') {
            return json({ data: { id: 'msg_user', type: 'user' } });
        }
        if (opts.method === 'GET' && opts.path === '/api/session/ses_v2_test/message?limit=20&order=asc') {
            return json({
                data: [{
                    id: 'msg_assistant', type: 'assistant',
                    content: [{ type: 'text', text: '# مقال تجريبي\n\nهذا هو المحتوى النهائي للمقال العربي المطلوب.' }],
                    time: { created: 1, completed: 2 },
                }],
                cursor: { previous: null, next: null },
            });
        }
        if (opts.method === 'DELETE' && opts.path === '/api/session/ses_v2_test') return json(null, 204);
        return json({ message: 'Unexpected route' }, 500);
    });

    const result = await bridge.opencodeBridgeChat({
        messages, model: 'opencode/big-pickle', timeoutMs: 5000, stream: false,
    });
    assert.equal(result.error, undefined);
    assert.match(result.text, /مقال تجريبي/);
    assert.equal(result.bridge, 'opencode-serve');

    const created = requests.find(r => r.opts.method === 'POST' && r.opts.path === '/api/session');
    assert.deepEqual(JSON.parse(created.body).model, { providerID: 'opencode', id: 'big-pickle' });
    const sent = requests.find(r => r.opts.path === '/api/session/ses_v2_test/prompt');
    const payload = JSON.parse(sent.body);
    assert.match(payload.text, /Write the requested Arabic article/);
    assert.match(payload.text, /language requested by the user/);
    assert.doesNotMatch(payload.text, /plain spoken English only/);
    assert.equal(payload.files.length, 1);
    assert.equal(payload.files[0].uri, imagePart.image_url.url);
    assert.deepEqual(payload.files[0].source, { type: 'inline' });
    assert(!requests.some(r => r.opts.path === '/session' || /prompt_async/.test(r.opts.path)));
});

test('OpenCode bridge retains the V1 session workflow when V2 is unavailable', async (t) => {
    const bridge = loadBridge(t);
    const requests = mockServer(t, ({ opts }) => {
        if (opts.method === 'GET' && opts.path === '/api/info') return json({ message: 'Method not allowed' }, 405);
        if (opts.method === 'GET' && opts.path === '/global/health') return json({ healthy: true });
        if (opts.method === 'POST' && opts.path === '/session') return json({ id: 'ses_v1_test' });
        if (opts.method === 'POST' && opts.path === '/session/ses_v1_test/prompt_async') return json({ ok: true });
        if (opts.method === 'GET' && opts.path === '/session/ses_v1_test/message?limit=20') {
            return json([{
                info: { role: 'assistant', time: { created: 1, completed: 2 } },
                parts: [{ type: 'text', text: 'Legacy article body with enough final content to complete normally.' }],
            }]);
        }
        if (opts.method === 'DELETE' && opts.path === '/session/ses_v1_test') return json(null, 204);
        return json({ message: 'Unexpected route' }, 500);
    });

    const result = await bridge.opencodeBridgeChat({
        messages, model: 'opencode/big-pickle', timeoutMs: 5000, stream: false,
    });
    assert.equal(result.error, undefined);
    assert.match(result.text, /Legacy article body/);
    const sent = requests.find(r => r.opts.path === '/session/ses_v1_test/prompt_async');
    const payload = JSON.parse(sent.body);
    assert.deepEqual(payload.model, { providerID: 'opencode', modelID: 'big-pickle' });
    assert.equal(payload.parts.length, 2);
    assert.equal(payload.parts[1].type, 'file');
    assert(!requests.some(r => r.opts.path === '/api/session'));
});
