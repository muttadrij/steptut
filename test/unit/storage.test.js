'use strict';
/* Storage layer tests: run with `npm test` (plain Node ≥ 22.5, no Electron needed). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createPaths } = require('../../src/main/paths');
const { Database } = require('../../src/main/services/db');
const { MediaStore } = require('../../src/main/services/media-store');
const { Library } = require('../../src/main/services/library');
const { Settings, DesignerStore } = require('../../src/main/services/settings');
const { migrateLegacyStore } = require('../../src/main/services/legacy-migration');
const { pngSize } = require('../../src/main/services/recorder');

const quiet = { info() { }, warn() { }, error() { } };
// 1×1 PNG, padded so it is above the inline threshold.
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const bigPng = () => 'data:image/png;base64,' + PNG_1PX + 'A'.repeat(4000);

function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steptut-test-'));
    const paths = createPaths(dir);
    const db = new Database(paths.db);
    const media = new MediaStore({ dir: paths.media, thumbsDir: paths.thumbs });
    const library = new Library({ db, media, videosDir: paths.videos, logger: quiet });
    const settings = new Settings(db);
    const designer = new DesignerStore(db);
    return { dir, paths, db, media, library, settings, designer };
}

test('save externalises screenshots to media files and returns URLs', async () => {
    const { library, paths } = setup();
    const saved = await library.save({ id: 'g1', name: 'Guide', steps: [{ id: 's1', number: 1, screenshot: bigPng(), annotatedScreenshot: '' }] });
    assert.match(saved.steps[0].screenshot, /^steptut:\/\/app\/media\/[a-f0-9-]{36}\.png$/);
    const name = MediaStore.nameFromUrl(saved.steps[0].screenshot);
    assert.ok(fs.existsSync(path.join(paths.media, name)));
    const loaded = library.get('g1');
    assert.strictEqual(loaded.steps[0].screenshot, saved.steps[0].screenshot);
    assert.ok(JSON.stringify(loaded).length < 1000, 'guide document stays small');
});

test('list returns summaries with thumbnail cover, newest first', async () => {
    const { library } = setup();
    await library.save({ id: 'a', name: 'A', steps: [{ id: 's', screenshot: bigPng() }] });
    await new Promise((r) => setTimeout(r, 5));
    await library.save({ id: 'b', name: 'B', steps: [] });
    const list = library.list();
    assert.deepStrictEqual(list.map((g) => g.id), ['b', 'a']);
    assert.match(list[1].cover, /^steptut:\/\/app\/media\/thumbs\/[a-f0-9-]{36}\.jpg$/);
    assert.strictEqual(list[1].stepCount, 1);
});

test('re-saving a guide with URLs does not duplicate media', async () => {
    const { library, paths } = setup();
    const first = await library.save({ id: 'g', steps: [{ id: 's', screenshot: bigPng() }] });
    await library.save(first);
    await library.save(first);
    assert.strictEqual(fs.readdirSync(paths.media).filter((f) => f.endsWith('.png')).length, 1);
});

test('transient fields are not persisted', async () => {
    const { library } = setup();
    const saved = await library.save({ id: 'g', _composerUi: { x: 1 }, steps: [{ id: 's', _bakedImg: bigPng(), title: 't' }] });
    assert.strictEqual(saved._composerUi, undefined);
    assert.strictEqual(saved.steps[0]._bakedImg, undefined);
});

test('delete removes only media not shared with other guides', async () => {
    const { library, paths } = setup();
    const a = await library.save({ id: 'a', steps: [{ id: 's1', screenshot: bigPng() }, { id: 's2', screenshot: bigPng() }] });
    // b shares s1's image (e.g. a translated copy)
    await library.save({ id: 'b', steps: [{ id: 'x', screenshot: a.steps[0].screenshot }] });
    await library.delete('a');
    const left = fs.readdirSync(paths.media).filter((f) => f.endsWith('.png'));
    assert.deepStrictEqual(left, [MediaStore.nameFromUrl(a.steps[0].screenshot)]);
    assert.strictEqual(library.get('a'), null);
});

test('synchronous save (window unload path) works', () => {
    const { library } = setup();
    const doc = library.save({ id: 'g', steps: [{ id: 's', screenshot: bigPng() }] }, { sync: true });
    assert.ok(MediaStore.isMediaUrl(doc.steps[0].screenshot));
    assert.ok(library.get('g'));
});

test('appendSteps renumbers and replaces video', async () => {
    const { library } = setup();
    await library.save({ id: 'g', steps: [{ id: 'a', number: 1 }] });
    const doc = await library.appendSteps('g', [{ id: 'b', number: 7 }], { filePath: '/x.mkv', hasVideo: true });
    assert.deepStrictEqual(doc.steps.map((s) => s.number), [1, 2]);
    assert.strictEqual(doc.video.filePath, '/x.mkv');
});

test('settings only return requested keys', () => {
    const { settings } = setup();
    settings.set({ ai_config: { provider: 'gemini' }, steptut_logo: 'data:image/png;base64,xx' });
    assert.deepStrictEqual(settings.get(['ai_config']), { ai_config: { provider: 'gemini' } });
    settings.remove('ai_config');
    assert.deepStrictEqual(settings.get(['ai_config']), {});
});

test('inlineUrls makes exported HTML self-contained', async () => {
    const { media } = setup();
    const url = await media.putDataUrl(bigPng());
    const html = await media.inlineUrls('<img src="' + url + '"><img src="' + url + '">');
    assert.ok(!html.includes('steptut://'));
    assert.strictEqual((html.match(/data:image\/png;base64,/g) || []).length, 2);
});

test('v1 store migration imports guides, designer docs and settings', async () => {
    const env = setup();
    const legacy = {
        guides: [{ id: '1700000000000', name: 'Old', steps: [{ id: 's', number: 1, screenshot: bigPng(), annotatedScreenshot: bigPng() }] }],
        currentRecording: { id: 'rec1', name: 'Unsaved', steps: [{ id: 'r', screenshot: bigPng() }] },
        designerBlocks: { '1700000000000_cover': [{ type: 'hero' }], '1700000000000_page1': [{ type: 'text' }] },
        designerPages: { '1700000000000': [{ id: 'page1', name: 'Extra' }] },
        ai_config: { provider: 'openrouter', model: 'x' },
        steptut_logo: 'data:image/png;base64,abc',
        loadGuideId: 'ignored',
    };
    fs.writeFileSync(env.paths.legacyData, JSON.stringify(legacy));
    const r = await migrateLegacyStore({ paths: env.paths, library: env.library, settings: env.settings, designer: env.designer, logger: quiet });
    assert.strictEqual(r.migrated, true);
    assert.strictEqual(r.guides, 2);
    const g = env.library.get('1700000000000');
    assert.ok(MediaStore.isMediaUrl(g.steps[0].screenshot));
    assert.ok(MediaStore.isMediaUrl(g.steps[0].annotatedScreenshot));
    assert.ok(env.library.get('rec1'), 'unsaved recording preserved');
    const d = env.designer.get('1700000000000');
    assert.strictEqual(d.blocks.cover[0].type, 'hero');
    assert.strictEqual(d.blocks.page1[0].type, 'text');
    assert.strictEqual(d.pages[0].name, 'Extra');
    assert.deepStrictEqual(env.settings.get(['ai_config']).ai_config, legacy.ai_config);
    assert.deepStrictEqual(env.settings.get(['loadGuideId']), {});
    assert.ok(!fs.existsSync(env.paths.legacyData) && fs.existsSync(env.paths.legacyBackup), 'original kept as backup');
    // idempotent
    const again = await migrateLegacyStore({ paths: env.paths, library: env.library, settings: env.settings, designer: env.designer, logger: quiet });
    assert.strictEqual(again.migrated, false);
});

test('garbage collection keeps referenced and recent files', async () => {
    const { media, library, paths } = setup();
    const doc = await library.save({ id: 'g', steps: [{ id: 's', screenshot: bigPng() }] });
    const orphan = await media.putDataUrl(bigPng());
    const orphanPath = path.join(paths.media, MediaStore.nameFromUrl(orphan));
    assert.strictEqual(await media.collectGarbage(library.referencedMedia()), 0, 'recent orphan kept');
    const old = new Date(Date.now() - 3 * 24 * 3600 * 1000);
    fs.utimesSync(orphanPath, old, old);
    assert.strictEqual(await media.collectGarbage(library.referencedMedia()), 1);
    assert.ok(fs.existsSync(path.join(paths.media, MediaStore.nameFromUrl(doc.steps[0].screenshot))));
});

test('pngSize reads dimensions from the header', () => {
    const buf = Buffer.from(PNG_1PX, 'base64');
    assert.deepStrictEqual(pngSize(buf), { width: 1, height: 1 });
});
