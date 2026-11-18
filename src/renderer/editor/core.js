/**
 * Steptut editor — core: controller state, wiring, guide loading, shared helpers.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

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

  /** Export labels & layout follow editor UI language (Theme Studio locale). */
  _exportLangIsEn() {
    return !!(window.AppI18n && window.AppI18n.currentLang === 'en');
  }

  _stripHtml(s) {
    return String(s || '').replace(/<[^>]+>/g, '');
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
}
