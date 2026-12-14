/**
 * Central app metadata & URLs (override via env for CI/builds).
 * Do not put secrets here — only public strings.
 *
 * Keep in sync with package.json:
 *   build.productName  → PRODUCT_NAME
 *   author.url         → APP_PUBLIC_URL / AUTHOR_SITE (brand site)
 */
const DEFAULT_BRAND_SITE = 'https://steptut.pages.dev/';

module.exports = {
    PRODUCT_NAME: 'Steptut',

    /** Public site — used internally as an HTTP Referer when opening the Medium/Notion export windows. */
    APP_PUBLIC_URL: process.env.STEPTUT_PUBLIC_URL || DEFAULT_BRAND_SITE,

    SUPPORT_EMAIL: process.env.STEPTUT_SUPPORT_EMAIL || 'muttadrij@gmail.com',
    AUTHOR_NAME: 'Muttadrij',
    AUTHOR_SITE: process.env.STEPTUT_AUTHOR_SITE || DEFAULT_BRAND_SITE,

    /**
     * Generic update feed (hosted directory with latest.yml + artifacts).
     * Leave empty to disable auto-update until you host releases.
     */
    UPDATE_FEED_URL: process.env.STEPTUT_UPDATE_URL || '',
};
