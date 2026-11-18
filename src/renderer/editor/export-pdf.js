/**
 * Steptut editor — PDF export (html2canvas + jsPDF).
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  _pdfProgress(pct, text) {
    var bar = document.getElementById('progressBar');
    var txt = document.getElementById('progressText');
    if (bar) bar.style.width = Math.round(pct) + '%';
    if (txt) txt.textContent = text || '';
  },

  async exportPDF() {
    await SteptutLibs.load('jspdf', 'html2canvas');
    var self = this;
    var btn = document.getElementById('confirmPdfExport');
    var prog = document.getElementById('exportProgress');

    await this.loadDesignerBlocks();
    var themeConfig = this.gatherThemeConfig();
    var imgMap = await this.bakeAllClickDots();

    btn.disabled = true;
    btn.textContent = editorI18n('pdf_exporting_btn');
    prog.style.display = 'block';
    this._pdfProgress(5, editorI18n('pdf_prog_prep'));

    try {
      var guide = this.guide;
      var theme = themeConfig;
      var steps = guide.steps || [];

      // ── Determine page format ──
      var pageFormat = theme.pageFormat || 'portrait';
      var orientation = pageFormat === 'landscape' ? 'landscape' : 'portrait';
      var pdfFormat = (pageFormat === 'square') ? [270, 270] : 'a4';

      // Page pixel dimensions for rendering (2x for quality)
      var pageW, pageH;
      if (pageFormat === 'landscape') { pageW = 1122; pageH = 793; }
      else if (pageFormat === 'square') { pageW = 1020; pageH = 1020; }
      else { pageW = 793; pageH = 1122; }

      // ── Build pages HTML ──
      this._pdfProgress(8, editorI18n('pdf_prog_build'));
      var pages = this._buildPdfPages(guide, theme, imgMap);

      // ── Create hidden render container ──
      var container = document.createElement('div');
      container.style.cssText = 'position:fixed;top:-99999px;left:-99999px;z-index:-1;opacity:0;pointer-events:none;';
      document.body.appendChild(container);

      // ── Create jsPDF instance ──
      var jsPDF = window.jspdf.jsPDF;
      var pdf = new jsPDF({
        orientation: orientation,
        unit: 'mm',
        format: pdfFormat,
        compress: true
      });

      var pdfW = pdf.internal.pageSize.getWidth();
      var pdfH = pdf.internal.pageSize.getHeight();

      var totalPages = pages.length;
      var tocEntries = []; // for interactive TOC

      // Update hasToc properly reading theme state
      var hasToc = theme.includeToc !== false && steps.length > 3;

      for (var i = 0; i < totalPages; i++) {
        this._pdfProgress(10 + ((i / totalPages) * 80),
          editorI18n('pdf_prog_page', { cur: i + 1, total: totalPages })
        );

        // Add new page (except first)
        if (i > 0) pdf.addPage();

        // Create page div
        var isEn = self._exportLangIsEn();
        var pageDir = isEn ? 'ltr' : 'rtl';
        var pageDiv = document.createElement('div');

        var appliedFont = (theme.fontFamily === 'custom') ? 'SteptutCustom' : theme.fontFamily;
        pageDiv.style.cssText = 'width:' + pageW + 'px;height:' + pageH + 'px;overflow:hidden;position:relative;font-family:"' + appliedFont + '",sans-serif;direction:' + pageDir + ';';

        var customFontInject = '';
        if (theme.fontFamily === 'custom' && self._customFontDataUrl) {
          customFontInject = '<style>@font-face { font-family: "SteptutCustom"; src: url("' + self._customFontDataUrl + '"); }</style>';
        }

        pageDiv.innerHTML = customFontInject + pages[i].html;
        container.appendChild(pageDiv);

        // Wait for images to load
        var pageImgs = pageDiv.querySelectorAll('img');
        if (pageImgs.length > 0) {
          await Promise.all(Array.from(pageImgs).map(function (img) {
            if (img.complete) return Promise.resolve();
            return new Promise(function (res) {
              img.onload = res;
              img.onerror = res;
              setTimeout(res, 3000);
            });
          }));
        }

        // Yield to keep UI responsive
        await new Promise(function (r) { setTimeout(r, 10); });

        // ── Extract interactive links from page DOM BEFORE rendering ──
        if (!pages[i].links) pages[i].links = [];
        var aTags = pageDiv.querySelectorAll('a[href]');
        var pageRect = pageDiv.getBoundingClientRect();

        aTags.forEach(function (a) {
          var rect = a.getBoundingClientRect();
          // Filter out tiny or invisible links
          if (rect.width > 0 && rect.height > 0) {
            pages[i].links.push({
              type: 'url',
              url: a.href,
              x: rect.left - pageRect.left,
              y: rect.top - pageRect.top,
              w: rect.width,
              h: rect.height
            });
          }
        });

        // Capture with html2canvas
        var canvas = await html2canvas(pageDiv, {
          width: pageW,
          height: pageH,
          scale: 2,
          useCORS: true,
          allowTaint: true,
          backgroundColor: pages[i].bg || '#ffffff',
          logging: false
        });

        // Add to PDF as image
        var imgData = canvas.toDataURL('image/jpeg', 0.92);
        pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');

        // Track TOC entries
        if (pages[i].tocLabel) {
          tocEntries.push({ label: pages[i].tocLabel, page: i + 1 });
        }

        // ── Add interactive links ──
        if (pages[i].links) {
          pages[i].links.forEach(function (link) {
            // Convert pixel coords to mm
            var linkX = (link.x / pageW) * pdfW;
            var linkY = (link.y / pageH) * pdfH;
            var linkW = (link.w / pageW) * pdfW;
            var linkH = (link.h / pageH) * pdfH;

            if (link.type === 'url') {
              pdf.link(linkX, linkY, linkW, linkH, { url: link.url });
            } else if (link.type === 'internal') {
              pdf.link(linkX, linkY, linkW, linkH, { pageNumber: link.targetPage });
            }
          });
        }

        // Cleanup
        container.removeChild(pageDiv);
      }

      // ── Add PDF metadata ──
      pdf.setProperties({
        title: theme.coverTitle || guide.name || 'Steptut',
        subject: editorI18n('pdf_email_subject'),
        creator: 'Steptut',
        keywords: 'guide, tutorial, interactive'
      });

      // ── Add internal links for TOC page ──
      // If we have a TOC page (page index 1 typically after cover),
      // add page links to each step
      if (tocEntries.length > 0) {
        // Outline / bookmarks
        tocEntries.forEach(function (entry) {
          // jsPDF outline (bookmarks in PDF viewer sidebar)
          if (pdf.outline && pdf.outline.add) {
            pdf.outline.add(null, entry.label, { pageNumber: entry.page });
          }
        });
      }

      this._pdfProgress(95, editorI18n('pdf_prog_save'));
      await new Promise(function (r) { setTimeout(r, 50); });

      // Save
      pdf.save((theme.coverTitle || guide.name || 'guide') + '.pdf');

      this._pdfProgress(100, editorI18n('pdf_prog_done'));
      this.showToast(editorI18n('toast_pdf_ok'), 'success');

      setTimeout(function () {
        self.hideModal('pdfModalOverlay');
        btn.disabled = false;
        btn.innerHTML = '<i class="bi bi-download"></i> ' + editorI18n('pdf_export_action');
      }, 800);

    } catch (e) {
      console.error('PDF Export Error:', e);
      this._pdfProgress(0, editorI18n('pdf_prog_err', { error: e.message }));
      self.showToast(editorI18n('toast_pdf_err', { error: e.message }), 'error');
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-download"></i> ' + editorI18n('pdf_export_action');
    } finally {
      // Cleanup container
      var c = document.querySelector('div[style*="-99999px"]');
      if (c) c.remove();
    }
  },

  _buildPdfPages(guide, theme, imgMap) {
    var self = this;
    var pages = [];
    var steps = guide.steps || [];
    var brandColor = theme.brandColor || '#6366f1';
    var showNumbers = theme.includeStepNumbers !== false;
    var showFooter = theme.includeFooter !== false;
    var showStepUrl = theme.includeStepUrl !== false;
    var numShape = theme.stepNumShape || 'rounded';
    var numRadiusMap = { rounded: '12px', circle: '50%', pill: '100px', none: '0' };
    var numRadius = numRadiusMap[numShape] || '12px';
    var isEn = this._exportLangIsEn();

    // Logo HTML
    var logoHtml = '';
    if (theme.logoDataUrl) {
      var lPos = theme.logoPosition || 'top-right';
      var lStyle = theme.logoStyle || 'glass';
      var lSize = theme.logoSize || 60;
      var posMap = { 'top-right': 'top:12px;right:12px;', 'top-left': 'top:12px;left:12px;', 'bottom-right': 'bottom:12px;right:12px;', 'bottom-left': 'bottom:12px;left:12px;', 'center': 'top:50%;left:50%;transform:translate(-50%,-50%);' };
      var styleBg = lStyle === 'glass' ? 'background:rgba(255,255,255,0.25);backdrop-filter:blur(12px);border-radius:12px;padding:8px;border:1px solid rgba(255,255,255,0.3);box-shadow:0 8px 32px rgba(0,0,0,0.08);'
        : lStyle === 'floating' ? 'background:white;border-radius:12px;padding:6px;box-shadow:0 10px 40px rgba(0,0,0,0.12);'
          : lStyle === 'premium-glass' ? 'background:rgba(255,255,255,0.15);backdrop-filter:blur(20px);border:1.5px solid rgba(255,255,255,0.4);border-radius:16px;padding:10px;box-shadow:0 12px 40px rgba(0,0,0,0.12);'
            : lStyle === 'premium-floating' ? 'background:white;border-radius:14px;padding:8px;box-shadow:0 20px 50px rgba(0,0,0,0.15);border:1px solid rgba(0,0,0,0.03);'
              : lStyle === 'premium-subtle' ? 'opacity:0.15;filter:grayscale(100%);'
                : lStyle === 'premium-solid' ? 'background:white;border-radius:10px;padding:7px;border:2px solid ' + brandColor + ';box-shadow:0 4px 12px ' + brandColor + '40;'
                  : 'background:white;border-radius:8px;padding:6px;border:1px solid rgba(0,0,0,0.08);';
      logoHtml = '<div style="position:absolute;' + (posMap[lPos] || posMap['top-right']) + 'z-index:10;' + styleBg + '">' +
        '<img src="' + theme.logoDataUrl + '" style="width:' + lSize + 'px;height:' + lSize + 'px;display:block;object-fit:contain;">' +
        '</div>';
    }

    var pageStyle = 'width:100%;height:100%;overflow:hidden;position:relative;box-sizing:border-box;';

    // ── COVER PAGE ──
    if (theme.includeCover !== false) {
      if (this._designerCoverBlocks && this._designerCoverBlocks.length > 0) {
        pages.push({
          html: '<div style="' + pageStyle + '">' + this.renderDesignerBlocks(this._designerCoverBlocks) + '</div>',
          bg: theme.coverBg || '#0f172a'
        });
      } else {
        var coverBg = theme.coverBg || '#0f172a';
        var coverBg2 = theme.coverBg2 || '#334155';
        var dateStr = '';
        var dateLoc = isEn ? 'en-US' : 'ar-EG';
        try { dateStr = new Date(guide.createdAt || Date.now()).toLocaleDateString(dateLoc, { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { }
        var coverHtml = '<div style="' + pageStyle + 'background:linear-gradient(135deg,' + coverBg + ',' + coverBg2 + ');display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:60px 50px;">';
        coverHtml += '<div style="position:absolute;top:-120px;right:-120px;width:400px;height:400px;background:' + brandColor + ';opacity:0.1;border-radius:50%;"></div>';
        coverHtml += '<div style="position:absolute;bottom:-80px;left:-80px;width:300px;height:300px;background:' + brandColor + ';opacity:0.08;border-radius:50%;"></div>';
        if (theme.coverPatternEnabled) {
          coverHtml += self._patternOverlayHtml(theme.coverPatternType, theme.coverPatternColor, theme.coverPatternOpacity, theme.coverPatternScale);
        }
        if (theme.coverShowBadge !== false) {
          var defBadge = editorI18n('export_badge_fallback');
          coverHtml += '<div style="display:inline-flex;align-items:center;gap:8px;background:' + brandColor + '14;color:' + brandColor + ';padding:8px 20px;border-radius:100px;font-size:14px;font-weight:600;margin-bottom:30px;position:relative;z-index:1;">';
          coverHtml += '<div style="width:8px;height:8px;background:' + brandColor + ';border-radius:50%;"></div> ' + this.esc(theme.coverBadge || defBadge) + '</div>';
        }
        coverHtml += '<h1 style="font-size:42px;font-weight:900;color:' + (theme.coverTitleColor || '#ffffff') + ';line-height:1.25;margin-bottom:12px;position:relative;z-index:1;">' + this.esc(theme.coverTitle || guide.name) + '</h1>';
        if (theme.coverSubtitle) {
          coverHtml += '<p style="font-size:20px;color:' + (theme.coverSubColor || '#94a3b8') + ';margin-bottom:30px;position:relative;z-index:1;">' + this.esc(theme.coverSubtitle) + '</p>';
        }
        if (theme.coverShowDivider !== false) {
          coverHtml += '<div style="width:60px;height:4px;background:linear-gradient(90deg,' + brandColor + ',' + self.adjustColor(brandColor, -25) + ');border-radius:4px;margin-bottom:30px;position:relative;z-index:1;"></div>';
        }
        if (theme.coverShowStats !== false) {
          coverHtml += '<div style="display:flex;gap:50px;position:relative;z-index:1;">';
          coverHtml += '<div style="text-align:center;"><div style="font-size:36px;font-weight:800;color:' + brandColor + ';line-height:1;">' + steps.length + '</div><div style="font-size:14px;color:' + (theme.coverSubColor || '#94a3b8') + ';margin-top:6px;">' + editorI18n('export_steps_uc') + '</div></div>';
          if (dateStr) {
            coverHtml += '<div style="text-align:center;"><div style="font-size:18px;font-weight:800;color:' + brandColor + ';line-height:1;">' + dateStr + '</div><div style="font-size:14px;color:' + (theme.coverSubColor || '#94a3b8') + ';margin-top:6px;">' + editorI18n('export_created_at') + '</div></div>';
          }
          coverHtml += '</div>';
        }
        coverHtml += '</div>';
        pages.push({ html: coverHtml, bg: coverBg });
      }
    }

    // ── TOC PAGES (Interactive Table of Contents) ──
    if (theme.includeToc !== false && steps.length > 3) {
      var tocBg = theme.bgColor || '#ffffff';
      var isLandscape = theme.pageFormat === 'landscape';
      var maxPerTocPage = isLandscape ? 11 : 15;
      var tocPageCount = Math.ceil(steps.length / maxPerTocPage);
      var customPageCount = (this._designerCustomPages || []).length;
      // Steps start after: cover + toc pages + custom pages
      var stepStartPage = (theme.includeCover !== false ? 1 : 0) + tocPageCount + customPageCount;

      for (var tocPage = 0; tocPage < tocPageCount; tocPage++) {
        var tocHtml = '<div style="' + pageStyle + 'background:' + tocBg + ';padding:50px 50px;">';
        if (tocPage === 0) {
          var defTocSub = editorI18n('export_toc_sub');
          var defTocTitle = editorI18n('export_toc_title');
          tocHtml += '<div style="margin-bottom:28px;">';
          tocHtml += '<div style="font-size:14px;color:' + brandColor + ';font-weight:600;margin-bottom:8px;">' + defTocSub + '</div>';
          tocHtml += '<div style="font-size:28px;font-weight:800;color:' + (theme.textColor || '#1e293b') + ';">' + defTocTitle + '</div>';
          tocHtml += '<div style="width:50px;height:4px;background:' + brandColor + ';border-radius:4px;margin-top:12px;"></div>';
          tocHtml += '</div>';
        } else {
          tocHtml += '<div style="margin-bottom:20px;font-size:14px;color:#94a3b8;">' + editorI18n('pdf_toc_continued') + '</div>';
        }

        var tocLinks = [];
        var startIdx = tocPage * maxPerTocPage;
        var endIdx = Math.min(startIdx + maxPerTocPage, steps.length);
        // 50px page padding + header content height
        var headerH = tocPage === 0 ? 158 : 90;
        var itemH = 56; // padding:10px*2 + 32px badge + 4px margin

        for (var idx = startIdx; idx < endIdx; idx++) {
          var step = steps[idx];
          var targetPage = stepStartPage + idx + 1;
          var itemIdx = idx - startIdx;
          var yPos = headerH + itemIdx * itemH;
          var defStepTitle = editorI18n('export_step_fallback', { n: step.number });
          var pageLabelText = editorI18n('export_page_label', { n: targetPage });
          tocHtml += '<div style="display:flex;align-items:center;gap:14px;padding:10px 16px;margin-bottom:4px;background:' + (idx % 2 === 0 ? '#f8fafc' : 'transparent') + ';border-radius:10px;cursor:pointer;">';
          var tocNumBg = theme.stepNumBg || brandColor;
          tocHtml += '<div style="width:32px;height:32px;border-radius:' + numRadius + ';background:' + tocNumBg + ';color:' + self._bestTextOn(tocNumBg) + ';display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;flex-shrink:0;">' + step.number + '</div>';
          tocHtml += '<div style="flex:1;font-size:13px;font-weight:600;color:' + (theme.stepTitleColor || '#1e293b') + ';overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + self.esc(step.title || defStepTitle) + '</div>';
          tocHtml += '<div style="font-size:11px;color:#94a3b8;font-weight:500;flex-shrink:0;">' + pageLabelText + '</div>';
          tocHtml += '</div>';
          tocLinks.push({ type: 'internal', targetPage: targetPage, x: 50, y: yPos, w: 693, h: 52 });
        }
        tocHtml += '</div>';
        pages.push({ html: tocHtml, bg: tocBg, links: tocLinks, tocLabel: tocPage === 0 ? editorI18n('export_toc_title') : undefined });
      }
    }

    // ── CUSTOM PAGES ──
    if (this._designerCustomPages && this._designerCustomPages.length > 0) {
      this._designerCustomPages.forEach(function (page) {
        if (page.blocks && page.blocks.length > 0) {
          pages.push({
            html: '<div style="' + pageStyle + '">' + self.renderDesignerBlocks(page.blocks) + '</div>',
            bg: '#ffffff'
          });
        }
      });
    }

    // ── STEP PAGES ──
    var stepCardBg = theme.stepCardBg || '#ffffff';
    var stepBorder = theme.stepBorderColor || '#e2e8f0';
    var stepImgBg = theme.stepImgBg || '#f8fafc';
    var stepRadius = theme.stepRadius || '12px';

    steps.forEach(function (step, idx) {
      var imgSrc = imgMap[step.id] || step.annotatedScreenshot || step.screenshot;
      var sHtml = '<div style="' + pageStyle + 'background:' + (theme.bgColor || '#ffffff') + ';padding:36px 36px;display:flex;flex-direction:column;justify-content:center;">';
      sHtml += '<div style="background:' + stepCardBg + ';border:2px solid ' + stepBorder + ';border-radius:' + stepRadius + ';padding:28px;flex:1;display:flex;flex-direction:column;">';

      // Header
      var defStepTitle = editorI18n('export_step_fallback', { n: step.number });
      sHtml += '<div style="display:flex;align-items:center;gap:14px;margin-bottom:18px;">';
      if (showNumbers) {
        var pdfNumBg = theme.stepNumBg || brandColor;
        var numStyle = numShape === 'none' ? 'background:transparent;color:' + pdfNumBg + ';font-size:26px;box-shadow:none;' :
          'background:' + pdfNumBg + ';color:' + self._bestTextOn(pdfNumBg) + ';box-shadow:0 4px 12px ' + brandColor + '40;';
        sHtml += '<div style="width:44px;height:44px;border-radius:' + numRadius + ';display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:800;flex-shrink:0;' + numStyle + '">' + step.number + '</div>';
      }
      sHtml += '<div style="font-size:20px;font-weight:700;color:' + (theme.stepTitleColor || '#1e293b') + ';line-height:1.3;">' + self.esc(step.title || defStepTitle) + '</div>';
      sHtml += '</div>';

      // Screenshot
      if (imgSrc) {
        sHtml += '<div style="flex:1;background:' + stepImgBg + ';border:1px solid ' + stepBorder + ';border-radius:calc(' + stepRadius + ' - 4px);padding:12px;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;">';
        sHtml += logoHtml;
        sHtml += '<img src="' + imgSrc + '" style="max-width:100%;max-height:100%;object-fit:contain;border-radius:4px;">';
        sHtml += '</div>';
      }

      // Footer
      if (showFooter) {
        sHtml += '<div style="padding-top:12px;display:flex;justify-content:space-between;align-items:center;color:' + (theme.stepDescColor || '#475569') + ';opacity:0.7;font-size:11px;margin-top:12px;">';
        sHtml += '<span>' + (showStepUrl ? self.esc((step.pageUrl || '').substring(0, 60)) : '') + '</span>';
        sHtml += '<span style="display:flex;align-items:center;gap:6px;font-weight:600;"><span style="width:6px;height:6px;background:' + brandColor + ';border-radius:50%;display:inline-block;"></span> ' + (idx + 1) + ' / ' + steps.length + '</span>';
        sHtml += '</div>';
      }

      sHtml += '</div></div>';

      var stepLinks = [];
      // Add clickable URL link if step has URL
      if (showStepUrl && step.pageUrl && self._isExportWebUrl(step.pageUrl)) {
        stepLinks.push({ type: 'url', url: step.pageUrl, x: 36, y: 1070, w: 400, h: 30 });
      }

      pages.push({
        html: sHtml,
        bg: theme.bgColor || '#ffffff',
        tocLabel: self.esc(step.title || defStepTitle),
        links: stepLinks.length > 0 ? stepLinks : undefined
      });
    });

    // ── CONCLUSION PAGE ──
    if (theme.includeConclusion !== false) {
      if (this._designerConclusionBlocks && this._designerConclusionBlocks.length > 0) {
        pages.push({
          html: '<div style="' + pageStyle + '">' + this.renderDesignerBlocks(this._designerConclusionBlocks) + '</div>',
          bg: theme.conclusionBg || '#ffffff'
        });
      } else {
        var conclBg = theme.conclusionBg || '#ffffff';
        var conclHtml = '<div style="' + pageStyle + 'background:' + (theme.bgColor || '#ffffff') + ';display:flex;align-items:center;justify-content:center;padding:60px;position:relative;overflow:hidden;">';
        if (theme.conclPatternEnabled) {
          conclHtml += self._patternOverlayHtml(theme.conclPatternType, theme.conclPatternColor, theme.conclPatternOpacity, theme.conclPatternScale);
        }
        conclHtml += '<div style="background:' + conclBg + ';border-radius:' + stepRadius + ';padding:60px;text-align:center;box-shadow:0 20px 40px rgba(0,0,0,0.08);border:1px solid ' + stepBorder + ';max-width:500px;width:100%;position:relative;z-index:1;">';
        conclHtml += '<div style="font-size:60px;margin-bottom:20px;">' + (theme.conclusionIcon || '') + '</div>';

        var defaultConclTitle = editorI18n('export_concl_default');
        conclHtml += '<h2 style="font-size:30px;font-weight:800;color:' + (theme.conclusionTextColor || '#1e293b') + ';margin-bottom:12px;">' + this.esc(theme.conclusionTitle || defaultConclTitle) + '</h2>';
        var summaryText = theme.summaryText || '';
        if (!summaryText) {
          summaryText = self._stripHtml(editorI18n('export_concl_summary', { n: steps.length }));
        } else summaryText = summaryText.replace(/\{count\}/g, String(steps.length));
        conclHtml += '<p style="font-size:16px;color:' + (theme.stepDescColor || '#475569') + ';line-height:1.6;margin-bottom:30px;">' + this.esc(summaryText) + '</p>';
        if (theme.conclusionMessage) {
          conclHtml += '<p style="font-size:14px;color:' + (theme.stepDescColor || '#475569') + ';margin-bottom:20px;">' + this.esc(theme.conclusionMessage) + '</p>';
        }
        conclHtml += '</div></div>';
        pages.push({ html: conclHtml, bg: theme.bgColor || '#ffffff' });
      }
    }

    return pages;
  }
});
