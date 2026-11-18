function editorI18n(k, vars) {
  if (!window.AppI18n) return k;
  return vars ? window.AppI18n.format(k, vars) : window.AppI18n.get(k);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** OpenCode Zen free-tier models (curated): free ids + Big Pickle stealth model. */
function isFreeOpenCodeModel(id) {
  id = String(id || '');
  id = id.replace(/^opencode\//i, '');
  return id === 'big-pickle' || /-free$/i.test(id) || /free/i.test(id);
}

(function () {
  var _dialogResolve = null;

  function _dlgGet(key, fallback) {
    return window.AppI18n ? window.AppI18n.get(key) : fallback;
  }

  function _closeAppDialog(result) {
    var ov = document.getElementById('appDialogOverlay');
    if (ov) ov.hidden = true;
    var fn = _dialogResolve;
    _dialogResolve = null;
    if (fn) fn(result);
  }

  window.appAlert = function (message, title) {
    return new Promise(function (resolve) {
      var ov = document.getElementById('appDialogOverlay');
      if (!ov) {
        window.alert(message);
        resolve();
        return;
      }
      _dialogResolve = function () { resolve(); };
      document.getElementById('appDialogTitle').textContent = title || _dlgGet('dialog_notice', 'Notice');
      var msg = document.getElementById('appDialogMessage');
      msg.hidden = false;
      msg.textContent = message;
      var inp = document.getElementById('appDialogInput');
      inp.hidden = true;
      var cancel = document.getElementById('appDialogCancel');
      cancel.hidden = true;
      var ok = document.getElementById('appDialogOk');
      ok.textContent = _dlgGet('btn_ok', 'OK');
      ok.onclick = function () { _closeAppDialog(true); };
      ov.hidden = false;
    });
  };

  window.appConfirm = function (message, title) {
    return new Promise(function (resolve) {
      var ov = document.getElementById('appDialogOverlay');
      if (!ov) {
        resolve(window.confirm(message));
        return;
      }
      _dialogResolve = resolve;
      document.getElementById('appDialogTitle').textContent = title || _dlgGet('dialog_confirm_title', 'Confirm');
      var msg = document.getElementById('appDialogMessage');
      msg.hidden = false;
      msg.textContent = message;
      document.getElementById('appDialogInput').hidden = true;
      var cancel = document.getElementById('appDialogCancel');
      cancel.hidden = false;
      cancel.textContent = _dlgGet('cancel_btn', 'Cancel');
      var ok = document.getElementById('appDialogOk');
      ok.textContent = _dlgGet('btn_ok', 'OK');
      cancel.onclick = function () { _closeAppDialog(false); };
      ok.onclick = function () { _closeAppDialog(true); };
      ov.hidden = false;
    });
  };

  window.appPrompt = function (message, defaultValue, title) {
    return new Promise(function (resolve) {
      var ov = document.getElementById('appDialogOverlay');
      if (!ov) {
        resolve(window.prompt(message, defaultValue != null ? String(defaultValue) : ''));
        return;
      }
      _dialogResolve = resolve;
      document.getElementById('appDialogTitle').textContent = title || _dlgGet('dialog_prompt_title', 'Input');
      var msg = document.getElementById('appDialogMessage');
      msg.hidden = false;
      msg.textContent = message;
      var inp = document.getElementById('appDialogInput');
      inp.hidden = false;
      inp.value = defaultValue != null ? String(defaultValue) : '';
      var cancel = document.getElementById('appDialogCancel');
      cancel.hidden = false;
      cancel.textContent = _dlgGet('cancel_btn', 'Cancel');
      var ok = document.getElementById('appDialogOk');
      ok.textContent = _dlgGet('btn_ok', 'OK');
      cancel.onclick = function () { _closeAppDialog(null); };
      ok.onclick = function () { _closeAppDialog(inp.value); };
      setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) { } }, 50);
      ov.hidden = false;
    });
  };
})();

class EditorController {
  constructor() {
    this.guide = null;
    this.selectedStepId = null;
    this.history = [];
    this.historyIndex = -1;
    this.annTool = 'arrow';
    this.annColor = '#e74c3c';
    this.annSize = 3;
    this.annStepId = null;
    this.anns = [];
    this.isDrawing = false;
    this.currentAnn = null;
    this.canvas = null;
    this.ctx = null;
    this.init();
  }

  async init() {
    this.canvas = document.getElementById('annotationCanvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this._previewMode = 'cover';
    this._previewTimer = null;
    this._autoSaveTimer = null;
    this._lastSavedHash = '';
    this.bindEvents();
    this.initFontDropdown();
    this.initTemplateGallery();
    this.initLivePreview();
    await this.loadGuide();
    this.startAutoSave();
    var self = this;
    window.addEventListener('beforeunload', function () {
      if (self._autoSaveTimer) {
        clearInterval(self._autoSaveTimer);
        self._autoSaveTimer = null;
      }
      // v1 dropped up to 30 s of work on close; flush synchronously instead.
      self._flushOnUnload();
    });
  }

  /** Cheap change detector: the guide JSON with large data URLs reduced to length + tail. */
  _autoSaveFingerprint() {
    if (!this.guide) return '';
    return JSON.stringify(this.guide, function (k, v) {
      if (k === '_bakedImg' || k === '_composerUi') return undefined;
      if (typeof v === 'string' && v.length > 2048 && v.lastIndexOf('data:', 0) === 0) return 'D' + v.length + ':' + v.slice(-48);
      return v;
    });
  }

  /** Export labels & layout follow editor UI language (Theme Studio locale). */
  _exportLangIsEn() {
    return !!(window.AppI18n && window.AppI18n.currentLang === 'en');
  }

  _stripHtml(s) {
    return String(s || '').replace(/<[^>]+>/g, '');
  }

  async _attachComposerUi(g) {
    var logo = '';
    if (window.electronAPI && window.electronAPI.getBrandLogoDataUrl) {
      try { logo = await window.electronAPI.getBrandLogoDataUrl(); } catch (e) { logo = ''; }
    }
    var steps = g.steps || [];
    var imgCount = 0;
    for (var ci = 0; ci < steps.length; ci++) { if (steps[ci].screenshot) imgCount++; }
    var langEn = this._exportLangIsEn();
    g._composerUi = {
      logo: logo,
      dir: langEn ? 'ltr' : 'rtl',
      langEn: langEn,
      product: editorI18n('product_name'),
      headerMedium: editorI18n('composer_title_medium'),
      headerNotion: editorI18n('composer_title_notion'),
      desc: editorI18n('composer_panel_desc'),
      btnStart: editorI18n('composer_btn_start'),
      pasteText: editorI18n('composer_paste_text'),
      editorMissing: editorI18n('composer_editor_missing'),
      retry: editorI18n('composer_retry'),
      doneTitle: editorI18n('composer_done_title'),
      doneMsg: editorI18n('composer_done_msg'),
      close: editorI18n('composer_close'),
      statusDone: editorI18n('composer_status_done'),
      processing: editorI18n('composer_processing'),
      imageProgTpl: editorI18n('composer_image_prog'),
      metaLine: editorI18n('composer_meta_line', { steps: steps.length, images: imgCount }),
      thumbDone: editorI18n('composer_thumb_done'),
      thumbPending: editorI18n('composer_thumb_pending'),
      stepWord: editorI18n('composer_step_word'),
      stepFallbackTpl: editorI18n('export_step_fallback', { n: '{{N}}' })
    };
    return g;
  }

  startAutoSave() {
    // Safety net for edits that bypass pushHistory(); the main path is _scheduleAutoSave().
    var self = this;
    this._autoSaveTimer = setInterval(function () {
      if (!self.guide || (self._isUnsavedNewGuide && !self.guide.steps.length)) return;
      if (self._autoSaveFingerprint() !== self._lastSavedHash) self.saveGuide(true);
    }, 15000);
  }

  showModal(id) {
    document.getElementById(id).classList.add('show');
  }

  hideModal(id) {
    document.getElementById(id).classList.remove('show');
  }

  showToast(msg, type) {
    var c = document.getElementById('toastContainer');
    var t = document.createElement('div');
    t.className = 'toast-item ' + (type || 'info');
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(function () { t.remove(); }, 3000);
  }

  bindEvents() {
    var self = this;

    document.getElementById('startRecordingBtn').addEventListener('click', function () {
      if (!window.electronAPI) return;
      // Persist pending edits first; the recording becomes a new guide when it stops.
      var before = self.guide && self.guide.steps && self.guide.steps.length ? self.saveGuide(true) : Promise.resolve();
      before.then(function () {
        return window.electronAPI.startRecording(self._recordingOptions(null, 0));
      }).then(function () {
        self.showToast(editorI18n('toast_recording_started'), 'success');
      });
    });

    document.getElementById('continueRecordingBtn').addEventListener('click', function () {
      if (window.electronAPI && self.guide && self.guide.steps && self.guide.steps.length > 0) {
        var existingCount = self.guide.steps.length;
        self.saveGuide(true).then(function () {
          // New steps are appended to this guide by the main process when recording stops.
          return window.electronAPI.continueRecording(self._recordingOptions(self.guide.id, existingCount));
        }).then(function () {
          self.showToast(editorI18n('toast_continue_recording', { n: existingCount + 1 }), 'success');
        });
      }
    });

    // Add "Back to Dashboard" Button
    var btnBack = document.createElement('button');
    btnBack.className = 'nav-btn';
    btnBack.innerHTML = '<i class="bi bi-arrow-right"></i> <span data-i18n="back_to_dash">' + editorI18n('back_to_dash') + '</span>';
    btnBack.style.marginRight = '10px';
    btnBack.addEventListener('click', function () {
      // Save fast then reload main process dashboard
      self.saveGuide(true).then(() => {
        window.location.href = 'dashboard.html';
      });
    });
    document.querySelector('.nav-right').prepend(btnBack);

    document.getElementById('addStepBtn').addEventListener('click', function () { self.addManualStep(); });
    document.getElementById('emptyAddBtn').addEventListener('click', function () { self.addManualStep(); });
    document.getElementById('undoBtn').addEventListener('click', function () { self.undo(); });
    document.getElementById('redoBtn').addEventListener('click', function () { self.redo(); });
    document.getElementById('exportPdfBtn').addEventListener('click', function () { self.openPdfModal(); });
    document.getElementById('exportHtmlBtn').addEventListener('click', function () { self.openPdfModal(); });
    document.getElementById('exportJsonBtn').addEventListener('click', function () { self.exportJSON(); });
    document.getElementById('importJsonBtn').addEventListener('click', function () { self.importJSON(); });
    document.getElementById('exportMdBtn').addEventListener('click', function () { self.exportMarkdown(); });
    document.getElementById('exportGifBtn').addEventListener('click', function () { self.openGifEditor(); });
    document.getElementById('exportFfmpegGifBtn').addEventListener('click', function () { self.exportFfmpegFile('gif'); });
    document.getElementById('exportFfmpegMp4Btn').addEventListener('click', function () { self.exportFfmpegFile('mp4'); });
    document.getElementById('exportNotionBtn').addEventListener('click', function () { self.exportNotion(); });
    document.getElementById('exportMediumBtn').addEventListener('click', function () { self.exportMedium(); });
    document.getElementById('downloadImagesBtn').addEventListener('click', function () { self.downloadAllImages(); });
    document.getElementById('openDesignerBtn').addEventListener('click', function () { self.openDesigner(); });

    var moreBtn = document.getElementById('moreExportsBtn');
    var moreMenu = document.getElementById('moreExportsMenu');
    moreBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      moreMenu.classList.toggle('show');
      customizeMenu.classList.remove('show');
      toolsMenu.classList.remove('show');
    });

