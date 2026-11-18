/**
 * Steptut editor — Recording player, video blur regions, OCR auto-detection on video, AI voiceover.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  _initVideoBar() {
    var self = this;
    var bar = document.getElementById('videoBar');
    var body = document.getElementById('videoBarBody');
    var player = document.getElementById('videoPlayer');
    var meta = document.getElementById('videoBarMeta');
    var toggleBtn = document.getElementById('videoToggleBtn');
    var toggleIcon = document.getElementById('videoToggleIcon');
    var dlBtn = document.getElementById('videoDownloadBtn');

    var video = this.guide.video;
    var hasVideo = video && (video.dataUrl || video.filePath);
    if (!hasVideo) {
      bar.style.display = 'none';
      document.body.classList.remove('has-video', 'video-expanded');
      return;
    }

    var durSec = Math.round((video.duration || 0) / 1000);
    var mins = Math.floor(durSec / 60);
    var secs = durSec % 60;
    var stepsCount = video.stepTimestamps ? video.stepTimestamps.length : 0;
    var minStr = mins > 0 ? mins + ' ' + editorI18n('time_min_full') + ' ' : '';
    var secStr = secs + ' ' + editorI18n('time_sec_full');
    var stepsStr = editorI18n('video_meta_steps', { n: stepsCount });
    meta.textContent = minStr + secStr + ' • ' + stepsStr;

    bar.style.display = 'flex';
    document.body.classList.add('has-video');

    // Support both legacy dataUrl and new file-based path
    if (video.dataUrl) {
      player.src = video.dataUrl;
    } else if (video.filePath) {
      player.src = window.electronAPI ? window.electronAPI.fileUrl(video.filePath) : ('file://' + video.filePath);
    }

    var expanded = false;
    toggleBtn.onclick = function () {
      expanded = !expanded;
      body.style.display = expanded ? 'block' : 'none';
      toggleIcon.className = expanded ? 'bi bi-chevron-up' : 'bi bi-chevron-down';
      document.body.classList.toggle('video-expanded', expanded);
      if (!expanded) player.style.maxHeight = '400px';
    };

    document.getElementById('videoBarToggle').onclick = function (e) {
      if (e.target.closest('.video-bar-actions')) return;
      toggleBtn.click();
    };

    dlBtn.onclick = async function () {
      if (video.filePath && window.electronAPI && window.electronAPI.saveVideoFile) {
        try {
          var ext = video.filePath.endsWith('.mkv') ? '.mkv' : '.mp4';
          var defaultName = (self.guide.name || 'video') + ext;
          var result = await window.electronAPI.saveVideoFile(video.filePath, defaultName, self.guide.videoBlurRegions || []);
          if (result) {
            self.showToast(editorI18n('toast_video_saved'), 'success');
          }
        } catch (e) {
          console.error('[VideoDownload] Error:', e);
          self.showToast(editorI18n('toast_video_save_fail'), 'error');
        }
      } else if (video.dataUrl) {
        var ext2 = (video.mimeType || '').indexOf('mp4') !== -1 ? '.mp4' : '.webm';
        var a = document.createElement('a');
        a.href = video.dataUrl;
        a.download = (self.guide.name || 'video') + ext2;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        self.showToast(editorI18n('toast_video_loading'), 'success');
      }
    };

    // Video Blur Regions
    this._videoBlurRegions = (this.guide.videoBlurRegions || []).slice();
    // Legacy auto regions had no start/end → applied full-length black boxes.
    // Drop them so user re-runs timed auto-detect; keep manual full-length regions.
    (function migrateLegacyAutoRegions(arr) {
      var autoSuffix = editorI18n('auto_detect_suffix');
      var kept = arr.filter(function (r) {
        var isAuto = r && r.label && String(r.label).indexOf(autoSuffix) !== -1;
        var timed = r && isFinite(r.start) && isFinite(r.end);
        return !isAuto || timed;
      });
      arr.length = 0;
      Array.prototype.push.apply(arr, kept);
    })(this._videoBlurRegions);
    this._videoBlurDrawing = false;
    this._videoBlurStart = null;

    var blurBtn = document.getElementById('videoBlurBtn');
    var blurPanel = document.getElementById('videoBlurPanel');
    var blurCanvas = document.getElementById('videoBlurCanvas');
    var blurAddBtn = document.getElementById('videoBlurAddBtn');
    var blurDoneBtn = document.getElementById('videoBlurDoneBtn');
    var playerEl = document.getElementById('videoPlayer');

    // Shrink the video while a side panel is open so the panel fits + scrolls
    function syncVideoPlayerHeight() {
      var voP = document.getElementById('videoVoiceoverPanel');
      var anyOpen = (blurPanel && blurPanel.style.display === 'block') ||
        (voP && voP.style.display === 'block');
      player.style.maxHeight = anyOpen ? '200px' : '400px';
    }

    // Helper: sync canvas size to the video element's rendered size
    function syncCanvasSize() {
      var vr = playerEl.getBoundingClientRect();
      blurCanvas.width = Math.round(vr.width);
      blurCanvas.height = Math.round(vr.height);
      blurCanvas.style.width = vr.width + 'px';
      blurCanvas.style.height = vr.height + 'px';
      blurCanvas.style.top = (playerEl.offsetTop) + 'px';
      blurCanvas.style.left = (playerEl.offsetLeft) + 'px';
    }

    blurBtn.onclick = function () {
      if (!expanded) toggleBtn.click();
      blurPanel.style.display = blurPanel.style.display === 'none' ? 'block' : 'none';
      var voP0 = document.getElementById('videoVoiceoverPanel');
      if (blurPanel.style.display === 'block' && voP0) voP0.style.display = 'none';
      syncVideoPlayerHeight();
      syncCanvasSize();
      self._renderVideoBlurOverlay();
      self._renderVideoBlurList();
    };

    blurAddBtn.onclick = function () {
      syncCanvasSize();
      blurCanvas.style.display = 'block';
      blurCanvas.style.pointerEvents = 'auto';
      blurCanvas.style.cursor = 'crosshair';
      self.showToast(editorI18n('toast_draw_blur_rect'), 'info');
    };

    var blurAutoBtn = document.getElementById('videoBlurAutoBtn');
    if (blurAutoBtn) {
      blurAutoBtn.onclick = function () {
        self.autoBlurVideo();
      };
    }

    blurDoneBtn.onclick = function () {
      blurCanvas.style.pointerEvents = 'none';
      blurCanvas.style.cursor = 'default';
      blurPanel.style.display = 'none';
      syncVideoPlayerHeight();
      self.guide.videoBlurRegions = self._videoBlurRegions.slice();
      self.saveGuide(true);
      self.showToast(editorI18n('toast_blur_regions_saved', { n: self._videoBlurRegions.length }), 'success');
    };

    blurCanvas.addEventListener('mousedown', function (e) {
      if (blurCanvas.style.pointerEvents !== 'auto') return;
      syncCanvasSize();
      self._videoBlurDrawing = true;
      self._videoBlurStart = { x: e.offsetX, y: e.offsetY };
    });
    blurCanvas.addEventListener('mousemove', function (e) {
      if (!self._videoBlurDrawing || !self._videoBlurStart) return;
      self._drawVideoBlurPreview(e.offsetX, e.offsetY);
    });
    blurCanvas.addEventListener('mouseup', function (e) {
      if (!self._videoBlurDrawing || !self._videoBlurStart) return;
      var cx = e.offsetX;
      var cy = e.offsetY;
      self._videoBlurDrawing = false;

      var s = self._videoBlurStart;
      var cw = blurCanvas.width;
      var ch = blurCanvas.height;
      var xPct = Math.min(s.x, cx) / cw;
      var yPct = Math.min(s.y, cy) / ch;
      var wPct = Math.abs(cx - s.x) / cw;
      var hPct = Math.abs(cy - s.y) / ch;

      if (wPct < 0.01 || hPct < 0.01) { self._videoBlurStart = null; return; }

      self._videoBlurRegions.push({
        id: Date.now().toString(),
        x: Math.round(xPct * 10000) / 10000,
        y: Math.round(yPct * 10000) / 10000,
        w: Math.round(wPct * 10000) / 10000,
        h: Math.round(hPct * 10000) / 10000,
        label: editorI18n('blur_region', { n: self._videoBlurRegions.length + 1 })
      });
      self._videoBlurStart = null;
      blurCanvas.style.pointerEvents = 'none';
      blurCanvas.style.cursor = 'default';
      
      // Fix: Sync to guide state and persist
      self.guide.videoBlurRegions = self._videoBlurRegions.slice();
      self.saveGuide(true);

      self._renderVideoBlurOverlay();
      self._renderVideoBlurList();
      self.showToast(editorI18n('toast_blur_region_added'), 'success');
    });

    // --- AI Voiceover (Mistral Voxtral TTS) ---
    var voBtn = document.getElementById('videoVoiceoverBtn');
    var voPanel = document.getElementById('videoVoiceoverPanel');
    var voKeyInput = document.getElementById('voApiKey');
    var voVoiceSel = document.getElementById('voVoiceSel');
    var voScriptTa = document.getElementById('voScriptTa');
    var voAudioPlayer = document.getElementById('voAudioPlayer');
    var voStatus = document.getElementById('voStatus');
    var voGenScriptBtn = document.getElementById('voGenScriptBtn');
    var voGenAudioBtn = document.getElementById('voGenAudioBtn');
    var voAttachBtn = document.getElementById('voAttachBtn');
    var voRefreshBtn = document.getElementById('voRefreshVoicesBtn');
    self._voAudioPath = null;

    function voStatusMsg(msg) {
      if (!msg) { voStatus.style.display = 'none'; voStatus.textContent = ''; return; }
      voStatus.style.display = 'block';
      voStatus.textContent = msg;
      try { voStatus.scrollIntoView({ block: 'nearest' }); } catch (e) { }
    }

    if (window.electronAPI && window.electronAPI.getSecureKey && voKeyInput) {
      window.electronAPI.getSecureKey('mistral').then(function (k) { if (k) voKeyInput.value = k; }).catch(function () { });
    }

    async function voLoadVoices() {
      var key = voKeyInput.value.trim();
      if (!key) { self.showToast(editorI18n('vo_no_key'), 'error'); return; }
      voStatusMsg(editorI18n('vo_loading_voices'));
      var res = await window.electronAPI.ttsListVoices({ apiKey: key });
      if (res.error || !res.voices || !res.voices.length) {
        voStatusMsg(res.error || editorI18n('vo_no_voices'));
        return;
      }
      var prev = voVoiceSel.value;
      voVoiceSel.innerHTML = res.voices.map(function (v) {
        var label = v.name + (v.gender ? ' (' + v.gender + ')' : '');
        return '<option value="' + v.id + '">' + label + '</option>';
      }).join('');
      if (prev && res.voices.some(function (v) { return v.id === prev; })) voVoiceSel.value = prev;
      voStatusMsg('');
    }

    if (voBtn) {
      voBtn.onclick = function () {
        if (!expanded) toggleBtn.click();
        blurPanel.style.display = 'none';
        voPanel.style.display = voPanel.style.display === 'none' ? 'block' : 'none';
        syncVideoPlayerHeight();
        if (voPanel.style.display === 'block' && voVoiceSel.options.length <= 1 && voKeyInput.value.trim()) {
          voLoadVoices();
        }
      };
    }

    if (voKeyInput) {
      voKeyInput.addEventListener('blur', function () {
        if (window.electronAPI && window.electronAPI.saveSecureKey) {
          window.electronAPI.saveSecureKey('mistral', voKeyInput.value.trim());
        }
        if (voKeyInput.value.trim() && voVoiceSel.options.length <= 1) voLoadVoices();
      });
    }

    if (voRefreshBtn) voRefreshBtn.onclick = voLoadVoices;

    // --- Separate vision model for the voiceover SCRIPT (not Mistral TTS) ---
    var voAiProviderSel = document.getElementById('voAiProvider');
    var voAiApiKeyInput = document.getElementById('voAiApiKey');
    var voAiModelSel = document.getElementById('voAiModelName');
    var voCustomModelInput = document.getElementById('voCustomModelName');
    var voCustomUrlGroup = document.getElementById('voCustomUrlGroup');
    var voCustomBaseUrl = document.getElementById('voCustomBaseUrl');
    var voModelSpinner = document.getElementById('voModelSpinner');
    var voModelCount = document.getElementById('voModelCount');
    var _voVisionMap = {};

    async function voSaveAiConfig(extra) {
      var cfg = Object.assign({
        provider: voAiProviderSel.value,
        model: voAiProviderSel.value === 'custom' ? (voCustomModelInput.value.trim() || voAiModelSel.value) : voAiModelSel.value,
        customBaseUrl: voAiProviderSel.value === 'custom' ? voCustomBaseUrl.value.trim() : ''
      }, extra || {});
      return new Promise(function (resolve) {
        window.electronAPI.getSettings(['ai_config', 'vo_ai_config']).then(function (r) {
          var base = r.vo_ai_config || {};
          var next = Object.assign({}, base, cfg);
          window.electronAPI.setSettings({ vo_ai_config: next }).then(function () { resolve(next); });
        });
      });
    }

    async function voAutoFetchModels() {
      if (!voAiProviderSel || !voAiModelSel) return;
      var provider = voAiProviderSel.value;
      var apiKey = voAiApiKeyInput.value.trim();
      if (!apiKey && provider !== 'custom' && provider !== 'opencode') return;

      voModelSpinner.style.display = 'inline';
      voModelCount.textContent = '';
      voAiModelSel.innerHTML = '<option value="">' + editorI18n('ai_fetching_models') + '</option>';

      try {
        var fetchArgs = { provider: provider, apiKey: apiKey };
        if (provider === 'custom') fetchArgs.customBaseUrl = voCustomBaseUrl.value.trim();
        var res = await window.electronAPI.fetchAiModels(fetchArgs);
        if (res.error) {
          voAiModelSel.innerHTML = '<option value="">' + editorI18n('ai_fetch_failed', { error: res.error }) + '</option>';
          voModelCount.textContent = '';
        } else if (res.models && res.models.length > 0) {
          // Vision models first — the whole point of this picker is watching frames
          res.models.sort(function (a, b) {
            if (provider === 'opencode') {
              var aFree = isFreeOpenCodeModel(a.id), bFree = isFreeOpenCodeModel(b.id);
              if (aFree && !bFree) return -1;
              if (!aFree && bFree) return 1;
            }
            if (a.vision === true && b.vision !== true) return -1;
            if (a.vision !== true && b.vision === true) return 1;
            return a.id.localeCompare(b.id);
          });
          _voVisionMap = {};
          res.models.forEach(function (m) {
            _voVisionMap[m.id] = (m.vision === true) ? true : (m.vision === false) ? false : null;
          });
          voAiModelSel.innerHTML = res.models.map(function (m) {
            var freeTag = (provider === 'opencode' && isFreeOpenCodeModel(m.id)) ? '🆓 ' : '';
            var label = freeTag + (m.vision === true ? '👓 ' : '') + (m.name || m.id);
            return '<option value="' + m.id + '">' + label + '</option>';
          }).join('');
          voModelCount.textContent = editorI18n('ai_models_count', { n: res.models.length });

          var saved = await new Promise(function (resolve) {
            window.electronAPI.getSettings(['vo_ai_config', 'ai_config']).then(function (r) { resolve(r.vo_ai_config || r.ai_config || {}); });
          });
          if (saved.model && saved.provider === provider) voAiModelSel.value = saved.model;
          if (!voAiModelSel.value && res.models.length) {
            var firstVision = res.models.find(function (m) { return m.vision === true; });
            if (firstVision) voAiModelSel.value = firstVision.id;
          }
        } else {
          voAiModelSel.innerHTML = '<option value="">' + editorI18n('ai_no_models') + '</option>';
          voModelCount.textContent = '';
        }
      } catch (e) {
        voAiModelSel.innerHTML = '<option value="">' + editorI18n('ai_connection_error') + '</option>';
      }
      voModelSpinner.style.display = 'none';
    }

    if (voAiProviderSel) {
      voAiProviderSel.addEventListener('change', async function () {
        var provider = this.value;
        voAiModelSel.innerHTML = '<option value="">' + editorI18n('ai_enter_api_key') + '</option>';
        voModelCount.textContent = '';
        if (provider === 'custom') {
          voCustomUrlGroup.style.display = 'block';
          voAiModelSel.style.display = 'none';
          voCustomModelInput.style.display = 'block';
        } else {
          voCustomUrlGroup.style.display = 'none';
          voAiModelSel.style.display = 'block';
          voCustomModelInput.style.display = 'none';
        }
        if (window.electronAPI && window.electronAPI.getSecureKey) {
          var savedKey = await window.electronAPI.getSecureKey(provider);
          voAiApiKeyInput.value = savedKey || '';
          if (savedKey) voAutoFetchModels();
        }
        voSaveAiConfig();
      });
    }

    if (voAiApiKeyInput) {
      voAiApiKeyInput.addEventListener('blur', async function () {
        var provider = voAiProviderSel.value;
        var apiKey = this.value.trim();
        if (!apiKey) return;
        if (window.electronAPI && window.electronAPI.saveSecureKey) {
          await window.electronAPI.saveSecureKey(provider, apiKey);
        }
        voAutoFetchModels();
      });
      voAiApiKeyInput.addEventListener('paste', function () {
        var el = this;
        setTimeout(async function () {
          var provider = voAiProviderSel.value;
          var apiKey = el.value.trim();
          if (!apiKey) return;
          if (window.electronAPI && window.electronAPI.saveSecureKey) {
            await window.electronAPI.saveSecureKey(provider, apiKey);
          }
          voAutoFetchModels();
        }, 100);
      });
    }

    if (voAiModelSel) {
      voAiModelSel.addEventListener('change', function () { voSaveAiConfig(); });
      voCustomModelInput.addEventListener('input', function () { voSaveAiConfig(); });
      voCustomBaseUrl.addEventListener('change', function () { voSaveAiConfig(); });
    }

    // Restore separate voiceover script-AI settings when panel opens
    function voRestoreAiSettings() {
      self._voRestoreAiSettings = voRestoreAiSettings;
      window.electronAPI.getSettings(['vo_ai_config', 'ai_config']).then(async function (r) {
        var cfg = r.vo_ai_config || r.ai_config || {};
        if (cfg.provider) voAiProviderSel.value = cfg.provider;
        var provider = voAiProviderSel.value;
        if (provider === 'custom') {
          voCustomUrlGroup.style.display = 'block';
          voAiModelSel.style.display = 'none';
          voCustomModelInput.style.display = 'block';
          if (cfg.customBaseUrl) voCustomBaseUrl.value = cfg.customBaseUrl;
          if (cfg.model) voCustomModelInput.value = cfg.model;
        } else {
          voCustomUrlGroup.style.display = 'none';
          voAiModelSel.style.display = 'block';
          voCustomModelInput.style.display = 'none';
          if (cfg.model) {
            // model option may not exist yet — keep as data attr until fetch
            voAiModelSel.dataset.pendingModel = cfg.model;
          }
        }
        if (window.electronAPI && window.electronAPI.getSecureKey) {
          var secureKey = await window.electronAPI.getSecureKey(provider);
          if (secureKey) {
            voAiApiKeyInput.value = secureKey;
            voAutoFetchModels().then(function () {
              var pending = voAiModelSel.dataset.pendingModel;
              if (pending) {
                voAiModelSel.value = pending;
                delete voAiModelSel.dataset.pendingModel;
              }
            });
          } else if (provider === 'custom' && cfg.model) {
            voAiModelSel.style.display = 'none';
            voCustomModelInput.style.display = 'block';
            voCustomModelInput.value = cfg.model;
          }
        }
      });
    }

    if (voBtn) {
      voBtn.addEventListener('click', function () {
        if (document.getElementById('videoVoiceoverPanel').style.display === 'block') {
          voRestoreAiSettings();
        }
      });
    }

    if (voGenScriptBtn) {
      voGenScriptBtn.onclick = async function () {
        try {
          // Prefer the dedicated voiceover script model; fall back to article AI config
          var cfg = await new Promise(function (resolve) {
            window.electronAPI.getSettings(['vo_ai_config', 'ai_config']).then(function (r) {
              resolve(r.vo_ai_config && r.vo_ai_config.provider && (r.vo_ai_config.model || r.vo_ai_config.provider === 'custom')
                ? r.vo_ai_config
                : (r.ai_config || {}));
            });
          });
          if (voAiProviderSel && voAiProviderSel.value) {
            cfg = Object.assign({}, cfg, {
              provider: voAiProviderSel.value,
              model: voAiProviderSel.value === 'custom'
                ? (voCustomModelInput.value.trim() || voAiModelSel.value || cfg.model || '')
                : (voAiModelSel.value || cfg.model || ''),
              customBaseUrl: voAiProviderSel.value === 'custom' ? (voCustomBaseUrl.value.trim() || cfg.customBaseUrl || '') : (cfg.customBaseUrl || '')
            });
            voSaveAiConfig(cfg);
          }
          if (!cfg.provider || !cfg.model) { self.showToast(editorI18n('vo_no_ai_config'), 'error'); return; }
          var apiKey = '';
          if (window.electronAPI && window.electronAPI.getSecureKey) {
            apiKey = (await window.electronAPI.getSecureKey(cfg.provider)) || '';
          }
          if (!apiKey && voAiApiKeyInput && voAiApiKeyInput.value.trim() && voAiProviderSel && voAiProviderSel.value === cfg.provider) {
            apiKey = voAiApiKeyInput.value.trim();
          }
          if (!apiKey && cfg.provider !== 'opencode' && cfg.provider !== 'custom') {
            self.showToast(editorI18n('vo_no_ai_config'), 'error');
            return;
          }

          var video = self.guide.video;
          var filePath = video && (video.filePath || video.path);
          var durMs = (video && video.duration) || 0;
          var durSec = Math.round(durMs / 1000);

          // Vision-model soft check (keyword heuristic — same spirit as main.js VISION_KEYWORDS)
          var VISION_KW = ['vision', 'multimodal', 'gpt-4o', 'gpt-4-turbo', 'gpt-4.1', 'gpt-4.5', 'gpt-5',
            'claude-3', 'claude-4', 'claude-5', 'claude-sonnet', 'claude-opus', 'claude-haiku', 'claude-fable',
            'gemini', 'gemma', 'pixtral', 'llava', 'qwen-vl', 'qwen2-vl', 'qwen2.5-vl',
            'deepseek-vl', 'deepseek-v4-flash-vision', 'internvl', 'molmo', 'llama-4', 'llama4',
            'kimi-k2', 'glm-4v', 'minimax-m2', 'grok-4', 'muse-spark'];
          var modelL = String(cfg.model || '').toLowerCase();
          var maybeVision = VISION_KW.some(function (kw) { return modelL.indexOf(kw) !== -1; });
          if (self._artVisionMap && self._artVisionMap[cfg.model] === true) maybeVision = true;
          if (self._artVisionMap && self._artVisionMap[cfg.model] === false) maybeVision = false;
          if (_voVisionMap[cfg.model] === true) maybeVision = true;
          if (_voVisionMap[cfg.model] === false) maybeVision = false;

          var hasFrames = false;
          var contentItems = [];

          // 1. Extract frames from the actual recording (the model WATCHES the video)
          if (filePath && window.electronAPI && window.electronAPI.extractVideoFrame) {
            voStatusMsg(editorI18n('vo_extracting_frames'));
            var ts = (video.stepTimestamps || []);
            var points = [];
            if (ts.length > 1) {
              // Every step moment — no sampling cap; model must see all frames
              for (var ti = 0; ti < ts.length; ti++) points.push(ts[ti].time);
              if (points[points.length - 1] !== ts[ts.length - 1].time) points.push(ts[ts.length - 1].time);
            } else if (durMs > 0) {
              var n = Math.max(4, Math.ceil(durMs / 12000));
              for (var pi = 0; pi < n; pi++) points.push(Math.floor((durMs * pi) / n));
            } else {
              points = [0];
            }

            for (var fi = 0; fi < points.length; fi++) {
              try {
                var frame = await window.electronAPI.extractVideoFrame(filePath, points[fi], 1024);
                if (frame) {
                  var fsmall = await self._downscaleImage(frame, 768, 0.65);
                  if (fsmall) {
                    var secLabel = (points[fi] / 1000).toFixed(1);
                    contentItems.push({ type: 'text', text: '\n[Frame ' + (fi + 1) + '/' + points.length + ' at ' + secLabel + 's]' });
                    contentItems.push({ type: 'image_url', image_url: { url: fsmall } });
                    hasFrames = true;
                  }
                }
              } catch (e) { /* skip frame */ }
              if (hasFrames) voStatusMsg(editorI18n('vo_extracting_frames') + ' (' + (fi + 1) + '/' + points.length + ')');
            }
          }

          // 2. Build prompt — frames are primary source, step titles are HINTS only
          var steps = (self.guide.steps || []);
          var stepLines = steps.map(function (s, i) {
            return (i + 1) + '. ' + String(s.title || s.description || '').replace(/\s+/g, ' ').trim();
          }).filter(function (l) { return !/^\d+\.\s*$/.test(l); });

          var prompt;
          if (hasFrames) {
            prompt = 'ROLE: You are an expert how-to / tutorial video voiceover writer. You write the spoken narration track that plays over a screen-recording while the viewer follows along.\n' +
              'You are watching every frame from this screen-recording (chronological order, timestamps in seconds). Look at ALL frames carefully — what is clicked, what changes on screen, what the user should notice.\n' +
              'Guide title: ' + (self.guide.name || 'Tutorial') + '\n' +
              (durSec > 0 ? 'Video duration: about ' + durSec + ' seconds.\n' : '') +
              '\nStep titles below are ONLY rough hints and may be WRONG or out of date — TRUST WHAT YOU SEE IN THE FRAMES.\n' +
              'Step hints:\n' + (stepLines.join('\n') || '(none)') + '\n\n' +
              'Write the complete, high-quality English voiceover that narrates this how-to from start to finish: what the user does, what they see, and why each action matters.\n' +
              'Cover every step and every meaningful on-screen action — no fixed word count and no artificial shortening. Write as much clear, natural narration as the video needs to fully explain the tutorial at a comfortable speaking pace.\n' +
              'Tone: friendly, confident, professional — like a helpful instructor talking to a real person who is doing this right now.\n' +
              'Rules: plain spoken English only — no markdown, no emojis, no stage directions, no headings, no timestamps in the output. Spell out small numbers naturally. Be concrete (name real buttons/menus you see in the frames).\n' +
              'Do NOT say what you will do. Do NOT start with "I\'ll" or "Here is". Start with the first spoken sentence of the tutorial.\n' +
              'Output ONLY the finished voiceover script text.';
          } else {
            prompt = 'ROLE: You are an expert how-to / tutorial video voiceover writer. You write the spoken narration track for screen-recording tutorial videos.\n' +
              'Guide title: ' + (self.guide.name || 'Tutorial') + '\n' +
              (durSec > 0 ? 'Video duration: about ' + durSec + ' seconds.\n' : '') +
              'Steps (no video frames available — use these titles):\n' + (stepLines.join('\n') || '(no steps)') + '\n\n' +
              'Write the complete, clear English voiceover that narrates this how-to from start to finish.\n' +
              'Cover every step — no fixed word count and no artificial shortening. Write as much clear, natural narration as needed at a comfortable speaking pace.\n' +
              'Tone: friendly, confident, professional — like a helpful instructor.\n' +
              'Rules: plain spoken English only — no markdown, no emojis, no stage directions, no headings. Spell out small numbers naturally.\n' +
              'Do NOT say what you will do. Do NOT start with "I\'ll" or "Here is". Start with the first spoken sentence.\n' +
              'Output ONLY the finished voiceover script text.';
          }

          // If we have frames but model likely can't see images — warn once, then proceed
          if (hasFrames && !maybeVision) {
            var cont = await window.appConfirm(
              editorI18n('vo_warn_no_vision', { model: cfg.model }),
              editorI18n('art_warn_no_vision_title')
            );
            if (!cont) { voStatusMsg(''); return; }
          }

          var messageContent;
          if (hasFrames) {
            messageContent = [{ type: 'text', text: prompt }].concat(contentItems);
          } else {
            messageContent = prompt;
          }

          voGenScriptBtn.disabled = true;
          voStatusMsg(hasFrames ? editorI18n('vo_generating_script_watching') : editorI18n('vo_generating_script'));
          var res = await window.electronAPI.aiChatCompletion({
            provider: cfg.provider,
            apiKey: apiKey,
            model: cfg.model,
            messages: [{ role: 'user', content: messageContent }],
            maxTokens: 8000,
            temperature: 0.7,
            timeoutMs: 180000,
            stream: false,
            customBaseUrl: cfg.customBaseUrl || undefined
          });
          voGenScriptBtn.disabled = false;
          if (res.error) { voStatusMsg(res.error); return; }
          var text = (res.text || '').replace(/^"|"$/g, '').trim();
          // Strip common meta preambles ("I'll draft…", "Here is the script:")
          text = text.replace(/^(?:i['’]?ll|i will|let me|allow me)\b[^\n]{0,200}[.:]\s*(?:\n|$)/i, '').trim();
          text = text.replace(/^(?:here(?:'s| is)|the script(?: is)?|below is)[\s:]+\n?/i, '').trim();
          var raw = String(res.text || '').trim();
          var looksMeta = /^(i['’]?ll|i will|let me|sure|of course)/i.test(raw) &&
            (text.length < 40 || (!/\n/.test(raw) && raw.split(/\s+/).length < 50));
          if (!text || looksMeta) {
            var diagBits = [];
            if (res.finishReason) diagBits.push('finish=' + res.finishReason);
            voStatusMsg(editorI18n('vo_empty_script') + (diagBits.length ? ' (' + diagBits.join(', ') + ')' : '') +
              (res.error ? ' — ' + res.error : ' — ' + String(res.text || text).slice(0, 100)));
            return;
          }
          voScriptTa.value = text;
          voStatusMsg('');
          try { voScriptTa.scrollIntoView({ block: 'center' }); } catch (e) { }
          self.showToast(editorI18n('toast_vo_script_ready'), 'success');
        } catch (e) {
          voGenScriptBtn.disabled = false;
          voStatusMsg(e.message);
        }
      };
    }

    if (voGenAudioBtn) {
      voGenAudioBtn.onclick = async function () {
        var key = voKeyInput.value.trim();
        var script = voScriptTa.value.trim();
        if (!key) { self.showToast(editorI18n('vo_no_key'), 'error'); return; }
        if (!script) { self.showToast(editorI18n('vo_no_script'), 'error'); return; }
        if (window.electronAPI && window.electronAPI.saveSecureKey) {
          window.electronAPI.saveSecureKey('mistral', key);
        }
        voGenAudioBtn.disabled = true;
        voStatusMsg(editorI18n('vo_generating_audio'));
        var res = await window.electronAPI.ttsGenerate({
          apiKey: key,
          text: script,
          voiceId: voVoiceSel.value || ''
        });
        voGenAudioBtn.disabled = false;
        if (res.error) { voStatusMsg(res.error); return; }
        self._voAudioPath = res.filePath;
        voAudioPlayer.src = res.audioDataUrl;
        voAudioPlayer.style.display = 'inline-block';
        voStatusMsg('');
        try { voAudioPlayer.scrollIntoView({ block: 'center' }); } catch (e) { }
        self.showToast(editorI18n('toast_vo_audio_ready'), 'success');
      };
    }

    if (voAttachBtn) {
      voAttachBtn.onclick = async function () {
        var video = self.guide.video;
        if (!video || !video.filePath) { self.showToast(editorI18n('vo_no_video'), 'error'); return; }
        if (!self._voAudioPath) { self.showToast(editorI18n('vo_no_audio_first'), 'error'); return; }
        var modeEl = document.querySelector('input[name="voMode"]:checked');
        var mode = (modeEl && modeEl.value) || 'replace';
        var defaultName = (self.guide.name || 'video') + '-voiceover.mp4';
        var outPath = await window.electronAPI.selectSavePath({
          title: editorI18n('vo_save_title'),
          defaultPath: defaultName,
          filters: [{ name: 'MP4', extensions: ['mp4'] }]
        });
        if (!outPath) return;
        voAttachBtn.disabled = true;
        voStatusMsg(editorI18n('vo_attaching'));
        var res = await window.electronAPI.voiceoverAttach({
          videoPath: video.filePath,
          audioPath: self._voAudioPath,
          outputPath: outPath,
          mode: mode
        });
        voAttachBtn.disabled = false;
        if (res.error) { voStatusMsg(res.error); return; }
        voStatusMsg('');
        self.showToast(editorI18n('toast_vo_attached', { path: outPath }), 'success');
      };
    }
  },

  _drawVideoBlurPreview(cx, cy) {
    var canvas = document.getElementById('videoBlurCanvas');
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Draw existing regions (only those active at current playhead)
    var playerEl = document.getElementById('videoPlayer');
    var nowSec = (playerEl && typeof playerEl.currentTime === 'number') ? playerEl.currentTime : 0;
    var self = this;
    this._videoBlurRegions.forEach(function (r) {
      if (!self._isBlurRegionActive(r, nowSec)) return;
      ctx.fillStyle = 'rgba(124,58,237,0.35)';
      ctx.fillRect(r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
    });

    // Draw current selection
    if (this._videoBlurStart) {
      var s = this._videoBlurStart;
      var x = Math.min(s.x, cx);
      var y = Math.min(s.y, cy);
      var w = Math.abs(cx - s.x);
      var h = Math.abs(cy - s.y);
      ctx.fillStyle = 'rgba(239,68,68,0.3)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 3]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }
  },

  _renderVideoBlurOverlay() {
    var canvas = document.getElementById('videoBlurCanvas');
    if (!canvas) return;
    var self = this;
    // Sync canvas to video element size
    var playerEl = document.getElementById('videoPlayer');
    if (playerEl) {
      var vr = playerEl.getBoundingClientRect();
      canvas.width = Math.round(vr.width);
      canvas.height = Math.round(vr.height);
      canvas.style.width = vr.width + 'px';
      canvas.style.height = vr.height + 'px';
      canvas.style.top = (playerEl.offsetTop) + 'px';
      canvas.style.left = (playerEl.offsetLeft) + 'px';
      if (!playerEl._blurTuBound) {
        playerEl._blurTuBound = true;
        playerEl.addEventListener('timeupdate', function () {
          if (self._videoBlurRegions && self._videoBlurRegions.length) self._renderVideoBlurOverlay();
        });
      }
    }
    var nowSec = (playerEl && typeof playerEl.currentTime === 'number') ? playerEl.currentTime : 0;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var active = this._videoBlurRegions.filter(function (r) {
      return self._isBlurRegionActive(r, nowSec);
    });
    if (active.length === 0 && !this._videoBlurStart) {
      // Keep canvas visible only while drawing; hide otherwise
      if (canvas.style.pointerEvents !== 'auto') canvas.style.display = 'none';
      return;
    }
    canvas.style.display = 'block';

    active.forEach(function (r, i) {
      ctx.fillStyle = 'rgba(124,58,237,0.35)';
      ctx.fillRect(r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
      var tag = r.label || editorI18n('blur_region', { n: i + 1 });
      if (isFinite(r.start) && isFinite(r.end)) {
        tag += ' [' + r.start.toFixed(1) + 's–' + r.end.toFixed(1) + 's]';
      }
      ctx.fillStyle = 'white';
      ctx.font = 'bold 11px Cairo, sans-serif';
      ctx.fillText(tag, r.x * canvas.width + 4, r.y * canvas.height + 14);
    });
  },

  _renderVideoBlurList() {
    var self = this;
    var list = document.getElementById('videoBlurRegionsList');
    if (!list) return;

    if (this._videoBlurRegions.length === 0) {
      list.innerHTML = '<div style="color:#a78bfa;font-size:12px;text-align:center;padding:8px;">' + editorI18n('blur_no_regions_yet') + '</div>';
      return;
    }

    var html = '';
    this._videoBlurRegions.forEach(function (r, i) {
      var timeNote = '';
      if (isFinite(r.start) && isFinite(r.end)) {
        timeNote = ' <span style="color:#c4b5fd;font-size:11px;">' + r.start.toFixed(1) + 's–' + r.end.toFixed(1) + 's</span>';
      }
      html += '<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:rgba(124,58,237,0.15);border-radius:8px;margin-bottom:4px;">' +
        '<span style="color:white;font-size:12px;"><i class="bi bi-shield-fill" style="color:#a78bfa;margin-left:4px;"></i> ' + (r.label || editorI18n('blur_region', { n: i + 1 })) + timeNote + '</span>' +
        '<button data-blur-id="' + r.id + '" style="background:#dc2626;color:white;border:none;padding:3px 8px;border-radius:6px;font-size:11px;cursor:pointer;"><i class="bi bi-trash"></i></button>' +
        '</div>';
    });
    list.innerHTML = html;

    list.querySelectorAll('button[data-blur-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.blurId;
        self._videoBlurRegions = self._videoBlurRegions.filter(function (r) { return r.id !== id; });
        
        // Fix: Sync to guide state and persist
        self.guide.videoBlurRegions = self._videoBlurRegions.slice();
        self.saveGuide(true);

        self._renderVideoBlurOverlay();
        self._renderVideoBlurList();
      });
    });
  },

  // =====================
  // AUTO-BLUR VIDEO (OCR-based)
  // =====================
  async autoBlurVideo() {
    await SteptutLibs.load('tesseract');
    var self = this;
    var video = this.guide.video;
    if (!video || !video.filePath) {
      this.showToast(editorI18n('toast_no_video'), 'error');
      return;
    }
    if (typeof Tesseract === 'undefined') {
      this.showToast(editorI18n('toast_ocr_unavailable'), 'error');
      return;
    }

    var autoBtn = document.getElementById('videoBlurAutoBtn');
    if (autoBtn) { autoBtn.disabled = true; autoBtn.textContent = editorI18n('ocr_analyzing'); }

    try {
      this.showToast(editorI18n('toast_extracting_frames'), 'info');

      // Get video duration from the player or guide data
      var playerEl = document.getElementById('videoPlayer');
      var durationMs = (video.duration && video.duration > 0) ? video.duration
        : (playerEl && playerEl.duration) ? playerEl.duration * 1000 : 10000;
      var durationSec = Math.ceil(durationMs / 1000);

      // Scan every second of the video for full coverage
      var timestamps = [];
      for (var sec = 0; sec < durationSec; sec++) {
        timestamps.push(sec * 1000);
      }
      // Always include the last moment
      if (timestamps[timestamps.length - 1] < durationMs - 500) {
        timestamps.push(Math.round(durationMs - 500));
      }

      var allBoxes = [];
      var patterns = this._sensitivePatterns();
      var worker = null;
      var lastFrameBoxes = [];

      try {
        worker = await Tesseract.createWorker('eng+ara', 1, {
          logger: function (m) {
            if (m.status === 'recognizing text' && m.progress) {
              var navInfo = document.getElementById('navInfo');
              if (navInfo) navInfo.textContent = editorI18n('ocr_video_pct', { n: Math.round(m.progress * 100) });
            }
          }
        });
        // Set optimal parameters for sensitive data detection
        await worker.setParameters({
          tessedit_pageseg_mode: '3',
          preserve_interword_spaces: '1'
        });

        var lastFrameHash = '';

        for (var fi = 0; fi < timestamps.length; fi++) {
          if (fi % 5 === 0) this.showToast(editorI18n('toast_analyzing_frame', { cur: fi + 1, total: timestamps.length }), 'info');

          if (autoBtn) autoBtn.textContent = editorI18n('ocr_frame_progress', { cur: fi + 1, total: timestamps.length });
          var frameTsSec = timestamps[fi] / 1000;
          // Extract at full resolution for maximum OCR accuracy
          var frameDataUrl = await window.electronAPI.extractVideoFrame(video.filePath, timestamps[fi]);
          if (!frameDataUrl) continue;

          // Static frame: re-stamp prior detections at this time so ranges stay continuous
          var frameHash = frameDataUrl.length.toString() + frameDataUrl.substring(frameDataUrl.length - 200);
          if (frameHash === lastFrameHash) {
            for (var lb = 0; lb < lastFrameBoxes.length; lb++) {
              allBoxes.push({
                x: lastFrameBoxes[lb].x, y: lastFrameBoxes[lb].y,
                w: lastFrameBoxes[lb].w, h: lastFrameBoxes[lb].h,
                label: lastFrameBoxes[lb].label, t: frameTsSec
              });
            }
            frameDataUrl = null;
            continue;
          }
          lastFrameHash = frameHash;
          lastFrameBoxes = [];

          try {
            // Dual-pass: pre-process returns [contrast, binary] variants
            var prepData = await self._preprocessForOCR(frameDataUrl);
            frameDataUrl = null; // Release memory immediately
            var frameBoxes = [];

            for (var vIdx = 0; vIdx < prepData.variants.length; vIdx++) {
              var result = await worker.recognize(prepData.variants[vIdx]);
              prepData.variants[vIdx] = null;
              var words = (result.data && result.data.words) || [];
              var lines = (result.data && result.data.lines) || [];
              var imgW = result.data.width || prepData.width || 1;
              var imgH = result.data.height || prepData.height || 1;

              // Check individual words
              words.forEach(function (word) {
                if (!word.text || word.text.length < 3) return;
                patterns.forEach(function (pat) {
                  var rx = new RegExp(pat.regex.source, pat.regex.flags);
                  if (rx.test(word.text)) {
                    frameBoxes.push({
                      x: word.bbox.x0 / imgW,
                      y: word.bbox.y0 / imgH,
                      w: (word.bbox.x1 - word.bbox.x0) / imgW,
                      h: (word.bbox.y1 - word.bbox.y0) / imgH,
                      label: pat.label,
                      t: frameTsSec
                    });
                  }
                });
              });

              // Check concatenated line text for multi-word patterns
              lines.forEach(function (line) {
                if (!line.text) return;
                patterns.forEach(function (pat) {
                  var rx = new RegExp(pat.regex.source, pat.regex.flags);
                  var match;
                  while ((match = rx.exec(line.text)) !== null) {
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
                      frameBoxes.push({
                        x: boxX0 / imgW,
                        y: boxY0 / imgH,
                        w: (boxX1 - boxX0) / imgW,
                        h: (boxY1 - boxY0) / imgH,
                        label: pat.label,
                        t: frameTsSec
                      });
                    }
                  }
                });
              });
            }

            for (var fb = 0; fb < frameBoxes.length; fb++) {
              allBoxes.push(frameBoxes[fb]);
              lastFrameBoxes.push(frameBoxes[fb]);
            }
          } catch (ocrErr) {
            console.warn('[VideoOCR] Error on frame ' + (fi + 1) + ':', ocrErr);
          }
        }

        await worker.terminate();
      } catch (initErr) {
        console.error('[VideoOCR] Tesseract init failed:', initErr);
        this.showToast(editorI18n('toast_ocr_load_fail', { error: initErr.message || initErr }), 'error');
        if (worker) try { await worker.terminate(); } catch (e) { }
      }

      var navInfo2 = document.getElementById('navInfo');
      if (navInfo2) navInfo2.textContent = '';

      if (allBoxes.length === 0) {
        this.showToast(editorI18n('toast_no_sensitive_video'), 'info');
        return;
      }

      // Spatial-temporal tracks: same region seen close in time → one timed range
      var TIME_GAP = 1.75;
      allBoxes.sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
      var tracks = [];
      allBoxes.forEach(function (box) {
        var best = null;
        for (var ti = 0; ti < tracks.length; ti++) {
          var tr = tracks[ti];
          if ((box.t || 0) - tr.endT > TIME_GAP) continue;
          var ox = Math.max(0, Math.min(tr.x + tr.w, box.x + box.w) - Math.max(tr.x, box.x));
          var oy = Math.max(0, Math.min(tr.y + tr.h, box.y + box.h) - Math.max(tr.y, box.y));
          var overlapArea = ox * oy;
          var boxArea = box.w * box.h;
          if (boxArea > 0 && overlapArea / boxArea > 0.4) { best = tr; break; }
        }
        if (best) {
          var nx = Math.min(best.x, box.x);
          var ny = Math.min(best.y, box.y);
          best.w = Math.max(best.x + best.w, box.x + box.w) - nx;
          best.h = Math.max(best.y + best.h, box.y + box.h) - ny;
          best.x = nx;
          best.y = ny;
          best.startT = Math.min(best.startT, box.t || 0);
          best.endT = Math.max(best.endT, box.t || 0);
        } else {
          tracks.push({
            x: box.x, y: box.y, w: box.w, h: box.h,
            label: box.label,
            startT: box.t || 0,
            endT: box.t || 0
          });
        }
      });

      // Drop prior auto-detected regions so re-scan does not stack full-duration leftovers
      var autoSuffix = editorI18n('auto_detect_suffix');
      self._videoBlurRegions = self._videoBlurRegions.filter(function (r) {
        return !(r.label && String(r.label).indexOf(autoSuffix) !== -1);
      });

      // Add padding + time window (auto regions only — manual stays full-length)
      var addedCount = 0;
      tracks.forEach(function (box) {
        var pad = 0.005;
        var tPad = 0.35;
        self._videoBlurRegions.push({
          id: Date.now().toString() + '_' + addedCount,
          x: Math.round(Math.max(0, box.x - pad) * 10000) / 10000,
          y: Math.round(Math.max(0, box.y - pad) * 10000) / 10000,
          w: Math.round(Math.min(1 - box.x + pad, box.w + pad * 2) * 10000) / 10000,
          h: Math.round(Math.min(1 - box.y + pad, box.h + pad * 2) * 10000) / 10000,
          label: box.label + autoSuffix,
          start: Math.max(0, Math.round((box.startT - tPad) * 100) / 100),
          end: Math.round((box.endT + tPad + 1) * 100) / 100,
          auto: true
        });
        addedCount++;
      });

      // Update UI
      self.guide.videoBlurRegions = self._videoBlurRegions.slice();
      self.saveGuide(true);
      self._renderVideoBlurOverlay();
      self._renderVideoBlurList();
      self.showToast(editorI18n('toast_sensitive_regions_found', { n: addedCount }), 'success');

    } finally {
      if (autoBtn) {
        autoBtn.disabled = false;
        autoBtn.innerHTML = '<i class="bi bi-search"></i> ' + editorI18n('blur_auto_detect_btn');
      }
    }
  },

  _isBlurRegionActive(r, tSec) {
    if (!r) return false;
    var hasTime = isFinite(r.start) && isFinite(r.end) && r.end > r.start;
    if (!hasTime) return true;
    var t = tSec || 0;
    return t >= r.start && t <= r.end;
  }
});
