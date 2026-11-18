'use strict';
/**
 * Regenerates build/icon.png, build/icon.ico, build/icon.icns from ./steptut.png
 * (square 1024 canvas, black padding) for electron-builder + window icons.
 * Requires: ImageMagick (`convert`), optional for local runs.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const png2icons = require('png2icons');

const root = path.join(__dirname, '..');
const src = path.join(root, 'steptut.png');
const outDir = path.join(root, 'build');

if (!fs.existsSync(src)) {
    console.error('generate-app-icons: missing steptut.png at project root');
    process.exit(1);
}
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

const iconPng = path.join(outDir, 'icon.png');
const iconIco = path.join(outDir, 'icon.ico');
const iconIcns = path.join(outDir, 'icon.icns');

execSync(
    `convert "${src}" -resize 900x900 -background '#000000' -gravity center -extent 1024x1024 "${iconPng}"`,
    { stdio: 'inherit' }
);
execSync(
    `convert "${iconPng}" -define icon:auto-resize=256,128,64,48,32,16 "${iconIco}"`,
    { stdio: 'inherit' }
);
const icns = png2icons.createICNS(fs.readFileSync(iconPng), png2icons.BILINEAR, 0);
if (!icns) {
    console.error('generate-app-icons: png2icons.createICNS failed');
    process.exit(1);
}
fs.writeFileSync(iconIcns, icns);
console.log('generate-app-icons: wrote', path.relative(root, iconPng), path.relative(root, iconIco), path.relative(root, iconIcns));