    // التخصيص dropdown
    var customizeBtn = document.getElementById('customizeBtn');
    var customizeMenu = document.getElementById('customizeMenu');
    customizeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      customizeMenu.classList.toggle('show');
      moreMenu.classList.remove('show');
      toolsMenu.classList.remove('show');
    });

    // أدوات dropdown
    var toolsBtn = document.getElementById('toolsBtn');
    var toolsMenu = document.getElementById('toolsMenu');
    toolsBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toolsMenu.classList.toggle('show');
      moreMenu.classList.remove('show');
      customizeMenu.classList.remove('show');
    });

    document.addEventListener('click', function () {
      moreMenu.classList.remove('show');
      customizeMenu.classList.remove('show');
      toolsMenu.classList.remove('show');
    });

    // PPTX shortcut in export dropdown
    var pptxBtn2 = document.getElementById('exportPptxBtn2');
    if (pptxBtn2) pptxBtn2.addEventListener('click', function () { self.openPdfModal(); });

    document.getElementById('saveBtn').addEventListener('click', function () { self.saveGuide(); });

    // Language Toggle
    var langBtn = document.getElementById('btnLangToggle');
    if (langBtn) {
      langBtn.addEventListener('click', function () {
        if (window.AppI18n) window.AppI18n.toggleLanguage();
      });
    }

    // Re-render dynamic content when language changes (may fire before loadGuide finishes)
    window.addEventListener('languageChanged', function () {
      if (!self.guide) return;
      self.renderSidebar();
      self.updateNavInfo();
      self.render();
      self.refreshTranslateModalI18n();
    });

    document.getElementById('autoBlurBtn').addEventListener('click', function () { self.autoBlurSensitive(); });
    document.getElementById('translateBtn').addEventListener('click', function () { self.showTranslationModal(); });

    // Translation Modal
    document.getElementById('translateModalClose').addEventListener('click', function () { self.hideModal('translateModalOverlay'); });
    document.getElementById('translateCancelBtn').addEventListener('click', function () { self.hideModal('translateModalOverlay'); });
    document.getElementById('translateApproveBtn').addEventListener('click', function () { self.applyTranslation(); });
    document.getElementById('translateStartBtn').addEventListener('click', function () { self.runTranslationWorkflow(); });

    // Title edits: update immediately, but record one undo entry per typing burst (v1 serialised
    // the whole guide — screenshots included — on every keystroke).
    var titleHistoryTimer = null;
    document.getElementById('guideTitle').addEventListener('input', function (e) {
      if (!self.guide) return;
      self.guide.name = e.target.value;
      document.title = 'Steptut - ' + self.guide.name;
      clearTimeout(titleHistoryTimer);
      titleHistoryTimer = setTimeout(function () { self.pushHistory(); }, 600);
    });

    // --- AI Titles Integration ---
    var aiProviderSel = document.getElementById('aiProvider');
    var aiApiKeyInput = document.getElementById('aiApiKey');
    var aiModelSel = document.getElementById('aiModelName');
    var aiCustomModelInput = document.getElementById('aiCustomModelName');
    var aiCustomUrlGroup = document.getElementById('aiCustomUrlGroup');
    var aiCustomBaseUrl = document.getElementById('aiCustomBaseUrl');
    var aiModelSpinner = document.getElementById('aiModelSpinner');
    var aiModelCount = document.getElementById('aiModelCount');

    // Helper: auto-fetch models for the current provider
    async function _autoFetchModels() {
      var provider = aiProviderSel.value;
      var apiKey = aiApiKeyInput.value.trim();
      if (!apiKey && provider !== 'custom' && provider !== 'opencode') return;

      aiModelSpinner.style.display = 'inline';
      aiModelCount.textContent = '';
      aiModelSel.innerHTML = '<option value="">' + editorI18n('ai_fetching_models') + '</option>';

      try {
        var fetchArgs = { provider: provider, apiKey: apiKey };
        if (provider === 'custom') fetchArgs.customBaseUrl = aiCustomBaseUrl.value.trim();

        var res = await window.electronAPI.fetchAiModels(fetchArgs);
        if (res.error) {
          aiModelSel.innerHTML = '<option value="">' + editorI18n('ai_fetch_failed', { error: res.error }) + '</option>';
          aiModelCount.textContent = '';
        } else if (res.models && res.models.length > 0) {
          // Sort: free OpenCode models first, then vision, then alphabetically
          res.models.sort(function(a, b) {
            if (provider === 'opencode') {
              var aFree = isFreeOpenCodeModel(a.id), bFree = isFreeOpenCodeModel(b.id);
              if (aFree && !bFree) return -1;
              if (!aFree && bFree) return 1;
            }
            if (a.vision === true && b.vision !== true) return -1;
            if (a.vision !== true && b.vision === true) return 1;
            return a.id.localeCompare(b.id);
          });
          aiModelSel.innerHTML = res.models.map(function(m) {
            var freeTag = (provider === 'opencode' && isFreeOpenCodeModel(m.id)) ? '🆓 ' : '';
            var label = freeTag + (m.vision === true ? '👓 ' : '') + (m.name || m.id);
            return '<option value="' + m.id + '">' + label + '</option>';
          }).join('');
          aiModelCount.textContent = editorI18n('ai_models_count', { n: res.models.length });

          // Try to re-select previously saved model
          var savedConfig = await new Promise(function(resolve) {
            window.electronAPI.getSettings('ai_config').then(function (r) { resolve(r.ai_config || {}); });
          });
          if (savedConfig.model && savedConfig.provider === provider) {
            aiModelSel.value = savedConfig.model;
          }
        } else {
          aiModelSel.innerHTML = '<option value="">' + editorI18n('ai_no_models') + '</option>';
          aiModelCount.textContent = '';
        }
      } catch (e) {
        aiModelSel.innerHTML = '<option value="">' + editorI18n('ai_connection_error') + '</option>';
      }
      aiModelSpinner.style.display = 'none';
    }

    // Provider change: toggle custom URL, load saved key, auto-fetch
    aiProviderSel.addEventListener('change', async function() {
      var provider = this.value;
      aiModelSel.innerHTML = '<option value="">' + editorI18n('ai_enter_api_key') + '</option>';
      aiModelCount.textContent = '';

      if (provider === 'custom') {
        aiCustomUrlGroup.style.display = 'block';
        aiModelSel.style.display = 'none';
        aiCustomModelInput.style.display = 'block';
      } else {
        aiCustomUrlGroup.style.display = 'none';
        aiModelSel.style.display = 'block';
        aiCustomModelInput.style.display = 'none';
      }

      // Load saved key for this provider
      if (window.electronAPI && window.electronAPI.getSecureKey) {
        var savedKey = await window.electronAPI.getSecureKey(provider);
        aiApiKeyInput.value = savedKey || '';
        // If key exists, auto-fetch
        if (savedKey) _autoFetchModels();
      }
    });

    // API Key blur: auto-save securely and auto-fetch models
    aiApiKeyInput.addEventListener('blur', async function() {
      var provider = aiProviderSel.value;
      var apiKey = this.value.trim();
      if (!apiKey) return;

      // Save securely
      if (window.electronAPI && window.electronAPI.saveSecureKey) {
        await window.electronAPI.saveSecureKey(provider, apiKey);
      }
      // Auto-fetch models
      _autoFetchModels();
    });

    // Also handle paste event for instant save
    aiApiKeyInput.addEventListener('paste', function() {
      var self2 = this;
      setTimeout(async function() {
        var provider = aiProviderSel.value;
        var apiKey = self2.value.trim();
        if (!apiKey) return;
        if (window.electronAPI && window.electronAPI.saveSecureKey) {
          await window.electronAPI.saveSecureKey(provider, apiKey);
        }
        _autoFetchModels();
      }, 100);
    });

    // Open AI Settings Modal: load saved config and auto-fetch
    document.getElementById('aiTitlesBtn').addEventListener('click', async function () {
      window.electronAPI.getSettings('ai_config').then(async function (r) {
        if (r.ai_config) {
          aiProviderSel.value = r.ai_config.provider || 'openrouter';
          // Toggle custom URL visibility
          if (r.ai_config.provider === 'custom') {
            aiCustomUrlGroup.style.display = 'block';
            aiModelSel.style.display = 'none';
            aiCustomModelInput.style.display = 'block';
            aiCustomModelInput.value = r.ai_config.model || '';
            if (r.ai_config.customBaseUrl) aiCustomBaseUrl.value = r.ai_config.customBaseUrl;
          } else {
            aiCustomUrlGroup.style.display = 'none';
            aiModelSel.style.display = 'block';
            aiCustomModelInput.style.display = 'none';
          }
        }
        // Load secure API key
        if (window.electronAPI && window.electronAPI.getSecureKey) {
          var secureKey = await window.electronAPI.getSecureKey(aiProviderSel.value);
          aiApiKeyInput.value = secureKey || '';
          // Auto-fetch if key exists
          if (secureKey) _autoFetchModels();
        }
      });
      self.showModal('aiSettingsModalOverlay');
    });

    document.getElementById('aiCancelBtn').addEventListener('click', function () {
      self.hideModal('aiSettingsModalOverlay');
    });

    document.getElementById('aiGenerateBtn').addEventListener('click', function () {
      self.generateAITitles();
    });

    // --- AI Article Writer Integration ---
    self._artAutoFetchModels = null;
    var artProviderSel = document.getElementById('artProvider');
    var artApiKeyInput = document.getElementById('artApiKey');
    var artModelSel = document.getElementById('artModelName');
    var artCustomModelInput = document.getElementById('artCustomModelName');
    var artCustomUrlGroup = document.getElementById('artCustomUrlGroup');
    var artCustomBaseUrl = document.getElementById('artCustomBaseUrl');
    var artModelSpinner = document.getElementById('artModelSpinner');
    var artModelCount = document.getElementById('artModelCount');

    async function _artAutoFetchModels() {
      var provider = artProviderSel.value;
      var apiKey = artApiKeyInput.value.trim();
      if (!apiKey && provider !== 'custom' && provider !== 'opencode') return;

      artModelSpinner.style.display = 'inline';
      artModelCount.textContent = '';
      artModelSel.innerHTML = '<option value="">' + editorI18n('ai_fetching_models') + '</option>';

      try {
        var fetchArgs = { provider: provider, apiKey: apiKey };
        if (provider === 'custom') fetchArgs.customBaseUrl = artCustomBaseUrl.value.trim();

        var res = await window.electronAPI.fetchAiModels(fetchArgs);
        if (res.error) {
          artModelSel.innerHTML = '<option value="">' + editorI18n('ai_fetch_failed', { error: res.error }) + '</option>';
          artModelCount.textContent = '';
        } else if (res.models && res.models.length > 0) {
          res.models.sort(function(a, b) {
            if (provider === 'opencode') {
              var aFree = isFreeOpenCodeModel(a.id), bFree = isFreeOpenCodeModel(b.id);
              if (aFree && !bFree) return -1;
              if (!aFree && bFree) return 1;
            }
            if (a.vision === true && b.vision !== true) return -1;
            if (a.vision !== true && b.vision === true) return 1;
            return a.id.localeCompare(b.id);
          });
          artModelSel.innerHTML = res.models.map(function(m) {
            var freeTag = (provider === 'opencode' && isFreeOpenCodeModel(m.id)) ? '🆓 ' : '';
            var label = freeTag + (m.vision === true ? '👓 ' : '') + (m.name || m.id);
            return '<option value="' + m.id + '">' + label + '</option>';
          }).join('');
          artModelCount.textContent = editorI18n('ai_models_count', { n: res.models.length });

          // Remember vision capability per model for the pre-send guard (tri-state: true/false/null)
          self._artVisionMap = {};
          res.models.forEach(function (m) {
            self._artVisionMap[m.id] = (m.vision === true) ? true : (m.vision === false) ? false : null;
          });

          var savedCfg = await new Promise(function(resolve) {
            window.electronAPI.getSettings('ai_config').then(function (r) { resolve(r.ai_config || {}); });
          });
          if (savedCfg.model && savedCfg.provider === provider) {
            artModelSel.value = savedCfg.model;
          }
        } else {
          artModelSel.innerHTML = '<option value="">' + editorI18n('ai_no_models') + '</option>';
          artModelCount.textContent = '';
        }
      } catch (e) {
        artModelSel.innerHTML = '<option value="">' + editorI18n('ai_connection_error') + '</option>';
      }
      artModelSpinner.style.display = 'none';
    }
    self._artAutoFetchModels = _artAutoFetchModels;

    artProviderSel.addEventListener('change', async function() {
      var provider = this.value;
      artModelSel.innerHTML = '<option value="">' + editorI18n('ai_enter_api_key') + '</option>';
      artModelCount.textContent = '';

      if (provider === 'custom') {
        artCustomUrlGroup.style.display = 'block';
        artModelSel.style.display = 'none';
        artCustomModelInput.style.display = 'block';
      } else {
        artCustomUrlGroup.style.display = 'none';
        artModelSel.style.display = 'block';
        artCustomModelInput.style.display = 'none';
      }

      if (window.electronAPI && window.electronAPI.getSecureKey) {
        var savedKey = await window.electronAPI.getSecureKey(provider);
        artApiKeyInput.value = savedKey || '';
        if (savedKey) _artAutoFetchModels();
      }
    });

    artApiKeyInput.addEventListener('blur', async function() {
      var provider = artProviderSel.value;
      var apiKey = this.value.trim();
      if (!apiKey) return;
      if (window.electronAPI && window.electronAPI.saveSecureKey) {
        await window.electronAPI.saveSecureKey(provider, apiKey);
      }
      _artAutoFetchModels();
    });

    artApiKeyInput.addEventListener('paste', function() {
      var self2 = this;
      setTimeout(async function() {
        var provider = artProviderSel.value;
        var apiKey = self2.value.trim();
        if (!apiKey) return;
        if (window.electronAPI && window.electronAPI.saveSecureKey) {
          await window.electronAPI.saveSecureKey(provider, apiKey);
        }
        _artAutoFetchModels();
      }, 100);
    });

    document.getElementById('aiArticleBtn').addEventListener('click', function () { self.openAIArticleModal(); });

    // Live streaming of the AI article being written (main process pushes deltas)
    self._artStreamBuf = '';
    self._artUserEditedResult = false;
    if (window.electronAPI && window.electronAPI.onAiArticleStream) {
      window.electronAPI.onAiArticleStream(function (d) {
        if (!d || !d.text) return;
        var firstChunk = self._artStreamBuf === '';
        self._artStreamBuf += d.text;
        var resultView = document.getElementById('artResultView');
        if (firstChunk && resultView && resultView.style.display === 'none') {
          document.getElementById('artSettingsView').style.display = 'none';
          document.getElementById('artProgress').style.display = 'none';
          resultView.style.display = 'flex';
          self._artSwitchTab('edit');
        }
        var ta = document.getElementById('artResultText');
        if (ta && resultView && resultView.style.display !== 'none' && !self._artUserEditedResult) {
          ta.value = self._artStreamBuf;
          ta.scrollTop = ta.scrollHeight;
        }
        var pt = document.getElementById('artProgressText');
        if (pt && resultView && resultView.style.display === 'none') {
          pt.textContent = editorI18n('art_progress_streaming', { n: self._artStreamBuf.length });
        }
      });
    }

    document.getElementById('artCloseBtn').addEventListener('click', function () { self.hideModal('aiArticleModalOverlay'); });
    document.getElementById('artCancelBtn').addEventListener('click', function () { self.hideModal('aiArticleModalOverlay'); });
    document.getElementById('artGenerateBtn').addEventListener('click', function () { self.generateAIArticle(); });
    document.getElementById('artRegenerateBtn').addEventListener('click', function () { self._artShowSettingsView(); });
    document.getElementById('artDoneBtn').addEventListener('click', function () { self.hideModal('aiArticleModalOverlay'); });
    document.getElementById('artCopyBtn').addEventListener('click', function () { self._artCopyRich(); });
    document.getElementById('artSaveMdBtn').addEventListener('click', function () { self._artSaveMarkdown(); });
    document.getElementById('artSaveHtmlBtn').addEventListener('click', function () { self._artSaveHtml(); });
    document.getElementById('artSavePdfBtn').addEventListener('click', function () { self._artSavePdf(); });
    document.getElementById('artMediumBtn').addEventListener('click', function () { self._artSendToMedium(); });
    document.getElementById('artTabEdit').addEventListener('click', function () { self._artSwitchTab('edit'); });
    document.getElementById('artTabPreview').addEventListener('click', function () { self._artSwitchTab('preview'); });
    document.getElementById('artResultText').addEventListener('input', function () { self._artUserEditedResult = true; });

    document.getElementById('pdfModalClose').addEventListener('click', function () { self.hideModal('pdfModalOverlay'); });
    document.getElementById('pdfModalCancel').addEventListener('click', function () { self.hideModal('pdfModalOverlay'); });
    document.getElementById('confirmPdfExport').addEventListener('click', function () { self.exportPDF(); });
    document.getElementById('confirmHtmlExport').addEventListener('click', function () { self.exportHTML(); });
    document.getElementById('confirmPptxExport').addEventListener('click', function () { self.exportPPTX(); });

    // --- Logo Upload ---
    var logoFileInput = document.getElementById('pdfLogoFile');
    var logoPreview = document.getElementById('logoPreview');
    var logoRemoveBtn = document.getElementById('logoRemoveBtn');
    var logoUploadText = document.getElementById('logoUploadText');
    if (logoFileInput) {
      logoFileInput.addEventListener('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function (ev) {
          self._logoDataUrl = ev.target.result;
          logoPreview.src = self._logoDataUrl;
          logoPreview.style.display = 'block';
          logoRemoveBtn.style.display = 'inline-block';
          if (document.getElementById('extractBrandBtn')) document.getElementById('extractBrandBtn').style.display = 'inline-block';
          logoUploadText.textContent = file.name.substring(0, 20);
          window.electronAPI.setSettings({ steptut_logo: self._logoDataUrl });
          self._updateLogoStatusHints();
          self.schedulePreviewUpdate();
        };
        reader.readAsDataURL(file);
      });
      logoRemoveBtn.addEventListener('click', function () {
        self._logoDataUrl = null;
        logoPreview.style.display = 'none';
        logoRemoveBtn.style.display = 'none';
        logoUploadText.textContent = editorI18n('logo_pick_file');
        logoFileInput.value = '';
        window.electronAPI.removeSettings('steptut_logo');
        self._updateLogoStatusHints();
        self.schedulePreviewUpdate();
      });
      // Load saved logo
      window.electronAPI.getSettings('steptut_logo').then(function (r) {
        if (r.steptut_logo) {
          self._logoDataUrl = r.steptut_logo;
          logoPreview.src = self._logoDataUrl;
          logoPreview.style.display = 'block';
          logoRemoveBtn.style.display = 'inline-block';
          if (document.getElementById('extractBrandBtn')) document.getElementById('extractBrandBtn').style.display = 'inline-block';
          logoUploadText.textContent = editorI18n('logo_saved_state');
          self._updateLogoStatusHints();
        }
      });
      if (document.getElementById('extractBrandBtn')) {
        document.getElementById('extractBrandBtn').addEventListener('click', function () {
          self.extractColorsFromLogo(self._logoDataUrl);
        });
      }
    }

    // --- Logo Modal (standalone quick access) ---
    document.getElementById('logoSettingsBtn').addEventListener('click', function () {
      self._openLogoModal();
    });
    document.getElementById('logoModalClose').addEventListener('click', function () {
      self.hideModal('logoModalOverlay');
    });
    document.getElementById('logoModalSize').addEventListener('input', function () {
      document.getElementById('logoModalSizeVal').textContent = this.value;
    });
    document.getElementById('logoModalFile').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (ev) {
        self._logoDataUrl = ev.target.result;
        self._updateLogoModalUI();
      };
      reader.readAsDataURL(file);
    });
    document.getElementById('logoModalSave').addEventListener('click', function () {
      // Sync settings to Theme Studio fields
      var pos = document.getElementById('logoModalPosition').value;
      var style = document.getElementById('logoModalStyle').value;
      var size = document.getElementById('logoModalSize').value;
      document.getElementById('pdfLogoPosition').value = pos;
      document.getElementById('pdfLogoStyle').value = style;
      document.getElementById('pdfLogoSize').value = size;
      // Save logo
      if (self._logoDataUrl) {
        window.electronAPI.setSettings({ steptut_logo: self._logoDataUrl });
        logoPreview.src = self._logoDataUrl;
        logoPreview.style.display = 'block';
        logoRemoveBtn.style.display = 'inline-block';
        logoUploadText.textContent = editorI18n('logo_saved_state');
      }
      self.hideModal('logoModalOverlay');
      self.showToast(editorI18n('toast_logo_settings_saved'), 'success');
      self._updateLogoStatusHints();
      self.schedulePreviewUpdate();
    });
    document.getElementById('logoModalRemove').addEventListener('click', function () {
      self._logoDataUrl = null;
      window.electronAPI.removeSettings('steptut_logo');
      logoPreview.style.display = 'none';
      logoRemoveBtn.style.display = 'none';
      logoUploadText.textContent = editorI18n('logo_pick_file');
      logoFileInput.value = '';
      self._updateLogoStatusHints();
      self.schedulePreviewUpdate();
      self._updateLogoModalUI();
      self.hideModal('logoModalOverlay');
      self.showToast(editorI18n('toast_logo_removed'), 'info');
    });

    // --- Theme Studio Tab Switching ---
    document.querySelectorAll('.ts-tab').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        document.querySelectorAll('.ts-tab').forEach(function (b) { b.classList.remove('active'); });
        document.querySelectorAll('.ts-panel').forEach(function (p) { p.classList.remove('active'); p.style.display = 'none'; });
        btn.classList.add('active');
        document.getElementById(btn.dataset.tab).classList.add('active');
        document.getElementById(btn.dataset.tab).style.display = 'block';
      });
    });

    // --- Theme Studio Range Updates ---
    if (document.getElementById('pdfStepRadius')) {
      document.getElementById('pdfStepRadius').addEventListener('input', function (e) {
        if (document.getElementById('pdfStepRadiusVal')) document.getElementById('pdfStepRadiusVal').textContent = e.target.value + 'px';
      });
    }

    // --- Toggles ---
    document.getElementById('pdfIncludeCover').addEventListener('change', function (e) {
      document.getElementById('coverSettings').style.display = e.target.checked ? 'block' : 'none';
    });
    if (document.getElementById('pdfIncludeConclusion')) {
      document.getElementById('pdfIncludeConclusion').addEventListener('change', function (e) {
        document.getElementById('conclusionSettings').style.display = e.target.checked ? 'block' : 'none';
      });
    }

    // Font change is handled by initFontDropdown()

    document.querySelectorAll('.ann-tool-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.ann-tool-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        self.annTool = btn.dataset.tool;
      });
    });

    document.getElementById('annColor').addEventListener('input', function (e) { self.annColor = e.target.value; });
    document.getElementById('annSize').addEventListener('input', function (e) { self.annSize = parseInt(e.target.value); });
    document.getElementById('annUndo').addEventListener('click', function () { self.anns.pop(); self._annBaseDirty = true; self.redrawAnns(); });
    document.getElementById('annClear').addEventListener('click', async function () {
      if (await appConfirm(editorI18n('ann_clear_confirm'), editorI18n('dialog_confirm_title'))) { self.anns = []; self._annBaseDirty = true; self.redrawAnns(); }
    });
    document.getElementById('annSave').addEventListener('click', function () { self.saveAnnotations(); });
    document.getElementById('annCancel').addEventListener('click', function () { self.hideModal('annModalOverlay'); });

    this.canvas.addEventListener('mousedown', function (e) { self.annStart(e); });
    this.canvas.addEventListener('mousemove', function (e) { self.annMove(e); });
    this.canvas.addEventListener('mouseup', function (e) { self.annEnd(e); });

    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey && e.key === 'z') { e.preventDefault(); self.undo(); }
      if (e.ctrlKey && e.key === 'y') { e.preventDefault(); self.redo(); }
      if (e.ctrlKey && e.key === 's') { e.preventDefault(); self.saveGuide(); }
      if (e.key === 'Escape') { self.hideModal('pdfModalOverlay'); self.hideModal('annModalOverlay'); self.hideModal('gifModalOverlay'); }
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.target.closest('input, textarea, select')) {
        e.preventDefault();
        self.navigateStep(e.key === 'ArrowUp' ? -1 : 1);
      }
      if (e.key === 'Delete' && self.selectedStepId && !e.target.closest('input, textarea, select')) {
        self.deleteStep(self.selectedStepId);
      }
    });

    document.getElementById('stepsContent').addEventListener('click', function (e) { self.handleContentClick(e); });
    document.getElementById('stepsContent').addEventListener('change', function (e) { self.handleContentChange(e); });
    document.getElementById('stepsList').addEventListener('click', function (e) { self.handleSidebarClick(e); });
  }

  handleContentClick(e) {
    var ab = e.target.closest('[data-action]');
    if (ab) { e.stopPropagation(); this.handleAction(ab.dataset.action, ab.dataset.sid); return; }
    var uz = e.target.closest('[data-upload]');
    if (uz) { this.uploadImg(uz.dataset.upload); return; }
    var zb = e.target.closest('[data-zoom]');
    if (zb) {
      var step = this.guide.steps.find(function (s) { return s.id === zb.dataset.zoom; });
      if (step) this.zoomScreenshot(step.annotatedScreenshot || step.screenshot);
      return;
    }
    var ss = e.target.closest('.main-screenshot');
    if (ss) {
      this.openAnnotation(ss.dataset.sid);
      return;
    }
    var card = e.target.closest('.step-card');
    if (card && !e.target.closest('input') && !e.target.closest('textarea') && !e.target.closest('button')) {
      this.selectStep(card.dataset.id);
    }
  }

  handleContentChange(e) {
    if (e.target.dataset.field && e.target.dataset.sid) {
      this.updateStep(e.target.dataset.sid, e.target.dataset.field, e.target.value);
      if (e.target.dataset.field === 'title') this.renderSidebar();
    }
  }

  handleSidebarClick(e) {
    var db = e.target.closest('[data-del]');
    if (db) { e.stopPropagation(); this.deleteStep(db.dataset.del); return; }
    var th = e.target.closest('.step-thumb');
    if (th) this.selectStep(th.dataset.id);
  }

  handleAction(action, sid) {
    if (action === 'annotate') this.openAnnotation(sid);
    else if (action === 'blur') { this.openAnnotation(sid); setTimeout(() => { this.annTool = 'blur'; document.querySelectorAll('.ann-tool-btn').forEach(b => { b.classList.toggle('active', b.dataset.tool === 'blur'); }); }, 100); }
    else if (action === 'moveup') this.moveStep(sid, -1);
    else if (action === 'movedown') this.moveStep(sid, 1);
    else if (action === 'duplicate') this.duplicateStep(sid);
    else if (action === 'delete') this.deleteStep(sid);
    else if (action === 'upload') this.uploadImg(sid);
    else if (action === 'copyimg') this.copyStepImage(sid);
  }

  async loadGuide() {
    var params = new URLSearchParams(location.search);
    var id = params.get('id');

    if (id && window.electronAPI) {
      try {
        this.guide = await window.electronAPI.getGuide(id);
      } catch (e) {
        console.error('[Editor] load failed:', e);
      }
      if (!this.guide) this.showToast(editorI18n('err_guide_not_found') !== 'err_guide_not_found' ? editorI18n('err_guide_not_found') : 'Guide not found', 'error');
    }

    if (!this.guide) {
      var newId = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
      this.guide = {
        id: newId,
        name: editorI18n('new_guide_default'),
        language: 'ar',
        createdAt: new Date().toISOString(),
        url: '',
        steps: []
      };
      this._isUnsavedNewGuide = true;
    }
    if (!Array.isArray(this.guide.steps)) {
      this.guide.steps = [];
    }

    // Migrate old steps: move description to title if title is generic
    for (var m = 0; m < this.guide.steps.length; m++) {
      var st = this.guide.steps[m];
      if (st.description && (!st.title || /^(الخطوة|Step) \d+/.test(st.title))) {
        st.title = st.description;
      }
      delete st.description;
    }

    console.log('[Editor] Loaded:', this.guide.name, this.guide.steps.length, 'steps');

    document.getElementById('guideTitle').value = this.guide.name;
    document.title = 'Steptut - ' + this.guide.name;
    this.pushHistory();
    this._lastSavedHash = this._autoSaveFingerprint();
    await this.loadDesignerBlocks();
    this.render();
    this._initVideoBar();
    if (window.SteptutLibs) SteptutLibs.prefetch('html2canvas', 'jspdf');
  }

  /** Options for a recording session (localised step titles are generated by the main process). */
  _recordingOptions(guideId, existingCount) {
    return {
      guideId: guideId || null,
      existingCount: existingCount || 0,
      language: this._exportLangIsEn() ? 'en' : 'ar',
      defaultName: editorI18n('rec_new_guide_name', { time: new Date().toLocaleTimeString(this._exportLangIsEn() ? 'en-US' : 'ar-EG') }),
      stepTitleTpl: editorI18n('rec_step_title_tpl'),
      clickLabelTpl: editorI18n('rec_click_label_tpl'),
      desktopLabel: editorI18n('rec_desktop_label')
    };
  }

  _openLogoModal() {
    // Sync current settings from Theme Studio to modal
    document.getElementById('logoModalPosition').value = document.getElementById('pdfLogoPosition').value;
    document.getElementById('logoModalStyle').value = document.getElementById('pdfLogoStyle').value;
    document.getElementById('logoModalSize').value = document.getElementById('pdfLogoSize').value;
    document.getElementById('logoModalSizeVal').textContent = document.getElementById('pdfLogoSize').value;
    this._updateLogoModalUI();
    this.showModal('logoModalOverlay');
  }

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
  }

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
  }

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
  }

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
  }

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
  }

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
  }

  _isBlurRegionActive(r, tSec) {
    if (!r) return false;
    var hasTime = isFinite(r.start) && isFinite(r.end) && r.end > r.start;
    if (!hasTime) return true;
    var t = tSec || 0;
    return t >= r.start && t <= r.end;
  }

  _buildVideoBlurFilter(regions, videoWidth, videoHeight) {
    if (!regions || regions.length === 0) return '';
    var filters = [];
    regions.forEach(function (r, i) {
      var x = Math.round(r.x * videoWidth);
      var y = Math.round(r.y * videoHeight);
      var w = Math.round(r.w * videoWidth);
      var h = Math.round(r.h * videoHeight);
      if (w < 4) w = 4;
      if (h < 4) h = 4;
      var en = '';
      if (isFinite(r.start) && isFinite(r.end) && r.end > r.start) {
        en = ":enable='between(t," + r.start.toFixed(3) + "," + r.end.toFixed(3) + ")'";
      }
      filters.push('delogo=x=' + x + ':y=' + y + ':w=' + w + ':h=' + h + ':show=0' + en);
    });
    return filters.join(',');
  }

  render() {
    if (!this.guide || !this.guide.steps) {
      this.renderSidebar();
      this.renderContent();
      this.renderProps();
      var te0 = document.getElementById('totalSteps');
      if (te0) te0.textContent = '0';
      var es0 = document.getElementById('emptyState');
      var sc0 = document.getElementById('stepsContent');
      if (es0) es0.style.display = 'flex';
      if (sc0) sc0.style.display = 'none';
      return;
    }
    this.renderSidebar();
    this.renderContent();
    this.renderProps();
    document.getElementById('totalSteps').textContent = this.guide.steps.length;
    this.updateNavInfo();
    var has = this.guide.steps.length > 0;
    document.getElementById('emptyState').style.display = has ? 'none' : 'flex';
    document.getElementById('stepsContent').style.display = has ? 'block' : 'none';
    var continueBtn = document.getElementById('continueRecordingBtn');
    if (continueBtn) continueBtn.style.display = has ? '' : 'none';
  }

  updateNavInfo() {
    if (!this.guide || !this.guide.steps) return;
    var stepWord = window.AppI18n ? AppI18n.get('step_word') : 'Step';
    var infoText = this.guide.steps.length + ' ' + stepWord;
    if (this.guide.steps.length >= 2) {
      var first = this.guide.steps[0].timestamp;
      var last = this.guide.steps[this.guide.steps.length - 1].timestamp;
      if (first && last) {
        var totalSec = Math.round((new Date(last) - new Date(first)) / 1000);
        if (totalSec > 0) {
          var mins = Math.floor(totalSec / 60);
          var secs = totalSec % 60;
          infoText += ' • ' + (mins > 0 ? mins + editorI18n('thumb_min') + ' ' : '') + secs + editorI18n('thumb_sec');
        }
      }
    }
    document.getElementById('navInfo').textContent = infoText;
  }

  /** Sidebar/preview thumbnail for a stored screenshot (generated once by the main process). */
  _thumbUrl(src) {
    var m = /^steptut:\/\/app\/media\/([a-f0-9-]{36})\.(?:png|jpe?g|webp|gif)$/.exec(src || '');
    return m ? 'steptut://app/media/thumbs/' + m[1] + '.jpg' : src;
  }

  /** Exports that embed images (PPTX, Markdown, Notion…) need data URLs, not steptut:// URLs. */
  async _ensureDataUrl(src) {
    if (!src || src.lastIndexOf('data:', 0) === 0) return src || '';
    if (window.electronAPI && window.electronAPI.mediaToDataUrl && src.lastIndexOf('steptut://', 0) === 0) {
      try { return (await window.electronAPI.mediaToDataUrl(src)) || src; } catch (e) { return src; }
    }
    try {
      var blob = await (await fetch(src)).blob();
      return await new Promise(function (resolve) {
        var r = new FileReader();
        r.onload = function () { resolve(r.result); };
        r.onerror = function () { resolve(src); };
        r.readAsDataURL(blob);
      });
    } catch (e) { return src; }
  }

  renderSidebar() {
    var self = this;
    var list = document.getElementById('stepsList');
    var html = '';
    if (!this.guide) {
      if (list) list.innerHTML = '';
      return;
    }
    var steps = this.guide.steps || [];

    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      var isActive = s.id === this.selectedStepId;
      var title = s.title || ((window.AppI18n ? AppI18n.get('step_label') : 'Step') + ' ' + s.number);
      var imgSrc = this._thumbUrl(s.annotatedScreenshot || s.screenshot || '');

      html += '<div class="step-thumb ' + (isActive ? 'active' : '') + '" data-id="' + s.id + '" draggable="true">';
      if (imgSrc) {
        html += '<img src="' + imgSrc + '" alt="" loading="lazy" decoding="async">';
      } else {
        html += '<div style="width:68px;height:42px;background:#e9ecef;border-radius:5px;flex-shrink:0;"></div>';
      }
      html += '<div class="thumb-info">';
      html += '<div class="thumb-num">' + editorI18n('step_word') + ' ' + s.number;
      if (s.timestamp && i > 0 && steps[i - 1].timestamp) {
        var diff = Math.round((new Date(s.timestamp) - new Date(steps[i - 1].timestamp)) / 1000);
        if (diff > 0 && diff < 3600) {
          html += ' <span class="thumb-time">+' + (diff >= 60 ? Math.floor(diff / 60) + editorI18n('thumb_min') : diff + editorI18n('thumb_sec')) + '</span>';
        }
      }
      html += '</div>';
      html += '<div class="thumb-title" title="' + this.escAttr(title) + '">' + this.esc(title) + '</div>';
      html += '</div>';
      html += '<button class="thumb-del" data-del="' + s.id + '">✕</button>';
      html += '</div>';
    }

    // Show custom designer pages at the bottom of the sidebar
    var hasPages = this._designerCustomPages && this._designerCustomPages.length > 0;
    if (!hasPages) list.innerHTML = html;
    if (hasPages) {
      var pagesHtml = '<div style="border-top:2px solid #e2e8f0;margin-top:8px;padding-top:8px;">';
      pagesHtml += '<div style="font-size:11px;font-weight:700;color:#6366f1;padding:4px 10px;text-transform:uppercase;letter-spacing:0.5px;"><i class="bi bi-layout-text-window-reverse"></i> ' + editorI18n('custom_pages_heading') + '</div>';
      this._designerCustomPages.forEach(function (page, idx) {
        pagesHtml += '<div class="step-thumb" style="background:#f0f0ff;border:1px dashed #c7d2fe;cursor:pointer;" data-custom-page="' + page.id + '" draggable="true">';
        pagesHtml += '<div style="width:68px;height:42px;background:linear-gradient(135deg,#6366f1,#8b5cf6);border-radius:5px;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:white;font-size:18px;"><i class="bi bi-file-earmark-richtext"></i></div>';
        pagesHtml += '<div class="thumb-info">';
        pagesHtml += '<div class="thumb-num" style="color:#6366f1;">📄 ' + self.esc(page.name) + '</div>';
        pagesHtml += '<div class="thumb-title" style="color:#64748b;">' + editorI18n('blocks_count', { n: page.blocks.length }) + '</div>';
        pagesHtml += '</div>';
        pagesHtml += '</div>';
      });
      pagesHtml += '</div>';
      list.innerHTML = html + pagesHtml;

      // Click to open in designer
      list.querySelectorAll('[data-custom-page]').forEach(function (el) {
        el.addEventListener('click', function () {
          var pageId = el.dataset.customPage;
          self.saveGuide(true).then(function () {
            window.location.href = 'designer.html?id=' + encodeURIComponent(self.guide.id) + '&target=' + encodeURIComponent(pageId);
          });
        });
      });
    }

    list.querySelectorAll('.step-thumb:not([data-custom-page])').forEach(function (el) {
      var elId = el.dataset.id;
      el.addEventListener('dragstart', function (e) { el.classList.add('dragging'); e.dataTransfer.setData('text/plain', elId); });
      el.addEventListener('dragend', function () { el.classList.remove('dragging'); });
      el.addEventListener('dragover', function (e) { e.preventDefault(); el.classList.add('drag-over'); });
      el.addEventListener('dragleave', function () { el.classList.remove('drag-over'); });
      el.addEventListener('drop', function (e) { e.preventDefault(); el.classList.remove('drag-over'); self.reorderSteps(e.dataTransfer.getData('text/plain'), elId); });
    });
  }

  renderContent() {
    var container = document.getElementById('stepsContent');
    var html = '';
    if (!this.guide) {
      if (container) container.innerHTML = '';
      return;
    }
    var steps = this.guide.steps || [];

    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      var isActive = s.id === this.selectedStepId;

      html += '<div class="step-card ' + (isActive ? 'active' : '') + '" data-id="' + s.id + '" id="step-' + s.id + '">';
      html += '<div class="step-card-header">';
      html += '<div class="step-num-badge">' + s.number + '</div>';
      html += '<input type="text" class="step-title-edit" value="' + this.escAttr(s.title) + '" data-field="title" data-sid="' + s.id + '" title="' + this.escAttr(s.title) + '">';
      html += '<div class="step-actions-bar">';
      html += '<button class="step-action-btn" data-action="annotate" data-sid="' + s.id + '" title="' + this.escAttr(editorI18n('img_annotate')) + '"><i class="bi bi-pencil"></i></button>';
      html += '<button class="step-action-btn" data-action="moveup" data-sid="' + s.id + '"><i class="bi bi-arrow-up"></i></button>';
      html += '<button class="step-action-btn" data-action="movedown" data-sid="' + s.id + '"><i class="bi bi-arrow-down"></i></button>';
      html += '<button class="step-action-btn" data-action="duplicate" data-sid="' + s.id + '"><i class="bi bi-copy"></i></button>';
      html += '<button class="step-action-btn danger" data-action="delete" data-sid="' + s.id + '"><i class="bi bi-trash"></i></button>';
      html += '</div></div>';

      if (s.screenshot) {
        // Wrap img in a relative container for perfect dot placement
        html += '<div class="screenshot-wrapper" id="sw-' + s.id + '">';
        html += '<div style="position:relative; display:inline-block; max-width:100%;">';
        html += '<img class="main-screenshot" id="img-' + s.id + '" src="' + (s.annotatedScreenshot || s.screenshot) + '" loading="lazy" decoding="async">';
        html += '<div id="dot-wrap-' + s.id + '" style="position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;"></div>';
        html += '</div>';

        html += '<div class="screenshot-tools">';
        html += '<button data-action="annotate" data-sid="' + s.id + '"><i class="bi bi-pencil"></i> ' + editorI18n('img_annotate') + '</button>';
        html += '<button data-action="blur" data-sid="' + s.id + '"><i class="bi bi-droplet-half"></i> ' + editorI18n('img_blur') + '</button>';
        html += '<button data-action="upload" data-sid="' + s.id + '"><i class="bi bi-image"></i> ' + editorI18n('img_change') + '</button>';
        html += '<button data-action="copyimg" data-sid="' + s.id + '"><i class="bi bi-clipboard"></i> ' + editorI18n('img_copy') + '</button>';
        html += '<button class="zoom-btn" data-zoom="' + s.id + '"><i class="bi bi-zoom-in"></i></button>';
        html += '</div></div>';
      } else {
        html += '<div class="screenshot-wrapper"><div class="upload-zone" data-upload="' + s.id + '"><i class="bi bi-cloud-upload"></i><br>' + editorI18n('img_upload') + '</div></div>';
      }

      html += '</div>';
    }

    container.innerHTML = html;

    var self = this;
    requestAnimationFrame(function () {
      if (!self.guide || !self.guide.steps) return;
      for (var j = 0; j < self.guide.steps.length; j++) {
        var step = self.guide.steps[j];
        try {
          if (step.clickInfo && step.clickInfo.x != null && step.clickInfo.viewportWidth && step.clickInfo.viewportHeight && step.screenshot) {
            self.placeClickDot(step);
          }
        } catch (e) { console.warn('[ClickDot] step', j, e); }
      }
    });
  }

  placeClickDot(step) {
    try {
      var wrapper = document.getElementById('dot-wrap-' + step.id);
      if (!wrapper) return;
      if (!step.clickInfo || step.clickInfo.x == null || !step.clickInfo.viewportWidth || !step.clickInfo.viewportHeight) return;

      var existing = wrapper.querySelector('.click-dot');
      if (existing) existing.remove();

      var placed = false;
      var doPlace = function () {
        try {
          if (placed || !wrapper.isConnected) return;
          placed = true;
          if (!step.clickInfo || step.clickInfo.x == null || !step.clickInfo.viewportWidth || !step.clickInfo.viewportHeight) return;
          var relX = (step.clickInfo.x / step.clickInfo.viewportWidth) * 100;
          var relY = (step.clickInfo.y / step.clickInfo.viewportHeight) * 100;
          if (!isFinite(relX) || !isFinite(relY)) return;
          relX = Math.max(0, Math.min(100, relX));
          relY = Math.max(0, Math.min(100, relY));

          var prev = wrapper.querySelector('.click-dot');
          if (prev) prev.remove();
          var dot = document.createElement('div');
          dot.className = 'click-dot';
          dot.style.left = relX + '%';
          dot.style.top = relY + '%';
          wrapper.appendChild(dot);
        } catch (e) { console.warn('[ClickDot] place failed:', e); }
      };

      var imgEl = document.getElementById('img-' + step.id);
      if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
        doPlace();
      } else if (imgEl) {
        imgEl.addEventListener('load', doPlace, { once: true });
        setTimeout(doPlace, 800);
      } else {
        doPlace();
      }
    } catch (e) { console.warn('[ClickDot] error:', e); }
  }

  // Bake click dot into image and return data URL
  bakeClickDot(step) {
    var src = step.annotatedScreenshot || step.screenshot;
    if (!src) return Promise.resolve('');
    var ci = step.clickInfo;
    if (!ci || ci.x == null || !ci.viewportWidth) return this._ensureDataUrl(src);
    var self = this;

    return new Promise(function (resolve) {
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

        // Outer ring
        ctx.beginPath();
        ctx.arc(cx, cy, dotR * 1.8, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(231,76,60,0.6)';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Glow
        ctx.beginPath();
        ctx.arc(cx, cy, dotR * 2.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(231,76,60,0.12)';
        ctx.fill();

        // Center dot
        ctx.beginPath();
        ctx.arc(cx, cy, dotR, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(231,76,60,0.85)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();

        resolve(c.toDataURL('image/png'));
      };
      img.onerror = function () { resolve(self._ensureDataUrl(src)); };
      img.src = src;
    });
  }

  // Bake logo watermark onto image via canvas
  bakeLogoOnImage(src, logoDataUrl, position, style, size) {
    if (!src || !logoDataUrl) return Promise.resolve(src);
    return new Promise(function (resolve) {
      var bgImg = new Image();
      bgImg.onload = function () {
        var logoImg = new Image();
        logoImg.onload = function () {
          var c = document.createElement('canvas');
          c.width = bgImg.naturalWidth;
          c.height = bgImg.naturalHeight;
          var ctx = c.getContext('2d');
          ctx.drawImage(bgImg, 0, 0);

          var lw = size || 60;
          var lh = (logoImg.naturalHeight / logoImg.naturalWidth) * lw;
          // Scale logo relative to image size
          var scale = c.width / 960;
          lw = Math.round(lw * scale);
          lh = Math.round(lh * scale);
          var margin = Math.round(16 * scale);

          var lx, ly;
          switch (position) {
            case 'top-left': lx = margin; ly = margin; break;
            case 'bottom-right': lx = c.width - lw - margin; ly = c.height - lh - margin; break;
            case 'bottom-left': lx = margin; ly = c.height - lh - margin; break;
            case 'center': lx = (c.width - lw) / 2; ly = (c.height - lh) / 2; break;
            default: lx = c.width - lw - margin; ly = margin; break; // top-right
          }

          var pad = Math.round(6 * scale);
          var rad = Math.round(10 * scale);

          if (style === 'glass') {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(lx - pad, ly - pad, lw + pad * 2, lh + pad * 2, rad);
            ctx.fillStyle = 'rgba(255,255,255,0.25)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.3)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          } else if (style === 'floating') {
            ctx.save();
            ctx.shadowColor = 'rgba(0,0,0,0.12)';
            ctx.shadowBlur = 20 * scale;
            ctx.shadowOffsetY = 4 * scale;
            ctx.beginPath();
            ctx.roundRect(lx - pad, ly - pad, lw + pad * 2, lh + pad * 2, rad);
            ctx.fillStyle = 'white';
            ctx.fill();
            ctx.restore();
          } else if (style === 'solid') {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(lx - pad, ly - pad, lw + pad * 2, lh + pad * 2, Math.round(8 * scale));
            ctx.fillStyle = 'white';
            ctx.fill();
            ctx.strokeStyle = 'rgba(0,0,0,0.08)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          } else if (style === 'subtle') {
            ctx.globalAlpha = 0.35;
          }

          ctx.drawImage(logoImg, lx, ly, lw, lh);
          ctx.globalAlpha = 1;
          resolve(c.toDataURL('image/png'));
        };
        logoImg.onerror = function () { resolve(src); };
        logoImg.src = logoDataUrl;
      };
      bgImg.onerror = function () { resolve(src); };
      bgImg.src = src;
    });
  }

  // Bake click dots for all steps, returns a map { stepId: dataUrl }
  // If bakeLogo is true, also bakes logo watermark into images (for Markdown/Notion/Medium)
  async bakeAllClickDots(bakeLogo) {
    var map = {};
    if (!this.guide) return map;
    var steps = this.guide.steps || [];
    var logoUrl = bakeLogo ? (this._logoDataUrl || null) : null;
    var theme = logoUrl ? this.gatherThemeConfig() : null;
    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      var img = await this.bakeClickDot(s);
      if (logoUrl && img) {
        img = await this.bakeLogoOnImage(img, logoUrl, theme.logoPosition, theme.logoStyle, theme.logoSize);
      }
      map[s.id] = img;
    }
    return map;
  }

  renderProps() {
    var panel = document.getElementById('panelContent');
    if (!this.guide || !this.guide.steps) {
      if (panel) panel.innerHTML = '<div class="panel-empty"><i class="bi bi-hand-index"></i><p>' + editorI18n('step_pick_prompt') + '</p></div>';
      return;
    }
    if (!this.selectedStepId) {
      panel.innerHTML = '<div class="panel-empty"><i class="bi bi-hand-index"></i><p>' + editorI18n('step_pick_prompt') + '</p></div>';
      return;
    }
    var s = null;
    for (var i = 0; i < this.guide.steps.length; i++) {
      if (this.guide.steps[i].id === this.selectedStepId) { s = this.guide.steps[i]; break; }
    }
    if (!s) return;

    var self = this;
    var clickInfo = '';
    if (s.clickInfo && s.clickInfo.element) {
      clickInfo = '<span class="prop-tag">&lt;' + s.clickInfo.element.tag + '&gt;</span><div class="prop-readonly" style="margin-top:4px">' + this.esc(s.clickInfo.element.text || '') + '</div>';
    } else {
      clickInfo = '<div class="prop-readonly">' + editorI18n('prop_na') + '</div>';
    }

    panel.innerHTML =
      '<div class="prop-group"><label>' + editorI18n('prop_title') + '</label><input type="text" class="prop-input" value="' + this.escAttr(s.title) + '" id="propTitle"></div>' +
      '<div class="prop-group"><label>' + editorI18n('prop_url') + '</label><span class="prop-hint" style="display:block;font-size:11px;color:#64748b;margin:-4px 0 6px;">' + editorI18n('prop_url_hint') + '</span>' +
      '<input type="text" class="prop-input" value="' + this.escAttr(s.pageUrl || '') + '" id="propUrl" placeholder="' + this.escAttr(editorI18n('prop_url_placeholder')) + '"></div>' +
      '<div class="prop-group"><label>' + editorI18n('prop_element') + '</label>' + clickInfo + '</div>' +
      '<div class="prop-group"><label>' + editorI18n('prop_annotations') + '</label><span style="font-size:12px;font-weight:700;color:var(--brand)">' + (s.annotations || []).length + '</span>' +
      '<button class="prop-btn" id="propAnnBtn"><i class="bi bi-pencil-square"></i> ' + editorI18n('prop_edit') + '</button></div>' +
      '<hr style="border-color:#eee">' +
      '<button class="prop-btn" id="propUpBtn"><i class="bi bi-image"></i> ' + editorI18n('prop_change_image') + '</button>' +
      '<button class="prop-btn danger" id="propDelBtn"><i class="bi bi-trash"></i> ' + editorI18n('prop_delete') + '</button>';

    document.getElementById('propTitle').addEventListener('change', function (e) {
      self.updateStep(s.id, 'title', e.target.value);
      var cardInput = document.querySelector('#step-' + CSS.escape(s.id) + ' .step-title-edit');
      if (cardInput) { cardInput.value = e.target.value; cardInput.title = e.target.value; }
      self.renderSidebar();
    });
    document.getElementById('propUrl').addEventListener('change', function (e) {
      self.updateStep(s.id, 'pageUrl', e.target.value.trim());
    });
    document.getElementById('propAnnBtn').addEventListener('click', function () { self.openAnnotation(s.id); });
    document.getElementById('propUpBtn').addEventListener('click', function () { self.uploadImg(s.id); });
    document.getElementById('propDelBtn').addEventListener('click', function () { self.deleteStep(s.id); });
  }

  selectStep(id) {
    this.selectedStepId = id;
    // v1 rebuilt the entire page (all full-size images) on every selection / arrow key.
    document.querySelectorAll('.step-card.active, .step-thumb.active').forEach(function (n) { n.classList.remove('active'); });
    var card = document.getElementById('step-' + id);
    if (card) card.classList.add('active');
    var thumb = document.querySelector('.step-thumb[data-id="' + CSS.escape(id) + '"]');
    if (thumb) { thumb.classList.add('active'); thumb.scrollIntoView({ block: 'nearest' }); }
    if (!card) { this.render(); }
    this.renderProps();
    var el = document.getElementById('step-' + id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // Seek video to step's timestamp
    if (this.guide.video && this.guide.video.stepTimestamps) {
      var step = null;
      for (var i = 0; i < this.guide.steps.length; i++) {
        if (this.guide.steps[i].id === id) { step = this.guide.steps[i]; break; }
      }
      if (step) {
        var ts = this.guide.video.stepTimestamps;
        for (var t = 0; t < ts.length; t++) {
          if (ts[t].stepNumber === step.number) {
            var player = document.getElementById('videoPlayer');
            if (player && player.src) {
              player.currentTime = Math.max(0, (ts[t].time - 500) / 1000);
            }
            break;
          }
        }
      }
    }
  }

  navigateStep(dir) {
    if (!this.guide || !this.guide.steps.length) return;
    var idx = -1;
    if (this.selectedStepId) {
      for (var i = 0; i < this.guide.steps.length; i++) {
        if (this.guide.steps[i].id === this.selectedStepId) { idx = i; break; }
      }
    }
    var newIdx = idx + dir;
    if (newIdx < 0) newIdx = 0;
    if (newIdx >= this.guide.steps.length) newIdx = this.guide.steps.length - 1;
    this.selectStep(this.guide.steps[newIdx].id);
  }
  updateStep(id, field, val) { for (var i = 0; i < this.guide.steps.length; i++) { if (this.guide.steps[i].id === id) { this.guide.steps[i][field] = val; this.pushHistory(); break; } } }

  addManualStep() {
    var n = this.guide.steps.length + 1;
    var step = { id: Date.now().toString(), number: n, screenshot: '', title: editorI18n('default_step_title', { n: n }), pageTitle: '', pageUrl: '', timestamp: new Date().toISOString(), annotations: [], clickInfo: null };
    this.guide.steps.push(step);
    this.selectedStepId = step.id;
    this.pushHistory(); this.render();
    this.showToast(editorI18n('toast_step_added'), 'success');
  }

  async deleteStep(id) {
    var s = null;
    for (var i = 0; i < this.guide.steps.length; i++) { if (this.guide.steps[i].id === id) { s = this.guide.steps[i]; break; } }
    if (!s || !(await appConfirm(editorI18n('confirm_delete_step', { title: s.title }), editorI18n('dialog_confirm_title')))) return;
    this.guide.steps = this.guide.steps.filter(function (x) { return x.id !== id; });
    this.renumber();
    if (this.selectedStepId === id) this.selectedStepId = null;
    this.pushHistory(); this.render();
  }

  duplicateStep(id) {
    var s = null, idx = -1;
    for (var i = 0; i < this.guide.steps.length; i++) { if (this.guide.steps[i].id === id) { s = this.guide.steps[i]; idx = i; break; } }
    if (!s) return;
    var c = JSON.parse(JSON.stringify(s));
    c.id = Date.now().toString(); c.title += editorI18n('copy_suffix');
    this.guide.steps.splice(idx + 1, 0, c);
    this.renumber(); this.pushHistory(); this.render();
  }

  moveStep(id, dir) {
    var i = -1;
    for (var k = 0; k < this.guide.steps.length; k++) { if (this.guide.steps[k].id === id) { i = k; break; } }
    var j = i + dir;
    if (j < 0 || j >= this.guide.steps.length) return;
    var temp = this.guide.steps[i];
    this.guide.steps[i] = this.guide.steps[j];
    this.guide.steps[j] = temp;
    this.renumber(); this.pushHistory(); this.render();
  }

  reorderSteps(fromId, toId) {
    var fi = -1, ti = -1;
    for (var k = 0; k < this.guide.steps.length; k++) {
      if (this.guide.steps[k].id === fromId) fi = k;
      if (this.guide.steps[k].id === toId) ti = k;
    }
    if (fi === -1 || ti === -1 || fi === ti) return;
    var moved = this.guide.steps.splice(fi, 1)[0];
    this.guide.steps.splice(ti, 0, moved);
    this.renumber(); this.pushHistory(); this.render();
  }

  renumber() { for (var i = 0; i < this.guide.steps.length; i++) this.guide.steps[i].number = i + 1; }

  uploadImg(id) {
    var self = this;
    var input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      if (!f.type.startsWith('image/')) { self.showToast(editorI18n('err_image_only'), 'error'); return; }
      if (f.size > 10 * 1024 * 1024) { self.showToast(editorI18n('err_image_size'), 'error'); return; }
      var r = new FileReader();
      r.onload = function (ev) {
        for (var i = 0; i < self.guide.steps.length; i++) {
          if (self.guide.steps[i].id === id) { self.guide.steps[i].screenshot = ev.target.result; self.guide.steps[i].annotatedScreenshot = ''; break; }
        }
        self.pushHistory(); self.render();
      };
      r.onerror = function () { self.showToast(editorI18n('err_read_image'), 'error'); };
      r.readAsDataURL(f);
    };
    input.click();
  }

  async copyStepImage(id) {
    var step = this.guide.steps.find(function (s) { return s.id === id; });
    if (!step) return;
    var src = step.annotatedScreenshot || step.screenshot;
    if (!src) { this.showToast(editorI18n('err_no_image'), 'error'); return; }
    try {
      var resp = await fetch(src);
      var blob = await resp.blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      this.showToast(editorI18n('toast_image_copied'), 'success');
    } catch (e) {
      this.showToast(editorI18n('err_copy_image', { error: e.message }), 'error');
    }
  }

  // ---- Annotations ----
  async openAnnotation(id) {
    var s = null;
    for (var i = 0; i < this.guide.steps.length; i++) { if (this.guide.steps[i].id === id) { s = this.guide.steps[i]; break; } }
    if (!s || !s.screenshot) { await appAlert(editorI18n('alert_need_image_first'), editorI18n('dialog_notice')); return; }
    this.annStepId = id;
    this.anns = JSON.parse(JSON.stringify(s.annotations || []));
    var self = this;
    var img = new Image();
    img.onload = function () {
      var maxW = window.innerWidth * 0.92, maxH = window.innerHeight * 0.82;
      var w = img.width, h = img.height;
      if (w > maxW) { h = h * maxW / w; w = maxW; }
      if (h > maxH) { w = w * maxH / h; h = maxH; }
      w = Math.round(w); h = Math.round(h);
      self.canvas.width = w; self.canvas.height = h;
      self.canvas._img = img;
      // Annotations are stored in editor-canvas coordinates; rescale if the window size changed.
      var base = s.annotationsBase;
      if (base && base.w && Math.abs(base.w - w) > 1) {
        var k = w / base.w;
        self.anns.forEach(function (a) { a.x *= k; a.y *= k; if (a.w != null) a.w *= k; if (a.h != null) a.h *= k; });
      }
      self._annBaseDirty = true;
      self.redrawAnns();
      self.showModal('annModalOverlay');
    };
    img.src = s.screenshot;
  }

  /**
   * Redraw the annotation canvas. Committed annotations are cached in an offscreen layer, so while
   * dragging only the shape being drawn is painted (v1 re-ran every blur region on each mousemove).
   */
  redrawAnns(useCache) {
    var c = this.canvas, x = this.ctx, img = c._img;
    if (!img) return;
    if (!useCache || this._annBaseDirty || !this._annBase || this._annBase.width !== c.width || this._annBase.height !== c.height) {
      var b = this._annBase || (this._annBase = document.createElement('canvas'));
      b.width = c.width; b.height = c.height;
      var bx = b.getContext('2d', { willReadFrequently: true });
      bx.clearRect(0, 0, b.width, b.height);
      bx.drawImage(img, 0, 0, b.width, b.height);
      for (var i = 0; i < this.anns.length; i++) this.drawAnn(this.anns[i], bx);
      this._annBaseDirty = false;
    }
    x.clearRect(0, 0, c.width, c.height);
    x.drawImage(this._annBase, 0, 0);
    if (this.currentAnn) this.drawAnn(this.currentAnn);
  }

  drawAnn(a, ctx, k) {
    var x = ctx || this.ctx; k = k || 1; x.save();
    x.strokeStyle = a.color; x.fillStyle = a.color; x.lineWidth = a.size; x.lineJoin = 'round'; x.lineCap = 'round';
    if (a.type === 'rect') { x.strokeRect(a.x, a.y, a.w, a.h); }
    else if (a.type === 'circle') { x.beginPath(); x.ellipse(a.x + a.w / 2, a.y + a.h / 2, Math.abs(a.w) / 2, Math.abs(a.h) / 2, 0, 0, Math.PI * 2); x.stroke(); }
    else if (a.type === 'arrow') { var an = Math.atan2(a.h, a.w), hl = 18; x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(a.x + a.w, a.y + a.h); x.stroke(); x.beginPath(); x.moveTo(a.x + a.w, a.y + a.h); x.lineTo(a.x + a.w - hl * Math.cos(an - Math.PI / 6), a.y + a.h - hl * Math.sin(an - Math.PI / 6)); x.lineTo(a.x + a.w - hl * Math.cos(an + Math.PI / 6), a.y + a.h - hl * Math.sin(an + Math.PI / 6)); x.closePath(); x.fill(); }
    else if (a.type === 'text') { x.font = 'bold ' + Math.max(14, 16 * a.size / 3) + 'px Arial'; x.fillText(a.text || '', a.x, a.y); }
    else if (a.type === 'number') { x.beginPath(); x.arc(a.x, a.y, 16, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; x.font = 'bold 14px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(a.num || '', a.x, a.y); x.textAlign = 'start'; x.textBaseline = 'alphabetic'; }
    else if (a.type === 'blur') { x.restore(); x.save(); this._drawBlurRegion(x, a.x * k, a.y * k, a.w * k, a.h * k); }
    else if (a.type === 'highlight') { x.fillStyle = a.color + '40'; x.fillRect(a.x, a.y, a.w, a.h); }
    x.restore();
  }

  _drawBlurRegion(ctx, rx, ry, rw, rh) {
    if (![rx, ry, rw, rh].every(isFinite)) return;
    var x = Math.round(Math.min(rx, rx + rw)), y = Math.round(Math.min(ry, ry + rh));
    var w = Math.max(1, Math.round(Math.abs(rw))), h = Math.max(1, Math.round(Math.abs(rh)));
    if (w < 2 || h < 2) return;
    x = Math.max(0, x); y = Math.max(0, y);
    if (x >= ctx.canvas.width || y >= ctx.canvas.height) return;
    w = Math.min(w, ctx.canvas.width - x);
    h = Math.min(h, ctx.canvas.height - y);
    if (w < 1 || h < 1) return;
    var pixelSize = Math.max(8, Math.round(Math.min(w, h) / 8));
    try {
      var imgData = ctx.getImageData(x, y, w, h);
      var data = imgData.data;
      for (var py = 0; py < h; py += pixelSize) {
        for (var px = 0; px < w; px += pixelSize) {
          var rr = 0, gg = 0, bb = 0, cnt = 0;
          for (var dy = 0; dy < pixelSize && py + dy < h; dy++) {
            for (var dx = 0; dx < pixelSize && px + dx < w; dx++) {
              var idx = ((py + dy) * w + (px + dx)) * 4;
              rr += data[idx]; gg += data[idx + 1]; bb += data[idx + 2]; cnt++;
            }
          }
          rr = Math.round(rr / cnt); gg = Math.round(gg / cnt); bb = Math.round(bb / cnt);
          for (var dy2 = 0; dy2 < pixelSize && py + dy2 < h; dy2++) {
            for (var dx2 = 0; dx2 < pixelSize && px + dx2 < w; dx2++) {
              var idx2 = ((py + dy2) * w + (px + dx2)) * 4;
              data[idx2] = rr; data[idx2 + 1] = gg; data[idx2 + 2] = bb;
            }
          }
        }
      }
      ctx.putImageData(imgData, x, y);
    } catch (e) {
      ctx.fillStyle = 'rgba(180,180,180,.85)';
      ctx.fillRect(x, y, w, h);
    }
  }

  async annStart(e) {
    var r = this.canvas.getBoundingClientRect(), ax = e.clientX - r.left, ay = e.clientY - r.top;
    if (this.annTool === 'text') {
      var t = await appPrompt(editorI18n('prompt_annotation_text'), '', editorI18n('dialog_prompt_title'));
      if (t) { this.anns.push({ type: 'text', x: ax, y: ay, text: t, color: this.annColor, size: this.annSize }); this._annBaseDirty = true; this.redrawAnns(); }
      return;
    }
    if (this.annTool === 'number') {
      var defNum = String(this.anns.filter(function (a) { return a.type === 'number'; }).length + 1);
      var n = await appPrompt(editorI18n('prompt_annotation_number'), defNum, editorI18n('dialog_prompt_title'));
      if (n !== null) { this.anns.push({ type: 'number', x: ax, y: ay, num: n, color: this.annColor, size: this.annSize }); this._annBaseDirty = true; this.redrawAnns(); }
      return;
    }
    this.isDrawing = true;
    this.currentAnn = { type: this.annTool, x: ax, y: ay, w: 0, h: 0, color: this.annColor, size: this.annSize };
  }

  annMove(e) {
    if (!this.isDrawing || !this.currentAnn) return;
    var r = this.canvas.getBoundingClientRect();
    this.currentAnn.w = (e.clientX - r.left) - this.currentAnn.x;
    this.currentAnn.h = (e.clientY - r.top) - this.currentAnn.y;
    if (this._annRaf) return;
    var self = this;
    this._annRaf = requestAnimationFrame(function () { self._annRaf = null; self.redrawAnns(true); });
  }

  annEnd() {
    if (!this.isDrawing || !this.currentAnn) return;
    this.isDrawing = false;
    if (Math.abs(this.currentAnn.w) > 3 || Math.abs(this.currentAnn.h) > 3) {
      this.anns.push({ type: this.currentAnn.type, x: this.currentAnn.x, y: this.currentAnn.y, w: this.currentAnn.w, h: this.currentAnn.h, color: this.currentAnn.color, size: this.currentAnn.size });
      this._annBaseDirty = true;
    }
    this.currentAnn = null; this.redrawAnns();
  }

  saveAnnotations() {
    for (var i = 0; i < this.guide.steps.length; i++) {
      if (this.guide.steps[i].id === this.annStepId) {
        var step = this.guide.steps[i];
        step.annotations = this.anns.slice();
        step.annotationsBase = { w: this.canvas.width, h: this.canvas.height };
        if (!this.anns.length) {
          step.annotatedScreenshot = '';
        } else {
          // Render at the screenshot's native resolution (v1 saved the downscaled editor canvas).
          var img = this.canvas._img;
          var out = document.createElement('canvas');
          out.width = img.naturalWidth || img.width;
          out.height = img.naturalHeight || img.height;
          var octx = out.getContext('2d', { willReadFrequently: true });
          octx.drawImage(img, 0, 0, out.width, out.height);
          var k = out.width / this.canvas.width;
          octx.setTransform(k, 0, 0, k, 0, 0);
          for (var a = 0; a < this.anns.length; a++) this.drawAnn(this.anns[a], octx, k);
          octx.setTransform(1, 0, 0, 1, 0, 0);
          step.annotatedScreenshot = out.toDataURL('image/png');
        }
        this.pushHistory();
        break;
      }
    }
    this.hideModal('annModalOverlay'); this.render();
    this.showToast(editorI18n('toast_annotations_saved'), 'success');
  }

  // =====================
  // AI TITLES GENERATION
  // =====================
  async generateAITitles() {
    var titleBtn = document.getElementById('aiGenerateBtn');
    var progress = document.getElementById('aiProgress');
    var progressText = document.getElementById('aiProgressText');
    
    var provider = document.getElementById('aiProvider').value;
    var apiKey = document.getElementById('aiApiKey').value.trim();
    var model = document.getElementById('aiModelName').value.trim();
    if (provider === 'custom') {
        model = document.getElementById('aiCustomModelName').value.trim();
    }

    if (!apiKey) { this.showToast(editorI18n('err_api_key_required'), 'error'); return; }
    if (!model) { this.showToast(editorI18n('err_model_required'), 'error'); return; }

    // Save config - Key is saved securely, rest in local storage
    var configToSave = { provider: provider, model: model };
    if (provider === 'custom') {
        configToSave.customBaseUrl = document.getElementById('aiCustomBaseUrl').value.trim();
    }
    window.electronAPI.setSettings({ ai_config: configToSave });
    if (window.electronAPI && window.electronAPI.saveSecureKey) {
        await window.electronAPI.saveSecureKey(provider, apiKey);
    }

    titleBtn.disabled = true;
    progress.style.display = 'block';
    
    var self = this;
    var validSteps = this.guide.steps.filter(function(s) { return !!s.screenshot; });
    
    if (validSteps.length === 0) {
      progress.style.display = 'none';
      titleBtn.disabled = false;
      this.showToast(editorI18n('err_no_screenshot_steps'), 'error');
      return;
    }

    // Process one by one to avoid payload limits and "too many images" errors on certain models
    var totalGenerated = 0;

    for (var i = 0; i < validSteps.length; i++) {
      var step = validSteps[i];
      progressText.textContent = editorI18n('ai_analyzing_step', { cur: i + 1, total: validSteps.length });

      var promptText = (window.AppI18n && AppI18n.currentLang === 'en')
        ? editorI18n('ai_prompt_en')
        : editorI18n('ai_prompt_ar');
      
      var contentItems = [
        { type: "text", text: promptText },
        { type: "image_url", image_url: { url: step.screenshot } }
      ];

      var messages = [{ role: "user", content: contentItems }];

      try {
        var completionArgs = {
          provider: provider,
          apiKey: apiKey,
          model: model,
          messages: messages
        };
        if (provider === 'custom') {
          completionArgs.customBaseUrl = document.getElementById('aiCustomBaseUrl').value.trim();
        }
        var res = await window.electronAPI.aiChatCompletion(completionArgs);

        if (res.error) {
          throw new Error(res.error);
        }

        var text = (res.text || '').replace(/^"|"$/g, '').trim(); // Remove surrounding quotes if any
        if (text) {
          step.title = text;
          totalGenerated++;
        } else {
          console.warn(`[AI] Empty response for step ${i+1}`);
        }
      } catch (e) {
        console.error(`[AI] Generation error on step ${i+1}:`, e);
        // Continue to the next step if this is just a single image failure, unless it's an auth error or vision model error
        var errMsg = e.message.toLowerCase();
        if (errMsg.includes('401') || errMsg.includes('api key')) {
           this.showToast(editorI18n('err_invalid_api_key'), 'error');
           break;
        } else if (errMsg.includes('string') && (errMsg.includes('message') || errMsg.includes('content'))) {
           this.showToast(editorI18n('err_model_not_vision'), 'error');
           break;
        } else {
           this.showToast(editorI18n('warn_model_parse_toast', { error: e.message }), 'warning');
        }
      }
      await new Promise(function (r) { setTimeout(r, 800); });
    }

    progress.style.display = 'none';
    titleBtn.disabled = false;
    this.hideModal('aiSettingsModalOverlay');
    
    if (totalGenerated > 0) {
      this.pushHistory();
      this.render();
      this.saveGuide(true);
      this.showToast(editorI18n('toast_titles_generated', { n: totalGenerated }), 'success');
    }
  }

  // =====================
  // AI ARTICLE WRITER
  // =====================
  openAIArticleModal() {
    if (!this.guide || !this.guide.steps || this.guide.steps.length === 0) {
      this.showToast(editorI18n('art_err_no_steps'), 'error');
      return;
    }
    var self = this;
    var hasVideo = !!(this.guide.video && (this.guide.video.filePath || this.guide.video.path || this.guide.video.dataUrl));
    document.getElementById('artUseVideo').disabled = !hasVideo;
    document.getElementById('artVideoInfo').style.display = hasVideo ? 'none' : 'block';

    window.electronAPI.getSettings('ai_config').then(async function (r) {
      if (r.ai_config) {
        var provider = r.ai_config.provider || 'openrouter';
        document.getElementById('artProvider').value = provider;
        if (provider === 'custom') {
          document.getElementById('artCustomUrlGroup').style.display = 'block';
          document.getElementById('artModelName').style.display = 'none';
          document.getElementById('artCustomModelName').style.display = 'block';
          document.getElementById('artCustomModelName').value = r.ai_config.model || '';
          if (r.ai_config.customBaseUrl) document.getElementById('artCustomBaseUrl').value = r.ai_config.customBaseUrl;
        } else {
          document.getElementById('artCustomUrlGroup').style.display = 'none';
          document.getElementById('artModelName').style.display = 'block';
          document.getElementById('artCustomModelName').style.display = 'none';
        }
      }
      if (window.electronAPI && window.electronAPI.getSecureKey) {
        var secureKey = await window.electronAPI.getSecureKey(document.getElementById('artProvider').value);
        document.getElementById('artApiKey').value = secureKey || '';
        if (secureKey && self._artAutoFetchModels) self._artAutoFetchModels();
      }
    });
    this._artShowSettingsView();
    this.showModal('aiArticleModalOverlay');
  }

  _artShowSettingsView() {
    document.getElementById('artSettingsView').style.display = 'flex';
    document.getElementById('artResultView').style.display = 'none';
    document.getElementById('artProgress').style.display = 'none';
    document.getElementById('artGenerateBtn').disabled = false;
  }

  _artSwitchTab(tab) {
    var editBtn = document.getElementById('artTabEdit');
    var prevBtn = document.getElementById('artTabPreview');
    var ta = document.getElementById('artResultText');
    var pv = document.getElementById('artResultPreview');
    if (tab === 'preview') {
      editBtn.style.background = 'none'; editBtn.style.color = '#64748b';
      prevBtn.style.background = 'white'; prevBtn.style.color = '#0f172a';
      this._artRenderPreview();
      ta.style.display = 'none';
      pv.style.display = 'block';
    } else {
      prevBtn.style.background = 'none'; prevBtn.style.color = '#64748b';
      editBtn.style.background = 'white'; editBtn.style.color = '#0f172a';
      pv.style.display = 'none';
      ta.style.display = 'block';
    }
  }

  _artApplyResultLangDir() {
    var lang = document.getElementById('artLang').value;
    var rtl = String(lang).indexOf('ar') === 0;
    var ta = document.getElementById('artResultText');
    var pv = document.getElementById('artResultPreview');
    ta.style.direction = rtl ? 'rtl' : 'ltr';
    ta.style.textAlign = rtl ? 'right' : 'left';
    pv.style.direction = rtl ? 'rtl' : 'ltr';
    pv.style.textAlign = rtl ? 'right' : 'left';
  }

  _downscaleImage(dataUrl, maxWidth, quality) {
    return new Promise(function (resolve) {
      if (!dataUrl) { resolve(null); return; }
      var img = new Image();
      img.onload = function () {
        try {
          var iw = img.width || maxWidth;
          var ih = img.height || maxWidth;
          var scale = Math.min(1, maxWidth / iw);
          var w = Math.max(1, Math.round(iw * scale));
          var h = Math.max(1, Math.round(ih * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality || 0.72));
        } catch (e) { resolve(dataUrl); }
      };
      img.onerror = function () { resolve(null); };
      img.src = dataUrl;
    });
  }

  _artBuildPrompt(settings) {
    var lang = settings.lang;
    var isEn = lang === 'en';

    var langText;
    if (lang === 'ar-eg') {
      langText = 'اكتب المقال كله بالعامية المصرية البسيطة والمفهومة — أسلوب شخص مصري بيشرح لصاحبه بشطف وطبيعي. مسموح بالكلمات التقنية الإنجليزية الشائعة بس من غير جمل إنجليزية كاملة.';
    } else if (lang === 'ar') {
      langText = 'اكتب المقال كله بالعربية الفصحى المبسطة والقريبة من القارئ — من غير تكلّف أو ترقى لغوي.';
    } else {
      langText = 'Write the entire article in English.';
    }

    var toneText;
    if (settings.tone === 'friendly') {
      toneText = isEn
        ? 'Writing style: warm and friendly — like an experienced colleague patiently teaching a junior. Natural human voice.'
        : 'الأسلوب: ودود وتعليمي — كأن شخص خبير بشرح بصبر لزميل جديد. صوت بشري طبيعي دافئ.';
    } else if (settings.tone === 'professional') {
      toneText = isEn
        ? 'Writing style: clear, professional documentation tone — precise and confident.'
        : 'الأسلوب: احترافي رسمي واضح ودقيق وموثوق.';
    } else if (settings.tone === 'casual') {
      toneText = isEn
        ? 'Writing style: casual first-person blog post — relaxed and personable.'
        : 'الأسلوب: مقال بلوج عفوي بضمير المتكلم — مرتاح وشخصي.';
    } else {
      toneText = isEn
        ? 'Writing style: detailed step-by-step walkthrough — thorough, leaving no step unexplained.'
        : 'الأسلوب: شرح تفصيلي خطوة بخطوة — شامل ومفيهوش خطوة من غير شرح.';
    }

    var lenText;
    if (settings.length === 'short') {
      lenText = isEn ? 'Target length: keep it concise and to the point — only as long as needed to cover every step clearly.' : 'الطول المستهدف: مختصر ومباشر — بس بالطول اللي يكفي تغطية كل الخطوات بوضوح.';
    } else if (settings.length === 'long') {
      lenText = isEn ? 'Target length: comprehensive article with an introduction, detailed sections, and a conclusion — cover every step thoroughly.' : 'الطول المستهدف: مقال شامل بمقدمة وأقسام مفصلة وخاتمة — غطِّ كل خطوة بإسهاب.';
    } else {
      lenText = isEn ? 'Target length: complete article that fully explains the tutorial — no fixed word budget.' : 'الطول المستهدف: مقال مكتمل يشرح الشرح بالكامل — من غير حد ثابت للكلمات.';
    }

    var isEnSteps = isEn;
    var stepLines = this.guide.steps.map(function (s, idx) {
      var t = s.title || (isEnSteps ? 'Step ' + (idx + 1) : 'الخطوة ' + (idx + 1));
      var el = s.clickInfo && s.clickInfo.element && s.clickInfo.element.text ? s.clickInfo.element.text : '';
      var url = s.pageUrl || '';
      return (idx + 1) + '. ' + t + (el && el !== t ? ' — ' + el : '') + (url ? ' | ' + url : '');
    }).join('\n');

    var prompt = '';
    prompt += (isEn
      ? 'You are an expert educational content writer who writes natural, human articles. A user recorded a step-by-step software tutorial, and wants you to turn it into a complete article ready for publication (blog / Medium / documentation).'
      : 'أنت كاتب محتوى تعليمي خبير بيكتب مقالات بأسلوب بشري طبيعي جداً. مستخدم سجّل شرحاً خطوة بخطوة لبرنامج، وعايزك تحوّله لمقال كامل جاهز للنشر (بلوج / Medium / توثيق).');
    prompt += '\n\n' + langText + '\n' + toneText + '\n' + lenText;
    prompt += '\n\n' + (isEn ? 'Guide title: ' : 'عنوان الدليل: ') + (this.guide.name || '');
    prompt += '\n' + (isEn ? 'The guide steps (in order):' : 'خطوات الدليل (بالترتيب):') + '\n' + stepLines;

    if (settings.useImages) {
      prompt += '\n\n' + (isEn
        ? 'Attached: screenshots of the steps, each labeled with its step number — look at them carefully to understand what the user actually did and what the interface looks like, and reference real UI elements from them in your writing.'
        : 'مرفق صور لخطوات الشرح، كل صورة معاها رقم الخطوة — بصّ فيها كويس عشان تفهم المستخدم عمل إيه بالظبط وشكل الواجهة، واستشهد بعناصر حقيقية من الصور في كتابتك.');
    }
    if (settings.useVideo) {
      prompt += '\n\n' + (isEn
        ? 'Also attached: frames extracted from the actual screen-recording video of this tutorial at different moments — use them to understand the flow of how things happened (mouse path, timing, what changed between steps) and reflect that naturally in your writing.'
        : 'وكمان مرفق فريمات مستخرجة من فيديو التسجيل الفعلي للشرح في لحظات مختلفة — استخدمها عشان تفهم الدنيا كانت ماشية إزاي (حركة الماوس، التوقيت، إيه اللي اتغير بين كل خطوة والتانية) وتعكس ده بشكل طبيعي في كتابتك.');
    }

    if (settings.embedImages) {
      prompt += '\n\n' + (isEn
        ? 'IMPORTANT — images in the article: place the marker [IMAGE:N] (where N is the step number) exactly where that step\'s screenshot should appear. Use [IMAGE:N] at most once per step, and only for steps where the screenshot adds real value (not necessarily every step), at a natural position right after the paragraph explaining that step. The markers will be replaced with the real images automatically — never mention or describe the marker itself in the text.'
        : 'مهم جداً — الصور في المقال: حط العلامة [IMAGE:N] (حيث N هو رقم الخطوة) في المكان اللي المفروض تظهر فيه صورة الخطوة دي بالظبط. استخدم [IMAGE:N] مرة واحدة لكل خطوة كحد أقصى، وبس للخطوات اللي صورتها بتضيف قيمة حقيقية (مش شرط كل الخطوات)، في مكان طبيعي مباشرة بعد الفقرة اللي بتشرح الخطوة دي. العلامات هتتستبدل بالصور الحقيقية تلقائياً — عمرك ما تكتب العلامة نفسها أو تصفها في النص.');
    } else {
      prompt += '\n\n' + (isEn
        ? 'Do NOT use any image markers — this is a text-only article.'
        : 'ماتستخدمش أي علامات صور — المقال ده نصي فقط.');
    }

    if (settings.instructions) {
      prompt += '\n\n' + (isEn ? 'Extra instructions from the user (follow them with high priority): ' : 'تعليمات إضافية من المستخدم (التزم بيها بأولوية عالية): ') + settings.instructions;
    }

    prompt += '\n\n' + (isEn
      ? 'Output requirements: Respond with the article in Markdown format ONLY — no code fences, no explanation before or after. Start with a single # main title, use ## for section headings. Write like a real human who actually performed these steps: vary sentence length, be concrete (mention real button names, menus, and UI elements seen in the screenshots), avoid AI clichés and generic filler, and never invent steps that are not in the list.'
      : 'متطلبات المخرجات: اكتب الرد بالمقال بصيغة Markdown فقط — من غير code fences ومن غير أي شرح قبل أو بعد المقال. ابدأ بعنوان رئيسي واحد بعلامة # واستخدم ## لعناوين الأقسام. اكتب كأنك إنسان حقيقي عمل الخطوات دي فعلاً: نوّع في طول الجمل، كن ملموساً (اذكر أسماء أزرار وقوائم وعناصر حقيقية من الصور)، تجنب العبارات المستهلكة الخاصة بالـ AI والحشو العام، ولا تخترع خطوات غير موجودة في القائمة.');

    return prompt;
  }

  async generateAIArticle() {
    var provider = document.getElementById('artProvider').value;
    var apiKey = document.getElementById('artApiKey').value.trim();
    var model = document.getElementById('artModelName').value.trim();
    if (provider === 'custom') {
      model = document.getElementById('artCustomModelName').value.trim();
    }
    if (!apiKey) { this.showToast(editorI18n('err_api_key_required'), 'error'); return; }
    if (!model) { this.showToast(editorI18n('err_model_required'), 'error'); return; }

    var settings = {
      lang: document.getElementById('artLang').value,
      tone: document.getElementById('artTone').value,
      length: document.getElementById('artLength').value,
      instructions: document.getElementById('artInstructions').value.trim(),
      useImages: document.getElementById('artUseImages').checked,
      embedImages: document.getElementById('artEmbedImages').checked,
      useVideo: document.getElementById('artUseVideo').checked && !document.getElementById('artUseVideo').disabled
    };

    // Vision guard: don't silently send screenshots to a model known to be text-only
    if (settings.useImages && this._artVisionMap && this._artVisionMap[model] === false) {
      var proceed = false;
      try {
        proceed = await window.appConfirm(
          editorI18n('art_warn_no_vision', { model: model }),
          editorI18n('art_warn_no_vision_title')
        );
      } catch (e) { proceed = false; }
      if (!proceed) return;
    }

    // Save config — same pattern as AI titles (key securely, rest in ai_config)
    var configToSave = { provider: provider, model: model };
    if (provider === 'custom') {
      configToSave.customBaseUrl = document.getElementById('artCustomBaseUrl').value.trim();
    }
    window.electronAPI.setSettings({ ai_config: configToSave });
    if (window.electronAPI && window.electronAPI.saveSecureKey) {
      await window.electronAPI.saveSecureKey(provider, apiKey);
    }

    var genBtn = document.getElementById('artGenerateBtn');
    var progress = document.getElementById('artProgress');
    var progressText = document.getElementById('artProgressText');
    genBtn.disabled = true;
    progress.style.display = 'block';
    this._artStreamBuf = '';
    this._artUserEditedResult = false;

    try {
      var self = this;

      // 1. Step screenshots — downscaled for the AI request, plus embedding-quality copies
      var imgMap = {};
      var contentItems = [];
      var imgSteps = this.guide.steps.filter(function (s) { return !!s.screenshot; });

      if (settings.embedImages) {
        imgSteps.forEach(function (st) { imgMap[st.number] = st.annotatedScreenshot || st.screenshot; });
      }
      if (settings.useImages) {
        progressText.textContent = editorI18n('art_progress');
        for (var ii = 0; ii < imgSteps.length; ii++) {
          var st2 = imgSteps[ii];
          var small = await this._downscaleImage(st2.screenshot, 800, 0.72);
          if (small) {
            contentItems.push({ type: 'text', text: (settings.lang === 'en' ? 'Screenshot of step ' : 'لقطة الخطوة ') + st2.number + ':' });
            contentItems.push({ type: 'image_url', image_url: { url: small } });
          }
        }
      }

      // 2. Video frames — every step timestamp, no sampling cap
      if (settings.useVideo && window.electronAPI && window.electronAPI.extractVideoFrame) {
        var video = this.guide.video;
        var filePath = video && (video.filePath || video.path);
        if (filePath) {
          var ts = video.stepTimestamps || [];
          var points = [];
          if (ts.length > 0) {
            for (var tj = 0; tj < ts.length; tj++) points.push(ts[tj].time);
          } else {
            var dur = video.duration || 0;
            points = [0, Math.round(dur * 0.25), Math.round(dur * 0.5), Math.round(dur * 0.75)];
          }
          for (var pk = 0; pk < points.length; pk++) {
            try {
              var frame = await window.electronAPI.extractVideoFrame(filePath, points[pk], 1024);
              if (frame) {
                var fsmall = await this._downscaleImage(frame, 800, 0.7);
                if (fsmall) {
                  var sec = Math.round(points[pk] / 1000);
                  contentItems.push({ type: 'text', text: (settings.lang === 'en' ? 'Recording video moment at second ' : 'لحظة من فيديو التسجيل عند الثانية ') + sec + ':' });
                  contentItems.push({ type: 'image_url', image_url: { url: fsmall } });
                }
              }
            } catch (e) { /* skip frame */ }
          }
        }
      }

      // 3. Prompt + request
      var promptText = this._artBuildPrompt(settings);
      var messages = [{ role: 'user', content: [{ type: 'text', text: promptText }].concat(contentItems) }];
      var maxTokens = settings.length === 'short' ? 4000 : (settings.length === 'long' ? 12000 : 8000);

      var completionArgs = {
        provider: provider,
        apiKey: apiKey,
        model: model,
        messages: messages,
        maxTokens: maxTokens,
        temperature: 0.7,
        timeoutMs: 300000,
        stream: true
      };
      if (provider === 'custom') {
        completionArgs.customBaseUrl = document.getElementById('artCustomBaseUrl').value.trim();
      }
      var res = await window.electronAPI.aiChatCompletion(completionArgs);
      if (res.error) {
        // Keep any partially streamed text visible instead of discarding it
        if (this._artStreamBuf) {
          document.getElementById('artResultText').value = this._artStreamBuf;
          document.getElementById('artSettingsView').style.display = 'none';
          document.getElementById('artResultView').style.display = 'flex';
          this._artSwitchTab('edit');
          this.showToast(editorI18n('art_err_partial', { error: res.error }), 'warning');
          return;
        }
        throw new Error(res.error);
      }

      var md = (res.text || '').trim();
      md = md.replace(/^```(?:markdown|md)?\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
      if (!md) md = this._artStreamBuf;
      if (!md) throw new Error('empty response');

      this._aiArticle = { markdown: md, lang: settings.lang, embedImages: settings.embedImages };
      document.getElementById('artResultText').value = md;
      this._artApplyResultLangDir();
      document.getElementById('artSettingsView').style.display = 'none';
      document.getElementById('artResultView').style.display = 'flex';
      this._artSwitchTab('edit');
      this.showToast(editorI18n('toast_art_generated'), 'success');
    } catch (e) {
      console.error('[AI Article]', e);
      if (this._artStreamBuf) {
        document.getElementById('artResultText').value = this._artStreamBuf;
        document.getElementById('artSettingsView').style.display = 'none';
        document.getElementById('artResultView').style.display = 'flex';
        this._artSwitchTab('edit');
        this.showToast(editorI18n('art_err_partial', { error: e.message }), 'warning');
      } else {
        this.showToast(editorI18n('art_err_failed', { error: e.message }), 'error');
        document.getElementById('artSettingsView').style.display = 'flex';
        document.getElementById('artResultView').style.display = 'none';
      }
    }
    progress.style.display = 'none';
    genBtn.disabled = false;
  }

  _artCollectEmbedMap() {
    var imgMap = {};
    if (this._aiArticle && this._aiArticle.embedImages && this.guide) {
      var self = this;
      this.guide.steps.forEach(function (st) {
        if (st.screenshot) imgMap[st.number] = st.annotatedScreenshot || st.screenshot;
      });
    }
    return imgMap;
  }

  _artRenderPreview() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    document.getElementById('artResultPreview').innerHTML =
      this._artMdToHtml(md, this._artCollectEmbedMap(), art.lang);
  }

  _artMdToHtml(md, imgMap, lang) {
    var self = this;
    var rtl = lang && String(lang).indexOf('ar') === 0;
    var out = [];
    var inCode = false;
    var codeBuf = [];
    var listOpen = null;

    function closeList() { if (listOpen) { out.push('</' + listOpen + '>'); listOpen = null; } }
    function inline(s) {
      s = self.esc(s);
      s = s.replace(/\[IMAGE:(\d+)\]/g, function (m, n) {
        var src = imgMap && imgMap[n];
        if (!src) return '';
        return '<img src="' + src + '" alt="' + (rtl ? 'صورة الخطوة ' : 'Step ') + n + '" style="max-width:100%;height:auto;border-radius:10px;margin:12px 0;box-shadow:0 1px 6px rgba(0,0,0,.12);" />';
      });
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
      s = s.replace(/`([^`\n]+)`/g, '<code style="background:#f1f5f9;border:1px solid #e2e8f0;padding:2px 6px;border-radius:4px;direction:ltr;unicode-bidi:embed;font-size:0.9em;">$1</code>');
      s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:#7c3aed;">$1</a>');
      return s;
    }

    var lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];

      if (/^```/.test(line)) {
        if (inCode) {
          out.push('<pre style="background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:8px;overflow-x:auto;direction:ltr;text-align:left;font-size:13px;line-height:1.6;"><code>' + self.esc(codeBuf.join('\n')) + '</code></pre>');
          codeBuf = []; inCode = false;
        } else { closeList(); inCode = true; }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }

      var h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        closeList();
        var level = h[1].length;
        var sizes = ['1.9em', '1.55em', '1.3em', '1.12em'];
        var mTop = level === 1 ? '10px' : '22px';
        out.push('<h' + (level + 1) + ' style="font-size:' + sizes[level - 1] + ';margin:' + mTop + ' 0 10px;color:#0f172a;font-weight:700;">' + inline(h[2]) + '</h' + (level + 1) + '>');
        continue;
      }

      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        closeList();
        out.push('<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />');
        continue;
      }

      var quote = line.match(/^\s*>\s?(.*)$/);
      if (quote) {
        closeList();
        if (quote[1].trim()) {
          out.push('<blockquote style="border-inline-start:4px solid #8b5cf6;background:#f5f3ff;margin:12px 0;padding:10px 16px;border-radius:6px;color:#4c1d95;">' + inline(quote[1]) + '</blockquote>');
        }
        continue;
      }

      var ulItem = line.match(/^\s*[-*+]\s+(.*)$/);
      var olItem = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ulItem || olItem) {
        var want = ulItem ? 'ul' : 'ol';
        if (listOpen !== want) {
          closeList();
          out.push('<' + want + ' style="margin:10px 0;padding-inline-start:24px;">');
          listOpen = want;
        }
        out.push('<li style="margin:6px 0;">' + inline(ulItem ? ulItem[1] : olItem[1]) + '</li>');
        continue;
      }

      if (!line.trim()) { closeList(); continue; }

      out.push('<p style="margin:10px 0;">' + inline(line) + '</p>');
    }
    closeList();
    if (inCode && codeBuf.length) {
      out.push('<pre style="background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:8px;overflow-x:auto;direction:ltr;text-align:left;font-size:13px;"><code>' + self.esc(codeBuf.join('\n')) + '</code></pre>');
    }
    return out.join('\n');
  }

  _artBuildStandaloneHtml(bodyHtml, lang) {
    var rtl = lang && String(lang).indexOf('ar') === 0;
    var title = this.guide ? (this.guide.name || (rtl ? 'مقال' : 'Article')) : (rtl ? 'مقال' : 'Article');
    var fontLink = rtl ? '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&display=swap" rel="stylesheet">\n' : '';
    var fontStack = rtl ? "'Cairo','Tajawal',Tahoma,'Segoe UI',sans-serif" : "'Segoe UI',system-ui,-apple-system,sans-serif";
    return '<!DOCTYPE html>\n<html lang="' + (rtl ? 'ar' : 'en') + '" dir="' + (rtl ? 'rtl' : 'ltr') + '">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>' + this.escAttr(title) + '</title>\n' + fontLink +
      '<style>\n' +
      '*{box-sizing:border-box;}\n' +
      'body{max-width:820px;margin:0 auto;padding:48px 24px;background:#ffffff;color:#1e293b;font-family:' + fontStack + ';line-height:1.9;font-size:16px;}\n' +
      'img{max-width:100%;height:auto;}\n' +
      'a{color:#7c3aed;}\n' +
      'h1,h2,h3,h4{color:#0f172a;line-height:1.4;}\n' +
      '@media print{ body{padding:0;max-width:none;} }\n' +
      '</style>\n</head>\n<body>\n' + bodyHtml + '\n</body>\n</html>';
  }

  async _artCopyRich() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var html = this._artMdToHtml(md, this._artCollectEmbedMap(), art.lang);
    var ok = false;
    if (window.electronAPI && window.electronAPI.writeClipboardHtml) {
      ok = await window.electronAPI.writeClipboardHtml({ html: html, text: md });
    } else if (navigator.clipboard) {
      try { await navigator.clipboard.writeText(md); ok = true; } catch (e) { }
    }
    if (ok) this.showToast(editorI18n('toast_art_copied'), 'success');
    else this.showToast(editorI18n('art_err_failed', { error: 'clipboard' }), 'error');
  }

  async _artSaveMarkdown() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var imgMap = this._artCollectEmbedMap();
    var out;
    if (art.embedImages) {
      out = md.replace(/\[IMAGE:(\d+)\]/g, function (m, n) {
        var src = imgMap[n];
        return src ? '![' + ((this.guide && this.guide.name) || 'Guide') + ' - ' + n + '](' + src + ')' : '';
      }.bind(this));
    } else {
      out = md.replace(/\[IMAGE:(\d+)\]/g, '');
    }
    var name = ((this.guide && this.guide.name) || 'article') + '-ai.md';
    if (window.electronAPI && window.electronAPI.saveTextFile) {
      var p = await window.electronAPI.saveTextFile({
        content: out, defaultName: name,
        filters: [{ name: 'Markdown', extensions: ['md'] }, { name: 'All Files', extensions: ['*'] }]
      });
      if (p) this.showToast(editorI18n('toast_art_md'), 'success');
    } else {
      this.dl(new Blob([out], { type: 'text/markdown;charset=utf-8' }), name);
      this.showToast(editorI18n('toast_art_md'), 'success');
    }
  }

  async _artSaveHtml() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var bodyHtml = this._artMdToHtml(md, this._artCollectEmbedMap(), art.lang);
    var html = this._artBuildStandaloneHtml(bodyHtml, art.lang);
    var name = ((this.guide && this.guide.name) || 'article') + '-ai.html';
    if (window.electronAPI && window.electronAPI.saveTextFile) {
      var p = await window.electronAPI.saveTextFile({
        content: html, defaultName: name,
        filters: [{ name: 'HTML', extensions: ['html'] }, { name: 'All Files', extensions: ['*'] }]
      });
      if (p) this.showToast(editorI18n('toast_art_html'), 'success');
    } else {
      this.dl(new Blob([html], { type: 'text/html;charset=utf-8' }), name);
      this.showToast(editorI18n('toast_art_html'), 'success');
    }
  }

  async _artSavePdf() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var bodyHtml = this._artMdToHtml(md, this._artCollectEmbedMap(), art.lang);
    var html = this._artBuildStandaloneHtml(bodyHtml, art.lang);
    var name = ((this.guide && this.guide.name) || 'article') + '-ai.pdf';
    if (window.electronAPI && window.electronAPI.articleExportPdf) {
      var r = await window.electronAPI.articleExportPdf({ html: html, suggestedName: name });
      if (r && r.ok) this.showToast(editorI18n('toast_art_pdf'), 'success');
      else if (r && r.canceled) { /* user cancelled save dialog */ }
      else this.showToast(editorI18n('art_err_failed', { error: (r && r.error) || 'PDF' }), 'error');
    } else {
      // Browser fallback: open the built-in print dialog
      var w = window.open('', '_blank');
      if (!w) { this.showToast(editorI18n('art_err_failed', { error: 'popup blocked' }), 'error'); return; }
      w.document.write(html);
      w.document.close();
      w.focus();
      setTimeout(function () { w.print(); }, 400);
    }
  }

  async _artSendToMedium() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var imgMap = this._artCollectEmbedMap();
    var rtl = art.lang && String(art.lang).indexOf('ar') === 0;
    var queue = [];
    var markerPrefix = '\u25B6\uFE0F\u{1F4F7}';
    // Replace [IMAGE:N] placeholders with paste-markers the composer can find and fill
    var mdForMedium = md.replace(/\[IMAGE:(\d+)\]/g, function (m, n) {
      var src = imgMap[n];
      if (!src) return '';
      var marker = markerPrefix + (rtl ? ' صورة ' : ' image ') + n;
      queue.push({ stepNum: Number(n), screenshot: src, marker: marker });
      return '\n\n' + marker + '\n\n';
    });
    var html = this._artMdToHtml(mdForMedium, {}, art.lang);
    var g = JSON.parse(JSON.stringify(this.guide || {}));
    g.aiArticleHtml = html;
    g.aiArticleTitle = (this.guide && (this.guide.name || this.guide.title)) || (rtl ? 'مقال' : 'Article');
    g.aiArticleImages = queue;
    if (window.electronAPI && window.electronAPI.openMediumComposer) {
      await this._attachComposerUi(g);
      this.showToast(editorI18n('toast_art_medium_prep'), 'success');
      window.electronAPI.openMediumComposer(g);
    } else {
      this.showToast(editorI18n('toast_medium_unavailable'), 'error');
    }
  }

  // =====================
  // TRANSLATION (user picks source + target language)
  // =====================
  _translateLangPairs() {
    return [{ code: 'ar', key: 'lang_name_ar' }, { code: 'en', key: 'lang_name_en' }];
  }

  _translateLangLabel(code) {
    var pairs = this._translateLangPairs();
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].code === code) return editorI18n(pairs[i].key);
    }
    return code;
  }

  _fillTranslateLangSelects(preserveFrom, preserveTo) {
    var fromSel = document.getElementById('translateFromLang');
    var toSel = document.getElementById('translateToLang');
    if (!fromSel || !toSel) return;
    var pairs = this._translateLangPairs();
    var html = pairs.map(function (l) {
      return '<option value="' + l.code + '">' + editorI18n(l.key) + '</option>';
    }).join('');
    fromSel.innerHTML = html;
    toSel.innerHTML = html;
    if (preserveFrom != null && preserveTo != null) {
      fromSel.value = preserveFrom;
      toSel.value = preserveTo;
      if (fromSel.value !== preserveFrom) fromSel.value = pairs[0].code;
      if (toSel.value !== preserveTo) toSel.value = pairs[1].code;
      return;
    }
    var gl = (this.guide && this.guide.language) || '';
    if (gl === 'ar') { fromSel.value = 'ar'; toSel.value = 'en'; }
    else if (gl === 'en') { fromSel.value = 'en'; toSel.value = 'ar'; }
    else { fromSel.value = 'ar'; toSel.value = 'en'; }
  }

  _updateTranslateTableHeaders(fromCode, toCode) {
    var thS = document.getElementById('translateThSource');
    var thT = document.getElementById('translateThTarget');
    if (!thS || !thT) return;
    thS.textContent = editorI18n('translate_col_source', { lang: this._translateLangLabel(fromCode) });
    thT.textContent = editorI18n('translate_col_target', { lang: this._translateLangLabel(toCode) });
  }

  _targetTranslateFieldStyle(toCode) {
    if (toCode === 'ar') {
      return 'width:100%;resize:vertical;text-align:right;direction:rtl;font-family:inherit;';
    }
    return 'width:100%;resize:vertical;text-align:left;direction:ltr;font-family:sans-serif;';
  }

  refreshTranslateModalI18n() {
    var ov = document.getElementById('translateModalOverlay');
    if (!ov || !ov.classList.contains('show')) return;
    var fromSel = document.getElementById('translateFromLang');
    var toSel = document.getElementById('translateToLang');
    if (!fromSel || !toSel) return;
    var fv = fromSel.value;
    var tv = toSel.value;
    this._fillTranslateLangSelects(fv, tv);
    fromSel.value = fv;
    toSel.value = tv;
    this._updateTranslateTableHeaders(fromSel.value, toSel.value);
  }

  showTranslationModal() {
    if (!this.guide || !this.guide.steps || this.guide.steps.length === 0) {
      this.showToast(editorI18n('err_no_steps_translate'), 'error');
      return;
    }
    if (!window.electronAPI || !window.electronAPI.translateText) {
      this.showToast(editorI18n('err_translate_desktop_only'), 'error');
      return;
    }
    this.showModal('translateModalOverlay');
    this._fillTranslateLangSelects();
    var fromSel = document.getElementById('translateFromLang');
    var toSel = document.getElementById('translateToLang');
    this._updateTranslateTableHeaders(fromSel.value, toSel.value);
    document.getElementById('translateTableBody').innerHTML = '';
    document.getElementById('translateProgress').style.display = 'none';
    document.getElementById('translateApproveBtn').disabled = true;
    this._pendingTranslations = null;
    this._translateTargetLang = null;
  }

  async runTranslationWorkflow() {
    if (!this.guide || !this.guide.steps || this.guide.steps.length === 0) {
      this.showToast(editorI18n('err_no_steps_translate'), 'error');
      return;
    }
    if (!window.electronAPI || !window.electronAPI.translateText) {
      this.showToast(editorI18n('err_translate_desktop_only'), 'error');
      return;
    }
    var fromSel = document.getElementById('translateFromLang');
    var toSel = document.getElementById('translateToLang');
    var from = fromSel.value;
    var to = toSel.value;
    if (from === to) {
      this.showToast(editorI18n('translate_err_same_lang'), 'error');
      return;
    }
    this._updateTranslateTableHeaders(from, to);
    var tbody = document.getElementById('translateTableBody');
    var progress = document.getElementById('translateProgress');
    var approveBtn = document.getElementById('translateApproveBtn');
    tbody.innerHTML = '';
    progress.style.display = 'block';
    approveBtn.disabled = true;
    this._pendingTranslations = [];
    this._translateTargetLang = to;

    var nameText = this.guide.name || '';
    var translatedName = await window.electronAPI.translateText(nameText, from, to);
    this._pendingTranslations.push({ id: 'guide_name', original: nameText, translated: translatedName, isName: true });

    var taStyle = this._targetTranslateFieldStyle(to);
    var dirAttr = to === 'ar' ? 'rtl' : 'ltr';
    var tr0 = document.createElement('tr');
    tr0.style.borderBottom = '1px solid #e2e8f0';
    tr0.innerHTML =
      '<td style="padding:12px 16px; color:#1e293b; font-size:13px; vertical-align:top; border-left:1px solid #e2e8f0;">' +
        '<strong>' + this.esc(editorI18n('translate_row_guide_title')) + '</strong><br><span style="color:#475569;">' + this.esc(nameText) + '</span>' +
      '</td>' +
      '<td style="padding:12px 16px; vertical-align:top; background:#f8fafc;">' +
        '<textarea class="translate-input ts-input" data-id="guide_name" rows="2" style="' + taStyle + '" dir="' + dirAttr + '">' + this.esc(translatedName) + '</textarea>' +
      '</td>';
    tbody.appendChild(tr0);

    for (var i = 0; i < this.guide.steps.length; i++) {
      var step = this.guide.steps[i];
      var textToTranslate = step.title || editorI18n('default_step_title', { n: i + 1 });
      var translatedStep = await window.electronAPI.translateText(textToTranslate, from, to);
      this._pendingTranslations.push({ id: step.id, original: textToTranslate, translated: translatedStep, isName: false });
      var tr = document.createElement('tr');
      tr.style.borderBottom = '1px solid #e2e8f0';
      tr.innerHTML =
        '<td style="padding:12px 16px; color:#1e293b; font-size:14px; vertical-align:top; border-left:1px solid #e2e8f0;">' +
          this.esc(textToTranslate) +
        '</td>' +
        '<td style="padding:12px 16px; vertical-align:top; background:#f8fafc;">' +
          '<textarea class="translate-input ts-input" data-id="' + step.id + '" rows="2" style="' + taStyle + '" dir="' + dirAttr + '">' + this.esc(translatedStep) + '</textarea>' +
        '</td>';
      tbody.appendChild(tr);
    }

    progress.style.display = 'none';
    approveBtn.disabled = false;
  }

  async applyTranslation() {
    if (!this._pendingTranslations || !this._pendingTranslations.length) return;

    var newGuide = JSON.parse(JSON.stringify(this.guide));
    newGuide.id = (crypto.randomUUID ? crypto.randomUUID() : 'guide_' + Date.now());
    newGuide.createdAt = new Date().toISOString();
    newGuide.language = this._translateTargetLang || 'en';

    var inputs = document.querySelectorAll('.translate-input');
    for (var j = 0; j < inputs.length; j++) {
      var input = inputs[j];
      var sid = input.getAttribute('data-id');
      if (sid === 'guide_name') {
        newGuide.name = input.value;
      } else {
        var step = newGuide.steps.find(function (s) { return s.id === sid; });
        if (step) step.title = input.value;
      }
    }

    if (this.guide.video) {
      newGuide.video = JSON.parse(JSON.stringify(this.guide.video));
    }

    try {
      await this.saveGuide(true); // keep the original's pending edits
      // Screenshots are shared by URL — the copy costs no extra disk space.
      await window.electronAPI.saveGuide(newGuide);

      this.showToast(editorI18n('toast_translated_copy_created'), 'success');
      this.hideModal('translateModalOverlay');

      setTimeout(function () {
        window.location.href = 'editor.html?id=' + newGuide.id;
      }, 1500);
    } catch (e) {
      console.error('[Translation]', e);
      this.showToast(editorI18n('err_translate_save'), 'error');
    }
  }

  // =====================
  // AUTO-BLUR SENSITIVE DATA
  // =====================
  _sensitivePatterns() {
    return [
      // Relaxed patterns to handle OCR artifacts (extra spaces, misread chars)
      { name: 'email', regex: /[a-zA-Z0-9._%+\-]{2,}\s*@\s*[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g, label: editorI18n('pat_label_email') },
      { name: 'phone', regex: /(?:\+?\d{1,3}[\s\-]?)?\(?\d{2,4}\)?[\s\-]?\d{3,4}[\s\-]?\d{3,4}/g, label: editorI18n('pat_label_phone') },
      { name: 'creditcard', regex: /\b(?:\d{4}[\s\-]?){3}\d{4}\b/g, label: editorI18n('pat_label_card') },
      { name: 'ip', regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, label: editorI18n('pat_label_ip') },
      { name: 'ssn', regex: /\b\d{3}[\s\-]\d{2}[\s\-]\d{4}\b/g, label: editorI18n('pat_label_ssn') },
      { name: 'password', regex: /(?:password|passwd|كلمة\s*(?:المرور|السر))\s*[:=]\s*\S+/gi, label: editorI18n('pat_label_password') },
      { name: 'secret', regex: /(?:api[_\-]?key|secret[_\-]?key|token|access[_\-]?key|bearer)\s*[:=]\s*\S+/gi, label: editorI18n('pat_label_secret') },
      { name: 'url_auth', regex: /https?:\/\/[^\s:]+:[^\s@]+@[^\s]+/gi, label: editorI18n('pat_label_urlauth') }
    ];
  }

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
  }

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
  }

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

  async _addBlurToScreenshot(step, rect) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        // Calculate scale factor (viewport coords to image coords)
        var scaleX = img.naturalWidth / (rect._vpW || window.innerWidth || img.naturalWidth);
        var scaleY = img.naturalHeight / (rect._vpH || window.innerHeight || img.naturalHeight);
        if (!isFinite(rect.x) || !isFinite(rect.y) || !isFinite(rect.width) || !isFinite(rect.height)) { resolve(); return; }
        var bx = Math.max(0, Math.round(rect.x * scaleX));
        var by = Math.max(0, Math.round(rect.y * scaleY));
        var bw = Math.max(1, Math.min(canvas.width - bx, Math.round(rect.width * scaleX)));
        var bh = Math.max(1, Math.min(canvas.height - by, Math.round(rect.height * scaleY)));

        if (bw <= 0 || bh <= 0) { resolve(); return; }

        // Apply pixelated blur effect
        var blurSize = 8;
        // Get the region
        var regionData = ctx.getImageData(bx, by, bw, bh);
        var d = regionData.data;

        // Pixelate: average blocks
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

        // Draw red "REDACTED" overlay
        ctx.fillStyle = 'rgba(239,68,68,0.15)';
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);

        // Update screenshot
        step.screenshot = canvas.toDataURL('image/png');
        step.annotatedScreenshot = '';
        resolve();
      };
      img.onerror = function () { resolve(); };
      img.src = step.screenshot;
    });
  }

  // =====================
  // HISTORY (undo / redo)
  // =====================
  // Entries are JSON snapshots in which large data: URLs (unsaved edits) are replaced by tokens,
  // so a snapshot costs a few KB. Unlike v1, undo also reverts image edits (annotations, blur, uploads).

  _blobToken(str) {
    if (!this._blobTokens) { this._blobTokens = new Map(); this._blobByToken = new Map(); this._blobSeq = 0; }
    var t = this._blobTokens.get(str);
    if (!t) {
      t = '@@blob:' + (++this._blobSeq) + '@@';
      this._blobTokens.set(str, t);
      this._blobByToken.set(t, str);
    }
    return t;
  }

  _lightJson(value) {
    var self = this;
    return JSON.stringify(value, function (k, v) {
      if (k === '_bakedImg' || k === '_composerUi') return undefined;
      if (typeof v === 'string' && v.length > 2048 && v.charCodeAt(0) === 100 && v.lastIndexOf('data:', 0) === 0) return self._blobToken(v);
      return v;
    });
  }

  _restoreLight(json) {
    var self = this;
    return JSON.parse(json, function (k, v) {
      if (typeof v === 'string' && v.lastIndexOf('@@blob:', 0) === 0 && self._blobByToken) return self._blobByToken.get(v) || '';
      return v;
    });
  }

  /** Drop data URLs no longer referenced by any history entry. */
  _pruneBlobTokens() {
    if (!this._blobByToken || !this._blobByToken.size) return;
    var used = new Set();
    var re = /@@blob:\d+@@/g;
    for (var i = 0; i < this.history.length; i++) {
      var m = this.history[i].match(re);
      if (m) m.forEach(function (t) { used.add(t); });
    }
    var self = this;
    Array.from(this._blobByToken.keys()).forEach(function (t) {
      if (!used.has(t)) {
        self._blobTokens.delete(self._blobByToken.get(t));
        self._blobByToken.delete(t);
      }
    });
  }

  pushHistory() {
    if (!this.guide) return;
    var snap = this._lightJson(this.guide);
    if (this.history[this.historyIndex] === snap) return;
    this.historyIndex++;
    this.history = this.history.slice(0, this.historyIndex);
    this.history.push(snap);
    if (this.history.length > 40) { this.history.shift(); this.historyIndex--; }
    this._pruneBlobTokens();
    this._scheduleAutoSave();
  }

  _applyHistory(index, errKey) {
    try {
      this.historyIndex = index;
      this.guide = this._restoreLight(this.history[index]);
      document.getElementById('guideTitle').value = this.guide.name;
      document.title = 'Steptut - ' + this.guide.name;
      if (this.selectedStepId && !this.guide.steps.some(function (s) { return s.id === this.selectedStepId; }, this)) this.selectedStepId = null;
      if (Array.isArray(this.guide.videoBlurRegions) || this._videoBlurRegions) {
        this._videoBlurRegions = (this.guide.videoBlurRegions || []).slice();
        if (this._renderVideoBlurList) try { this._renderVideoBlurList(); this._renderVideoBlurOverlay(); } catch (e) { /* video bar hidden */ }
      }
      this.render();
      this._scheduleAutoSave();
    } catch (e) {
      console.error('[History]', e);
      this.showToast(editorI18n(errKey), 'error');
    }
  }

  undo() { if (this.historyIndex <= 0) return; this._applyHistory(this.historyIndex - 1, 'err_undo'); }
  redo() { if (this.historyIndex >= this.history.length - 1) return; this._applyHistory(this.historyIndex + 1, 'err_redo'); }

  // =====================
  // SAVING
  // =====================
  // Saves are cheap now (screenshots are files): changes are persisted ~1.5 s after the last edit,
  // and synchronously when the window is closed.

  _scheduleAutoSave() {
    if (!this.guide || !window.electronAPI) return;
    if (this._isUnsavedNewGuide && !this.guide.steps.length) return; // don't litter the library with empty guides
    var self = this;
    clearTimeout(this._autoSaveDebounce);
    this._autoSaveDebounce = setTimeout(function () {
      if (self._autoSaveFingerprint() !== self._lastSavedHash) self.saveGuide(true);
    }, 1500);
  }

  /** After a save, swap the data URLs we sent for the media URLs the main process stored. */
  _adoptSavedMedia(sent, saved) {
    if (!saved || !Array.isArray(saved.steps) || !this.guide || !Array.isArray(this.guide.steps)) return;
    var byId = {};
    saved.steps.forEach(function (s) { byId[s.id] = s; });
    var self = this;
    this.guide.steps.forEach(function (step) {
      var before = sent[step.id];
      var after = byId[step.id];
      if (!before || !after) return;
      ['screenshot', 'annotatedScreenshot'].forEach(function (f) {
        var v = before[f];
        if (v && v.lastIndexOf('data:', 0) === 0 && step[f] === v && after[f] && after[f] !== v) {
          step[f] = after[f];
          // keep undo snapshots pointing at the stored file instead of the data URL
          if (self._blobTokens && self._blobTokens.has(v)) {
            var t = self._blobTokens.get(v);
            self._blobByToken.set(t, after[f]);
            self._blobTokens.delete(v);
          }
        }
      });
    });
    if (this.guide.video && this.guide.video.dataUrl && saved.video && saved.video.filePath) this.guide.video = saved.video;
  }

  async saveGuide(silent) {
    if (!this.guide || !window.electronAPI) return;
    if (this._savePromise) {
      // A save is in flight: run exactly one more afterwards with the latest state.
      this._saveQueued = true;
      return this._savePromise;
    }
    var self = this;
    this._savePromise = (async function () {
      var sent = {};
      self.guide.steps.forEach(function (s) { sent[s.id] = { screenshot: s.screenshot, annotatedScreenshot: s.annotatedScreenshot }; });
      var hash = self._autoSaveFingerprint();
      try {
        var saved = await window.electronAPI.saveGuide(self.guide);
        var editedMeanwhile = self._autoSaveFingerprint() !== hash;
        self._adoptSavedMedia(sent, saved);
        // If the user kept editing during the save, leave the guide marked dirty.
        self._lastSavedHash = editedMeanwhile ? hash : self._autoSaveFingerprint();
        self._isUnsavedNewGuide = false;
        if (silent) {
          var saveBtn = document.getElementById('saveBtn');
          if (saveBtn) {
            var autoStr = editorI18n('save_auto');
            var saveStr = editorI18n('save_btn');
            saveBtn.innerHTML = '<i class="bi bi-check-circle-fill"></i> <span data-i18n="save_auto">' + autoStr + '</span>';
            clearTimeout(self._saveBtnTimer);
            self._saveBtnTimer = setTimeout(function () {
              saveBtn.innerHTML = '<i class="bi bi-check-circle-fill"></i> <span data-i18n="save_btn">' + saveStr + '</span>';
            }, 2000);
          }
        } else {
          self.showToast(editorI18n('toast_saved'), 'success');
        }
      } catch (e) {
        if (!silent) self.showToast(editorI18n('err_save_failed'), 'error');
        console.error('[Steptut] Save error:', e);
      }
    })();
    try { await this._savePromise; } finally { this._savePromise = null; }
    if (this._saveQueued) {
      this._saveQueued = false;
      if (this._autoSaveFingerprint() !== this._lastSavedHash) return this.saveGuide(true);
    }
  }

  /** Synchronous flush used when the window is closing. */
  _flushOnUnload() {
    if (!this.guide || !window.electronAPI || !window.electronAPI.saveGuideSync) return;
    if (this._isUnsavedNewGuide && !this.guide.steps.length) return;
    if (this._autoSaveFingerprint() === this._lastSavedHash) return;
    try { window.electronAPI.saveGuideSync(this.guide); this._lastSavedHash = this._autoSaveFingerprint(); } catch (e) { console.error(e); }
  }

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
  }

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
  }

  _initLogoRangeDisplay(sliderId, valId) {
    var slider = document.getElementById(sliderId);
    var valEl = document.getElementById(valId);
    if (slider && valEl) {
      slider.addEventListener('input', function () { valEl.textContent = slider.value + 'px'; });
    }
  }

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
  }

  schedulePreviewUpdate() {
    var self = this;
    clearTimeout(this._previewTimer);
    this._previewTimer = setTimeout(function () { self.updateLivePreview(); }, 80);
  }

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
  }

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
  }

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
  }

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
  }

  // =====================
  // THEME CONFIG HELPERS
  // =====================
  getVal(id, def) {
    var el = document.getElementById(id);
    if (!el) return def;
    var v = el.value;
    return (v !== undefined && v !== null && v !== '') ? v : def;
  }

  getChecked(id, def) {
    var el = document.getElementById(id);
    return el ? el.checked : (def !== undefined ? def : true);
  }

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
  }

  _patternOverlayHtml(type, color, opacity, scale) {
    var svg = this._generatePatternSvg(type, color, opacity, scale);
    var encoded = encodeURIComponent(svg);
    return '<div style="position:absolute;top:0;left:0;right:0;bottom:0;background-image:url(\'data:image/svg+xml,' + encoded + '\');background-repeat:repeat;background-size:' + scale + 'px ' + scale + 'px;pointer-events:none;z-index:0;"></div>';
  }

  _patternOverlayCss(type, color, opacity, scale) {
    var svg = this._generatePatternSvg(type, color, opacity, scale);
    var encoded = encodeURIComponent(svg);
    return 'background-image:url(\'data:image/svg+xml,' + encoded + '\');background-repeat:repeat;background-size:' + scale + 'px ' + scale + 'px;';
  }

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
  }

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

  _pdfProgress(pct, text) {
    var bar = document.getElementById('progressBar');
    var txt = document.getElementById('progressText');
    if (bar) bar.style.width = Math.round(pct) + '%';
    if (txt) txt.textContent = text || '';
  }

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
  }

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

  // Convert ArrayBuffer to base64 string
  _arrayBufferToBase64(buffer) {
    var binary = '';
    var bytes = new Uint8Array(buffer);
    var chunkSize = 8192;
    for (var i = 0; i < bytes.length; i += chunkSize) {
      var chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      binary += String.fromCharCode.apply(null, chunk);
    }
    return btoa(binary);
  }

  // Parse hex color to RGB
  _hexToRgb(hex) {
    var result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16)
    } : { r: 52, g: 152, b: 219 };
  }

  // =====================
  // HTML Export — Full Theme-Aware Builder
  // =====================
  renderDesignerBlocks(blocks) {
    var html = '';
    var self = this;
    blocks.forEach(function (block) {
      var s = block.style;
      var c = block.content;
      switch (block.type) {
        case 'hero':
          html += '<div style="background:' + s.bg + ';color:' + s.color + ';padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">';
          html += '<div style="font-size:' + s.fontSize + 'px;font-weight:800;line-height:1.3;margin-bottom:8px;">' + self.esc(c.title) + '</div>';
          html += '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';opacity:0.85;">' + self.esc(c.subtitle) + '</div></div>';
          break;
        case 'badge':
          html += '<div style="text-align:center;padding:' + s.padding + 'px;"><span style="display:inline-block;padding:5px 18px;border-radius:' + s.borderRadius + 'px;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;font-weight:700;">' + self.esc(c.text) + '</span></div>';
          break;
        case 'stats':
          html += '<div style="text-align:center;padding:' + s.padding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + self.esc(c.items) + '</div>';
          break;
        case 'divider':
          html += '<div style="padding:' + s.padding + 'px ' + ((100 - parseInt(s.width)) / 2) + '%;"><hr style="border:none;border-top:' + s.thickness + 'px solid ' + s.color + ';"></div>';
          break;
        case 'text':
          html += '<div style="padding:' + s.padding + 'px 24px;color:' + s.color + ';font-size:' + s.fontSize + 'px;text-align:' + s.align + ';line-height:' + s.lineHeight + ';font-weight:' + s.fontWeight + ';">' + self.esc(c.text) + '</div>';
          break;
        case 'image':
          if (c.src) html += '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;"><img src="' + c.src + '" alt="' + self.esc(c.alt) + '" style="width:' + s.width + '%;border-radius:' + s.borderRadius + 'px;max-width:100%;display:inline-block;"></div>';
          break;
        case 'brand':
          html += '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;opacity:0.6;">' + self.esc(c.text) + '</div>';
          break;
        case 'spacer':
          html += '<div style="height:' + s.height + 'px;"></div>';
          break;
        case 'icontext':
          html += '<div style="display:flex;align-items:center;justify-content:' + (s.align === 'center' ? 'center' : s.align === 'left' ? 'flex-start' : 'flex-end') + ';gap:' + s.gap + 'px;padding:' + s.padding + 'px 24px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">';
          html += '<span style="font-size:' + s.iconSize + 'px;">' + c.icon + '</span><span>' + self.esc(c.text) + '</span></div>';
          break;
        case 'cta':
          var ctaHref = (c.url || '').trim();
          if (ctaHref && !ctaHref.startsWith('http') && ctaHref !== '#') ctaHref = 'https://' + ctaHref;
          else if (!ctaHref) ctaHref = '#';
          html += '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;">';
          html += '<a href="' + self.esc(ctaHref) + '" target="_blank" style="display:inline-block;padding:12px 24px;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;border-radius:' + s.borderRadius + 'px;text-decoration:none;font-weight:700;min-width:' + s.width + 'px;text-align:center;">' + self.esc(c.text) + '</a></div>';
          break;
        case 'customhtml':
          html += '<div style="padding:' + s.padding + 'px;">' + c.html + '</div>';
          break;
        case 'gradienthero':
          html += '<div style="background:linear-gradient(135deg,' + s.gradFrom + ',' + s.gradTo + ');color:' + s.color + ';padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">';
          html += '<div style="font-size:' + s.fontSize + 'px;font-weight:800;line-height:1.3;margin-bottom:10px;">' + self.esc(c.title) + '</div>';
          html += '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';opacity:0.9;">' + self.esc(c.subtitle) + '</div></div>';
          break;
        case 'featuregrid':
          var fitems = (c.items || '').split('|');
          html += '<div style="display:grid;grid-template-columns:repeat(' + (s.columns || 2) + ',1fr);gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">';
          fitems.forEach(function (item) {
            html += '<div style="background:' + s.itemBg + ';border-radius:' + s.itemRadius + 'px;padding:16px;text-align:center;color:' + s.color + ';font-size:' + s.fontSize + 'px;box-shadow:0 1px 3px rgba(0,0,0,.06);">' + self.esc(item.trim()) + '</div>';
          });
          html += '</div>';
          break;
        case 'quote':
          html += '<div style="padding:' + s.padding + 'px;background:' + s.bg + ';text-align:' + s.align + ';">';
          html += '<div style="border-right:4px solid ' + s.borderColor + ';padding:16px 20px;margin:0 auto;max-width:500px;">';
          html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';font-style:italic;line-height:1.6;margin-bottom:8px;">"' + self.esc(c.text) + '"</div>';
          html += '<div style="font-size:13px;color:' + s.authorColor + ';font-weight:600;">— ' + self.esc(c.author) + '</div></div></div>';
          break;
        case 'progress':
          var ppct = Math.min(100, Math.max(0, parseInt(c.value) || 0));
          html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
          html += '<div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:' + s.fontSize + 'px;color:' + s.color + ';"><span>' + self.esc(c.label) + '</span><span>' + ppct + '%</span></div>';
          html += '<div style="height:' + s.height + 'px;background:#e2e8f0;border-radius:' + s.radius + 'px;overflow:hidden;">';
          html += '<div style="width:' + ppct + '%;height:100%;background:' + s.barColor + ';border-radius:' + s.radius + 'px;"></div></div></div>';
          break;
        case 'sociallinks':
          var slinks = (c.items || '').split('|');
          html += '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:' + s.gap + 'px;padding:' + s.padding + 'px;">';
          slinks.forEach(function (l) {
            var slHref = l.trim();
            if (slHref && !slHref.startsWith('http')) slHref = 'https://' + slHref;
            html += '<a href="' + self.esc(slHref) + '" target="_blank" style="padding:6px 14px;border:1px solid ' + s.color + '30;border-radius:20px;font-size:' + s.fontSize + 'px;color:' + s.color + ';text-decoration:none;">' + self.esc(l.trim()) + '</a>';
          });
          html += '</div>';
          break;
        case 'twocol':
          html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">';
          html += '<div style="background:' + s.colBg + ';border-radius:' + s.colRadius + 'px;padding:' + s.colPadding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + self.esc(c.right) + '</div>';
          html += '<div style="background:' + s.colBg + ';border-radius:' + s.colRadius + 'px;padding:' + s.colPadding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + self.esc(c.left) + '</div></div>';
          break;
        case 'alert':
          var aColors = { info: { bg: '#eff6ff', border: '#3b82f6', icon: 'ℹ️' }, warning: { bg: '#fffbeb', border: '#f59e0b', icon: '⚠️' }, success: { bg: '#f0fdf4', border: '#22c55e', icon: '✅' }, error: { bg: '#fef2f2', border: '#ef4444', icon: '❌' } };
          var aclr = aColors[c.type] || aColors.info;
          html += '<div style="padding:' + s.padding + 'px 24px;"><div style="background:' + aclr.bg + ';border-right:4px solid ' + aclr.border + ';border-radius:' + s.borderRadius + 'px;padding:14px 18px;font-size:' + s.fontSize + 'px;color:#334155;display:flex;gap:10px;align-items:flex-start;">';
          html += '<span style="font-size:18px;">' + aclr.icon + '</span><span>' + self.esc(c.text) + '</span></div></div>';
          break;
        case 'checklist':
          var citems = (c.items || '').split('|');
          html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
          citems.forEach(function (item) {
            html += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;font-size:' + s.fontSize + 'px;color:' + s.color + ';border-bottom:1px solid #f1f5f9;">';
            html += '<span style="color:' + s.checkColor + ';font-size:18px;">✓</span><span>' + self.esc(item.trim()) + '</span></div>';
          });
          html += '</div>';
          break;
        case 'timeline':
          var tlItems = (c.items || '').split('|');
          html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
          tlItems.forEach(function (item) {
            html += '<div style="display:flex;align-items:flex-start;gap:16px;padding:12px 0;">';
            html += '<div style="width:12px;height:12px;border-radius:50%;background:' + (s.dotColor || '#6366f1') + ';flex-shrink:0;margin-top:4px;"></div>';
            html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';">' + self.esc(item.trim()) + '</div></div>';
          });
          html += '</div>';
          break;
        case 'testimonial':
          html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';text-align:' + (s.align || 'center') + ';">';
          html += '<div style="background:#f8fafc;border-radius:' + s.borderRadius + 'px;padding:24px;max-width:450px;margin:0 auto;">';
          html += '<div style="font-size:28px;margin-bottom:8px;">' + (c.avatar || '👤') + '</div>';
          html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';font-style:italic;line-height:1.6;margin-bottom:12px;">"' + self.esc(c.text) + '"</div>';
          html += '<div style="font-weight:700;color:' + s.authorColor + ';">' + self.esc(c.author) + '</div>';
          if (c.role) html += '<div style="font-size:12px;color:#64748b;">' + self.esc(c.role) + '</div>';
          html += '</div></div>';
          break;
        case 'numberedlist':
          var nlItems = (c.items || '').split('|');
          html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
          nlItems.forEach(function (item, idx) {
            html += '<div style="display:flex;align-items:center;gap:12px;padding:10px 0;font-size:' + s.fontSize + 'px;color:' + s.color + ';">';
            html += '<span style="width:28px;height:28px;border-radius:50%;background:' + s.numBg + ';color:' + s.numColor + ';display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;flex-shrink:0;">' + (idx + 1) + '</span>';
            html += '<span>' + self.esc(item.trim()) + '</span></div>';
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
            html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';">' + self.esc(text) + '</div></div>';
          });
          html += '</div>';
          break;
        case 'codeblock':
          html += '<div style="padding:' + s.padding + 'px 24px;"><pre style="background:' + s.bg + ';color:' + s.color + ';border-radius:' + s.borderRadius + 'px;padding:16px;font-size:' + s.fontSize + 'px;font-family:monospace;overflow-x:auto;white-space:pre-wrap;">' + self.esc(c.code) + '</pre></div>';
          break;
        case 'accordion':
          var accItems = (c.items || '').split('|');
          html += '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';display:flex;flex-direction:column;gap:' + s.gap + 'px;">';
          accItems.forEach(function (item) {
            var parts = item.split('=');
            var q = parts[0] || '';
            var a = parts.slice(1).join('=') || '';
            html += '<div style="border-radius:' + s.borderRadius + 'px;overflow:hidden;">';
            html += '<div style="background:' + s.headerBg + ';padding:12px 16px;font-weight:700;font-size:' + s.fontSize + 'px;color:' + s.accentColor + ';">' + self.esc(q.trim()) + '</div>';
            html += '<div style="padding:12px 16px;font-size:' + (parseInt(s.fontSize) - 1) + 'px;color:' + s.color + ';background:#f8fafc;">' + self.esc(a.trim()) + '</div></div>';
          });
          html += '</div>';
          break;
        case 'ribbon':
          html += '<div style="background:linear-gradient(135deg,' + s.gradFrom + ',' + s.gradTo + ');padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">';
          html += '<div style="font-size:' + s.fontSize + 'px;font-weight:800;color:' + s.color + ';">' + self.esc(c.text) + '</div>';
          if (c.subtitle) html += '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';margin-top:4px;">' + self.esc(c.subtitle) + '</div>';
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
            html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';text-align:center;">' + icon + ' ' + self.esc(text) + '</div></div>';
          });
          html += '</div>';
          break;
        case 'qrcode':
          html += '<div style="text-align:' + (s.align || 'center') + ';padding:' + s.padding + 'px;">';
          html += '<div style="display:inline-block;padding:16px;background:' + (s.bg || '#ffffff') + ';border-radius:8px;">';
          html += '<div style="width:' + (s.size || 150) + 'px;height:' + (s.size || 150) + 'px;background:#e2e8f0;display:flex;align-items:center;justify-content:center;font-size:11px;color:#64748b;">QR</div>';
          if (c.label) html += '<div style="margin-top:8px;font-size:' + (s.labelSize || 12) + 'px;color:' + (s.labelColor || '#334155') + ';text-align:center;">' + self.esc(c.label) + '</div>';
          html += '</div></div>';
          break;
        case 'pricing':
          var isFeatured = s.featured === 'true';
          var feats = (c.features || '').split('|');
          html += '<div style="padding:' + s.padding + 'px;display:flex;justify-content:center;">';
          html += '<div style="background:' + s.bg + ';border:2px solid ' + (isFeatured ? s.accentColor : s.borderColor) + ';border-radius:' + s.borderRadius + 'px;padding:32px 28px;text-align:center;max-width:320px;width:100%;' + (isFeatured ? 'box-shadow:0 8px 30px rgba(99,102,241,0.2);' : '') + '">';
          html += '<div style="font-size:18px;font-weight:800;color:' + s.color + ';margin-bottom:8px;">' + self.esc(c.plan) + '</div>';
          html += '<div style="font-size:36px;font-weight:900;color:' + s.accentColor + ';margin-bottom:4px;">' + self.esc(c.price) + '<span style="font-size:14px;font-weight:400;color:' + s.color + ';opacity:0.6;">' + self.esc(c.period) + '</span></div>';
          html += '<div style="border-top:1px solid ' + s.borderColor + ';margin:16px 0;padding-top:16px;">';
          feats.forEach(function (f) { html += '<div style="padding:6px 0;font-size:14px;color:' + s.color + ';">✓ ' + self.esc(f.trim()) + '</div>'; });
          html += '</div>';
          html += '<a style="display:inline-block;padding:10px 28px;background:' + s.accentColor + ';color:white;border-radius:8px;font-weight:700;text-decoration:none;">' + self.esc(c.cta) + '</a>';
          html += '</div></div>';
          break;
        case 'videoEmbed':
          html += '<div style="padding:' + s.padding + 'px;background:' + s.bg + ';display:flex;justify-content:center;">';
          html += '<div style="max-width:' + (s.maxWidth || 720) + 'px;width:100%;position:relative;padding-bottom:' + (s.aspectRatio || 56.25) + '%;border-radius:' + s.borderRadius + 'px;overflow:hidden;">';
          html += '<iframe src="' + self.esc(c.url) + '" style="position:absolute;top:0;left:0;width:100%;height:100%;border:none;" allowfullscreen></iframe>';
          html += '</div></div>';
          break;
        case 'tableblock':
          var headers = (c.headers || '').split('|');
          var rows = (c.rows || '').split('\n');
          html += '<div style="padding:' + s.padding + 'px;overflow-x:auto;">';
          html += '<table style="width:100%;border-collapse:collapse;background:' + s.bg + ';border-radius:' + s.borderRadius + 'px;overflow:hidden;font-size:' + s.fontSize + 'px;">';
          html += '<thead><tr>';
          headers.forEach(function (h) { html += '<th style="background:' + s.headerBg + ';color:' + s.headerColor + ';padding:12px 16px;text-align:right;font-weight:700;">' + self.esc(h.trim()) + '</th>'; });
          html += '</tr></thead><tbody>';
          rows.forEach(function (row) {
            var cols = row.split('|');
            html += '<tr>';
            cols.forEach(function (cell) { html += '<td style="padding:10px 16px;border-bottom:1px solid ' + s.borderColor + ';color:' + s.color + ';">' + self.esc(cell.trim()) + '</td>'; });
            html += '</tr>';
          });
          html += '</tbody></table></div>';
          break;
        case 'marquee':
          html += '<div style="background:' + s.bg + ';color:' + s.color + ';padding:' + s.padding + 'px;overflow:hidden;white-space:nowrap;font-size:' + s.fontSize + 'px;font-weight:600;">';
          html += '<div style="display:inline-block;animation:marqueeScroll ' + (s.speed || 30) + 's linear infinite;">' + self.esc(c.text) + ' &nbsp;&nbsp;&nbsp; ' + self.esc(c.text) + '</div>';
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
            html += '<div style="font-weight:700;font-size:14px;color:' + s.color + ';">' + self.esc(name.trim()) + '</div>';
            html += '<div style="font-size:12px;color:' + s.subtitleColor + ';margin-top:2px;">' + self.esc(role.trim()) + '</div></div>';
          });
          html += '</div>';
          break;

        case 'toc':
          html += '<div style="background:' + s.bg + ';padding:' + s.padding + 'px;text-align:center;">';
          html += '<div style="font-size:' + s.titleSize + 'px;font-weight:800;color:' + s.color + ';margin-bottom:8px;">' + self.esc(c.title) + '</div>';
          if (c.subtitle) html += '<div style="font-size:' + (parseInt(s.fontSize) + 1) + 'px;color:' + s.accentColor + ';margin-bottom:20px;">' + self.esc(c.subtitle) + '</div>';
          html += '<div style="text-align:right;max-width:400px;margin:0 auto;">';
          var steps = self.guide.steps || [];
          steps.forEach(function (step, idx) {
            html += '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;' + (idx < steps.length - 1 ? 'border-bottom:1px dashed ' + s.accentColor + '40;' : '') + '">';
            html += '<span style="color:' + s.accentColor + ';font-weight:700;font-size:' + s.fontSize + 'px;min-width:24px;">' + (idx + 1) + '</span>';
            html += '<span style="color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + self.esc(step.title || editorI18n('default_step_title', { n: idx + 1 })) + '</span>';
            html += '</div>';
          });
          html += '</div></div>';
          break;

        case 'linkbutton':
          var lbAlign = s.align || 'center';
          var lbHref = (c.url || '').trim();
          if (lbHref && !lbHref.startsWith('http') && lbHref !== '#') lbHref = 'https://' + lbHref;
          else if (!lbHref) lbHref = '#';
          html += '<div style="padding:' + s.padding + 'px;text-align:' + lbAlign + ';">';
          html += '<a href="' + self.esc(lbHref) + '" target="_blank" rel="noopener" style="display:inline-block;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;padding:14px 28px;border-radius:' + s.borderRadius + 'px;text-decoration:none;font-weight:700;min-width:' + s.width + 'px;text-align:center;box-shadow:0 4px 14px ' + s.bg + '40;">';
          if (c.icon) html += '<span style="margin-left:8px;">' + self.esc(c.icon) + '</span>';
          html += self.esc(c.text);
          html += '</a></div>';
          break;

        case 'callout':
          html += '<div style="background:' + s.bg + ';border-radius:' + s.borderRadius + 'px;padding:' + s.padding + 'px;border-right:4px solid ' + s.accentColor + ';display:flex;gap:16px;align-items:flex-start;">';
          if (c.icon) html += '<div style="font-size:28px;flex-shrink:0;margin-top:2px;">' + self.esc(c.icon) + '</div>';
          html += '<div>';
          html += '<div style="font-weight:700;font-size:' + (parseInt(s.fontSize) + 2) + 'px;color:' + (s.titleColor || s.accentColor) + ';margin-bottom:6px;">' + self.esc(c.title) + '</div>';
          html += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';line-height:1.7;">' + self.esc(c.text) + '</div>';
          html += '</div></div>';
          break;
        case 'pattern':
          var patSvg = self._generatePatternSvg(c.patternType, s.color1, parseFloat(s.opacity) * 100, parseInt(s.scale));
          var patBg = s.bgColor && s.bgColor !== 'transparent' ? 'background-color:' + s.bgColor + ';' : '';
          html += '<div style="height:' + s.height + 'px;' + patBg + 'background-image:url(\'data:image/svg+xml,' + encodeURIComponent(patSvg) + '\');background-repeat:repeat;background-size:' + s.scale + 'px ' + s.scale + 'px;"></div>';
          break;
      }
    });
    return html;
  }

  buildPremiumHtmlContent(theme, imgMap) {
    imgMap = imgMap || {};
    var guide = this.guide;
    var isEn = this._exportLangIsEn();
    var dateStr = '';
    try {
      var locale = isEn ? 'en-US' : 'ar-EG';
      dateStr = new Date(guide.createdAt || Date.now()).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
    } catch (e) { }

    var html = '';

    // ── Cover Section ──
    if (theme.includeCover !== false) {
      if (this._designerCoverBlocks && this._designerCoverBlocks.length > 0) {
        html += '<header>' + this.renderDesignerBlocks(this._designerCoverBlocks) + '</header>';
      } else {
        html += '<header class="gf-cover">';
        html += '  <div class="gf-cover-bg"></div>';
        if (theme.coverPatternEnabled) {
          html += '  <div style="position:absolute;top:0;left:0;right:0;bottom:0;' + this._patternOverlayCss(theme.coverPatternType, theme.coverPatternColor, theme.coverPatternOpacity, theme.coverPatternScale) + 'pointer-events:none;z-index:0;"></div>';
        }
        html += '  <div class="gf-cover-content">';
        if (theme.coverShowBadge !== false) {
          var defBadge = editorI18n('export_badge_fallback');
          html += '    <div class="gf-badge"><span class="gf-badge-dot"></span> ' + this.esc(theme.coverBadge || defBadge) + '</div>';
        }
        html += '    <h1 class="gf-cover-title">' + this.esc(theme.coverTitle || guide.name) + '</h1>';
        if (theme.coverSubtitle) {
          html += '    <p class="gf-cover-subtitle">' + this.esc(theme.coverSubtitle) + '</p>';
        }
        if (theme.coverShowDivider !== false) {
          html += '    <div class="gf-cover-divider"></div>';
        }
        if (theme.coverShowStats !== false) {
          html += '    <div class="gf-cover-stats">';
          html += '      <div class="gf-stat"><span class="gf-stat-val">' + guide.steps.length + '</span><span class="gf-stat-label">' + editorI18n('export_steps_uc') + '</span></div>';
          if (dateStr) {
            html += '      <div class="gf-stat"><span class="gf-stat-val gf-stat-date">' + dateStr + '</span><span class="gf-stat-label">' + editorI18n('export_created_at') + '</span></div>';
          }
          html += '    </div>';
        }
        if (theme.coverShowBrand !== false) {
          
        }
        html += '  </div>';
        html += '</header>';
      }
    }

    // ── Logo HTML (built once, inserted per step) ──
    var logoHtml = '';
    if (theme.logoDataUrl) {
      var posClass = 'pos-' + (theme.logoPosition || 'top-right');
      var styleClass = 'style-' + (theme.logoStyle || 'glass');
      var logoSz = theme.logoSize || 60;
      logoHtml = '<div class="gf-logo-wrap ' + posClass + ' ' + styleClass + '">' +
        '<img src="' + theme.logoDataUrl + '" style="width:' + logoSz + 'px;height:' + logoSz + 'px;" alt="Logo">' +
        '</div>';
    }

    // ── Custom Pages (before steps) ──
    if (this._designerCustomPages && this._designerCustomPages.length > 0) {
      var self = this;
      this._designerCustomPages.forEach(function (page) {
        html += '<section class="gf-custom-page">' + self.renderDesignerBlocks(page.blocks) + '</section>';
      });
    }

    // ── Steps ──
    html += '<main class="gf-steps">';
    for (var i = 0; i < guide.steps.length; i++) {
      var s = guide.steps[i];
      var imgSrc = imgMap[s.id] || s.annotatedScreenshot || s.screenshot;

      html += '<article class="gf-step" id="step-' + s.number + '">';
      html += '  <div class="gf-step-header">';
      if (theme.includeStepNumbers !== false) {
        html += '    <div class="gf-step-num">' + s.number + '</div>';
      }
      html += '    <div class="gf-step-info">';
      var defStepTitle = editorI18n('export_step_fallback', { n: s.number });
      html += '      <h2 class="gf-step-title">' + this.esc(s.title || defStepTitle) + '</h2>';
      if (theme.includeStepUrl !== false && s.pageUrl) {
        var urlSlice = s.pageUrl.substring(0, 70);
        if (this._isExportWebUrl(s.pageUrl)) {
          html += '      <a class="gf-step-url" href="' + this.escAttr(s.pageUrl) + '" target="_blank" rel="noopener">' + this.esc(urlSlice) + '</a>';
        } else {
          html += '      <span class="gf-step-url">' + this.esc(urlSlice) + '</span>';
        }
      }
      html += '    </div>';
      html += '  </div>';

      if (imgSrc) {
        html += '  <div class="gf-step-img-wrap">';
        html += logoHtml;
        html += '    <img src="' + imgSrc + '" class="gf-step-img" loading="lazy">';
        html += '  </div>';
      }

      if (theme.includeFooter !== false) {
        html += '  <div class="gf-step-footer">';
        if (theme.includeStepUrl !== false && s.pageUrl) {
          html += '    <span class="gf-footer-url">' + this.esc(s.pageUrl.substring(0, 50)) + '</span>';
        } else {
          html += '    <span></span>';
        }
        html += '    <span class="gf-footer-page"><span class="gf-page-dot"></span> ' + (i + 1) + ' / ' + guide.steps.length + '</span>';
        html += '  </div>';
      }

      html += '</article>';
    }
    html += '</main>';

    // ── Conclusion ──
    if (theme.includeConclusion !== false) {
      if (this._designerConclusionBlocks && this._designerConclusionBlocks.length > 0) {
        html += '<footer>' + this.renderDesignerBlocks(this._designerConclusionBlocks) + '</footer>';
      } else {
        html += '<footer class="gf-conclusion" style="position:relative;overflow:hidden;">';
        if (theme.conclPatternEnabled) {
          html += '<div style="position:absolute;top:0;left:0;right:0;bottom:0;' + this._patternOverlayCss(theme.conclPatternType, theme.conclPatternColor, theme.conclPatternOpacity, theme.conclPatternScale) + 'pointer-events:none;z-index:0;"></div>';
        }
        html += '  <div class="gf-conclusion-icon" style="position:relative;z-index:1;">' + this.esc(theme.conclusionIcon || '✅') + '</div>';
        html += '  <h2>' + this.esc(theme.conclusionTitle || editorI18n('export_concl_default')) + '</h2>';

        if (theme.conclusionShowSummary !== false && theme.includeSummary !== false) {
          var summaryText = theme.summaryText || '';
          if (!summaryText) {
            summaryText = this._stripHtml(editorI18n('export_concl_summary', { n: guide.steps.length }));
          } else {
            summaryText = summaryText.replace(/\{count\}/g, String(guide.steps.length));
          }
          html += '  <p class="gf-conclusion-summary">' + this.esc(summaryText) + '</p>';
        }

        if (theme.conclusionMessage) {
          html += '  <p class="gf-conclusion-msg">' + this.esc(theme.conclusionMessage) + '</p>';
        }
        html += '</footer>';
      }
    }

    return html;
  }

  adjustColor(hex, amount) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    r = Math.max(0, Math.min(255, r + amount));
    g = Math.max(0, Math.min(255, g + amount));
    b = Math.max(0, Math.min(255, b + amount));
    return '#' + r.toString(16).padStart(2, '0') + g.toString(16).padStart(2, '0') + b.toString(16).padStart(2, '0');
  }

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
  }

  _pptxStr(val) {
    if (val === null || val === undefined) return '';
    return String(val);
  }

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
  }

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
  }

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

  async exportHTML() {
    if (!this.guide || !this.guide.steps.length) {
      await appAlert(editorI18n('alert_no_steps'), editorI18n('dialog_notice'));
      return;
    }

    await this.loadDesignerBlocks();
    var imgMap = await this.bakeAllClickDots();
    var theme = this.gatherThemeConfig();
    var html = this.buildFullHtml(theme, imgMap);
    var fileName = (this.guide.name || 'guide') + '.html';

    if (window.electronAPI && window.electronAPI.saveTextFile) {
      var saved = await window.electronAPI.saveTextFile({
        content: html,
        defaultName: fileName,
        filters: [{ name: 'HTML', extensions: ['html'] }]
      });
      if (saved) {
        this.hideModal('pdfModalOverlay');
        this.showToast(editorI18n('toast_html_ok'), 'success');
      }
    } else {
      this.dl(new Blob([html], { type: 'text/html;charset=utf-8' }), fileName);
      this.hideModal('pdfModalOverlay');
      this.showToast(editorI18n('toast_html_ok'), 'success');
    }
  }

  async loadDesignerBlocks() {
    var self = this;
    var doc = { pages: [], blocks: {} };
    try { doc = await window.electronAPI.getDesigner(this.guide.id); } catch (e) { console.warn('[Designer] load failed', e); }
    var all = doc.blocks || {};
    self._designerCoverBlocks = all.cover || [];
    self._designerConclusionBlocks = all.conclusion || [];
    self._designerCustomPages = [];
    (doc.pages || []).forEach(function (p) {
      var pageBlocks = all[p.id] || [];
      if (pageBlocks.length > 0) self._designerCustomPages.push({ id: p.id, name: p.name, blocks: pageBlocks });
    });
  }

  buildFullHtml(theme, imgMap) {
    imgMap = imgMap || {};
    var guide = this.guide;
    var isEn = this._exportLangIsEn();
    var langAttr = isEn ? 'en' : 'ar';
    var dirAttr = isEn ? 'dir="ltr"' : 'dir="rtl"';
    var brandColor = theme.brandColor || '#6366f1';
    var darkBrand = this.adjustColor(brandColor, -25);
    var lightBrand = brandColor + '14';
    var glowBrand = brandColor + '40';
    var fontFamily = theme.fontFamily || 'Cairo';

    var fontLink = '';
    var googleFonts = ['Cairo', 'Tajawal', 'Noto Sans Arabic', 'Almarai', 'IBM Plex Sans Arabic',
      'Noto Kufi Arabic', 'El Messiri', 'Amiri', 'Reem Kufi', 'Changa', 'Mada', 'Readex Pro',
      'Rubik', 'Scheherazade New', 'Aref Ruqaa', 'Lateef', 'Markazi Text', 'Harmattan'];
    if (googleFonts.indexOf(fontFamily) !== -1) {
      fontLink = '<link href="https://fonts.googleapis.com/css2?family=' + fontFamily.replace(/ /g, '+') + ':wght@300;400;600;700;800;900&display=swap" rel="stylesheet">';
    }

    var coverBg = theme.coverBg || '#0f172a';
    var coverBg2 = theme.coverBg2 || '#334155';
    var coverTitleColor = theme.coverTitleColor || '#ffffff';
    var coverSubColor = theme.coverSubColor || '#94a3b8';
    var stepCardBg = theme.stepCardBg || '#ffffff';
    var stepBorderColor = theme.stepBorderColor || '#e2e8f0';
    var stepTitleColor = theme.stepTitleColor || '#1e293b';
    var stepDescColor = theme.stepDescColor || '#475569';
    var stepImgBg = theme.stepImgBg || '#f8fafc';
    var stepNumBg = theme.stepNumBg || brandColor;
    var stepRadius = theme.stepRadius || '16px';
    var bgColor = theme.bgColor || '#f0f2f5';
    var textColor = theme.textColor || '#1e293b';
    var conclusionBg = theme.conclusionBg || '#ffffff';
    var conclusionTextColor = theme.conclusionTextColor || '#1e293b';

    var numBorderRadius = '12px';
    var numExtra = '';
    var numShape = theme.stepNumShape || 'rounded';
    if (numShape === 'circle') numBorderRadius = '50%';
    else if (numShape === 'pill') { numBorderRadius = '100px'; numExtra = 'padding:0 10px;width:auto;min-width:44px;'; }
    else if (numShape === 'none') { numExtra = 'background:transparent !important;color:' + stepNumBg + ' !important;box-shadow:none !important;font-size:1.6rem;'; }

    var bodyContent = this.buildPremiumHtmlContent(theme, imgMap);

    return '<!DOCTYPE html><html lang="' + langAttr + '" ' + dirAttr + '>' +
      '<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + this.esc(guide.name) + '</title>' +
      fontLink +
      '<style>' +
      ':root{' +
      '--brand:' + brandColor + ';' +
      '--brand-dark:' + darkBrand + ';' +
      '--brand-light:' + lightBrand + ';' +
      '--brand-glow:' + glowBrand + ';' +
      '--font:\'' + fontFamily + '\',system-ui,sans-serif;' +
      '--cover-bg:' + coverBg + ';' +
      '--cover-bg2:' + coverBg2 + ';' +
      '--cover-title-color:' + coverTitleColor + ';' +
      '--cover-sub-color:' + coverSubColor + ';' +
      '--step-card-bg:' + stepCardBg + ';' +
      '--step-border:' + stepBorderColor + ';' +
      '--step-title-color:' + stepTitleColor + ';' +
      '--step-desc-color:' + stepDescColor + ';' +
      '--step-img-bg:' + stepImgBg + ';' +
      '--step-num-bg:' + stepNumBg + ';' +
      '--step-num-text:' + this._bestTextOn(stepNumBg) + ';' +
      '--step-radius:' + stepRadius + ';' +
      '--bg-color:' + bgColor + ';' +
      '--text-color:' + textColor + ';' +
      '--concl-bg:' + conclusionBg + ';' +
      '--concl-text:' + conclusionTextColor + ';' +
      '}' +
      '*{margin:0;padding:0;box-sizing:border-box}' +
      'html{scroll-behavior:smooth}' +
      'body{background:var(--bg-color);font-family:var(--font);color:var(--text-color);line-height:1.8;direction:' + (isEn ? 'ltr' : 'rtl') + ';}' +

      '.gf-cover{position:relative;overflow:hidden;padding:6rem 2rem;text-align:center;background:linear-gradient(135deg,var(--cover-bg) 0%,var(--cover-bg2) 100%);color:white;min-height:60vh;display:flex;align-items:center;justify-content:center;}' +
      '.gf-cover-bg{position:absolute;inset:0;background:radial-gradient(circle at 30% 20%,var(--brand-glow) 0%,transparent 50%),radial-gradient(circle at 70% 80%,var(--brand-light) 0%,transparent 40%);pointer-events:none;}' +
      '.gf-cover-content{position:relative;z-index:1;max-width:700px;}' +
      '.gf-badge{display:inline-flex;align-items:center;gap:8px;background:rgba(255,255,255,0.1);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.15);color:rgba(255,255,255,0.9);padding:8px 20px;border-radius:100px;font-size:0.85rem;font-weight:600;margin-bottom:2rem;}' +
      '.gf-badge-dot{width:8px;height:8px;background:var(--brand);border-radius:50%;box-shadow:0 0 10px var(--brand);}' +
      '.gf-cover-title{font-size:clamp(2rem,5vw,3.5rem);font-weight:900;line-height:1.2;margin-bottom:1rem;color:var(--cover-title-color);}' +
      '.gf-cover-subtitle{font-size:1.2rem;color:var(--cover-sub-color);margin-bottom:2rem;font-weight:400;}' +
      '.gf-cover-divider{width:60px;height:4px;background:linear-gradient(90deg,var(--brand),var(--brand-dark));border-radius:4px;margin:1.5rem auto;}' +
      '.gf-cover-stats{display:flex;justify-content:center;gap:3rem;margin-top:2rem;}' +
      '.gf-stat{display:flex;flex-direction:column;align-items:center;}' +
      '.gf-stat-val{font-size:2.5rem;font-weight:800;color:white;line-height:1;}' +
      '.gf-stat-date{font-size:1rem;}' +
      '.gf-stat-label{font-size:0.8rem;color:rgba(255,255,255,0.5);margin-top:6px;}' +
      '.gf-cover-brand{display:flex;align-items:center;gap:10px;margin-top:3rem;color:var(--cover-sub-color);font-size:0.85rem;opacity:0.7;}' +

      '.gf-steps{max-width:100%;margin:0 auto;padding:2rem 1rem;}' +
      '.gf-step{background:var(--step-card-bg);border-radius:var(--step-radius);margin:0 auto 2rem;max-width:960px;overflow:hidden;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05),0 10px 15px -3px rgba(0,0,0,0.05);border:1px solid var(--step-border);transition:transform 0.2s,box-shadow 0.2s;}' +
      '.gf-step:hover{transform:translateY(-2px);box-shadow:0 20px 25px -5px rgba(0,0,0,0.08);}' +
      '.gf-step-header{display:flex;align-items:center;gap:1rem;padding:1.25rem 1.5rem;border-bottom:1px solid var(--step-border);}' +
      '.gf-step-num{width:44px;height:44px;background:linear-gradient(135deg,var(--step-num-bg),var(--brand-dark));color:var(--step-num-text);display:flex;align-items:center;justify-content:center;font-size:1.1rem;font-weight:800;flex-shrink:0;box-shadow:0 4px 12px var(--brand-glow);border-radius:' + numBorderRadius + ';' + numExtra + '}' +
      '.gf-step-info{flex:1;min-width:0;}' +
      '.gf-step-title{font-size:1.15rem;font-weight:700;color:var(--step-title-color);margin:0;}' +
      '.gf-step-url{font-size:0.75rem;color:#94a3b8;text-decoration:none;display:block;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
      '.gf-step-url:hover{color:var(--brand);}' +
      '.gf-step-img-wrap{padding:0.75rem;text-align:center;background:var(--step-img-bg);position:relative;}' +
      '.gf-step-img{max-width:100%;border-radius:8px;border:1px solid var(--step-border);box-shadow:0 8px 25px rgba(0,0,0,0.06);}' +

      // Logo / Watermark styles
      '.gf-logo-wrap{position:absolute;z-index:10;pointer-events:none;}' +
      '.gf-logo-wrap.pos-top-right{top:1.2rem;right:1.2rem;}' +
      '.gf-logo-wrap.pos-top-left{top:1.2rem;left:1.2rem;}' +
      '.gf-logo-wrap.pos-bottom-right{bottom:1.2rem;right:1.2rem;}' +
      '.gf-logo-wrap.pos-bottom-left{bottom:1.2rem;left:1.2rem;}' +
      '.gf-logo-wrap.pos-center{top:50%;left:50%;transform:translate(-50%,-50%);}' +
      '.gf-logo-wrap img{display:block;object-fit:contain;}' +
      '.gf-logo-wrap.style-glass img{background:rgba(255,255,255,0.25);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,0.3);border-radius:12px;padding:8px;box-shadow:0 8px 32px rgba(0,0,0,0.08);}' +
      '.gf-logo-wrap.style-floating img{background:white;border-radius:12px;padding:6px;box-shadow:0 10px 40px rgba(0,0,0,0.12),0 2px 6px rgba(0,0,0,0.06);}' +
      '.gf-logo-wrap.style-subtle img{opacity:0.35;}' +
      '.gf-logo-wrap.style-solid img{background:white;border-radius:8px;padding:6px;border:1px solid rgba(0,0,0,0.08);}' +
      '.gf-step-footer{display:flex;justify-content:space-between;align-items:center;padding:0.75rem 1.5rem;border-top:1px solid var(--step-border);font-size:0.75rem;color:var(--step-desc-color);opacity:0.7;}' +
      '.gf-footer-url{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:60%;}' +
      '.gf-footer-page{display:flex;align-items:center;gap:6px;font-weight:600;}' +
      '.gf-page-dot{width:6px;height:6px;background:var(--brand);border-radius:50%;}' +

      '.gf-conclusion{max-width:960px;margin:0 auto 3rem;padding:3rem 2rem;text-align:center;background:var(--concl-bg);border-radius:var(--step-radius);box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);border:1px solid var(--step-border);}' +
      '.gf-conclusion-icon{font-size:3rem;margin-bottom:1rem;}' +
      '.gf-conclusion h2{font-size:1.5rem;font-weight:800;color:var(--concl-text);margin-bottom:0.5rem;}' +
      '.gf-conclusion p,.gf-conclusion-summary{color:var(--step-desc-color);font-size:1rem;}' +
      '.gf-conclusion-msg{margin-top:0.5rem;color:var(--step-desc-color);}' +
      '.gf-conclusion-brand{margin-top:2rem;display:flex;align-items:center;justify-content:center;gap:10px;color:#94a3b8;font-size:0.85rem;}' +
      '.gf-brand-mark{width:28px;height:28px;background:linear-gradient(135deg,var(--brand),var(--brand-dark));border-radius:8px;display:flex;align-items:center;justify-content:center;color:white;font-weight:800;font-size:0.65rem;}' +

      '@media(max-width:640px){.gf-cover{padding:3rem 1.5rem;min-height:50vh;}.gf-steps{padding:1rem 0.5rem;}.gf-step-header{padding:1rem;}.gf-cover-stats{gap:1.5rem;}}' +
      '@keyframes marqueeScroll{0%{transform:translateX(100%)}100%{transform:translateX(-100%)}}' +
      '</style></head><body>' + bodyContent + '</body></html>';
  }

  async exportJSON() {
    if (!this.guide) return;
    var json = JSON.stringify(this.guide, null, 2);
    if (window.electronAPI && window.electronAPI.saveTextFile) {
      // Screenshots are inlined by the main process so the file is portable.
      var saved = await window.electronAPI.saveTextFile({
        content: json,
        defaultName: (this.guide.name || 'guide') + '.json',
        filters: [{ name: 'JSON', extensions: ['json'] }]
      });
      if (saved) this.showToast(editorI18n('toast_ok_short'), 'success');
      return;
    }
    this.dl(new Blob([json], { type: 'application/json' }), this.guide.name + '.json');
    this.showToast(editorI18n('toast_ok_short'), 'success');
  }

  importJSON() {
    var self = this;
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = async function (ev) {
        try {
          var data = JSON.parse(ev.target.result);
          if (!data.steps || !Array.isArray(data.steps)) {
            self.showToast(editorI18n('toast_json_invalid'), 'error');
            return;
          }
          if (!data.id) data.id = Date.now().toString();
          if (!data.createdAt) data.createdAt = new Date().toISOString();
          if (data.video && (data.video.filePath || data.video.dataUrl)) {
            data.video.hasVideo = true;
          }
          var savedDoc = await window.electronAPI.saveGuide(data);
          self._dirty = false;
          self.showToast(editorI18n('toast_json_imported', { n: data.steps.length }), 'success');
          // Reload the editor on the imported guide (fresh state, no duplicated listeners).
          setTimeout(function () { window.location.href = 'editor.html?id=' + encodeURIComponent(savedDoc.id); }, 600);
        } catch (err) {
          self.showToast(editorI18n('toast_json_read_err'), 'error');
        }
      };
      reader.readAsText(file);
    });
    input.click();
  }

  dl(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
  }

  esc(s) {
    if (!s) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Escape for HTML attribute values (also escapes double quotes)
  escAttr(s) {
    return this.esc(s).replace(/"/g, '&quot;');
  }

  /** Use real links in exports only for http(s); paths/titles stay plain text. */
  _isExportWebUrl(u) {
    return /^https?:\/\//i.test(String(u || '').trim());
  }

  // Safe opacity setter - handles jsPDF versions without GState
  _safeSetOpacity(pdf, jsPDF, opacity) {
    try {
      if (jsPDF.API && jsPDF.API.GState) {
        pdf.setGState(new jsPDF.API.GState({ opacity: opacity }));
      } else if (pdf.GState) {
        pdf.setGState(new pdf.GState({ opacity: opacity }));
      }
    } catch (e) { }
  }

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
  }

  _hexToRgb(hex) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return { r: r, g: g, b: b };
  }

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
  }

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
  }

  // Extract frames from a video element between startTime and endTime (seconds)
  async _extractVideoFrames(videoEl, startTime, endTime, targetWidth, fps) {
    fps = fps || 10;
    var frames = [];
    var duration = endTime - startTime;
    if (duration <= 0) return { frames: [], width: 0, height: 0 };
    var totalFrames = Math.max(4, Math.min(30, Math.round(duration * fps)));
    var interval = duration / totalFrames;

    var scale = Math.min(targetWidth / videoEl.videoWidth, 1);
    var w = Math.round(videoEl.videoWidth * scale);
    var h = Math.round(videoEl.videoHeight * scale);
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });

    console.log('[GIF] Extracting', totalFrames, 'frames from', startTime.toFixed(2), 's to', endTime.toFixed(2), 's, size:', w, 'x', h);

    for (var i = 0; i < totalFrames; i++) {
      var seekTime = startTime + i * interval;
      await (function (st) {
        return new Promise(function (resolve) {
          var done = false;
          var finish = function () {
            if (done) return;
            done = true;
            try {
              ctx.drawImage(videoEl, 0, 0, w, h);
              frames.push(ctx.getImageData(0, 0, w, h));
            } catch (e) {
              console.warn('[GIF] Frame draw error at', st, 's:', e.message);
            }
            resolve();
          };

          var seekTimeout = setTimeout(function () {
            console.warn('[GIF] Seek timeout at', st.toFixed(2), 's, using current frame');
            finish();
          }, 3000);

          var onSeeked = function () {
            clearTimeout(seekTimeout);
            videoEl.removeEventListener('seeked', onSeeked);
            finish();
          };
          videoEl.addEventListener('seeked', onSeeked);
          videoEl.currentTime = st;
        });
      })(seekTime);
    }

    console.log('[GIF] Extracted', frames.length, 'frames');
    return { frames: frames, width: w, height: h };
  }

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
  }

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
  }

  _updateGifStepLabel() {
    document.getElementById('gifPreviewStepNum').textContent = editorI18n('gif_preview_step', { cur: this._gifPreviewStep + 1, total: this.guide.steps.length });
  }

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
  }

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
  }

  _gifYield() {
    // Yield to main thread so UI stays responsive and fans don't spin up
    return new Promise(function (resolve) { setTimeout(resolve, 4); });
  }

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
  }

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
  }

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

  // =====================
  // MARKDOWN EXPORT (صور مضمنة base64 — الطريقة الرسمية)
  // =====================
  async exportMarkdown() {
    if (!this.guide) return;
    var g = this.guide;
    var isEn = this._exportLangIsEn();
    var self = this;
    var showStepUrl = this.gatherThemeConfig().includeStepUrl !== false;
    var imgMap = await this.bakeAllClickDots(true);
    var md = '# ' + (g.name || 'Guide') + '\n\n';

    var dateStr = '';
    try {
      var locale = isEn ? 'en-US' : 'ar-EG';
      dateStr = new Date(g.createdAt || Date.now()).toLocaleDateString(locale);
    } catch (e) { }

    md += '> ' + editorI18n('md_header_meta', { n: g.steps.length, date: dateStr }) + '\n\n';
    md += '---\n\n';

    g.steps.forEach(function (step, i) {
      var defStepTitle = editorI18n('export_step_fallback', { n: i + 1 });
      md += '## ' + (i + 1) + '. ' + self.esc(step.title || defStepTitle) + '\n\n';
      var imgSrc = imgMap[step.id] || step.annotatedScreenshot || step.screenshot;
      if (imgSrc) {
        md += '![' + self.esc(step.title || editorI18n('default_step_title', { n: i + 1 })) + '](' + imgSrc + ')\n\n';
      }
      if (showStepUrl && step.pageUrl) {
        md += '🔗 ' + step.pageUrl + '\n\n';
      }
      md += '---\n\n';
    });

    
    this.dl(new Blob([md], { type: 'text/markdown;charset=utf-8' }), (g.name || 'guide') + '.md');
    this.showToast(editorI18n('toast_md_ok'), 'success');
  }

  // =====================
  // NOTION EXPORT — Auto-open Notion + inject composer
  // =====================
  async exportNotion() {
    if (!this.guide || !this.guide.steps.length) { this.showToast(editorI18n('err_no_steps'), 'error'); return; }

    var imgMap = await this.bakeAllClickDots(true);
    var g = JSON.parse(JSON.stringify(this.guide));
    g.steps.forEach(function (step) {
      step.screenshot = imgMap[step.id] || step.screenshot;
    });

    if (window.electronAPI && window.electronAPI.openNotionComposer) {
      this.showToast(editorI18n('toast_notion_prep'), 'success');
      await this._attachComposerUi(g);
      window.electronAPI.openNotionComposer(g);
    } else {
      this.showToast(editorI18n('toast_notion_unavailable'), 'error');
    }
  }

  // =====================
  // MEDIUM EXPORT — Auto-open Medium + inject composer
  // =====================
  async exportMedium() {
    if (!this.guide || !this.guide.steps.length) { this.showToast(editorI18n('err_no_steps'), 'error'); return; }

    var imgMap = await this.bakeAllClickDots(true);
    var g = JSON.parse(JSON.stringify(this.guide));
    g.steps.forEach(function (step) {
      step.screenshot = imgMap[step.id] || step.screenshot;
    });

    if (window.electronAPI && window.electronAPI.openMediumComposer) {
      await this._attachComposerUi(g);
      this.showToast(editorI18n('toast_medium_prep'), 'success');
      window.electronAPI.openMediumComposer(g);
    } else {
      this.showToast(editorI18n('toast_medium_unavailable'), 'error');
    }
  }


  // =====================
  // OPEN DESIGNER
  // =====================
  downloadAllImages() {
    if (!this.guide || !this.guide.steps.length) { this.showToast(editorI18n('err_no_steps'), 'error'); return; }
    var self = this;
    this.guide.steps.forEach(function (step, i) {
      if (!step.screenshot) return;
      var a = document.createElement('a');
      a.href = step.annotatedScreenshot || step.screenshot;
      a.download = self.guide.name + '-step-' + (i + 1) + '.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    });
    this.showToast(editorI18n('toast_images_downloaded', { n: this.guide.steps.length }), 'success');
  }

  openDesigner() {
    if (!this.guide) { this.showToast(editorI18n('toast_save_guide_first'), 'error'); return; }
    this.saveGuide(true).then(() => {
      window.location.href = 'designer.html?id=' + encodeURIComponent(this.guide.id);
    });
  }

  zoomScreenshot(src) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:9999;background:rgba(0,0,0,0.85);display:flex;align-items:center;justify-content:center;cursor:zoom-out;';
    var img = document.createElement('img');
    img.src = src;
    img.style.cssText = 'max-width:95vw;max-height:95vh;border-radius:8px;box-shadow:0 0 40px rgba(0,0,0,.5);';
    overlay.appendChild(img);
    overlay.addEventListener('click', function () { overlay.remove(); });
    document.body.appendChild(overlay);
  }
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
  }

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
  }

  _rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(function (x) { return Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0'); }).join('');
  }

  _hexToRgbArr(hex) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [99, 102, 241];
  }

  _luminance(r, g, b) {
    var a = [r, g, b].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }

  _contrastRatio(hex1, hex2) {
    var c1 = this._hexToRgbArr(hex1), c2 = this._hexToRgbArr(hex2);
    var l1 = this._luminance(c1[0], c1[1], c1[2]);
    var l2 = this._luminance(c2[0], c2[1], c2[2]);
    var lighter = Math.max(l1, l2), darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
  }

  _wcagGrade(ratio) {
    if (ratio >= 7) return { label: 'AAA', cls: 'good' };
    if (ratio >= 4.5) return { label: 'AA', cls: 'ok' };
    if (ratio >= 3) return { label: 'AA-L', cls: 'warn' };
    return { label: 'Fail', cls: 'fail' };
  }

  _isLight(hex) {
    var c = this._hexToRgbArr(hex);
    return this._luminance(c[0], c[1], c[2]) > 0.35;
  }

  _bestTextOn(bgHex) {
    var c = this._hexToRgbArr(bgHex);
    var lum = this._luminance(c[0], c[1], c[2]);
    return lum > 0.35 ? '#1e293b' : '#ffffff';
  }

  _lighten(hex, amount) {
    var c = this._hexToRgbArr(hex);
    return this._rgbToHex(c[0] + (255 - c[0]) * amount, c[1] + (255 - c[1]) * amount, c[2] + (255 - c[2]) * amount);
  }

  _darken(hex, amount) {
    var c = this._hexToRgbArr(hex);
    return this._rgbToHex(c[0] * (1 - amount), c[1] * (1 - amount), c[2] * (1 - amount));
  }

  _saturate(hex, amount) {
    var c = this._hexToRgbArr(hex);
    var max = Math.max(c[0], c[1], c[2]), min = Math.min(c[0], c[1], c[2]);
    var mid = (max + min) / 2;
    return this._rgbToHex(c[0] + (c[0] - mid) * amount, c[1] + (c[1] - mid) * amount, c[2] + (c[2] - mid) * amount);
  }

  _colorDistance(hex1, hex2) {
    var a = this._hexToRgbArr(hex1), b = this._hexToRgbArr(hex2);
    return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]));
  }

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
  }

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
  }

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
}

window.addEventListener('error', function (ev) {
  console.error('[Steptut]', ev.error || ev.message);
  try {
    var tc = document.getElementById('toastContainer');
    if (!tc) return;
    var m = document.createElement('div');
    m.className = 'toast-item error';
    m.textContent = ev.message || (ev.error && ev.error.message) || 'Unexpected error';
    tc.appendChild(m);
    setTimeout(function () { m.remove(); }, 6000);
  } catch (e) { /* ignore */ }
});
window.addEventListener('unhandledrejection', function (ev) {
  console.error('[Steptut] unhandledrejection', ev.reason);
});

var editorCtrl = new EditorController();
window.steptutEditorCtrl = editorCtrl;