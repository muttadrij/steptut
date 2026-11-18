/**
 * Steptut editor — Undo/redo history and saving (autosave, unload flush).
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  /** Cheap change detector: the guide JSON with large data URLs reduced to length + tail. */
  _autoSaveFingerprint() {
    if (!this.guide) return '';
    return JSON.stringify(this.guide, function (k, v) {
      if (k === '_bakedImg' || k === '_composerUi') return undefined;
      if (typeof v === 'string' && v.length > 2048 && v.lastIndexOf('data:', 0) === 0) return 'D' + v.length + ':' + v.slice(-48);
      return v;
    });
  },

  startAutoSave() {
    // Safety net for edits that bypass pushHistory(); the main path is _scheduleAutoSave().
    var self = this;
    this._autoSaveTimer = setInterval(function () {
      if (!self.guide || (self._isUnsavedNewGuide && !self.guide.steps.length)) return;
      if (self._autoSaveFingerprint() !== self._lastSavedHash) self.saveGuide(true);
    }, 15000);
  },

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
  },

  _lightJson(value) {
    var self = this;
    return JSON.stringify(value, function (k, v) {
      if (k === '_bakedImg' || k === '_composerUi') return undefined;
      if (typeof v === 'string' && v.length > 2048 && v.charCodeAt(0) === 100 && v.lastIndexOf('data:', 0) === 0) return self._blobToken(v);
      return v;
    });
  },

  _restoreLight(json) {
    var self = this;
    return JSON.parse(json, function (k, v) {
      if (typeof v === 'string' && v.lastIndexOf('@@blob:', 0) === 0 && self._blobByToken) return self._blobByToken.get(v) || '';
      return v;
    });
  },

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
  },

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
  },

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
  },

  undo() { if (this.historyIndex <= 0) return; this._applyHistory(this.historyIndex - 1, 'err_undo'); },

  redo() { if (this.historyIndex >= this.history.length - 1) return; this._applyHistory(this.historyIndex + 1, 'err_redo'); },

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
  },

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
  },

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
  },

  /** Synchronous flush used when the window is closing. */
  _flushOnUnload() {
    if (!this.guide || !window.electronAPI || !window.electronAPI.saveGuideSync) return;
    if (this._isUnsavedNewGuide && !this.guide.steps.length) return;
    if (this._autoSaveFingerprint() === this._lastSavedHash) return;
    try { window.electronAPI.saveGuideSync(this.guide); this._lastSavedHash = this._autoSaveFingerprint(); } catch (e) { console.error(e); }
  }
});
