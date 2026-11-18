#!/usr/bin/env node
'use strict';
/** Parse every first-party JS file (main, preload, renderer, tests) and report syntax errors. */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIRS = ['src/main', 'src/preload', 'src/renderer', 'test', 'scripts'];
const SKIP = /[\\/](lib|node_modules)[\\/]/;

function walk(dir, out) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (SKIP.test(p + path.sep)) continue;
        if (e.isDirectory()) walk(p, out);
        else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
}

const files = DIRS.flatMap((d) => (fs.existsSync(path.join(ROOT, d)) ? walk(path.join(ROOT, d), []) : []));
let failed = 0;
for (const f of files) {
    try {
        execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    } catch (e) {
        failed++;
        console.error('✗', path.relative(ROOT, f) + '\n' + String(e.stderr || e.message));
    }
}
console.log(failed ? `${failed} file(s) with syntax errors` : `✓ ${files.length} files parsed`);
process.exit(failed ? 1 : 0);
