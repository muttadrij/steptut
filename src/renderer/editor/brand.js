/**
 * Steptut editor — Brand colour extraction from the logo (k-means) and palette application.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  // =====================
  // BRAND COLOR EXTRACTION (Advanced)
  // =====================

  extractColorsFromLogo(dataUrl) {
    if (!dataUrl) return;
    var self = this;
    var img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = function () {
      var canvas = document.createElement('canvas');
      var sz = Math.min(img.width, 200);
      var scale = sz / img.width;
      canvas.width = sz;
      canvas.height = Math.round(img.height * scale);
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      var pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      var points = [];
      for (var i = 0; i < pixels.length; i += 16) {
        var r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], a = pixels[i + 3];
        if (a < 128) continue;
        var lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 245 || lum < 10) continue;
        points.push([r, g, b]);
      }

      if (points.length < 10) {
        self.showToast(editorI18n('toast_logo_invalid'), 'error');
        return;
      }

      var clusters = self._kMeansColors(points, 5, 15);
      clusters.sort(function (a, b) { return b.count - a.count; });

      var palette = self._buildSmartPalette(clusters);
      self._showBrandPalettePanel(palette);
    };
    img.src = dataUrl;
  },

  _kMeansColors(points, k, iterations) {
    var centroids = [];
    var step = Math.max(1, Math.floor(points.length / k));
    for (var ci = 0; ci < k; ci++) centroids.push(points[Math.min(ci * step, points.length - 1)].slice());

    var assignments = new Array(points.length);
    for (var iter = 0; iter < iterations; iter++) {
      for (var pi = 0; pi < points.length; pi++) {
        var minDist = Infinity, best = 0;
        for (var ci2 = 0; ci2 < k; ci2++) {
          var dr = points[pi][0] - centroids[ci2][0];
          var dg = points[pi][1] - centroids[ci2][1];
          var db = points[pi][2] - centroids[ci2][2];
          var d = dr * dr + dg * dg + db * db;
          if (d < minDist) { minDist = d; best = ci2; }
        }
        assignments[pi] = best;
      }
      var sums = [], counts = [];
      for (var ci3 = 0; ci3 < k; ci3++) { sums.push([0, 0, 0]); counts.push(0); }
      for (var pi2 = 0; pi2 < points.length; pi2++) {
        var c = assignments[pi2];
        sums[c][0] += points[pi2][0]; sums[c][1] += points[pi2][1]; sums[c][2] += points[pi2][2];
        counts[c]++;
      }
      for (var ci4 = 0; ci4 < k; ci4++) {
        if (counts[ci4] > 0) {
          centroids[ci4] = [Math.round(sums[ci4][0] / counts[ci4]), Math.round(sums[ci4][1] / counts[ci4]), Math.round(sums[ci4][2] / counts[ci4])];
        }
      }
    }
    var result = [];
    for (var ci5 = 0; ci5 < k; ci5++) {
      var cnt = 0;
      for (var pi3 = 0; pi3 < assignments.length; pi3++) { if (assignments[pi3] === ci5) cnt++; }
      if (cnt > 0) result.push({ rgb: centroids[ci5], count: cnt });
    }
    return result;
  },

  _rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(function (x) { return Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0'); }).join('');
  },

  _hexToRgbArr(hex) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [99, 102, 241];
  },

  _luminance(r, g, b) {
    var a = [r, g, b].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  },

  _contrastRatio(hex1, hex2) {
    var c1 = this._hexToRgbArr(hex1), c2 = this._hexToRgbArr(hex2);
    var l1 = this._luminance(c1[0], c1[1], c1[2]);
    var l2 = this._luminance(c2[0], c2[1], c2[2]);
    var lighter = Math.max(l1, l2), darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
  },

  _wcagGrade(ratio) {
    if (ratio >= 7) return { label: 'AAA', cls: 'good' };
    if (ratio >= 4.5) return { label: 'AA', cls: 'ok' };
    if (ratio >= 3) return { label: 'AA-L', cls: 'warn' };
    return { label: 'Fail', cls: 'fail' };
  },

  _isLight(hex) {
    var c = this._hexToRgbArr(hex);
    return this._luminance(c[0], c[1], c[2]) > 0.35;
  },

  _bestTextOn(bgHex) {
    var c = this._hexToRgbArr(bgHex);
    var lum = this._luminance(c[0], c[1], c[2]);
    return lum > 0.35 ? '#1e293b' : '#ffffff';
  },

  _lighten(hex, amount) {
    var c = this._hexToRgbArr(hex);
    return this._rgbToHex(c[0] + (255 - c[0]) * amount, c[1] + (255 - c[1]) * amount, c[2] + (255 - c[2]) * amount);
  },

  _darken(hex, amount) {
    var c = this._hexToRgbArr(hex);
    return this._rgbToHex(c[0] * (1 - amount), c[1] * (1 - amount), c[2] * (1 - amount));
  },

  _colorDistance(hex1, hex2) {
    var a = this._hexToRgbArr(hex1), b = this._hexToRgbArr(hex2);
    return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]));
  },

  _buildSmartPalette(clusters) {
    var self = this;
    var allColors = clusters.map(function (c) {
      var hex = self._rgbToHex(c.rgb[0], c.rgb[1], c.rgb[2]);
      var lum = self._luminance(c.rgb[0], c.rgb[1], c.rgb[2]);
      return { hex: hex, rgb: c.rgb, count: c.count, lum: lum };
    });

    // Pick primary: most vivid non-gray color with decent count
    var candidates = allColors.filter(function (c) {
      var max = Math.max(c.rgb[0], c.rgb[1], c.rgb[2]);
      var min = Math.min(c.rgb[0], c.rgb[1], c.rgb[2]);
      var sat = max > 0 ? (max - min) / max : 0;
      return sat > 0.15 && c.lum > 0.03 && c.lum < 0.85;
    });
    if (candidates.length === 0) candidates = allColors;
    candidates.sort(function (a, b) {
      var satA = (Math.max(a.rgb[0], a.rgb[1], a.rgb[2]) - Math.min(a.rgb[0], a.rgb[1], a.rgb[2])) / Math.max(1, Math.max(a.rgb[0], a.rgb[1], a.rgb[2]));
      var satB = (Math.max(b.rgb[0], b.rgb[1], b.rgb[2]) - Math.min(b.rgb[0], b.rgb[1], b.rgb[2])) / Math.max(1, Math.max(b.rgb[0], b.rgb[1], b.rgb[2]));
      return (satB * 0.6 + b.count * 0.4 / allColors[0].count) - (satA * 0.6 + a.count * 0.4 / allColors[0].count);
    });
    var primary = candidates[0].hex;

    // Pick secondary: next most different color
    var secondary = null;
    for (var i = 0; i < allColors.length; i++) {
      if (self._colorDistance(primary, allColors[i].hex) > 60) {
        secondary = allColors[i].hex;
        break;
      }
    }
    if (!secondary) secondary = self._isLight(primary) ? self._darken(primary, 0.35) : self._lighten(primary, 0.35);

    // Generate derived colors
    var light = self._lighten(primary, 0.85);
    var dark = self._darken(primary, 0.6);
    var veryDark = self._darken(primary, 0.8);

    // Cover backgrounds: use dark variant for gradient
    var coverBg1 = veryDark;
    var coverBg2 = dark;
    if (self._isLight(primary)) {
      coverBg1 = self._darken(primary, 0.75);
      coverBg2 = self._darken(secondary || primary, 0.55);
    }

    // Check cover text contrast
    var titleOnCover = '#ffffff';
    var ratioWhiteOnCover = self._contrastRatio(titleOnCover, coverBg1);
    if (ratioWhiteOnCover < 4.5) titleOnCover = '#f8fafc';

    var subOnCover = self._lighten(primary, 0.5);
    if (self._contrastRatio(subOnCover, coverBg1) < 3) subOnCover = '#94a3b8';

    return {
      primary: primary,
      secondary: secondary,
      light: light,
      dark: dark,
      coverBg1: coverBg1,
      coverBg2: coverBg2,
      coverTitle: titleOnCover,
      coverSub: subOnCover,
      allExtracted: allColors.slice(0, 5).map(function (c) { return c.hex; })
    };
  },

  _showBrandPalettePanel(palette) {
    var self = this;
    var panel = document.getElementById('brandPalettePanel');
    var swatches = document.getElementById('brandPaletteSwatches');
    var contrastEl = document.getElementById('brandPaletteContrast');
    if (!panel || !swatches) return;

    // Build swatches
    var swatchHtml = '';
    var labels = [editorI18n('brand_sw_1'), editorI18n('brand_sw_2'), editorI18n('brand_sw_3'), editorI18n('brand_sw_4'), editorI18n('brand_sw_5')];
    var colors = [palette.primary, palette.secondary, palette.coverBg1, palette.coverBg2, palette.light];
    for (var i = 0; i < colors.length; i++) {
      var txtColor = self._isLight(colors[i]) ? '#1e293b' : '#ffffff';
      swatchHtml += '<div style="flex:1; height:40px; border-radius:8px; background:' + colors[i] + '; display:flex; align-items:center; justify-content:center; font-size:8px; font-weight:700; color:' + txtColor + '; cursor:pointer; transition:transform .15s; border:1px solid rgba(255,255,255,0.1);" title="' + labels[i] + ': ' + colors[i] + '" data-color="' + colors[i] + '">' + labels[i] + '</div>';
    }
    swatches.innerHTML = swatchHtml;

    // Contrast info
    var ratio = self._contrastRatio(palette.coverTitle, palette.coverBg1);
    var grade = self._wcagGrade(ratio);
    var gradeColors = { good: '#22c55e', ok: '#eab308', warn: '#f97316', fail: '#ef4444' };
    contrastEl.innerHTML = '<span style="color:rgba(255,255,255,0.4);">' + editorI18n('brand_contrast_lbl') + '</span>' +
      '<span style="color:' + gradeColors[grade.cls] + '; font-weight:700;">' + ratio.toFixed(1) + ':1 (' + grade.label + ')</span>' +
      '<span style="color:rgba(255,255,255,0.3);"> — ' + (grade.cls === 'good' || grade.cls === 'ok' ? editorI18n('brand_read_good') : grade.cls === 'warn' ? editorI18n('brand_read_warn') : editorI18n('brand_read_bad')) + '</span>';

    // Show all extracted colors from logo
    var extractedHtml = '<div style="display:flex; gap:3px; margin-top:8px;">';
    extractedHtml += '<span style="font-size:9px; color:rgba(255,255,255,0.3); margin-left:6px;">' + editorI18n('brand_from_logo') + '</span>';
    palette.allExtracted.forEach(function (hex) {
      extractedHtml += '<div style="width:16px; height:16px; border-radius:4px; background:' + hex + '; border:1px solid rgba(255,255,255,0.15); cursor:pointer;" title="' + hex + '"></div>';
    });
    extractedHtml += '</div>';
    contrastEl.innerHTML += extractedHtml;

    panel.style.display = '';

    // Wire up buttons
    var applyFull = document.getElementById('brandApplyFull');
    var applyAccent = document.getElementById('brandApplyAccent');
    var closeBtn = document.getElementById('brandPaletteClose');

    // Assign (not add) handlers: re-opening the panel must not stack listeners from earlier palettes.
    applyFull.onclick = function () { self._applyBrandPalette(palette, true); };
    applyAccent.onclick = function () { self._applyBrandPalette(palette, false); };
    closeBtn.onclick = function () { panel.style.display = 'none'; };
  },

  _applyBrandPalette(palette, includeBackgrounds) {
    var self = this;
    var fire = function (id, val) {
      var el = document.getElementById(id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = !!val;
      else el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    // Always apply accent colors
    fire('pdfBrandColor', palette.primary);
    fire('pdfStepNumBg', palette.primary);

    if (includeBackgrounds) {
      // Cover
      fire('pdfCoverBg', palette.coverBg1);
      fire('pdfCoverBg2', palette.coverBg2);
      fire('pdfCoverTitleColor', palette.coverTitle);
      fire('pdfCoverSubColor', palette.coverSub);

      // Steps
      fire('pdfStepCardBg', '#ffffff');
      fire('pdfStepBorderColor', self._lighten(palette.primary, 0.82));
      fire('pdfStepImgBg', palette.light);
      fire('pdfStepTitleColor', self._darken(palette.primary, 0.65));

      // Conclusion
      fire('pdfConclusionBg', '#ffffff');
      fire('pdfConclusionTextColor', self._darken(palette.primary, 0.65));

      // Page background
      fire('pdfBgColor', '#ffffff');
      fire('pdfTextColor', self._darken(palette.primary, 0.7));
      fire('pdfStepDescColor', self._darken(palette.primary, 0.4));

      // Pattern auto-enable with brand color
      fire('pdfCoverPatternEnabled', true);
      fire('pdfCoverPatternColor', palette.primary);
      var coverPatPanel = document.getElementById('coverPatternSettings');
      if (coverPatPanel) coverPatPanel.style.display = '';
    }

    self.schedulePreviewUpdate();
    self.showToast(includeBackgrounds ? editorI18n('toast_brand_full') : editorI18n('toast_brand_accent'), 'success');
  }
});
