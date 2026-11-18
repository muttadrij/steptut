/**
 * Steptut editor — PowerPoint export (PptxGenJS).
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  // =====================
  // EXPORT HTML — Full Theme-Aware Standalone Page
  // =====================
  // =====================
  // EXPORT PPTX (PowerPoint) — native PptxGenJS elements
  // =====================
  _hexToPptxColor(hex) {
    if (typeof hex !== 'string') return '000000';
    hex = String(hex).replace('#', '');
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    return hex.substring(0, 6).toUpperCase();
  },

  _pptxStr(val) {
    if (val === null || val === undefined) return '';
    return String(val);
  },

  // Detect if text is RTL (Arabic/Hebrew) or LTR
  _isRtlText(text) {
    if (!text) return true;
    var rtlChars = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u0590-\u05FF]/;
    var ltrChars = /[A-Za-z]/;
    // Check first meaningful chars
    var stripped = text.replace(/[\d\s\.\-\:\,\;\!\?\(\)\[\]\/\\'"]+/g, '');
    if (!stripped) return true;
    // If first char is RTL → RTL
    if (rtlChars.test(stripped[0])) return true;
    if (ltrChars.test(stripped[0])) return false;
    // Count RTL vs LTR chars
    var rtlCount = 0, ltrCount = 0;
    for (var i = 0; i < Math.min(stripped.length, 50); i++) {
      if (rtlChars.test(stripped[i])) rtlCount++;
      else if (ltrChars.test(stripped[i])) ltrCount++;
    }
    return rtlCount >= ltrCount;
  },

  // Build PptxGenJS text options with auto RTL/LTR
  _pptxTextOpts(text, opts) {
    var isRtl = this._isRtlText(text);
    opts.rtlMode = isRtl;
    // If no explicit align, set based on direction
    if (!opts.align || opts.align === 'right' || opts.align === 'left') {
      if (opts.align === 'right' && !isRtl) opts.align = 'left';
      else if (opts.align === 'left' && isRtl) opts.align = 'right';
      else if (!opts.align) opts.align = isRtl ? 'right' : 'left';
    }
    return opts;
  },

  async exportPPTX() {
    await SteptutLibs.load('pptx');
    if (!this.guide || !this.guide.steps.length) {
      await appAlert(editorI18n('alert_no_steps'), editorI18n('dialog_notice'));
      return;
    }

    var self = this;
    var btn = document.getElementById('confirmPptxExport');
    var prog = document.getElementById('exportProgress');
    var S = function (v) { return self._pptxStr(v); };
    var C = function (v) { return self._hexToPptxColor(v); };
    // Helper: add text with auto RTL/LTR detection
    var T = function (slide, text, opts) {
      slide.addText(text, self._pptxTextOpts(text, opts));
    };

    btn.disabled = true;
    btn.textContent = editorI18n('pdf_exporting_btn');
    prog.style.display = 'block';
    this._pdfProgress(5, editorI18n('pptx_prog_prep'));

    try {
      await this.loadDesignerBlocks();
      var theme = this.gatherThemeConfig();
      var imgMap = await this.bakeAllClickDots();
      var guide = this.guide;
      var steps = guide.steps;
      var brandHex = C(theme.brandColor || '#6366f1');
      var showNumbers = theme.includeStepNumbers !== false;
      var showFooter = theme.includeFooter !== false;
      var showStepUrl = theme.includeStepUrl !== false;

      // Calculate slide indices for TOC links
      var hasCover = theme.includeCover !== false;
      var hasToc = steps.length > 3;
      var tocSlideCount = hasToc ? Math.ceil(steps.length / 12) : 0;
      // Step slides start after: cover (0 or 1) + TOC slides
      var stepSlideStart = (hasCover ? 1 : 0) + tocSlideCount;

      var pptx = new PptxGenJS();
      var docRtl = !self._exportLangIsEn();
      pptx.author = 'Steptut';
      pptx.title = S(theme.coverTitle || guide.name || 'Guide');
      pptx.subject = S(editorI18n('pdf_email_subject'));
      pptx.layout = 'LAYOUT_16x9';
      pptx.rtlMode = docRtl;

      // ── COVER SLIDE ──
      if (hasCover) {
        this._pdfProgress(8, editorI18n('pptx_prog_cover'));
        var coverSlide = pptx.addSlide();
        coverSlide.background = { fill: C(theme.coverBg || '#0f172a') };

        // Badge
        if (theme.coverShowBadge !== false) {
          var badgeText = S(theme.coverBadge || editorI18n('default_interactive_badge'));
          T(coverSlide, badgeText, {
            x: 2, y: 1.0, w: 6, h: 0.4,
            fontSize: 13, fontFace: 'Cairo, Arial', color: brandHex,
            align: 'center', bold: true, isTextBox: true
          });
        }

        // Title
        var coverTitle = S(theme.coverTitle || guide.name || editorI18n('pdf_default_cover_title'));
        T(coverSlide, coverTitle, {
          x: 1, y: 1.5, w: 8, h: 1.2,
          fontSize: 36, fontFace: 'Cairo, Arial',
          color: C(theme.coverTitleColor || '#ffffff'),
          align: 'center', bold: true, isTextBox: true
        });

        // Subtitle
        if (theme.coverSubtitle) {
          var subText = S(theme.coverSubtitle);
          T(coverSlide, subText, {
            x: 1.5, y: 2.7, w: 7, h: 0.6,
            fontSize: 18, fontFace: 'Cairo, Arial',
            color: C(theme.coverSubColor || '#94a3b8'),
            align: 'center', isTextBox: true
          });
        }

        // Stats
        if (theme.coverShowStats !== false) {
          var dateStr = '';
          var pptxLoc = self._exportLangIsEn() ? 'en-US' : 'ar-EG';
          try { dateStr = new Date(guide.createdAt || Date.now()).toLocaleDateString(pptxLoc, { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { }
          T(coverSlide, S(editorI18n('pptx_steps_count', { n: steps.length })), {
            x: 3.5, y: 3.6, w: 3, h: 0.6,
            fontSize: 24, fontFace: 'Cairo, Arial', color: brandHex,
            align: 'center', bold: true, isTextBox: true
          });
          if (dateStr) {
            T(coverSlide, S(dateStr), {
              x: 3, y: 4.2, w: 4, h: 0.4,
              fontSize: 13, fontFace: 'Cairo, Arial',
              color: C(theme.coverSubColor || '#94a3b8'),
              align: 'center', isTextBox: true
            });
          }
        }

        // Logo
        if (theme.logoDataUrl) {
          coverSlide.addImage({ data: theme.logoDataUrl, x: 8.5, y: 0.2, w: 0.8, h: 0.8 });
        }
      }

      // ── TOC SLIDES (clickable links to step slides) ──
      if (hasToc) {
        this._pdfProgress(12, editorI18n('pptx_prog_toc'));
        var maxPerToc = 12;

        for (var tocPageIdx = 0; tocPageIdx < tocSlideCount; tocPageIdx++) {
          var tocSlide = pptx.addSlide();
          tocSlide.background = { fill: C(theme.bgColor || '#ffffff') };

          if (tocPageIdx === 0) {
            T(tocSlide, S(editorI18n('pptx_toc_title')), {
              x: 0.5, y: 0.3, w: 9, h: 0.6,
              fontSize: 26, fontFace: 'Cairo, Arial',
              color: C(theme.textColor || '#1e293b'),
              align: 'right', bold: true, isTextBox: true
            });
          } else {
            T(tocSlide, S(editorI18n('pptx_toc_cont')), {
              x: 0.5, y: 0.3, w: 9, h: 0.5,
              fontSize: 14, fontFace: 'Cairo, Arial', color: '94A3B8',
              align: 'right', isTextBox: true
            });
          }

          var tocStart = tocPageIdx * maxPerToc;
          var tocEnd = Math.min(tocStart + maxPerToc, steps.length);
          var rowH = 0.35;

          for (var ti = tocStart; ti < tocEnd; ti++) {
            var tocItemIdx = ti - tocStart;
            var tocY = 1.1 + tocItemIdx * rowH;
            var tocItemText = S(steps[ti].number + '. ' + (steps[ti].title || editorI18n('default_step_title', { n: steps[ti].number })));
            // Slide number this step is on (1-indexed for PptxGenJS hyperlink)
            var targetSlideNum = stepSlideStart + ti + 1;
            T(tocSlide, tocItemText, {
              x: 0.5, y: tocY, w: 9, h: 0.3,
              fontSize: 12, fontFace: 'Cairo, Arial',
              color: C(theme.stepTitleColor || '#1e293b'),
              align: 'right', valign: 'middle', isTextBox: true,
              hyperlink: { slide: targetSlideNum }
            });
          }
        }
      }

      // ── STEP SLIDES ──
      for (var si = 0; si < steps.length; si++) {
        var step = steps[si];
        var pct = 15 + ((si / steps.length) * 75);
        this._pdfProgress(pct, editorI18n('pptx_prog_step', { cur: si + 1, total: steps.length }));

        var stepSlide = pptx.addSlide();
        stepSlide.background = { fill: C(theme.bgColor || '#ffffff') };

        var imgSrc = imgMap[step.id] || step.annotatedScreenshot || step.screenshot;
        var titleText = S(step.title || editorI18n('default_step_title', { n: step.number }));

        // Step number + title
        if (showNumbers) {
          titleText = S(step.number + '. ' + (step.title || editorI18n('default_step_title', { n: step.number })));
        }
        T(stepSlide, titleText, {
          x: 0.4, y: 0.2, w: 9.2, h: 0.55,
          fontSize: 18, fontFace: 'Cairo, Arial',
          color: C(theme.stepTitleColor || '#1e293b'),
          align: 'right', bold: true, valign: 'middle', isTextBox: true
        });

        // Screenshot image
        if (imgSrc) {
          stepSlide.addImage({
            data: imgSrc,
            x: 0.4, y: 0.85, w: 9.2, h: 4.1,
            sizing: { type: 'contain', w: 9.2, h: 4.1 }
          });

          // Logo overlay
          if (theme.logoDataUrl) {
            stepSlide.addImage({ data: theme.logoDataUrl, x: 0.5, y: 0.9, w: 0.45, h: 0.45 });
          }
        }

        // Footer
        if (showFooter) {
          stepSlide.addText(S((si + 1) + ' / ' + steps.length), {
            x: 0.3, y: 5.1, w: 1.5, h: 0.3,
            fontSize: 9, fontFace: 'Cairo, Arial',
            color: C(theme.stepDescColor || '#475569'),
            align: 'left', valign: 'middle', bold: true, isTextBox: true, rtlMode: false
          });
          if (showStepUrl && step.pageUrl) {
            var urlText = S((step.pageUrl || '').substring(0, 80));
            var urlOpts = {
              x: 2, y: 5.1, w: 7.5, h: 0.3,
              fontSize: 8, fontFace: 'Cairo, Arial',
              color: C(theme.stepDescColor || '#475569'),
              align: 'left', valign: 'middle', isTextBox: true, rtlMode: false
            };
            if (self._isExportWebUrl(step.pageUrl)) urlOpts.hyperlink = { url: S(step.pageUrl) };
            stepSlide.addText(urlText, urlOpts);
          }
        }
      }

      // ── CONCLUSION SLIDE ──
      if (theme.includeConclusion !== false) {
        this._pdfProgress(92, editorI18n('pptx_prog_concl'));
        var conclSlide = pptx.addSlide();
        conclSlide.background = { fill: C(theme.conclusionBg || '#ffffff') };

        var conclTitle = S(theme.conclusionTitle || editorI18n('conclusion_done_default'));
        T(conclSlide, conclTitle, {
          x: 2, y: 1.8, w: 6, h: 0.8,
          fontSize: 30, fontFace: 'Cairo, Arial',
          color: C(theme.conclusionTextColor || '#1e293b'),
          align: 'center', bold: true, isTextBox: true
        });

        var summaryText = theme.summaryText || '';
        if (!summaryText) summaryText = self._stripHtml(editorI18n('export_concl_summary', { n: steps.length }));
        else summaryText = summaryText.replace(/\{count\}/g, String(steps.length));
        T(conclSlide, S(summaryText), {
          x: 2, y: 2.7, w: 6, h: 0.8,
          fontSize: 14, fontFace: 'Cairo, Arial',
          color: C(theme.stepDescColor || '#475569'),
          align: 'center', isTextBox: true
        });

        if (theme.conclusionMessage) {
          var msgText = S(theme.conclusionMessage);
          T(conclSlide, msgText, {
            x: 2, y: 3.5, w: 6, h: 0.5,
            fontSize: 12, fontFace: 'Cairo, Arial',
            color: C(theme.stepDescColor || '#475569'),
            align: 'center', isTextBox: true
          });
        }

        if (theme.conclusionShowBrand !== false) {
          
        }
      }

      this._pdfProgress(95, editorI18n('pptx_prog_file'));
      await new Promise(function (r) { setTimeout(r, 50); });

      var fileName = (guide.name || 'guide') + '.pptx';
      await pptx.writeFile({ fileName: fileName });

      this._pdfProgress(100, editorI18n('pptx_prog_done_short'));
      this.showToast(editorI18n('toast_pptx_ok'), 'success');
    } catch (e) {
      console.error('[Steptut] PPTX export error:', e);
      this.showToast(editorI18n('toast_pptx_err', { error: e.message }), 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-file-earmark-slides"></i> ' + editorI18n('export_pptx_btn');
      setTimeout(function () { prog.style.display = 'none'; }, 1500);
    }
  }
});
