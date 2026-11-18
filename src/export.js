function steptutDocFmt(lang, key, vars) {
    var d = window.__STEPTUT_I18N__ && window.__STEPTUT_I18N__[lang];
    if (!d) return key;
    var s = d[key] || key;
    if (vars && typeof vars === 'object') {
        Object.keys(vars).forEach(function (k) {
            s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
        });
    }
    return s;
}

function steptutUi(key, vars) {
    if (!window.AppI18n) return key;
    return vars ? AppI18n.format(key, vars) : AppI18n.get(key);
}

function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escAttr(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** Print/export preview labels follow editor UI language, not guide.language. */
function steptutExportDocLang() {
    return (window.AppI18n && window.AppI18n.currentLang === 'en') ? 'en' : 'ar';
}

document.addEventListener('DOMContentLoaded', async function () {
    if (window.AppI18n) AppI18n.applyLanguage(AppI18n.currentLang);

    var renderTarget = document.getElementById('renderTarget');
    var printBody = document.getElementById('printBody');

    try {
        // 1. Retrieve data from chrome storage
        var data = await new Promise(function (resolve, reject) {
            chrome.storage.local.get('steptut_export_data', function (result) {
                if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
                else resolve(result.steptut_export_data);
            });
        });

        if (!data || !data.guide) {
            renderTarget.innerHTML = '<div style="padding:6rem; color:#ef4444; text-align:center; font-size:1.1rem;">' + esc(steptutUi('export_err_load')) + '</div>';
            return;
        }

        var guide = data.guide;
        var docLang = steptutExportDocLang();
        var theme = data.theme || {};

        // Bake click dots into images
        for (var si = 0; si < guide.steps.length; si++) {
            var st = guide.steps[si];
            var ci = st.clickInfo;
            if (ci && ci.x && ci.viewportWidth && (st.annotatedScreenshot || st.screenshot)) {
                try {
                    st._bakedImg = await bakeClickDotExport(st.annotatedScreenshot || st.screenshot, ci);
                } catch (e) { /* ignore */ }
            }
        }

        // 2. Apply Theme Class
        var themeClass = 'theme-' + (theme.themeType || 'modern');
        if (theme.pageFormat === 'square') themeClass += ' theme-square';
        printBody.className = themeClass;

        // 3. Page Format → CSS custom properties + @page
        var pageFormat = theme.pageFormat || 'portrait';
        var pageSizeCSS = 'A4 portrait';
        if (pageFormat === 'portrait') {
            setCSS('--page-width', '21cm');
            setCSS('--page-height', '29.7cm');
            pageSizeCSS = 'A4 portrait';
        } else if (pageFormat === 'landscape') {
            setCSS('--page-width', '29.7cm');
            setCSS('--page-height', '21cm');
            pageSizeCSS = 'A4 landscape';
        } else if (pageFormat === 'square') {
            setCSS('--page-width', '27cm');
            setCSS('--page-height', '27cm');
            pageSizeCSS = '27cm 27cm';
        }

        // Inject dynamic @page (CSS vars don't work in @page in Chrome)
        var dynStyle = document.createElement('style');
        dynStyle.textContent = '@page { size: ' + pageSizeCSS + '; margin: 0; }';
        document.head.appendChild(dynStyle);

        // 4. Font
        var fontStr = "'Cairo', system-ui, sans-serif";
        if (theme.fontFamily === 'custom' && theme.customFont) {
            fontStr = "'" + theme.customFont + "', system-ui, sans-serif";
        } else if (theme.fontFamily === 'Tajawal') {
            fontStr = "'Tajawal', system-ui, sans-serif";
        } else if (theme.fontFamily === 'Noto Sans Arabic') {
            fontStr = "'Noto Sans Arabic', system-ui, sans-serif";
        } else if (theme.fontFamily === 'Almarai') {
            fontStr = "'Almarai', system-ui, sans-serif";
        } else if (theme.fontFamily === 'system-ui') {
            fontStr = "system-ui, sans-serif";
        }
        setCSS('--font-family', fontStr);

        // 5. Colors & Layout Parameters
        var brandHex = theme.brandColor || '#6366f1';
        setCSS('--brand', brandHex);
        setCSS('--brand-light', brandHex + '14');
        setCSS('--brand-dark', adjustColor(brandHex, -25));
        setCSS('--brand-glow', brandHex + '40');

        // General Page
        setCSS('--bg-color', theme.bgColor || '#ffffff');
        setCSS('--text-color', theme.textColor || '#0f172a');

        // Cover Customization
        setCSS('--cover-bg', theme.coverBg || '#0f172a');
        setCSS('--cover-bg2', theme.coverBg2 || '#334155');
        setCSS('--cover-title-color', theme.coverTitleColor || '#ffffff');
        setCSS('--cover-sub-color', theme.coverSubColor || '#94a3b8');

        // Step Customization
        setCSS('--step-card-bg', theme.stepCardBg || '#ffffff');
        setCSS('--step-border', theme.stepBorderColor || '#e2e8f0');
        setCSS('--step-title-color', theme.stepTitleColor || '#1e293b');
        setCSS('--step-desc-color', theme.stepDescColor || '#475569');
        setCSS('--step-img-bg', theme.stepImgBg || '#f8fafc');
        setCSS('--step-num-bg', theme.stepNumBg || brandHex);
        setCSS('--step-radius', theme.stepRadius || '12px');

        // Conclusion Customization
        setCSS('--concl-bg', theme.conclusionBg || '#ffffff');
        setCSS('--concl-text', theme.conclusionTextColor || '#1e293b');

        // 6. Toggles
        var showNumbers = theme.includeStepNumbers !== false;
        var showFooter = theme.includeFooter !== false;
        var showCover = theme.includeCover !== false;
        var showConclusion = theme.includeConclusion !== false;
        var showStepUrl = theme.includeStepUrl !== false;
        var showSummary = theme.includeSummary !== false && theme.conclusionShowSummary !== false;

        // Number Shape Logic
        var numShape = theme.stepNumShape || 'rounded'; // rounded, circle, pill, none
        var numClass = 'step-num shape-' + numShape;

        // ═══════════════════════════════════════
        // BUILD THE HTML
        // ═══════════════════════════════════════
        var html = '';

        var designerCoverBlocks = data.designerCoverBlocks || [];
        var designerConclusionBlocks = data.designerConclusionBlocks || [];
        var designerCustomPages = data.designerCustomPages || [];

        // ── COVER PAGE ──
        if (showCover) {
            if (designerCoverBlocks.length > 0) {
                html += '<div class="gf-page cover ts-cover-page">' + renderDesignerBlocks(designerCoverBlocks, guide) + '</div>';
            } else {
                var dateStr = '';
                try {
                    var loc = docLang === 'en' ? 'en-US' : 'ar-EG';
                    dateStr = new Date(guide.createdAt).toLocaleDateString(loc, { year: 'numeric', month: 'long', day: 'numeric' });
                } catch (e) { }
                var coverTitle = esc(theme.coverTitle || guide.name || steptutDocFmt(docLang, 'export_cover_fallback'));
                var coverSubtitle = esc(theme.coverSubtitle || '');
                var coverBadge = esc(theme.coverBadge || steptutDocFmt(docLang, 'export_badge_fallback'));

                html += '<div class="gf-page cover ts-cover-page">';
                if (theme.coverShowBadge !== false) {
                    html += '  <div class="cover-badge"><div class="cover-badge-dot"></div> ' + coverBadge + '</div>';
                }
                html += '  <h1 class="cover-title ts-cover-title">' + coverTitle + '</h1>';
                if (coverSubtitle) {
                    html += '  <p class="cover-subtitle ts-cover-sub">' + coverSubtitle + '</p>';
                }
                if (theme.coverShowDivider !== false) {
                    html += '  <div class="cover-divider"></div>';
                }
                if (theme.coverShowStats !== false) {
                    html += '  <div class="cover-stats">';
                    html += '    <div class="cover-stat"><span class="cover-stat-val">' + guide.steps.length + '</span><span class="cover-stat-label">' + steptutDocFmt(docLang, 'export_steps_uc') + '</span></div>';
                    if (dateStr) {
                        html += '    <div class="cover-stat"><span class="cover-stat-val ts-stat-date">' + dateStr + '</span><span class="cover-stat-label">' + steptutDocFmt(docLang, 'export_created_at') + '</span></div>';
                    }
                    html += '  </div>';
                }
                if (theme.coverShowBrand !== false) {
                    
                }
                html += '</div>';
            }
        }

        // ── Logo HTML for PDF ──
        var pdfLogoHtml = '';
        if (theme.logoDataUrl) {
            var lPos = theme.logoPosition || 'top-right';
            var lStyle = theme.logoStyle || 'glass';
            var lSize = theme.logoSize || 60;
            pdfLogoHtml = '<div class="gf-logo-wrap pos-' + lPos + ' style-' + lStyle + '">' +
                '<img src="' + theme.logoDataUrl + '" style="width:' + lSize + 'px;height:' + lSize + 'px;" alt="Logo">' +
                '</div>';
        }

        // ── CUSTOM PAGES (before steps) ──
        designerCustomPages.forEach(function (page) {
            if (page.blocks && page.blocks.length > 0) {
                html += '<div class="gf-page cover">' + renderDesignerBlocks(page.blocks, guide) + '</div>';
            }
        });

        // ── TABLE OF CONTENTS (Automatic) ──
        if (theme.includeToc !== false && guide.steps.length > 3) {
            html += '<div class="gf-page ts-page-toc">';
            html += '  <div class="ts-toc-header">';
            html += '    <div class="ts-toc-sub">' + steptutDocFmt(docLang, 'export_toc_sub') + '</div>';
            html += '    <h1 class="ts-toc-title">' + steptutDocFmt(docLang, 'export_toc_title') + '</h1>';
            html += '    <div class="ts-toc-divider"></div>';
            html += '  </div>';

            html += '  <div class="ts-toc-list">';
            guide.steps.forEach(function (step) {
                var sTitle = esc(step.title || steptutDocFmt(docLang, 'export_step_fallback', { n: step.number }));
                html += '    <div class="ts-toc-item">';
                html += '      <div class="' + numClass + ' ts-toc-num">' + step.number + '</div>';
                html += '      <div class="ts-toc-item-title">' + sTitle + '</div>';
                html += '      <div class="ts-toc-item-spacer"></div>';
                html += '      <div class="ts-toc-item-page">' + steptutDocFmt(docLang, 'export_page_label', { n: guide.steps.indexOf(step) + 1 }) + '</div>';
                html += '    </div>';
            });
            html += '  </div>';
            html += '</div>';
        }

        // ── STEP PAGES ──
        guide.steps.forEach(function (step, index) {
            var stepTitle = esc(step.title || steptutDocFmt(docLang, 'export_step_fallback', { n: step.number }));
            var imgSrc = step._bakedImg || step.annotatedScreenshot || step.screenshot;

            html += '<div class="gf-page step ts-step-page">';
            html += '  <div class="ts-step-card">';

            // Step header
            html += '    <div class="ts-step-top">';
            if (showNumbers) {
                html += '      <div class="' + numClass + '">' + step.number + '</div>';
            }
            html += '      <div class="ts-step-title">' + stepTitle + '</div>';
            html += '    </div>';

            // Screenshot
            if (imgSrc) {
                html += '    <div class="ts-step-img-wrap">';
                html += pdfLogoHtml;
                html += '      <img src="' + imgSrc + '" class="gf-track-img">';
                html += '    </div>';
            }

            // Footer
            if (showFooter) {
                html += '    <div class="ts-step-footer">';
                html += '      <span>' + (showStepUrl ? esc(step.pageUrl || '') : '') + '</span>';
                html += '      <span class="ts-step-footer-page"><span class="ts-page-dot"></span> ' + (index + 1) + ' / ' + guide.steps.length + '</span>';
                html += '    </div>';
            }

            html += '  </div>';
            html += '</div>';
        });

        // ── CONCLUSION PAGE ──
        if (showConclusion) {
            if (designerConclusionBlocks.length > 0) {
                html += '<div class="gf-page cover ts-concl-page">' + renderDesignerBlocks(designerConclusionBlocks, guide) + '</div>';
            } else {
                var conclIcon = esc(theme.conclusionIcon || '✅');
                var conclTitle = esc(theme.conclusionTitle || steptutDocFmt(docLang, 'export_concl_default'));
                var conclMsg = esc(theme.conclusionMessage || '');

                html += '<div class="gf-page cover ts-concl-page">';
                html += '  <div class="ts-concl-card">';
                html += '    <div class="ts-concl-icon">' + conclIcon + '</div>';
                html += '    <h2 class="ts-concl-title">' + conclTitle + '</h2>';
                if (showSummary) {
                    var summaryText = esc(theme.summaryText || '');
                    if (summaryText) {
                        summaryText = summaryText.replace(/\{count\}/g, String(guide.steps.length));
                        html += '    <p class="ts-concl-msg">' + summaryText + '</p>';
                    } else {
                        html += '    <p class="ts-concl-msg">' + steptutDocFmt(docLang, 'export_concl_summary', { n: guide.steps.length }) + '</p>';
                    }
                }
                if (conclMsg) {
                    html += '    <p class="ts-concl-msg" style="margin-top:8px;">' + conclMsg + '</p>';
                }
                if (theme.conclusionShowBrand !== false) {
                    
                }
                html += '  </div>';
                html += '</div>';
            }
        }

        renderTarget.innerHTML = html;
        document.title = theme.coverTitle || guide.name || 'Steptut PDF';

        // ═══════════════════════════════════════
        // PRINT ENGINE: Wait for all images (CSP-safe)
        // ═══════════════════════════════════════
        var loaded = 0;
        var imgs = renderTarget.querySelectorAll('img');
        var total = imgs.length;

        function doPrint() {
            setTimeout(function () { window.print(); }, 700);
        }

        function imgDone() {
            loaded++;
            if (loaded >= total) doPrint();
        }

        if (total === 0) {
            doPrint();
        } else {
            imgs.forEach(function (img) {
                if (img.complete) {
                    imgDone();
                } else {
                    img.addEventListener('load', imgDone);
                    img.addEventListener('error', imgDone);
                }
            });
            setTimeout(function () {
                if (loaded < total) doPrint();
            }, 7000);
        }

    } catch (err) {
        console.error(err);
        renderTarget.innerHTML = '<div style="padding:6rem; color:#ef4444; text-align:center;">' + esc(steptutUi('export_render_err', { error: err.message })) + '</div>';
    }
});

// Manual print
document.getElementById('printBtn').addEventListener('click', function () {
    window.print();
});

// Bake click dot onto image
function bakeClickDotExport(src, ci) {
    return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () {
            var c = document.createElement('canvas');
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            var ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);

            var cx = (ci.x / ci.viewportWidth) * c.width;
            var cy = (ci.y / ci.viewportHeight) * c.height;
            var dotR = Math.max(8, c.width * 0.012);

            ctx.beginPath();
            ctx.arc(cx, cy, dotR * 2.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(231,76,60,0.12)';
            ctx.fill();

            ctx.beginPath();
            ctx.arc(cx, cy, dotR * 1.8, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(231,76,60,0.6)';
            ctx.lineWidth = 3;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(cx, cy, dotR, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(231,76,60,0.85)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.lineWidth = 2;
            ctx.stroke();

            resolve(c.toDataURL('image/png'));
        };
        img.onerror = function () { reject(new Error('load fail')); };
        img.src = src;
    });
}

// ── Helpers ──
function esc(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderDesignerBlocks(blocks, guideRef) {
    var html = '';
    blocks.forEach(function (block) {
        var s = block.style, c = block.content;
        switch (block.type) {
            case 'hero':
                html += '<div style="background:' + s.bg + ';color:' + s.color + ';padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">';
                html += '<div style="font-size:' + s.fontSize + 'px;font-weight:800;line-height:1.3;margin-bottom:8px;">' + esc(c.title) + '</div>';
                html += '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';opacity:0.85;">' + esc(c.subtitle) + '</div></div>';
                break;
            case 'badge':
                html += '<div style="text-align:center;padding:' + s.padding + 'px;"><span style="display:inline-block;padding:5px 18px;border-radius:' + s.borderRadius + 'px;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;font-weight:700;">' + esc(c.text) + '</span></div>';
                break;
            case 'stats':
                html += '<div style="text-align:center;padding:' + s.padding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(c.items) + '</div>';
                break;
            case 'divider':
                html += '<div style="padding:' + s.padding + 'px ' + ((100 - parseInt(s.width)) / 2) + '%;"><hr style="border:none;border-top:' + s.thickness + 'px solid ' + s.color + ';"></div>';
                break;
            case 'text':
                html += '<div style="padding:' + s.padding + 'px 24px;color:' + s.color + ';font-size:' + s.fontSize + 'px;text-align:' + s.align + ';line-height:' + s.lineHeight + ';font-weight:' + s.fontWeight + ';">' + esc(c.text) + '</div>';
                break;
            case 'image':
                if (c.src) html += '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;"><img src="' + esc(c.src) + '" style="width:' + s.width + '%;border-radius:' + s.borderRadius + 'px;max-width:100%;"></div>';
                break;
            case 'brand':
                html += '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;opacity:0.6;">' + esc(c.text) + '</div>';
                break;
            case 'spacer':
                html += '<div style="height:' + s.height + 'px;"></div>';
                break;
            case 'icontext':
                html += '<div style="display:flex;align-items:center;justify-content:center;gap:' + s.gap + 'px;padding:' + s.padding + 'px 24px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">';
                html += '<span style="font-size:' + s.iconSize + 'px;">' + c.icon + '</span><span>' + esc(c.text) + '</span></div>';
                break;
            case 'cta':
                html += '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;"><a href="' + esc(c.url) + '" style="display:inline-block;padding:12px 24px;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;border-radius:' + s.borderRadius + 'px;text-decoration:none;font-weight:700;">' + esc(c.text) + '</a></div>';
                break;
            case 'customhtml':
                // Allow safe HTML via DOMPurify or manual sanitization
                // For now, escape to prevent XSS
                html += '<div style="padding:' + s.padding + 'px;">' + esc(c.html || '') + '</div>';
                break;
            case 'gradienthero':
                html += '<div style="background:linear-gradient(135deg,' + s.gradFrom + ',' + s.gradTo + ');color:' + s.color + ';padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">';
                html += '<div style="font-size:' + s.fontSize + 'px;font-weight:800;line-height:1.3;margin-bottom:10px;">' + esc(c.title) + '</div>';
                html += '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';opacity:0.9;">' + esc(c.subtitle) + '</div></div>';
                break;
            case 'featuregrid':
                var fitems = (c.items || '').split('|');
                html += '<div style="display:grid;grid-template-columns:repeat(' + (s.columns || 2) + ',1fr);gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">';
                fitems.forEach(function (it) { html += '<div style="background:' + s.itemBg + ';border-radius:' + s.itemRadius + 'px;padding:16px;text-align:center;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(it.trim()) + '</div>'; });
                html += '</div>';
                break;
            case 'quote':
                html += '<div style="padding:' + s.padding + 'px;background:' + s.bg + ';text-align:' + s.align + ';"><div style="border-right:4px solid ' + s.borderColor + ';padding:16px 20px;margin:0 auto;max-width:500px;">';
                html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';font-style:italic;line-height:1.6;margin-bottom:8px;">"' + esc(c.text) + '"</div>';
                html += '<div style="font-size:13px;color:' + s.authorColor + ';font-weight:600;">— ' + esc(c.author) + '</div></div></div>';
                break;
            case 'progress':
                var ppct = Math.min(100, Math.max(0, parseInt(c.value) || 0));
                html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
                html += '<div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:' + s.fontSize + 'px;color:' + s.color + ';"><span>' + esc(c.label) + '</span><span>' + ppct + '%</span></div>';
                html += '<div style="height:' + s.height + 'px;background:#e2e8f0;border-radius:' + s.radius + 'px;overflow:hidden;"><div style="width:' + ppct + '%;height:100%;background:' + s.barColor + ';border-radius:' + s.radius + 'px;"></div></div></div>';
                break;
            case 'sociallinks':
                var slinks = (c.items || '').split('|');
                html += '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:' + s.gap + 'px;padding:' + s.padding + 'px;">';
                slinks.forEach(function (l) { html += '<span style="padding:6px 14px;border:1px solid ' + s.color + '30;border-radius:20px;font-size:' + s.fontSize + 'px;color:' + s.color + ';">' + esc(l.trim()) + '</span>'; });
                html += '</div>';
                break;
            case 'twocol':
                html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">';
                html += '<div style="background:' + s.colBg + ';border-radius:' + s.colRadius + 'px;padding:' + s.colPadding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(c.right) + '</div>';
                html += '<div style="background:' + s.colBg + ';border-radius:' + s.colRadius + 'px;padding:' + s.colPadding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(c.left) + '</div></div>';
                break;
            case 'alert':
                var alC = { info: { bg: '#eff6ff', border: '#3b82f6', icon: 'ℹ️' }, warning: { bg: '#fffbeb', border: '#f59e0b', icon: '⚠️' }, success: { bg: '#f0fdf4', border: '#22c55e', icon: '✅' }, error: { bg: '#fef2f2', border: '#ef4444', icon: '❌' } };
                var alr = alC[c.type] || alC.info;
                html += '<div style="padding:' + s.padding + 'px 24px;"><div style="background:' + alr.bg + ';border-right:4px solid ' + alr.border + ';border-radius:' + s.borderRadius + 'px;padding:14px 18px;font-size:' + s.fontSize + 'px;color:#334155;display:flex;gap:10px;align-items:flex-start;">';
                html += '<span style="font-size:18px;">' + alr.icon + '</span><span>' + esc(c.text) + '</span></div></div>';
                break;
            case 'checklist':
                var ckItems = (c.items || '').split('|');
                html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
                ckItems.forEach(function (item) { html += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;font-size:' + s.fontSize + 'px;color:' + s.color + ';border-bottom:1px solid #f1f5f9;"><span style="color:' + s.checkColor + ';font-size:18px;">✓</span><span>' + esc(item.trim()) + '</span></div>'; });
                html += '</div>';
                break;
            case 'timeline':
                var tlItems = (c.items || '').split('|');
                html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';position:relative;">';
                tlItems.forEach(function (item, idx) {
                    html += '<div style="display:flex;align-items:flex-start;gap:16px;padding:12px 0;position:relative;">';
                    html += '<div style="width:12px;height:12px;border-radius:50%;background:' + (s.dotColor || '#6366f1') + ';flex-shrink:0;margin-top:4px;"></div>';
                    html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';">' + esc(item.trim()) + '</div></div>';
                });
                html += '</div>';
                break;
            case 'testimonial':
                html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';text-align:' + (s.align || 'center') + ';">';
                html += '<div style="background:#f8fafc;border-radius:' + s.borderRadius + 'px;padding:24px;max-width:450px;margin:0 auto;">';
                html += '<div style="font-size:28px;margin-bottom:8px;">' + (c.avatar || '👤') + '</div>';
                html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';font-style:italic;line-height:1.6;margin-bottom:12px;">"' + esc(c.text) + '"</div>';
                html += '<div style="font-weight:700;color:' + s.authorColor + ';">' + esc(c.author) + '</div>';
                if (c.role) html += '<div style="font-size:12px;color:#64748b;">' + esc(c.role) + '</div>';
                html += '</div></div>';
                break;
            case 'numberedlist':
                var nlItems = (c.items || '').split('|');
                html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
                nlItems.forEach(function (item, idx) {
                    html += '<div style="display:flex;align-items:center;gap:12px;padding:10px 0;font-size:' + s.fontSize + 'px;color:' + s.color + ';">';
                    html += '<span style="width:28px;height:28px;border-radius:50%;background:' + s.numBg + ';color:' + s.numColor + ';display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;flex-shrink:0;">' + (idx + 1) + '</span>';
                    html += '<span>' + esc(item.trim()) + '</span></div>';
                });
                html += '</div>';
                break;
            case 'iconsgrid':
                var igItems = (c.items || '').split('|');
                html += '<div style="display:grid;grid-template-columns:repeat(' + (s.columns || 3) + ',1fr);gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">';
                igItems.forEach(function (item) {
                    var parts = item.trim().split(' ');
                    var icon = parts[0] || '';
                    var text = parts.slice(1).join(' ');
                    html += '<div style="background:' + s.itemBg + ';border-radius:' + s.itemRadius + 'px;padding:16px;text-align:center;">';
                    html += '<div style="font-size:' + s.iconSize + 'px;margin-bottom:6px;">' + icon + '</div>';
                    html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';">' + esc(text) + '</div></div>';
                });
                html += '</div>';
                break;
            case 'codeblock':
                html += '<div style="padding:' + s.padding + 'px 24px;"><pre style="background:' + s.bg + ';color:' + s.color + ';border-radius:' + s.borderRadius + 'px;padding:16px;font-size:' + s.fontSize + 'px;font-family:monospace;overflow-x:auto;white-space:pre-wrap;">' + esc(c.code) + '</pre></div>';
                break;
            case 'accordion':
                var accItems = (c.items || '').split('|');
                html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';display:flex;flex-direction:column;gap:' + s.gap + 'px;">';
                accItems.forEach(function (item) {
                    var parts = item.split('=');
                    var q = parts[0] || '';
                    var a = parts.slice(1).join('=') || '';
                    html += '<div style="border-radius:' + s.borderRadius + 'px;overflow:hidden;">';
                    html += '<div style="background:' + s.headerBg + ';padding:12px 16px;font-weight:700;font-size:' + s.fontSize + 'px;color:' + s.accentColor + ';">' + esc(q.trim()) + '</div>';
                    html += '<div style="padding:12px 16px;font-size:' + (parseInt(s.fontSize) - 1) + 'px;color:' + s.color + ';background:#f8fafc;">' + esc(a.trim()) + '</div></div>';
                });
                html += '</div>';
                break;
            case 'ribbon':
                html += '<div style="background:linear-gradient(135deg,' + s.gradFrom + ',' + s.gradTo + ');padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">';
                html += '<div style="font-size:' + s.fontSize + 'px;font-weight:800;color:' + s.color + ';">' + esc(c.text) + '</div>';
                if (c.subtitle) html += '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';margin-top:4px;">' + esc(c.subtitle) + '</div>';
                html += '</div>';
                break;
            case 'stepsoverview':
                var soItems = (c.items || '').split('|');
                html += '<div style="padding:' + s.padding + 'px;background:' + s.bg + ';display:flex;flex-wrap:wrap;justify-content:center;gap:' + s.gap + 'px;">';
                soItems.forEach(function (item, idx) {
                    var parts = item.trim().split(' ');
                    var icon = parts.length > 1 ? parts[0] : '📌';
                    var text = parts.length > 1 ? parts.slice(1).join(' ') : item.trim();
                    html += '<div style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 16px;">';
                    html += '<div style="width:36px;height:36px;border-radius:50%;background:' + s.accentColor + ';color:white;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;">' + (idx + 1) + '</div>';
                    html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';text-align:center;">' + icon + ' ' + esc(text) + '</div></div>';
                });
                html += '</div>';
                break;
            case 'qrcode':
                html += '<div style="text-align:' + (s.align || 'center') + ';padding:' + s.padding + 'px;">';
                html += '<div style="display:inline-block;padding:16px;background:' + (s.bg || '#ffffff') + ';border-radius:8px;">';
                html += '<div style="width:' + (s.size || 150) + 'px;height:' + (s.size || 150) + 'px;background:#e2e8f0;display:flex;align-items:center;justify-content:center;font-size:11px;color:#64748b;">QR</div>';
                if (c.label) html += '<div style="margin-top:8px;font-size:' + (s.labelSize || 12) + 'px;color:' + (s.labelColor || '#334155') + ';text-align:center;">' + esc(c.label) + '</div>';
                html += '</div></div>';
                break;
            case 'pricing':
                var isFeatured = s.featured === 'true';
                var feats = (c.features || '').split('|');
                html += '<div style="padding:' + s.padding + 'px;display:flex;justify-content:center;">';
                html += '<div style="background:' + s.bg + ';border:2px solid ' + (isFeatured ? s.accentColor : s.borderColor) + ';border-radius:' + s.borderRadius + 'px;padding:32px 28px;text-align:center;max-width:320px;width:100%;' + (isFeatured ? 'box-shadow:0 8px 30px rgba(99,102,241,0.2);' : '') + '">';
                html += '<div style="font-size:18px;font-weight:800;color:' + s.color + ';margin-bottom:8px;">' + esc(c.plan) + '</div>';
                html += '<div style="font-size:36px;font-weight:900;color:' + s.accentColor + ';margin-bottom:4px;">' + esc(c.price) + '<span style="font-size:14px;font-weight:400;color:' + s.color + ';opacity:0.6;">' + esc(c.period) + '</span></div>';
                html += '<div style="border-top:1px solid ' + s.borderColor + ';margin:16px 0;padding-top:16px;">';
                feats.forEach(function (f) { html += '<div style="padding:6px 0;font-size:14px;color:' + s.color + ';">✓ ' + esc(f.trim()) + '</div>'; });
                html += '</div>';
                html += '<a style="display:inline-block;padding:10px 28px;background:' + s.accentColor + ';color:white;border-radius:8px;font-weight:700;text-decoration:none;">' + esc(c.cta) + '</a>';
                html += '</div></div>';
                break;
            case 'videoEmbed':
                html += '<div style="padding:' + s.padding + 'px;background:' + s.bg + ';display:flex;justify-content:center;">';
                html += '<div style="max-width:' + (s.maxWidth || 720) + 'px;width:100%;position:relative;padding-bottom:' + (s.aspectRatio || 56.25) + '%;border-radius:' + s.borderRadius + 'px;overflow:hidden;">';
                html += '<iframe src="' + esc(c.url) + '" style="position:absolute;top:0;left:0;width:100%;height:100%;border:none;" allowfullscreen></iframe>';
                html += '</div></div>';
                break;
            case 'tableblock':
                var headers = (c.headers || '').split('|');
                var rows = (c.rows || '').split('\n');
                html += '<div style="padding:' + s.padding + 'px;overflow-x:auto;">';
                html += '<table style="width:100%;border-collapse:collapse;background:' + s.bg + ';border-radius:' + s.borderRadius + 'px;overflow:hidden;font-size:' + s.fontSize + 'px;">';
                html += '<thead><tr>';
                headers.forEach(function (h) { html += '<th style="background:' + s.headerBg + ';color:' + s.headerColor + ';padding:12px 16px;text-align:right;font-weight:700;">' + esc(h.trim()) + '</th>'; });
                html += '</tr></thead><tbody>';
                rows.forEach(function (row) {
                    var cols = row.split('|');
                    html += '<tr>';
                    cols.forEach(function (cell) { html += '<td style="padding:10px 16px;border-bottom:1px solid ' + s.borderColor + ';color:' + s.color + ';">' + esc(cell.trim()) + '</td>'; });
                    html += '</tr>';
                });
                html += '</tbody></table></div>';
                break;
            case 'marquee':
                html += '<div style="background:' + s.bg + ';color:' + s.color + ';padding:' + s.padding + 'px;overflow:hidden;white-space:nowrap;font-size:' + s.fontSize + 'px;font-weight:600;">';
                html += '<div style="display:inline-block;animation:marqueeScroll ' + (s.speed || 30) + 's linear infinite;">' + esc(c.text) + ' &nbsp;&nbsp;&nbsp; ' + esc(c.text) + '</div>';
                html += '</div>';
                break;
            case 'teamgrid':
                var members = (c.members || '').split('\n');
                html += '<div style="display:grid;grid-template-columns:repeat(' + (s.columns || 3) + ',1fr);gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">';
                members.forEach(function (m) {
                    var parts = m.split('|');
                    var name = parts[0] || '';
                    var role = parts[1] || '';
                    var avatar = parts[2] || '👤';
                    html += '<div style="text-align:center;padding:20px;border-radius:' + s.borderRadius + 'px;border:1px solid ' + (s.accentColor || '#6366f1') + '20;">';
                    html += '<div style="font-size:36px;margin-bottom:8px;">' + avatar.trim() + '</div>';
                    html += '<div style="font-weight:700;font-size:14px;color:' + s.color + ';">' + esc(name.trim()) + '</div>';
                    html += '<div style="font-size:12px;color:' + s.subtitleColor + ';margin-top:2px;">' + esc(role.trim()) + '</div></div>';
                });
                html += '</div>';
                break;

            case 'toc':
                html += '<div style="background:' + s.bg + ';padding:' + s.padding + 'px;text-align:center;">';
                html += '<div style="font-size:' + s.titleSize + 'px;font-weight:800;color:' + s.color + ';margin-bottom:8px;">' + esc(c.title) + '</div>';
                if (c.subtitle) html += '<div style="font-size:' + (parseInt(s.fontSize) + 1) + 'px;color:' + s.accentColor + ';margin-bottom:20px;">' + esc(c.subtitle) + '</div>';
                html += '<div style="text-align:right;max-width:400px;margin:0 auto;">';
                var tocSteps = (guideRef && guideRef.steps) || [];
                tocSteps.forEach(function (step, idx) {
                    html += '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;' + (idx < tocSteps.length - 1 ? 'border-bottom:1px dashed ' + s.accentColor + '40;' : '') + '">';
                    html += '<span style="color:' + s.accentColor + ';font-weight:700;font-size:' + s.fontSize + 'px;min-width:24px;">' + (idx + 1) + '</span>';
                    html += '<span style="color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(step.title || steptutDocFmt(steptutExportDocLang(), 'export_step_fallback', { n: idx + 1 })) + '</span>';
                    html += '</div>';
                });
                if (tocSteps.length === 0) {
                    html += '<div style="color:#94a3b8;font-size:13px;text-align:center;padding:12px;">' + steptutDocFmt(steptutExportDocLang(), 'export_no_steps') + '</div>';
                }
                html += '</div></div>';
                break;

            case 'linkbutton':
                var lbAlign = s.align || 'center';
                html += '<div style="padding:' + s.padding + 'px;text-align:' + lbAlign + ';">';
                html += '<a href="' + esc(c.url || '#') + '" target="_blank" rel="noopener" style="display:inline-block;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;padding:14px 28px;border-radius:' + s.borderRadius + 'px;text-decoration:none;font-weight:700;min-width:' + s.width + 'px;text-align:center;box-shadow:0 4px 14px ' + s.bg + '40;">';
                if (c.icon) html += '<span style="margin-left:8px;">' + esc(c.icon) + '</span>';
                html += esc(c.text);
                html += '</a></div>';
                break;

            case 'callout':
                html += '<div style="background:' + s.bg + ';border-radius:' + s.borderRadius + 'px;padding:' + s.padding + 'px;border-right:4px solid ' + s.accentColor + ';display:flex;gap:16px;align-items:flex-start;">';
                if (c.icon) html += '<div style="font-size:28px;flex-shrink:0;margin-top:2px;">' + esc(c.icon) + '</div>';
                html += '<div>';
                html += '<div style="font-weight:700;font-size:' + (parseInt(s.fontSize) + 2) + 'px;color:' + (s.titleColor || s.accentColor) + ';margin-bottom:6px;">' + esc(c.title) + '</div>';
                html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';line-height:1.7;">' + esc(c.text) + '</div>';
                html += '</div></div>';
                break;
        }
    });
    return html;
}

function setCSS(prop, val) {
    document.documentElement.style.setProperty(prop, val);
}

function adjustColor(hex, amount) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!m) return hex;
    var r = Math.max(0, Math.min(255, parseInt(m[1], 16) + amount));
    var g = Math.max(0, Math.min(255, parseInt(m[2], 16) + amount));
    var b = Math.max(0, Math.min(255, parseInt(m[3], 16) + amount));
    return '#' + r.toString(16).padStart(2, '0') + g.toString(16).padStart(2, '0') + b.toString(16).padStart(2, '0');
}
