/**
 * Central app metadata & URLs (override via env for CI/builds).
 * Do not put secrets here — only public strings.
 *
 * Keep in sync with package.json:
 *   build.productName  → PRODUCT_NAME
 *   author.url         → APP_PUBLIC_URL / AUTHOR_SITE (brand site)
 *   homepage           → GUMROAD_PRODUCT_URL (product / checkout page)
 */
const DEFAULT_BRAND_SITE = 'https://steptut.pages.dev/';
const DEFAULT_GUMROAD_PRODUCT = 'https://muttadrij.gumroad.com/l/steptut';

module.exports = {
    PRODUCT_NAME: 'Steptut',

    /**
     * “الموقع العام” للتطبيق — يُستخدم داخلياً كـ HTTP Referer (وما شابه) عند فتح نوافذ
     * التصدير مثل Medium/Notion، وليس كزر شراء ظاهر للمستخدم.
     * رابط الشراء الظاهر في شاشة الترخيص هو GUMROAD_PRODUCT_URL.
     */
    APP_PUBLIC_URL: process.env.STEPTUT_PUBLIC_URL || DEFAULT_BRAND_SITE,

    SUPPORT_EMAIL: process.env.STEPTUT_SUPPORT_EMAIL || 'muttadrij@gmail.com',
    AUTHOR_NAME: 'Muttadrij',
    AUTHOR_SITE: process.env.STEPTUT_AUTHOR_SITE || DEFAULT_BRAND_SITE,

    /** صفحة المنتج على Gumroad — رابط «اشترِ ترخيصاً» في التطبيق. */
    GUMROAD_PRODUCT_URL: process.env.STEPTUT_GUMROAD_URL || DEFAULT_GUMROAD_PRODUCT,

    /**
     * Generic update feed (hosted directory with latest.yml + artifacts).
     * Leave empty to disable auto-update until you host releases.
     */
    UPDATE_FEED_URL: process.env.STEPTUT_UPDATE_URL || '',
};
