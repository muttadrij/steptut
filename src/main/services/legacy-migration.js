'use strict';
/**
 * One-time import of the v1 store (userData/steptut-data.json — a single JSON blob holding every
 * guide with base64 screenshots) into SQLite + the media store.
 * The original file is kept as steptut-data.v1-backup.json; nothing is deleted.
 */
const fs = require('fs');
const fsp = fs.promises;

/** Session/transient keys of v1 that must not become settings. */
const SKIP_KEYS = new Set(['guides', 'currentRecording', 'loadGuideId', 'continueGuideId', 'designerBlocks', 'designerPages', 'steptut_export_data']);

/**
 * @param {{ paths: ReturnType<import('../paths').createPaths>, library: import('./library').Library,
 *           settings: import('./settings').Settings, designer: import('./settings').DesignerStore, logger: any }} deps
 * @returns {Promise<{ migrated: boolean, guides?: number, error?: string }>}
 */
async function migrateLegacyStore({ paths, library, settings, designer, logger }) {
    if (settings.getOne('__legacyMigrated', false)) return { migrated: false };
    if (!fs.existsSync(paths.legacyData)) {
        settings.set({ __legacyMigrated: true });
        return { migrated: false };
    }

    const t0 = Date.now();
    let data;
    try {
        data = JSON.parse(await fsp.readFile(paths.legacyData, 'utf8'));
    } catch (e) {
        logger.error('[Migration] cannot read v1 store:', e.message);
        return { migrated: false, error: e.message };
    }
    if (!data || typeof data !== 'object') data = {};

    const guides = Array.isArray(data.guides) ? data.guides.slice() : [];
    const known = new Set(guides.map((g) => g && g.id).filter(Boolean));

    // An unsaved recording from v1 becomes a regular guide so nothing is lost.
    const rec = data.currentRecording;
    if (rec && Array.isArray(rec.steps) && rec.steps.length && !known.has(rec.id)) guides.push(rec);

    let count = 0;
    for (const g of guides) {
        if (!g || typeof g !== 'object') continue;
        try {
            if (!g.id) g.id = String(Date.now()) + '-' + count;
            if (!Array.isArray(g.steps)) g.steps = [];
            // v1 kept some recordings in a separate key as a data URL.
            const vKey = 'steptut_video_' + g.id;
            if (g.video && g.video.hasVideo && !g.video.filePath && !g.video.dataUrl && typeof data[vKey] === 'string') {
                g.video.dataUrl = data[vKey];
            }
            await library.save(g);
            count++;
        } catch (e) {
            logger.error('[Migration] guide', g && g.id, 'failed:', e.message);
        }
    }

    // Designer documents: v1 keyed blocks as "<guideId>_<page>" in one global map.
    const blocksAll = data.designerBlocks && typeof data.designerBlocks === 'object' ? data.designerBlocks : {};
    const pagesAll = data.designerPages && typeof data.designerPages === 'object' ? data.designerPages : {};
    const ids = [...new Set([...guides.map((g) => g && String(g.id)), ...Object.keys(pagesAll)])].filter(Boolean).sort((a, b) => b.length - a.length);
    const docs = {};
    for (const key of Object.keys(blocksAll)) {
        const gid = ids.find((id) => key.startsWith(id + '_'));
        if (!gid) continue;
        const page = key.slice(gid.length + 1);
        (docs[gid] = docs[gid] || { pages: [], blocks: {} }).blocks[page] = blocksAll[key];
    }
    for (const gid of Object.keys(pagesAll)) {
        (docs[gid] = docs[gid] || { pages: [], blocks: {} }).pages = Array.isArray(pagesAll[gid]) ? pagesAll[gid] : [];
    }
    for (const gid of Object.keys(docs)) designer.save(gid, docs[gid]);

    // Plain settings (ai_config, vo_ai_config, steptut_logo, …).
    const toCopy = {};
    for (const k of Object.keys(data)) {
        if (SKIP_KEYS.has(k) || k.startsWith('steptut_video_')) continue;
        toCopy[k] = data[k];
    }
    settings.set(toCopy);

    try {
        await fsp.rename(paths.legacyData, paths.legacyBackup);
    } catch (e) {
        logger.warn('[Migration] could not rename v1 store:', e.message);
    }
    settings.set({ __legacyMigrated: true });
    logger.info('[Migration] imported', count, 'guides from v1 in', Date.now() - t0, 'ms');
    return { migrated: true, guides: count };
}

module.exports = { migrateLegacyStore };
