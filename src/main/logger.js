'use strict';
/**
 * Non-blocking file logger: lines are buffered and flushed asynchronously,
 * so logging never stalls the main process (v1 used appendFileSync per line).
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024;

class Logger {
    constructor() {
        this.file = null;
        this.queue = [];
        this.flushing = false;
        this.timer = null;
    }

    /** @param {string} dir */
    init(dir) {
        try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* ignore */ }
        this.file = path.join(dir, 'steptut.log');
    }

    _write(level, args) {
        const msg = args.map((a) => (a instanceof Error ? (a.stack || a.message) : typeof a === 'string' ? a : safeJson(a))).join(' ');
        const line = '[' + new Date().toISOString() + '] [' + level + '] ' + msg;
        if (level === 'ERROR') console.error(line);
        else if (level === 'WARN') console.warn(line);
        else console.log(line);
        if (!this.file) return;
        this.queue.push(line);
        if (!this.timer) this.timer = setTimeout(() => this.flush(), 250);
    }

    async flush() {
        this.timer = null;
        if (this.flushing || !this.queue.length || !this.file) return;
        this.flushing = true;
        const chunk = this.queue.join('\n') + '\n';
        this.queue = [];
        try {
            const st = await fsp.stat(this.file).catch(() => null);
            if (st && st.size > MAX_BYTES) await fsp.rename(this.file, this.file + '.old').catch(() => { });
            await fsp.appendFile(this.file, chunk, 'utf8');
        } catch (e) { /* logging must never crash the app */ }
        this.flushing = false;
        if (this.queue.length) this.flush();
    }

    /** Synchronous flush for shutdown. */
    flushSync() {
        if (!this.queue.length || !this.file) return;
        try { fs.appendFileSync(this.file, this.queue.join('\n') + '\n', 'utf8'); } catch (e) { /* ignore */ }
        this.queue = [];
    }

    info(...a) { this._write('INFO', a); }
    warn(...a) { this._write('WARN', a); }
    error(...a) { this._write('ERROR', a); }
}

function safeJson(v) {
    try { return JSON.stringify(v); } catch (e) { return String(v); }
}

module.exports = new Logger();
