'use strict';
/**
 * SQLite database (Node's built-in `node:sqlite`, shipped with Electron — no native module to rebuild).
 *
 * Guides are stored as small JSON documents: heavy binaries (screenshots, video) live as files
 * in userData/media and userData/videos and are referenced by URL. A full guide save is therefore
 * a few KB instead of hundreds of MB.
 */
silenceSqliteExperimentalWarning();
const { DatabaseSync } = require('node:sqlite');

const SCHEMA_VERSION = 1;

class Database {
    /** @param {string} file absolute path, or ':memory:' */
    constructor(file) {
        this.db = new DatabaseSync(file);
        this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
        this._migrate();
        this._stmts = new Map();
    }

    _migrate() {
        const current = this.db.prepare('PRAGMA user_version').get().user_version;
        if (current < 1) {
            this.db.exec(`
                CREATE TABLE IF NOT EXISTS guides (
                    id          TEXT PRIMARY KEY,
                    name        TEXT NOT NULL DEFAULT '',
                    language    TEXT NOT NULL DEFAULT '',
                    created_at  TEXT NOT NULL,
                    updated_at  TEXT NOT NULL,
                    step_count  INTEGER NOT NULL DEFAULT 0,
                    cover       TEXT NOT NULL DEFAULT '',
                    has_video   INTEGER NOT NULL DEFAULT 0,
                    data        TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_guides_updated ON guides(updated_at DESC);
                CREATE TABLE IF NOT EXISTS settings (
                    key   TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS designer (
                    guide_id TEXT PRIMARY KEY,
                    data     TEXT NOT NULL
                );
            `);
        }
        if (current !== SCHEMA_VERSION) this.db.exec('PRAGMA user_version = ' + SCHEMA_VERSION);
    }

    /** Cached prepared statement. */
    stmt(sql) {
        let s = this._stmts.get(sql);
        if (!s) { s = this.db.prepare(sql); this._stmts.set(sql, s); }
        return s;
    }

    /** Run `fn` inside a transaction. */
    tx(fn) {
        this.db.exec('BEGIN');
        try {
            const r = fn();
            this.db.exec('COMMIT');
            return r;
        } catch (e) {
            try { this.db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
            throw e;
        }
    }

    close() {
        try { this.db.close(); } catch (e) { /* ignore */ }
    }
}

function silenceSqliteExperimentalWarning() {
    const orig = process.emitWarning;
    if (orig.__steptutPatched) return;
    const patched = function (warning, ...rest) {
        const text = typeof warning === 'string' ? warning : (warning && warning.message) || '';
        const type = typeof rest[0] === 'string' ? rest[0] : (rest[0] && rest[0].type) || (warning && warning.name);
        if (type === 'ExperimentalWarning' && /SQLite/i.test(text)) return;
        return orig.call(process, warning, ...rest);
    };
    patched.__steptutPatched = true;
    process.emitWarning = patched;
}

module.exports = { Database, SCHEMA_VERSION };
