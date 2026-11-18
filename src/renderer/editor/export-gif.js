/**
 * Steptut editor — GIF editor/export and ffmpeg GIF/MP4 export.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  // =====================
  // GIF EDITOR & EXPORT
  // =====================
  _getGifSettings() {
    return {
      clickStyle: document.getElementById('gifClickStyle').value,
      clickColor: document.getElementById('gifClickColor').value,
      dotSize: parseInt(document.getElementById('gifDotSize').value),
      rippleSize: parseInt(document.getElementById('gifRippleSize').value),
      speed: document.getElementById('gifSpeed').value,
      frameCount: parseInt(document.getElementById('gifFrameCount').value),
      gifWidth: parseInt(document.getElementById('gifWidth').value),
      loop: parseInt(document.getElementById('gifLoop').value),
      showStepNum: document.getElementById('gifShowStepNum').checked,
      showTitle: document.getElementById('gifShowTitle').checked,
      numBg: document.getElementById('gifNumBg').value,
      numColor: document.getElementById('gifNumColor').value,
      pageBg: document.getElementById('gifPageBg').value,
      textColor: document.getElementById('gifTextColor').value
    };
  },

  _hexToRgb(hex) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return { r: r, g: g, b: b };
  },

  _drawClickEffect(ctx, cx, cy, progress, s) {
    var rgb = this._hexToRgb(s.clickColor);
    var rs = rgb.r + ',' + rgb.g + ',' + rgb.b;

    if (s.clickStyle === 'ripple') {
      var ringR = s.dotSize + progress * s.rippleSize;
      var ringA = 1 - progress * 0.7;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(' + rs + ',' + ringA + ')';
      ctx.lineWidth = 3 - progress * 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, s.dotSize, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + rs + ',0.85)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (progress > 0.3) {
        var outerR = ringR + 10 * (progress - 0.3);
        var outerA = Math.max(0, 0.3 - (progress - 0.3) * 0.8);
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(' + rs + ',' + outerA + ')';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    } else if (s.clickStyle === 'pulse') {
      var pulseR = s.dotSize + Math.sin(progress * Math.PI) * (s.rippleSize * 0.5);
      var pulseA = 0.3 + Math.sin(progress * Math.PI) * 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + rs + ',' + pulseA + ')';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, s.dotSize, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + rs + ',0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (s.clickStyle === 'spotlight') {
      var spotR = s.rippleSize + progress * 20;
      var spotA = 0.15 + (1 - progress) * 0.15;
      ctx.beginPath();
      ctx.arc(cx, cy, spotR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + rs + ',' + spotA + ')';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, s.dotSize, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + rs + ',0.9)';
      ctx.fill();
    }
  },

  _drawStepNum(ctx, num, w, s) {
    var size = 28;
    var x = w - size - 10;
    var y = 10;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = s.numBg;
    ctx.fill();
    ctx.font = 'bold 14px sans-serif';
    ctx.fillStyle = s.numColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(num + '', x + size / 2, y + size / 2);
    ctx.restore();
  },

  async _renderStepGif(stepIndex, settings) {
    await SteptutLibs.load('gif');
    var step = this.guide.steps[stepIndex];
    var s = settings;
    var video = this.guide.video;
    var self = this;

    // Try FFMPEG video-based GIF first
    if (video && video.hasVideo && video.filePath && window.electronAPI && window.electronAPI.extractVideoClip) {
      console.log('[GIF] Step', stepIndex + 1, '- extracting FFMPEG clip from', video.filePath);
      var ts = video.stepTimestamps || [];
      var stepTs = null;
      var nextTs = null;

      for (var t = 0; t < ts.length; t++) {
        if (ts[t].stepNumber === stepIndex + 1) { stepTs = ts[t]; break; }
      }

      if (stepTs) {
        for (var t2 = 0; t2 < ts.length; t2++) {
          if (ts[t2].stepNumber === stepIndex + 2) { nextTs = ts[t2]; break; }
        }

        var startMs = Math.max(0, stepTs.time - 500); // start 0.5s before click
        var videoDurMs = video.duration || 30000;
        var endMs = nextTs ? nextTs.time : Math.min(startMs + 3000, videoDurMs);
        if (endMs - startMs > 4000) endMs = startMs + 4000; // Cap to 4 seconds

        try {
          // Generate a temporary file path for the extraction
          var tmpFileName = 'step_' + stepIndex + '_' + Date.now() + '.gif';
          // Use electronAPI to select save path or let main process handle temp dir
          // Since we just need the base64, we can tell main process to put it in temp
          var extractRes = await window.electronAPI.extractVideoClip({
            videoPath: video.filePath,
            startMs: startMs,
            endMs: endMs,
            outputPath: window.electronAPI.getTempPath ? await window.electronAPI.getTempPath(tmpFileName) : ('/tmp/' + tmpFileName),
            format: 'gif',
            blurRegions: self.guide.videoBlurRegions || []
          });

          if (extractRes.success && window.electronAPI.readFileBase64) {
            var b64 = await window.electronAPI.readFileBase64(extractRes.path);
            return b64;
          }
        } catch (e) {
          console.warn('[GIF] FFMPEG extraction failed for step', stepIndex + 1, e);
        }
      }
    }

    // Fallback: static screenshot-based GIF
    console.log('[GIF] Step', stepIndex + 1, '- using STATIC screenshot fallback');
    var src = step.annotatedScreenshot || step.screenshot;
    if (!src) return null;

    var img = new Image();
    await new Promise(function (res, rej) { img.onload = res; img.onerror = rej; img.src = src; });

    var scale = Math.min(s.gifWidth / img.naturalWidth, 1);
    var w = Math.round(img.naturalWidth * scale);
    var h = Math.round(img.naturalHeight * scale);

    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });

    var ci = step.clickInfo;
    var hasClick = ci && ci.x != null && ci.y != null && ci.viewportWidth;

    // Use the same percentage logic used in the designer to draw the dot correctly
    var cx = 0;
    var cy = 0;
    if (hasClick) {
      var pctX = ci.x / ci.viewportWidth;
      var pctY = ci.y / ci.viewportHeight;
      cx = Math.round(w * pctX);
      cy = Math.round(h * pctY);
    }

    var speedMap = { slow: 100, normal: 70, fast: 40 };
    var holdMap = { slow: 900, normal: 600, fast: 350 };
    var baseDelay = speedMap[s.speed] || 70;
    var holdDelay = holdMap[s.speed] || 600;

    var gif = new GifEncoder(w, h);
    gif.setRepeat(s.loop);
    gif.setQuality(5);

    ctx.drawImage(img, 0, 0, w, h);
    if (s.showStepNum) this._drawStepNum(ctx, stepIndex + 1, w, s);
    gif.setDelay(holdDelay);
    gif.addFrame(ctx);

    if (hasClick && s.clickStyle !== 'none') {
      var animFrames = s.frameCount;
      for (var f = 0; f < animFrames; f++) {
        ctx.drawImage(img, 0, 0, w, h);
        if (s.showStepNum) this._drawStepNum(ctx, stepIndex + 1, w, s);
        ctx.save();
        this._drawClickEffect(ctx, cx, cy, f / animFrames, s);
        ctx.restore();
        gif.setDelay(f < 3 ? Math.max(baseDelay - 20, 20) : baseDelay);
        gif.addFrame(ctx);
      }

      ctx.drawImage(img, 0, 0, w, h);
      if (s.showStepNum) this._drawStepNum(ctx, stepIndex + 1, w, s);
      ctx.save();
      var rgb = this._hexToRgb(s.clickColor);
      ctx.beginPath();
      ctx.arc(cx, cy, s.dotSize, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',0.85)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      gif.setDelay(holdDelay);
      gif.addFrame(ctx);
    }

    ctx.drawImage(img, 0, 0, w, h);
    if (s.showStepNum) this._drawStepNum(ctx, stepIndex + 1, w, s);
    gif.setDelay(300);
    gif.addFrame(ctx);

    // Yield before heavy finish() call
    await this._gifYield();
    var data = gif.finish();
    var blob = new Blob([data], { type: 'image/gif' });
    var reader = new FileReader();
    return new Promise(function (resolve) {
      reader.onload = function () { resolve(reader.result); };
      reader.readAsDataURL(blob);
    });
  },

  _initGifEditor() {
    if (this._gifEditorInited) return;
    this._gifEditorInited = true;
    var self = this;

    var updateLabels = function () {
      document.getElementById('gifDotSizeVal').textContent = document.getElementById('gifDotSize').value + 'px';
      document.getElementById('gifRippleSizeVal').textContent = document.getElementById('gifRippleSize').value + 'px';
      document.getElementById('gifFrameCountVal').textContent = document.getElementById('gifFrameCount').value;
      document.getElementById('gifWidthVal').textContent = document.getElementById('gifWidth').value + 'px';
    };

    ['gifDotSize', 'gifRippleSize', 'gifFrameCount', 'gifWidth'].forEach(function (id) {
      document.getElementById(id).addEventListener('input', updateLabels);
    });

    document.getElementById('gifPreviewNext').addEventListener('click', function () {
      if (self._gifPreviewStep < self.guide.steps.length - 1) {
        self._gifPreviewStep++;
        self._updateGifStepLabel();
        self._updateGifPreview();
      }
    });
    document.getElementById('gifPreviewPrev').addEventListener('click', function () {
      if (self._gifPreviewStep > 0) {
        self._gifPreviewStep--;
        self._updateGifStepLabel();
        self._updateGifPreview();
      }
    });
    document.getElementById('gifPreviewBtn').addEventListener('click', function () { self._updateGifPreview(); });
    document.getElementById('gifModalClose').addEventListener('click', function () { self.hideModal('gifModalOverlay'); });
    document.getElementById('gifModalCancel').addEventListener('click', function () { self.hideModal('gifModalOverlay'); });
    document.getElementById('gifModalOverlay').addEventListener('click', function (e) { if (e.target === this) self.hideModal('gifModalOverlay'); });
    document.getElementById('gifExportConfirm').addEventListener('click', function () { self._exportGifWithSettings(); });
  },

  _updateGifStepLabel() {
    document.getElementById('gifPreviewStepNum').textContent = editorI18n('gif_preview_step', { cur: this._gifPreviewStep + 1, total: this.guide.steps.length });
  },

  openGifEditor() {
    if (!this.guide || !this.guide.steps.length) { this.showToast(editorI18n('err_no_steps'), 'error'); return; }
    this._gifPreviewStep = 0;
    this._initGifEditor();
    this._updateGifStepLabel();
    // Show/hide video banner
    var banner = document.getElementById('gifVideoBanner');
    var hasVideo = this.guide.video && (this.guide.video.dataUrl || this.guide.video.filePath) && this.guide.video.stepTimestamps && this.guide.video.stepTimestamps.length > 0;
    if (banner) {
      banner.style.display = hasVideo ? 'flex' : 'none';
      if (hasVideo) {
        var durSec = Math.round((this.guide.video.duration || 0) / 1000);
        document.getElementById('gifVideoBannerText').textContent =
          editorI18n('gif_banner_detail', { sec: durSec, n: this.guide.video.stepTimestamps.length });
      }
    }
    this.showModal('gifModalOverlay');
    this._updateGifPreview();
  },

  async _updateGifPreview() {
    var previewImg = document.getElementById('gifPreviewImage');
    previewImg.src = '';
    previewImg.alt = editorI18n('gif_alt_loading');

    var s = this._getGifSettings();
    try {
      var dataUrl = await this._renderStepGif(this._gifPreviewStep, s);
      if (dataUrl) previewImg.src = dataUrl;
      else previewImg.alt = editorI18n('gif_alt_no_image');
    } catch (e) {
      console.error('[GIF] Preview error:', e);
      previewImg.alt = editorI18n('gif_alt_err');
    }
  },

  _gifYield() {
    // Yield to main thread so UI stays responsive and fans don't spin up
    return new Promise(function (resolve) { setTimeout(resolve, 4); });
  },

  _gifProgress(pct, text, detail) {
    var barEl = document.getElementById('gifProgressBar');
    var textEl = document.getElementById('gifProgressText');
    var pctEl = document.getElementById('gifProgressPercent');
    var detailEl = document.getElementById('gifProgressDetail');
    var timeEl = document.getElementById('gifProgressTime');
    if (barEl) barEl.style.width = Math.round(pct) + '%';
    if (textEl) textEl.textContent = text || '';
    if (pctEl) pctEl.textContent = Math.round(pct) + '%';
    if (detailEl) detailEl.textContent = detail || '';
    if (timeEl && this._gifStartTime) {
      var elapsed = (Date.now() - this._gifStartTime) / 1000;
      if (pct > 5) {
        var remaining = Math.round((elapsed / pct) * (100 - pct));
        var mins = Math.floor(remaining / 60);
        var secs = remaining % 60;
        timeEl.textContent = mins > 0
          ? editorI18n('gif_rem_min', { m: mins, s: secs })
          : editorI18n('gif_rem_sec', { s: secs });
      } else {
        timeEl.textContent = '';
      }
    }
  },

  async _exportGifWithSettings() {
    // Guard against multiple concurrent exports
    if (this._gifExporting) { console.log('[GIF] Export already in progress, ignoring'); return; }
    this._gifExporting = true;
    this._gifStartTime = Date.now();

    var self = this;
    var s = this._getGifSettings();
    var steps = this.guide.steps;
    var progressEl = document.getElementById('gifExportProgress');
    var exportBtn = document.getElementById('gifExportConfirm');
    exportBtn.disabled = true;
    progressEl.style.display = 'block';

    this._gifProgress(0, editorI18n('gif_prog_prepare'), editorI18n('gif_prog_prepare_detail'));

    try {
      var stepGifs = [];
      var totalSteps = steps.length;
      // Progress: 5-90% is for step processing
      for (var i = 0; i < totalSteps; i++) {
        var stepPct = 5 + ((i / totalSteps) * 85);
        self._gifProgress(stepPct,
          editorI18n('gif_prog_step', { cur: i + 1, total: totalSteps }),
          (this.guide.video && this.guide.video.filePath ? editorI18n('gif_detail_video') : editorI18n('gif_detail_screenshot'))
        );
        await self._gifYield(); // Let UI update

        var gifData = await this._renderStepGif(i, s);
        stepGifs.push(gifData);

        // Yield after each step to let UI breathe
        await self._gifYield();
      }

      self._gifProgress(92, editorI18n('gif_build_file'), editorI18n('gif_build_html_detail'));
      await self._gifYield();

      var isEn = this._exportLangIsEn();
      var dirAttr = isEn ? 'dir="ltr"' : 'dir="rtl"';

      var html = '<!DOCTYPE html>\n<html lang="' + (isEn ? 'en' : 'ar') + '" ' + dirAttr + '>\n<head>\n<meta charset="UTF-8">\n';
      html += '<meta name="viewport" content="width=device-width, initial-scale=1.0">\n';
      html += '<title>' + this.esc(this.guide.name) + '</title>\n';
      html += '<style>\n';
      html += 'body { margin:0; padding:40px 20px; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:' + s.pageBg + '; color:' + s.textColor + '; }\n';
      html += '.container { max-width:800px; margin:0 auto; }\n';
      html += '.header { text-align:center; margin-bottom:50px; }\n';
      html += '.header h1 { margin:0 0 10px 0; color:' + s.textColor + '; font-size:32px; }\n';
      html += '.header p { margin:0; opacity:0.7; font-size:16px; }\n';
      html += '.step { background:rgba(255,255,255,0.05); border-radius:12px; padding:30px; margin-bottom:40px; box-shadow:0 4px 20px rgba(0,0,0,0.05); }\n';
      html += '.step-header { display:flex; align-items:flex-start; margin-bottom:20px; gap:15px; }\n';
      html += '.step-num { width:40px; height:40px; border-radius:50%; background:' + s.numBg + '; color:' + s.numColor + '; display:flex; align-items:center; justify-content:center; font-size:18px; font-weight:bold; flex-shrink:0; }\n';
      html += '.step-title { margin:0; font-size:20px; line-height:1.4; padding-top:6px; color:' + s.textColor + '; }\n';
      html += '.step-media { border-radius:8px; overflow:hidden; border:1px solid rgba(0,0,0,0.1); display:flex; justify-content:center; background:#000; }\n';
      html += '.step-media img, .step-media video { max-width:100%; height:auto; display:block; }\n';
      html += '.footer { text-align:center; padding-top:40px; opacity:0.6; font-size:14px; border-top:1px solid rgba(0,0,0,0.1); }\n';
      html += '</style>\n</head>\n<body>\n';
      html += '<div class="container">\n';
      html += '<div class="header">\n';
      html += '<h1>' + this.esc(this.guide.name) + '</h1>\n';
      var defStepsTxt = editorI18n('export_steps_uc');
      html += '<p>' + steps.length + ' ' + defStepsTxt;
      if (this.guide.createdAt) {
        var locale = isEn ? 'en-US' : 'ar-EG';
        html += ' • ' + new Date(this.guide.createdAt || Date.now()).toLocaleDateString(locale);
      }
      html += '</p>\n</div>\n'; // Close header p and div

      for (var j = 0; j < steps.length; j++) {
        var step = steps[j];
        var mediaData = stepGifs[j];
        var defStepTitle = editorI18n('export_step_fallback', { n: j + 1 });
        html += '<div class="step">\n';
        if (s.showTitle || s.showStepNum) {
          html += '<div class="step-header">\n';
          if (s.showStepNum) html += '<div class="step-num">' + (j + 1) + '</div>\n';
          if (s.showTitle) html += '<h2 class="step-title">' + this.esc(step.title || defStepTitle) + '</h2>\n';
          html += '</div>\n';
        }
        if (mediaData) {
          html += '<div class="step-media">\n';
          if (mediaData.startsWith('data:video/')) {
            html += '<video src="' + mediaData + '" autoplay loop muted playsinline></video>\n';
          } else {
            html += '<img src="' + mediaData + '" alt="' + this.escAttr(editorI18n('export_step_fallback', { n: j + 1 })) + '">\n';
          }
          html += '</div>\n';
        }
        html += '</div>\n';
      }

      html += '<div class="footer">\n';
      
      html += '</div>\n';
      html += '</div>\n</body>\n</html>';

      self._gifProgress(98, editorI18n('gif_save_file'), '');
      await self._gifYield();

      this.dl(new Blob([html], { type: 'text/html;charset=utf-8' }), this.guide.name + '-gif.html');

      self._gifProgress(100, editorI18n('pdf_prog_done'), '');
      this.showToast(editorI18n('toast_gif_ok'), 'success');
      setTimeout(function () {
        progressEl.style.display = 'none';
        self.hideModal('gifModalOverlay');
      }, 800);
    } catch (e) {
      console.error('GIF export error:', e);
      self._gifProgress(0, editorI18n('gif_prog_err', { error: e.message }), '');
      this.showToast(editorI18n('toast_gif_err', { error: e.message }), 'error');
    } finally {
      this._gifExporting = false;
      exportBtn.disabled = false;
    }
  },

  // =====================
  // FFMPEG EXPORT (GIF / MP4 Video)
  // =====================
  async exportFfmpegFile(format) {
    if (!this.guide || !this.guide.steps.length) { this.showToast(editorI18n('err_no_steps'), 'error'); return; }
    if (!window.electronAPI || !window.electronAPI.exportFfmpeg) {
      this.showToast(editorI18n('toast_ffmpeg_desktop_only'), 'error');
      return;
    }

    var self = this;
    var ext = format === 'gif' ? 'gif' : 'mp4';
    var filterName = format === 'gif' ? 'GIF Image' : 'MP4 Video';

    // Ask user where to save
    var savePath = await window.electronAPI.selectSavePath({
      title: editorI18n('dialog_save', { type: filterName }),
      defaultPath: (this.guide.name || 'guide') + '.' + ext,
      filters: [{ name: filterName, extensions: [ext] }]
    });
    if (!savePath) return; // User cancelled

    try {
      if (this.guide.video && this.guide.video.hasVideo && this.guide.video.filePath) {
        // We have a real recorded video! Export it directly
        this.showToast(editorI18n('toast_exporting_real_video'), 'info');

        var totalDuration = this.guide.video.duration || 0;
        if (totalDuration === 0 && this.guide.video.stepTimestamps && this.guide.video.stepTimestamps.length) {
          var lastTs = this.guide.video.stepTimestamps[this.guide.video.stepTimestamps.length - 1];
          totalDuration = typeof lastTs === 'object' ? lastTs.time : lastTs;
        }

        var extractRes = await window.electronAPI.extractVideoClip({
          videoPath: this.guide.video.filePath,
          startMs: 0,
          endMs: totalDuration + 2000,
          outputPath: savePath,
          format: format,
          blurRegions: this.guide.videoBlurRegions || []
        });

        if (extractRes.success) {
          this.showToast(editorI18n('toast_video_clip_ok', { name: filterName }), 'success');
        } else {
          this.showToast(editorI18n('toast_video_clip_err', { error: extractRes.error }), 'error');
        }
        return;
      }

      // Fallback: Bake click dots and collect frames
      this.showToast(editorI18n('toast_preparing_frames'), 'info');
      var frames = [];
      var imgMap = await this.bakeAllClickDots(true);

      for (var i = 0; i < this.guide.steps.length; i++) {
        var step = this.guide.steps[i];
        var src = imgMap[step.id] || step.annotatedScreenshot || step.screenshot;
        if (src) {
          // For each step, create multiple duplicate frames for duration effect
          // 2 seconds per step at 1 fps = 2 frames per step
          frames.push(src);
          frames.push(src); // duplicate for 2-second display at 1fps
        }
      }

      if (frames.length === 0) {
        this.showToast(editorI18n('toast_no_images_export'), 'error');
        return;
      }

      this.showToast(editorI18n('toast_ffmpeg_assembling'), 'info');

      var result = await window.electronAPI.exportFfmpeg({
        frames: frames,
        outputPath: savePath,
        format: format,
        fps: 1,
        width: 1280
      });

      if (result.success) {
        this.showToast(editorI18n('toast_ffmpeg_ok', { name: filterName }), 'success');
      } else {
        this.showToast(editorI18n('toast_ffmpeg_err', { error: result.error || editorI18n('err_unknown') }), 'error');
        console.error('[FFMPEG]', result.error);
      }
    } catch (e) {
      console.error('[FFMPEG Export]', e);
      this.showToast(editorI18n('toast_export_generic_err', { error: e.message }), 'error');
    }
  }
});
