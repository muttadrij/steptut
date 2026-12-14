/**
 * Steptut editor — Sensitive-data detection (regex + OCR) and screenshot redaction.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  // =====================
  // AUTO-BLUR SENSITIVE DATA
  // =====================
  _sensitivePatterns() {
    return [
      // Relaxed patterns to handle OCR artifacts (extra spaces, misread chars)
      { name: 'email', regex: /[a-zA-Z0-9._%+\-]{2,}\s*@\s*[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g, label: editorI18n('pat_label_email') },
      // Phone numbers need at least one separator between digit groups, otherwise every order id,
      // timestamp and long number in a screenshot matched ("Order 45678901" was blurred as a phone).
      { name: 'phone', regex: /(?:\+\d{1,3}[\s.\-]?)?(?:\(\d{1,4}\)[\s.\-]?)?\d{2,4}(?:[\s.\-]\d{2,4}){1,3}/g, label: editorI18n('pat_label_phone') },
      { name: 'creditcard', regex: /\b(?:\d{4}[\s\-]?){3}\d{4}\b/g, label: editorI18n('pat_label_card') },
      { name: 'ip', regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, label: editorI18n('pat_label_ip') },
      { name: 'ssn', regex: /\b\d{3}[\s\-]\d{2}[\s\-]\d{4}\b/g, label: editorI18n('pat_label_ssn') },
      { name: 'password', regex: /(?:password|passwd|كلمة\s*(?:المرور|السر))\s*[:=]\s*\S+/gi, label: editorI18n('pat_label_password') },
      { name: 'secret', regex: /(?:api[_\-]?key|secret[_\-]?key|token|access[_\-]?key|bearer)\s*[:=]\s*\S+/gi, label: editorI18n('pat_label_secret') },
      { name: 'url_auth', regex: /https?:\/\/[^\s:]+:[^\s@]+@[^\s]+/gi, label: editorI18n('pat_label_urlauth') }
    ];
  },

  /** Reject phone-shaped matches that are really dates, money or versions. */
  _looksLikePhone(m) {
    var digits = String(m).replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) return false;
    // Without a leading + or parentheses, demand a full-length number: "Invoice 2026 0142" is not a phone.
    if (digits.length < 9 && !/[+(]/.test(m)) return false;
    if (/^\d{4}[\-\/.]\d{1,2}[\-\/.]\d{1,2}$/.test(m)) return false;
    if (/^\d{1,2}[\-\/.]\d{1,2}[\-\/.]\d{4}$/.test(m)) return false;
    if (/^\d+[.,]\d{2}$/.test(m)) return false;
    if (!/[\s()]/.test(m) && /^\d+([.\-]\d+)+$/.test(m)) return false;
    return true;
  },

  // Pre-process image for better OCR: returns TWO variants for dual-pass
  // [0] = contrast-boosted color, [1] = grayscale binary threshold
  _preprocessForOCR(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth;
        var h = img.naturalHeight;
        var scale = w < 1200 ? 2 : 1;
        var cw = w * scale;
        var ch = h * scale;

        // Variant 1: Contrast-boosted color
        var c1 = document.createElement('canvas');
        c1.width = cw; c1.height = ch;
        var ctx1 = c1.getContext('2d');
        ctx1.imageSmoothingEnabled = false;
        ctx1.drawImage(img, 0, 0, cw, ch);
        var d1 = ctx1.getImageData(0, 0, cw, ch);
        var p1 = d1.data;
        var factor = 1.5;
        for (var i = 0; i < p1.length; i += 4) {
          p1[i] = Math.min(255, Math.max(0, factor * (p1[i] - 128) + 128));
          p1[i + 1] = Math.min(255, Math.max(0, factor * (p1[i + 1] - 128) + 128));
          p1[i + 2] = Math.min(255, Math.max(0, factor * (p1[i + 2] - 128) + 128));
        }
        ctx1.putImageData(d1, 0, 0);
        var url1 = c1.toDataURL('image/png');

        // Variant 2: Grayscale + binary threshold
        var c2 = document.createElement('canvas');
        c2.width = cw; c2.height = ch;
        var ctx2 = c2.getContext('2d');
        ctx2.imageSmoothingEnabled = false;
        ctx2.drawImage(img, 0, 0, cw, ch);
        var d2 = ctx2.getImageData(0, 0, cw, ch);
        var p2 = d2.data;
        for (var j = 0; j < p2.length; j += 4) {
          var gray = 0.299 * p2[j] + 0.587 * p2[j + 1] + 0.114 * p2[j + 2];
          var bw = gray > 128 ? 255 : 0; // binary threshold
          p2[j] = bw; p2[j + 1] = bw; p2[j + 2] = bw;
        }
        ctx2.putImageData(d2, 0, 0);
        var url2 = c2.toDataURL('image/png');

        resolve({ variants: [url1, url2], width: cw, height: ch, scale: scale });
      };
      img.onerror = function () { resolve({ variants: [dataUrl], scale: 1 }); };
      img.src = dataUrl;
    });
  },

  async autoBlurSensitive() {
    await SteptutLibs.load('tesseract');
    if (!this.guide || !this.guide.steps.length) { this.showToast(editorI18n('err_no_steps'), 'error'); return; }

    var self = this;
    var patterns = this._sensitivePatterns();
    var textAffected = 0;
    var imgAffected = 0;
    var totalSteps = this.guide.steps.length;

    this.showToast(editorI18n('toast_ai_privacy_scan'), 'info');

    // Phase 1: Redact text fields
    for (var si = 0; si < totalSteps; si++) {
      var step = this.guide.steps[si];
      var textChanged = false;
      var textFields = [
        { key: 'title', val: step.title || '' },
        { key: 'pageUrl', val: step.pageUrl || '' },
        { key: 'description', val: step.description || '' }
      ];
      textFields.forEach(function (field) {
        if (!field.val) return;
        var original = field.val;
        var modified = original;
        patterns.forEach(function (pat) {
          try {
            var rx = new RegExp(pat.regex.source, pat.regex.flags);
            var matches = original.match(rx);
            if (matches) {
              matches.forEach(function (m) {
                if (pat.name === 'phone' && !self._looksLikePhone(m)) return;
                if (m.length > 4) {
                  modified = modified.replace(m, m.substring(0, 2) + '•••' + m.substring(m.length - 2));
                }
              });
            }
          } catch (e) { }
        });
        if (modified !== original) { step[field.key] = modified; textChanged = true; }
      });
      if (textChanged) textAffected++;
    }

    // Phase 2: OCR screenshots and blur sensitive regions
    if (typeof Tesseract !== 'undefined') {
      var worker = null;
      try {
        this.showToast(editorI18n('toast_ocr_scanning'), 'info');
        worker = await Tesseract.createWorker('eng+ara', 1, {
          logger: function (m) {
            if (m.status === 'recognizing text' && m.progress) {
              var navInfo = document.getElementById('navInfo');
              if (navInfo) navInfo.textContent = 'OCR: ' + Math.round(m.progress * 100) + '%';
            }
          }
        });
        // Set optimal parameters for sensitive data detection
        await worker.setParameters({
          tessedit_pageseg_mode: '3',   // Fully automatic page segmentation
          preserve_interword_spaces: '1' // Keep spaces for multi-word pattern matching
        });

        for (var si2 = 0; si2 < totalSteps; si2++) {
          var step2 = this.guide.steps[si2];
          if (!step2.screenshot) continue;

          var navInfo = document.getElementById('navInfo');
          if (navInfo) navInfo.textContent = editorI18n('toast_scanning_image', { cur: si2 + 1, total: totalSteps });

          try {
            // Dual-pass: pre-process returns [contrast, binary] variants
            var prepData = await self._preprocessForOCR(step2.screenshot);
            var sensitiveBoxes = [];

            for (var vi = 0; vi < prepData.variants.length; vi++) {
              var result = await worker.recognize(prepData.variants[vi]);
              prepData.variants[vi] = null; // Free memory
              var words = (result.data && result.data.words) || [];
              var imgW = result.data.width || prepData.width || 1;
              var imgH = result.data.height || prepData.height || 1;

              var ocrScale = prepData.scale || 1;
              words.forEach(function (word) {
                if (!word.text || word.text.length < 3) return;
                var matched = false;
                for (var pi = 0; pi < patterns.length; pi++) {
                  var rx = new RegExp(patterns[pi].regex.source, patterns[pi].regex.flags);
                  if (rx.test(word.text)) { matched = true; break; }
                }
                if (!matched || !word.bbox) return;
                sensitiveBoxes.push({
                  x0: word.bbox.x0 / ocrScale,
                  y0: word.bbox.y0 / ocrScale,
                  x1: word.bbox.x1 / ocrScale,
                  y1: word.bbox.y1 / ocrScale
                });
              });

              // Also check concatenated line text for multi-word patterns
              var lines = (result.data && result.data.lines) || [];
              lines.forEach(function (line) {
                if (!line.text) return;
                patterns.forEach(function (pat) {
                  var rx = new RegExp(pat.regex.source, pat.regex.flags);
                  var match;
                  while ((match = rx.exec(line.text)) !== null) {
                    if (pat.name === 'phone' && !self._looksLikePhone(match[0])) continue;
                    var matchStart = match.index;
                    var matchEnd = matchStart + match[0].length;
                    var charPos = 0;
                    var boxX0 = Infinity, boxY0 = Infinity, boxX1 = 0, boxY1 = 0;
                    (line.words || []).forEach(function (w) {
                      var wEnd = charPos + w.text.length;
                      if (wEnd > matchStart && charPos < matchEnd) {
                        boxX0 = Math.min(boxX0, w.bbox.x0);
                        boxY0 = Math.min(boxY0, w.bbox.y0);
                        boxX1 = Math.max(boxX1, w.bbox.x1);
                        boxY1 = Math.max(boxY1, w.bbox.y1);
                      }
                      charPos = wEnd + 1;
                    });
                    if (boxX0 < Infinity) {
                      var ls = prepData.scale || 1;
                      sensitiveBoxes.push({ x0: boxX0 / ls, y0: boxY0 / ls, x1: boxX1 / ls, y1: boxY1 / ls });
                    }
                  }
                });
              });
            }

            if (sensitiveBoxes.length > 0) {
              await self._ocrBlurBoxes(step2, sensitiveBoxes);
              imgAffected++;
            }
          } catch (ocrErr) {
            console.warn('[OCR] Error on step ' + (si2 + 1) + ':', ocrErr);
          }
        }
        await worker.terminate();
      } catch (initErr) {
        console.error('[OCR] Tesseract init failed:', initErr);
        this.showToast(editorI18n('toast_ocr_load_fail', { error: initErr.message || initErr }), 'error');
        if (worker) try { await worker.terminate(); } catch (e) { }
      }
      var navInfo2 = document.getElementById('navInfo');
      if (navInfo2) navInfo2.textContent = '';
    }

    if (textAffected > 0 || imgAffected > 0) {
      this.pushHistory();
      this.render();
      this.saveGuide(true);
      var msg = '';
      if (textAffected > 0) msg += editorI18n('msg_redacted_text_steps', { n: textAffected });
      if (imgAffected > 0) msg += editorI18n('msg_redacted_image_steps', { n: imgAffected });
      this.showToast(msg, 'success');
    } else {
      this.showToast(editorI18n('msg_no_sensitive_found'), 'info');
    }
  },

  async _ocrBlurBoxes(step, boxes) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        var padding = 4;
        var blurSize = 10;

        boxes.forEach(function (box) {
          if (!box || ![box.x0, box.y0, box.x1, box.y1].every(isFinite)) return;
          var bx = Math.max(0, Math.floor(box.x0 - padding));
          var by = Math.max(0, Math.floor(box.y0 - padding));
          var bw = Math.max(1, Math.ceil((box.x1 - box.x0) + padding * 2));
          var bh = Math.max(1, Math.ceil((box.y1 - box.y0) + padding * 2));
          bw = Math.min(canvas.width - bx, bw);
          bh = Math.min(canvas.height - by, bh);
          if (bw <= 0 || bh <= 0) return;
          bx = Math.round(bx); by = Math.round(by);
          bw = Math.round(bw); bh = Math.round(bh);

          var regionData = ctx.getImageData(bx, by, bw, bh);
          var d = regionData.data;
          for (var py = 0; py < bh; py += blurSize) {
            for (var px = 0; px < bw; px += blurSize) {
              var r = 0, g = 0, b = 0, count = 0;
              for (var dy = 0; dy < blurSize && py + dy < bh; dy++) {
                for (var dx = 0; dx < blurSize && px + dx < bw; dx++) {
                  var idx = ((py + dy) * bw + (px + dx)) * 4;
                  r += d[idx]; g += d[idx + 1]; b += d[idx + 2]; count++;
                }
              }
              r = Math.round(r / count); g = Math.round(g / count); b = Math.round(b / count);
              for (var dy2 = 0; dy2 < blurSize && py + dy2 < bh; dy2++) {
                for (var dx2 = 0; dx2 < blurSize && px + dx2 < bw; dx2++) {
                  var idx2 = ((py + dy2) * bw + (px + dx2)) * 4;
                  d[idx2] = r; d[idx2 + 1] = g; d[idx2 + 2] = b;
                }
              }
            }
          }
          ctx.putImageData(regionData, bx, by);

          ctx.fillStyle = 'rgba(239,68,68,0.15)';
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
          ctx.setLineDash([]);
        });

        step.screenshot = canvas.toDataURL('image/png');
        step.annotatedScreenshot = '';
        resolve();
      };
      img.onerror = function () { resolve(); };
      img.src = step.screenshot;
    });
  }
});
