#!/usr/bin/env node
/**
 * Minimal sanity checks before release (no Electron runtime required).
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const required = ['name', 'version', 'description', 'author', 'main'];
for (const k of required) {
  if (!pkg[k]) {
    console.error('smoke-test: missing package.json field:', k);
    process.exit(1);
  }
}

const appCfg = require(path.join(root, 'app.config.js'));
if (!appCfg.SUPPORT_EMAIL || !appCfg.APP_PUBLIC_URL || !appCfg.GUMROAD_PRODUCT_URL) {
  console.error('smoke-test: app.config.js incomplete');
  process.exit(1);
}

console.log('smoke-test: OK', pkg.name, pkg.version);
process.exit(0);
