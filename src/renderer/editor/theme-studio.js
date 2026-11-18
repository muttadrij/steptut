/**
 * Steptut editor — Theme Studio: export settings, live preview, templates, fonts, logo, patterns.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  _openLogoModal() {
    // Sync current settings from Theme Studio to modal
    document.getElementById('logoModalPosition').value = document.getElementById('pdfLogoPosition').value;
    document.getElementById('logoModalStyle').value = document.getElementById('pdfLogoStyle').value;
    document.getElementById('logoModalSize').value = document.getElementById('pdfLogoSize').value;
    document.getElementById('logoModalSizeVal').textContent = document.getElementById('pdfLogoSize').value;
    this._updateLogoModalUI();
    this.showModal('logoModalOverlay');
  },

  _updateLogoModalUI() {
    var preview = document.getElementById('logoModalPreview');
    var currentSection = document.getElementById('logoCurrentSection');
    var removeBtn = document.getElementById('logoModalRemove');
    var uploadText = document.getElementById('logoModalUploadText');
    if (this._logoDataUrl) {
      preview.src = this._logoDataUrl;
      currentSection.style.display = 'block';
      removeBtn.style.display = 'inline-block';
      uploadText.textContent = editorI18n('upload_change_image');
    } else {
      currentSection.style.display = 'none';
      removeBtn.style.display = 'none';
      uploadText.textContent = editorI18n('upload_drop_hint');
    }
  },

  // =====================
  // LIVE PREVIEW
  // =====================
  initLivePreview() {
    var self = this;

    document.querySelectorAll('.preview-toggle').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.preview-toggle').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        self._previewMode = btn.dataset.preview;
        self.updateLivePreview();
      });
    });

    var modal = document.getElementById('pdfModalOverlay');
    if (modal) {
      var observer = new MutationObserver(function () {
        if (modal.classList.contains('show')) self.updateLivePreview();
      });
      observer.observe(modal, { attributes: true, attributeFilter: ['class'] });

      modal.addEventListener('input', function (e) {
        if (e.target.matches('input, textarea, select')) self.schedulePreviewUpdate();
      });
      modal.addEventListener('change', function (e) {
        if (e.target.matches('input, textarea, select')) self.schedulePreviewUpdate();
      });
      modal.addEventListener('click', function (e) {
        if (e.target.matches('.template-card, .template-card *')) {
          setTimeout(function () { self.updateLivePreview(); }, 50);
        }
      });
    }

    // Pattern toggle visibility + range value display
    this._initPatternToggle('pdfCoverPatternEnabled', 'coverPatternSettings', 'pdfCoverPatternOpacity', 'coverPatternOpacityVal', 'pdfCoverPatternScale', 'coverPatternScaleVal');
    this._initPatternToggle('pdfConclPatternEnabled', 'conclPatternSettings', 'pdfConclPatternOpacity', 'conclPatternOpacityVal', 'pdfConclPatternScale', 'conclPatternScaleVal');

    // Logo size sliders + status hints
    this._initLogoRangeDisplay('pdfCoverLogoSize', 'coverLogoSizeVal');
    this._initLogoRangeDisplay('pdfConclLogoSize', 'conclLogoSizeVal');
    this._updateLogoStatusHints();

    // Preview zoom controls
    this._previewZoom = 1;
    var zoomIn = document.getElementById('previewZoomIn');
    var zoomOut = document.getElementById('previewZoomOut');
    var zoomReset = document.getElementById('previewZoomReset');
    var iframeEl = document.getElementById('livePreviewFrame');
    if (zoomIn && zoomOut && zoomReset && iframeEl) {
      zoomIn.addEventListener('click', function () {
        self._previewZoom = Math.min(2, self._previewZoom + 0.15);
        iframeEl.style.transform = 'scale(' + self._previewZoom + ')';
        zoomReset.textContent = Math.round(self._previewZoom * 100) + '%';
      });
      zoomOut.addEventListener('click', function () {
        self._previewZoom = Math.max(0.4, self._previewZoom - 0.15);
        iframeEl.style.transform = 'scale(' + self._previewZoom + ')';
        zoomReset.textContent = Math.round(self._previewZoom * 100) + '%';
      });
      zoomReset.addEventListener('click', function () {
        self._previewZoom = 1;
        iframeEl.style.transform = 'scale(1)';
        zoomReset.textContent = '100%';
      });
    }
  },

  _initPatternToggle(checkboxId, settingsId, opacityId, opacityValId, scaleId, scaleValId) {
    var self = this;
    var cb = document.getElementById(checkboxId);
    var panel = document.getElementById(settingsId);
    var opSlider = document.getElementById(opacityId);
    var opVal = document.getElementById(opacityValId);
    var scSlider = document.getElementById(scaleId);
    var scVal = document.getElementById(scaleValId);
    if (cb && panel) {
      cb.addEventListener('change', function () {
        panel.style.display = cb.checked ? '' : 'none';
        self.schedulePreviewUpdate();
      });
    }
    if (opSlider && opVal) {
      opSlider.addEventListener('input', function () { opVal.textContent = opSlider.value + '%'; });
    }
    if (scSlider && scVal) {
      scSlider.addEventListener('input', function () { scVal.textContent = scSlider.value + 'px'; });
    }
  },

  _initLogoRangeDisplay(sliderId, valId) {
    var slider = document.getElementById(sliderId);
    var valEl = document.getElementById(valId);
    if (slider && valEl) {
      slider.addEventListener('input', function () { valEl.textContent = slider.value + 'px'; });
    }
  },

  _updateLogoStatusHints() {
    var hasLogo = !!this._logoDataUrl;
    var coverStatus = document.getElementById('coverLogoStatus');
    var conclStatus = document.getElementById('conclLogoStatus');
    if (coverStatus) {
      coverStatus.innerHTML = hasLogo
        ? '<i class="bi bi-check-circle-fill" style="color:#22c55e;"></i> ' + editorI18n('logo_inline_uploaded')
        : editorI18n('logo_inline_missing');
    }
    if (conclStatus) {
      conclStatus.innerHTML = hasLogo
        ? '<i class="bi bi-check-circle-fill" style="color:#22c55e;"></i> ' + editorI18n('logo_inline_uploaded')
        : editorI18n('logo_inline_missing');
    }
  },

  schedulePreviewUpdate() {
    var self = this;
    clearTimeout(this._previewTimer);
    this._previewTimer = setTimeout(function () { self.updateLivePreview(); }, 80);
  },

  updateLivePreview() {
    var iframe = document.getElementById('livePreviewFrame');
    if (!iframe || !this.guide) return;

    var theme = this.gatherThemeConfig();
    var g = this.guide;
    var previewSteps = g.steps || [];
    var mode = this._previewMode;

    var isRtlUi = !window.AppI18n || AppI18n.currentLang !== 'en';
    var previewDir = isRtlUi ? 'rtl' : 'ltr';
    var html = '<!DOCTYPE html><html dir="' + previewDir + '"><head><meta charset="utf-8">';
    html += '<style>*{margin:0;padding:0;box-sizing:border-box;}body{font-family:"' + (theme.fontFamily || 'Cairo') +
      '",sans-serif;overflow:auto;direction:' + previewDir + ';}';

    if (mode === 'cover') {
      var coverBg1 = theme.coverBg || '#0f172a';
      var coverBg2 = theme.coverBg2 || '#334155';
      var brandC = theme.brandColor || '#6366f1';
      html += '.cover{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px 30px;text-align:center;position:relative;overflow:hidden;' +
        'background:linear-gradient(135deg,' + coverBg1 + ',' + coverBg2 + ');color:' + (theme.coverTitleColor || '#fff') + ';}' +
        '.pattern-overlay{position:absolute;top:0;left:0;right:0;bottom:0;pointer-events:none;z-index:0;}' +
        '.deco-circle{position:absolute;border-radius:50%;pointer-events:none;}' +
        '.content{position:relative;z-index:1;}' +
        '.badge{display:inline-flex;align-items:center;gap:8px;padding:6px 18px;border-radius:100px;font-size:12px;font-weight:700;margin-bottom:20px;' +
        'background:' + brandC + '20;color:' + brandC + ';}' +
        '.badge-dot{width:7px;height:7px;border-radius:50%;background:' + brandC + ';}' +
        '.title{font-size:28px;font-weight:900;margin-bottom:10px;line-height:1.3;}' +
        '.subtitle{font-size:15px;color:' + (theme.coverSubColor || '#94a3b8') + ';margin-bottom:20px;}' +
        '.divider{width:50px;height:3px;background:linear-gradient(90deg,' + brandC + ',' + this.adjustColor(brandC, -25) + ');border-radius:3px;margin:0 auto 20px;}' +
        '.stats{display:flex;gap:40px;justify-content:center;}' +
        '.stat-num{font-size:30px;font-weight:800;color:' + brandC + ';line-height:1;}' +
        '.stat-label{font-size:12px;color:' + (theme.coverSubColor || '#94a3b8') + ';margin-top:4px;}' +
        '.brand{position:absolute;bottom:16px;font-size:10px;opacity:0.35;z-index:1;}' +
        '.cover-logo-pos{z-index:2;pointer-events:none;}' +
        '.cover-logo-pos.top-center{position:absolute;top:20px;left:50%;transform:translateX(-50%);}' +
        '.cover-logo-pos.top-right{position:absolute;top:20px;right:20px;}' +
        '.cover-logo-pos.top-left{position:absolute;top:20px;left:20px;}' +
        '.cover-logo-pos.above-title{margin-bottom:18px;}' +
        '.cover-logo-pos img{object-fit:contain;border-radius:8px;filter:drop-shadow(0 2px 8px rgba(0,0,0,0.2));}' +
        '</style></head><body><div class="cover">';
      html += '<div class="deco-circle" style="top:-80px;right:-80px;width:280px;height:280px;background:' + brandC + ';opacity:0.08;"></div>';
      html += '<div class="deco-circle" style="bottom:-60px;left:-60px;width:200px;height:200px;background:' + brandC + ';opacity:0.06;"></div>';
      if (theme.coverPatternEnabled) {
        var pSvg = this._generatePatternSvg(theme.coverPatternType, theme.coverPatternColor, theme.coverPatternOpacity, theme.coverPatternScale);
        html += '<div class="pattern-overlay" style="background-image:url(\'data:image/svg+xml,' + encodeURIComponent(pSvg) + '\');background-repeat:repeat;background-size:' + theme.coverPatternScale + 'px ' + theme.coverPatternScale + 'px;"></div>';
      }
      // Logo on cover (absolute positions)
      var coverLogoSrc = (theme.coverShowLogo !== false && theme.logoDataUrl) ? theme.logoDataUrl : null;
      var cLogoPos = theme.coverLogoPosition || 'top-center';
      var cLogoSz = theme.coverLogoSize || 70;
      if (coverLogoSrc && cLogoPos !== 'above-title') {
        html += '<div class="cover-logo-pos ' + cLogoPos + '"><img src="' + coverLogoSrc + '" style="height:' + cLogoSz + 'px;"></div>';
      }
      html += '<div class="content">';
      // Logo above title (inline in content flow)
      if (coverLogoSrc && cLogoPos === 'above-title') {
        html += '<div class="cover-logo-pos above-title"><img src="' + coverLogoSrc + '" style="height:' + cLogoSz + 'px;"></div>';
      }
      if (theme.coverShowBadge !== false) html += '<div class="badge"><div class="badge-dot"></div>' + this.esc(theme.coverBadge || editorI18n('default_interactive_badge')) + '</div>';
      html += '<div class="title">' + this.esc(theme.coverTitle || g.name || editorI18n('default_guide_heading')) + '</div>';
      if (theme.coverSubtitle) html += '<div class="subtitle">' + this.esc(theme.coverSubtitle) + '</div>';
      if (theme.coverShowDivider !== false) html += '<div class="divider"></div>';
      if (theme.coverShowStats !== false) {
        html += '<div class="stats"><div style="text-align:center;"><div class="stat-num">' + previewSteps.length + '</div><div class="stat-label">' + editorI18n('stat_steps_label') + '</div></div></div>';
      }
      
      html += '</div></div>';
    } else if (mode === 'step') {
      var sBrand = theme.brandColor || '#6366f1';
      var sCardBg = theme.stepCardBg || '#ffffff';
      var sBorder = theme.stepBorderColor || '#e2e8f0';
      var sImgBg = theme.stepImgBg || '#f8fafc';
      var sNumBg = theme.stepNumBg || sBrand;
      var sNumShape = theme.stepNumShape || 'rounded';
      var sNumRadius = sNumShape === 'circle' ? '50%' : sNumShape === 'rounded' ? '10px' : sNumShape === 'pill' ? '100px' : '0';
      var sRadius = theme.stepRadius || '12px';
      var sTitleColor = theme.stepTitleColor || '#1e293b';
      var sDescColor = theme.stepDescColor || '#475569';
      var sPageBg = theme.bgColor || '#ffffff';

      html += 'body{background:' + sPageBg + ';padding:20px;}' +
        '.step-card{background:' + sCardBg + ';border:2px solid ' + sBorder + ';border-radius:' + sRadius + ';padding:20px;box-shadow:0 2px 8px rgba(0,0,0,0.04);}' +
        '.step-header{display:flex;align-items:center;gap:12px;margin-bottom:14px;}' +
        '.step-num{width:36px;height:36px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;flex-shrink:0;' +
        'background:' + (sNumShape === 'none' ? 'transparent' : sNumBg) + ';color:' + (sNumShape === 'none' ? sNumBg : this._bestTextOn(sNumBg)) + ';' +
        'border-radius:' + sNumRadius + ';' + (sNumShape !== 'none' ? 'box-shadow:0 3px 10px ' + sNumBg + '40;' : 'font-size:22px;') + '}' +
        '.step-title{font-size:15px;font-weight:700;color:' + sTitleColor + ';line-height:1.3;}' +
        '.step-img-wrap{position:relative;background:' + sImgBg + ';border:1px solid ' + sBorder + ';border-radius:calc(' + sRadius + ' - 4px);padding:10px;margin-bottom:10px;}' +
        '.step-img{width:100%;border-radius:4px;display:block;}' +
        '.step-logo{position:absolute;z-index:5;pointer-events:none;}' +
        '.step-logo.top-right{top:16px;right:16px;}' +
        '.step-logo.top-left{top:16px;left:16px;}' +
        '.step-logo.bottom-right{bottom:16px;right:16px;}' +
        '.step-logo.bottom-left{bottom:16px;left:16px;}' +
        '.step-logo.top-center{top:16px;left:50%;transform:translateX(-50%);}' +
        '.step-logo.bottom-center{bottom:16px;left:50%;transform:translateX(-50%);}' +
        '.step-logo img{object-fit:contain;border-radius:6px;opacity:0.85;filter:drop-shadow(0 1px 4px rgba(0,0,0,0.15));}' +
        '.step-footer{display:flex;justify-content:space-between;align-items:center;font-size:10px;color:' + sDescColor + ';opacity:0.7;padding-top:10px;border-top:1px solid ' + sBorder + ';}' +
        '.step-footer .dot{width:5px;height:5px;background:' + sBrand + ';border-radius:50%;display:inline-block;margin-left:5px;}' +
        '</style></head><body>';
      var previewStep = previewSteps[0];
      var stepLogoSrc = theme.logoDataUrl || null;
      var stepLogoPos = theme.logoPosition || 'top-right';
      var stepLogoSz = theme.logoSize || 60;
      if (previewStep) {
        html += '<div class="step-card">';
        html += '<div class="step-header">';
        if (theme.includeStepNumbers) html += '<div class="step-num">1</div>';
        html += '<div class="step-title">' + this.esc(previewStep.title || editorI18n('preview_step_fallback')) + '</div></div>';
        if (previewStep.screenshot) {
          html += '<div class="step-img-wrap"><img class="step-img" src="' + previewStep.screenshot + '">';
          if (stepLogoSrc) {
            html += '<div class="step-logo ' + stepLogoPos + '"><img src="' + stepLogoSrc + '" style="height:' + stepLogoSz + 'px;width:' + stepLogoSz + 'px;"></div>';
          }
          html += '</div>';
        }
        if (theme.includeFooter) {
          html += '<div class="step-footer"><span>' + (theme.includeStepUrl ? this.esc(previewStep.pageUrl || '') : '') + '</span><span style="display:flex;align-items:center;font-weight:600;"><span class="dot"></span> 1 / ' + previewSteps.length + '</span></div>';
        }
        html += '</div>';
      }
    } else {
      var conclBgC = theme.conclusionBg || '#ffffff';
      var conclText = theme.conclusionTextColor || '#1e293b';
      var brandConcl = theme.brandColor || '#6366f1';
      html += '.concl{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:40px 30px;text-align:center;position:relative;overflow:hidden;' +
        'background:' + (theme.bgColor || '#ffffff') + ';color:' + conclText + ';}' +
        '.pattern-overlay{position:absolute;top:0;left:0;right:0;bottom:0;pointer-events:none;z-index:0;}' +
        '.card{position:relative;z-index:1;background:' + conclBgC + ';border-radius:16px;padding:40px 30px;box-shadow:0 12px 30px rgba(0,0,0,0.07);border:1px solid #e2e8f0;max-width:380px;width:100%;}' +
        '.icon{font-size:44px;margin-bottom:14px;}' +
        '.title{font-size:22px;font-weight:800;margin-bottom:10px;color:' + conclText + ';}' +
        '.msg{font-size:13px;color:#64748b;line-height:1.6;}' +
        '.brand-tag{display:inline-flex;align-items:center;gap:6px;margin-top:20px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;}' +
        '.brand-icon{width:20px;height:20px;background:linear-gradient(135deg,' + brandConcl + ',' + this.adjustColor(brandConcl, -25) + ');border-radius:5px;display:flex;align-items:center;justify-content:center;color:white;font-weight:800;font-size:8px;}' +
        '.concl-logo{z-index:2;pointer-events:none;}' +
        '.concl-logo.above-icon{margin-bottom:14px;}' +
        '.concl-logo.below-brand{margin-top:16px;}' +
        '.concl-logo.top-right{position:absolute;top:20px;right:20px;}' +
        '.concl-logo.top-left{position:absolute;top:20px;left:20px;}' +
        '.concl-logo img{object-fit:contain;border-radius:8px;filter:drop-shadow(0 2px 6px rgba(0,0,0,0.1));}' +
        '</style></head><body><div class="concl">';
      if (theme.conclPatternEnabled) {
        var cpSvg = this._generatePatternSvg(theme.conclPatternType, theme.conclPatternColor, theme.conclPatternOpacity, theme.conclPatternScale);
        html += '<div class="pattern-overlay" style="background-image:url(\'data:image/svg+xml,' + encodeURIComponent(cpSvg) + '\');background-repeat:repeat;background-size:' + theme.conclPatternScale + 'px ' + theme.conclPatternScale + 'px;"></div>';
      }
      var conclLogoSrc = (theme.conclShowLogo && theme.logoDataUrl) ? theme.logoDataUrl : null;
      var clPos = theme.conclLogoPosition || 'above-icon';
      var clSz = theme.conclLogoSize || 50;
      // Absolute positioned logo (top-right / top-left)
      if (conclLogoSrc && (clPos === 'top-right' || clPos === 'top-left')) {
        html += '<div class="concl-logo ' + clPos + '"><img src="' + conclLogoSrc + '" style="height:' + clSz + 'px;"></div>';
      }
      html += '<div class="card">';
      // Logo above icon (inside card flow)
      if (conclLogoSrc && clPos === 'above-icon') {
        html += '<div class="concl-logo above-icon"><img src="' + conclLogoSrc + '" style="height:' + clSz + 'px;"></div>';
      }
      html += '<div class="icon">' + (theme.conclusionIcon || '✅') + '</div>';
      html += '<div class="title">' + this.esc(theme.conclusionTitle || editorI18n('conclusion_done_default')) + '</div>';
      if (theme.includeSummary && theme.conclusionShowSummary !== false) {
        var summaryText = (theme.summaryText || editorI18n('default_summary_ar_style')).replace(/\{count\}/g, previewSteps.length);
        html += '<div class="msg">' + this.esc(summaryText) + '</div>';
      }
      if (theme.conclusionMessage) html += '<div class="msg" style="margin-top:8px;">' + this.esc(theme.conclusionMessage) + '</div>';
      
      // Logo below brand (inside card, at bottom)
      if (conclLogoSrc && clPos === 'below-brand') {
        html += '<div class="concl-logo below-brand"><img src="' + conclLogoSrc + '" style="height:' + clSz + 'px;"></div>';
      }
      html += '</div></div>';
    }

    html += '</body></html>';
    iframe.srcdoc = html;
  },

  // =====================
  // TEMPLATE GALLERY
  // =====================
  initTemplateGallery() {
    var self = this;
    var container = document.getElementById('templateGalleryInner');
    if (!container || typeof SteptutTemplates === 'undefined') return;

    SteptutTemplates.forEach(function (tpl) {
      var card = document.createElement('div');
      card.className = 'template-card';
      card.dataset.templateId = tpl.id;
      card.innerHTML = '<div class="template-card-preview" style="background:' + tpl.colors.bg +
        ';color:' + tpl.colors.text + ';border-bottom:3px solid ' + tpl.colors.fg + ';">' +
        'Aa</div><div class="template-card-name">' + (window.AppI18n && AppI18n.currentLang === 'en' ? (tpl.name || tpl.nameAr) : (tpl.nameAr || tpl.name)) + '</div>';
      card.addEventListener('click', function () {
        container.querySelectorAll('.template-card').forEach(function (c) { c.classList.remove('active'); });
        card.classList.add('active');
        self.applyTemplate(tpl);
      });
      container.appendChild(card);
    });
  },

  applyTemplate(tpl) {
    var cfg = tpl.config;
    for (var key in cfg) {
      var el = document.getElementById(key);
      if (!el) continue;
      if (el.type === 'checkbox') {
        el.checked = !!cfg[key];
      } else if (el.type === 'color') {
        el.value = cfg[key];
      } else if (el.type === 'range') {
        el.value = cfg[key];
        var valEl = document.getElementById(key + 'Val');
        if (valEl) valEl.textContent = cfg[key] + 'px';
      } else if (el.type === 'hidden') {
        el.value = cfg[key];
        if (key === 'pdfFont') {
          var preview = document.getElementById('fontDropdownPreview');
          if (preview) {
            preview.textContent = cfg[key];
            preview.style.fontFamily = cfg[key];
          }
        }
      } else {
        el.value = cfg[key];
      }
    }

    var shapeSelect = document.getElementById('pdfStepNumShape');
    if (shapeSelect && cfg.pdfStepNumShape) {
      shapeSelect.value = cfg.pdfStepNumShape;
    }

    this.showToast(editorI18n('toast_template_applied', { name: (window.AppI18n && AppI18n.currentLang === 'en' ? tpl.name : tpl.nameAr) }), 'success');
  },

  // =====================
  // FONT DROPDOWN (with queryLocalFonts API)
  // =====================
  initFontDropdown() {
    var self = this;
    this._fontCache = null;

    var googleArabicFonts = [
      'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Almarai', 'IBM Plex Sans Arabic',
      'Noto Kufi Arabic', 'El Messiri', 'Amiri', 'Reem Kufi', 'Changa',
      'Mada', 'Readex Pro', 'Rubik', 'Scheherazade New', 'Aref Ruqaa',
      'Lateef', 'Markazi Text', 'Harmattan'
    ];

    var list = document.getElementById('fontDropdownList');
    var trigger = document.getElementById('fontDropdownTrigger');
    var menu = document.getElementById('fontDropdownMenu');
    var search = document.getElementById('fontDropdownSearch');
    var preview = document.getElementById('fontDropdownPreview');
    var hiddenInput = document.getElementById('pdfFont');
    var dropdown = document.getElementById('fontDropdown');

    function buildFontGroups(systemFonts) {
      var groups = [
        { group: editorI18n('font_group_google_arabic'), items: googleArabicFonts.map(function (f) { return { value: f, label: f }; }) }
      ];
      if (systemFonts && systemFonts.length > 0) {
        var googleSet = {};
        googleArabicFonts.forEach(function (f) { googleSet[f.toLowerCase()] = true; });
        var filtered = systemFonts.filter(function (f) { return !googleSet[f.toLowerCase()]; });
        groups.push({ group: editorI18n('font_group_system_count', { n: filtered.length }), items: filtered.map(function (f) { return { value: f, label: f }; }) });
      } else {
        groups.push({
          group: editorI18n('font_group_system'), items: [
            { value: 'system-ui', label: editorI18n('font_system_default') },
            { value: 'Arial', label: 'Arial' }, { value: 'Tahoma', label: 'Tahoma' },
            { value: 'Verdana', label: 'Verdana' }, { value: 'Segoe UI', label: 'Segoe UI' },
            { value: 'Georgia', label: 'Georgia' }, { value: 'Times New Roman', label: 'Times New Roman' },
            { value: 'Courier New', label: 'Courier New' }, { value: 'Trebuchet MS', label: 'Trebuchet MS' },
            { value: 'Helvetica Neue', label: 'Helvetica Neue' }, { value: 'Roboto', label: 'Roboto' }
          ]
        });
      }
      groups.push({ group: editorI18n('font_group_custom'), items: [{ value: 'custom', label: editorI18n('font_custom_entry') }] });
      return groups;
    }

    function renderList(groups, filter) {
      var html = '';
      var lf = (filter || '').toLowerCase();
      groups.forEach(function (group) {
        var filtered = group.items.filter(function (f) {
          if (!lf) return true;
          return f.value.toLowerCase().indexOf(lf) !== -1 || f.label.toLowerCase().indexOf(lf) !== -1;
        });
        if (filtered.length === 0) return;
        html += '<div class="font-group-label">' + group.group + '</div>';
        filtered.forEach(function (f) {
          var fontStyle = (f.value !== 'custom' && f.value !== 'system-ui') ? ' style="font-family:\'' + f.value + '\'"' : '';
          var isActive = hiddenInput.value === f.value ? ' active' : '';
          html += '<div class="font-option' + isActive + '" data-value="' + f.value + '"' + fontStyle + '>' + f.label + '</div>';
        });
      });
      if (!html) html = '<div style="padding:16px;text-align:center;color:#94a3b8;font-size:13px;">' + editorI18n('font_no_results') + '</div>';
      list.innerHTML = html;
      list.querySelectorAll('.font-option').forEach(function (opt) {
        opt.addEventListener('click', function () {
          var val = opt.dataset.value;
          hiddenInput.value = val;
          if (val === 'custom') {
            document.getElementById('pdfCustomFont').style.display = 'block';
            document.getElementById('pdfCustomFontFile').style.display = 'block';
            preview.textContent = editorI18n('font_custom_label');
            preview.style.fontFamily = '';
          } else {
            document.getElementById('pdfCustomFont').style.display = 'none';
            document.getElementById('pdfCustomFontFile').style.display = 'none';
            preview.textContent = val === 'system-ui' ? editorI18n('font_system_short') : val;
            preview.style.fontFamily = val;
          }
          menu.classList.remove('show');
          dropdown.classList.remove('open');
        });
      });
    }

    async function loadAndRender(filter) {
      if (!self._fontCache) {
        try {
          if (window.queryLocalFonts) {
            var rawFonts = await window.queryLocalFonts();
            var familySet = {};
            rawFonts.forEach(function (f) { familySet[f.family] = true; });
            self._fontCache = Object.keys(familySet).sort(function (a, b) { return a.localeCompare(b); });
          }
        } catch (e) {
          self._fontCache = null;
        }
      }
      var groups = buildFontGroups(self._fontCache);
      renderList(groups, filter);
    }

    renderList(buildFontGroups(null), '');

    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      var isOpen = menu.classList.contains('show');
      menu.classList.toggle('show');
      dropdown.classList.toggle('open');
      if (!isOpen) {
        search.value = '';
        loadAndRender('');
        setTimeout(function () { search.focus(); }, 50);
      }
    });

    search.addEventListener('input', function () { loadAndRender(search.value); });
    search.addEventListener('click', function (e) { e.stopPropagation(); });

    var customFontFile = document.getElementById('pdfCustomFontFile');
    if (customFontFile) {
      customFontFile.addEventListener('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function (ev) {
          self._customFontDataUrl = ev.target.result;
          self.showToast(editorI18n('toast_custom_font_loaded'), 'success');
        };
        reader.readAsDataURL(file);
      });
    }

    document.addEventListener('click', function (e) {
      if (!e.target.closest('.font-dropdown')) {
        menu.classList.remove('show');
        dropdown.classList.remove('open');
      }
    });
  },

  // =====================
  // THEME CONFIG HELPERS
  // =====================
  getVal(id, def) {
    var el = document.getElementById(id);
    if (!el) return def;
    var v = el.value;
    return (v !== undefined && v !== null && v !== '') ? v : def;
  },

  getChecked(id, def) {
    var el = document.getElementById(id);
    return el ? el.checked : (def !== undefined ? def : true);
  },

  _generatePatternSvg(type, color, opacity, size) {
    var s = size || 30;
    var o = (opacity || 15) / 100;
    var c1 = color || '#818cf8';
    switch (type) {
      case 'dots':
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><circle cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + (s * 0.12) + '" fill="' + c1 + '" opacity="' + o + '"/></svg>';
      case 'grid':
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><path d="M ' + s + ' 0 L 0 0 0 ' + s + '" fill="none" stroke="' + c1 + '" stroke-width="1" opacity="' + o + '"/></svg>';
      case 'diagonal':
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><line x1="0" y1="' + s + '" x2="' + s + '" y2="0" stroke="' + c1 + '" stroke-width="1.5" opacity="' + o + '"/></svg>';
      case 'waves':
        var h = s / 2;
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><path d="M0 ' + h + ' Q' + (s / 4) + ' 0 ' + (s / 2) + ' ' + h + ' T' + s + ' ' + h + '" fill="none" stroke="' + c1 + '" stroke-width="1.5" opacity="' + o + '"/></svg>';
      case 'diamonds':
        var m = s / 2;
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><polygon points="' + m + ',0 ' + s + ',' + m + ' ' + m + ',' + s + ' 0,' + m + '" fill="none" stroke="' + c1 + '" stroke-width="1" opacity="' + o + '"/></svg>';
      case 'triangles':
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><polygon points="' + (s / 2) + ',0 ' + s + ',' + s + ' 0,' + s + '" fill="' + c1 + '" opacity="' + (o * 0.5) + '"/></svg>';
      case 'crosses':
        var cs = s * 0.3, cm = s / 2;
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><line x1="' + (cm - cs) + '" y1="' + cm + '" x2="' + (cm + cs) + '" y2="' + cm + '" stroke="' + c1 + '" stroke-width="1.5" opacity="' + o + '"/><line x1="' + cm + '" y1="' + (cm - cs) + '" x2="' + cm + '" y2="' + (cm + cs) + '" stroke="' + c1 + '" stroke-width="1.5" opacity="' + o + '"/></svg>';
      case 'hexagons':
        var r = s * 0.4, cx = s / 2, cy = s / 2;
        var pts = [];
        for (var i = 0; i < 6; i++) { var a = (Math.PI / 3) * i - Math.PI / 6; pts.push((cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1)); }
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><polygon points="' + pts.join(' ') + '" fill="none" stroke="' + c1 + '" stroke-width="1" opacity="' + o + '"/></svg>';
      case 'zigzag':
        var q = s / 4;
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><polyline points="0,' + (s * 0.7) + ' ' + q + ',' + (s * 0.3) + ' ' + (q * 2) + ',' + (s * 0.7) + ' ' + (q * 3) + ',' + (s * 0.3) + ' ' + s + ',' + (s * 0.7) + '" fill="none" stroke="' + c1 + '" stroke-width="1.5" opacity="' + o + '"/></svg>';
      case 'circles':
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><circle cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + (s * 0.35) + '" fill="none" stroke="' + c1 + '" stroke-width="1" opacity="' + o + '"/></svg>';
      case 'confetti':
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (s * 2) + '" height="' + (s * 2) + '">';
        var seed = s * 7;
        for (var ci = 0; ci < 8; ci++) { var px = ((seed * (ci + 1) * 13) % (s * 2)).toFixed(1); var py = ((seed * (ci + 1) * 17) % (s * 2)).toFixed(1); var rot = ((seed * (ci + 1) * 23) % 360).toFixed(0); svg += '<rect x="' + px + '" y="' + py + '" width="' + (s * 0.15) + '" height="' + (s * 0.06) + '" rx="1" fill="' + c1 + '" opacity="' + o + '" transform="rotate(' + rot + ' ' + px + ' ' + py + ')"/>'; }
        return svg + '</svg>';
      default:
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><circle cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + (s * 0.12) + '" fill="' + c1 + '" opacity="' + o + '"/></svg>';
    }
  },

  _patternOverlayHtml(type, color, opacity, scale) {
    var svg = this._generatePatternSvg(type, color, opacity, scale);
    var encoded = encodeURIComponent(svg);
    return '<div style="position:absolute;top:0;left:0;right:0;bottom:0;background-image:url(\'data:image/svg+xml,' + encoded + '\');background-repeat:repeat;background-size:' + scale + 'px ' + scale + 'px;pointer-events:none;z-index:0;"></div>';
  },

  _patternOverlayCss(type, color, opacity, scale) {
    var svg = this._generatePatternSvg(type, color, opacity, scale);
    var encoded = encodeURIComponent(svg);
    return 'background-image:url(\'data:image/svg+xml,' + encoded + '\');background-repeat:repeat;background-size:' + scale + 'px ' + scale + 'px;';
  },

  gatherThemeConfig() {
    var fontFamily = this.getVal('pdfFont', 'Cairo');
    if (fontFamily === 'custom') {
      var cf = this.getVal('pdfCustomFont', '');
      if (cf) fontFamily = cf;
      else fontFamily = 'Cairo';
    }

    return {
      themeType: this.getVal('pdfTheme', 'modern'),
      pageFormat: this.getVal('pdfFormat', 'portrait'),
      fontFamily: fontFamily,
      brandColor: this.getVal('pdfBrandColor', '#6366f1'),

      includeStepNumbers: this.getChecked('pdfIncludeStepNumbers', true),
      includeFooter: this.getChecked('pdfIncludeFooter', true),
      includeCover: this.getChecked('pdfIncludeCover', true),
      includeConclusion: this.getChecked('pdfIncludeConclusion', true),
      includeStepUrl: this.getChecked('pdfIncludeStepUrl', false),
      includeSummary: this.getChecked('pdfIncludeSummary', true),
      includeToc: this.getChecked('pdfIncludeToc', true),
      conclusionShowSummary: this.getChecked('pdfConclusionShowSummary', true),
      summaryText: this.getVal('pdfSummaryText', ''),

      coverTitle: this.getVal('pdfCoverTitle', '') || (this.guide ? this.guide.name : '') || editorI18n('pdf_default_cover_title'),
      coverSubtitle: this.getVal('pdfCoverSubtitle', ''),
      coverBadge: this.getVal('pdfCoverBadge', editorI18n('default_interactive_badge')),
      coverBg: this.getVal('pdfCoverBg', '#0f172a'),
      coverBg2: this.getVal('pdfCoverBg2', '#334155'),
      coverTitleColor: this.getVal('pdfCoverTitleColor', '#ffffff'),
      coverSubColor: this.getVal('pdfCoverSubColor', '#94a3b8'),
      coverShowBadge: this.getChecked('pdfCoverShowBadge', true),
      coverShowStats: this.getChecked('pdfCoverShowStats', true),
      coverShowBrand: this.getChecked('pdfCoverShowBrand', true),
      coverShowDivider: this.getChecked('pdfCoverShowDivider', true),

      stepCardBg: this.getVal('pdfStepCardBg', '#ffffff'),
      stepBorderColor: this.getVal('pdfStepBorderColor', '#e2e8f0'),
      stepTitleColor: this.getVal('pdfStepTitleColor', '#1e293b'),
      stepImgBg: this.getVal('pdfStepImgBg', '#f8fafc'),
      stepNumShape: this.getVal('pdfStepNumShape', 'rounded'),
      stepNumBg: this.getVal('pdfStepNumBg', '#6366f1'),
      stepRadius: this.getVal('pdfStepRadius', '12') + 'px',
      bgColor: this.getVal('pdfBgColor', '#ffffff'),
      textColor: this.getVal('pdfTextColor', '#0f172a'),
      stepDescColor: this.getVal('pdfStepDescColor', '#475569'),

      conclusionIcon: this.getVal('pdfConclusionIcon', '✅'),
      conclusionTitle: this.getVal('pdfConclusionTitle', editorI18n('conclusion_done_default')),
      conclusionMessage: this.getVal('pdfConclusionMessage', ''),
      conclusionBg: this.getVal('pdfConclusionBg', '#ffffff'),
      conclusionTextColor: this.getVal('pdfConclusionTextColor', '#1e293b'),
      conclusionShowBrand: this.getChecked('pdfConclusionShowBrand', true),

      // Logo / Watermark
      logoDataUrl: this._logoDataUrl || null,
      logoPosition: this.getVal('pdfLogoPosition', 'top-right'),
      logoStyle: this.getVal('pdfLogoStyle', 'glass'),
      logoSize: parseInt(this.getVal('pdfLogoSize', '60')),

      // Logo on Cover / Conclusion
      coverShowLogo: this.getChecked('pdfCoverShowLogo', true),
      coverLogoPosition: this.getVal('pdfCoverLogoPosition', 'top-center'),
      coverLogoSize: parseInt(this.getVal('pdfCoverLogoSize', '70')),
      conclShowLogo: this.getChecked('pdfConclShowLogo', false),
      conclLogoPosition: this.getVal('pdfConclLogoPosition', 'above-icon'),
      conclLogoSize: parseInt(this.getVal('pdfConclLogoSize', '50')),

      // Cover Pattern
      coverPatternEnabled: this.getChecked('pdfCoverPatternEnabled', false),
      coverPatternType: this.getVal('pdfCoverPatternType', 'waves'),
      coverPatternColor: this.getVal('pdfCoverPatternColor', '#818cf8'),
      coverPatternOpacity: parseInt(this.getVal('pdfCoverPatternOpacity', '15')),
      coverPatternScale: parseInt(this.getVal('pdfCoverPatternScale', '30')),

      // Conclusion Pattern
      conclPatternEnabled: this.getChecked('pdfConclPatternEnabled', false),
      conclPatternType: this.getVal('pdfConclPatternType', 'waves'),
      conclPatternColor: this.getVal('pdfConclPatternColor', '#818cf8'),
      conclPatternOpacity: parseInt(this.getVal('pdfConclPatternOpacity', '15')),
      conclPatternScale: parseInt(this.getVal('pdfConclPatternScale', '30'))
    };
  },

  // =====================
  // EXPORT PDF - jsPDF + html2canvas
  // =====================
  async openPdfModal() {
    if (!this.guide || !this.guide.steps.length) {
      await appAlert(editorI18n('alert_no_steps'), editorI18n('dialog_notice'));
      return;
    }

    document.getElementById('exportProgress').style.display = 'none';
    document.getElementById('progressBar').style.width = '0%';
    document.getElementById('progressBar').className = 'progress-fill';

    // Show/hide designer override notices
    var self = this;
    this.loadDesignerBlocks().then(function () {
      var coverNotice = document.getElementById('coverDesignerNotice');
      var conclNotice = document.getElementById('conclusionDesignerNotice');
      if (coverNotice) coverNotice.style.display = (self._designerCoverBlocks && self._designerCoverBlocks.length > 0) ? '' : 'none';
      if (conclNotice) conclNotice.style.display = (self._designerConclusionBlocks && self._designerConclusionBlocks.length > 0) ? '' : 'none';
    });

    this.showModal('pdfModalOverlay');
  }
});
