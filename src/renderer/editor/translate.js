/**
 * Steptut editor — Guide translation workflow.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  // =====================
  // TRANSLATION (user picks source + target language)
  // =====================
  _translateLangPairs() {
    return [{ code: 'ar', key: 'lang_name_ar' }, { code: 'en', key: 'lang_name_en' }];
  },

  _translateLangLabel(code) {
    var pairs = this._translateLangPairs();
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].code === code) return editorI18n(pairs[i].key);
    }
    return code;
  },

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
  },

  _updateTranslateTableHeaders(fromCode, toCode) {
    var thS = document.getElementById('translateThSource');
    var thT = document.getElementById('translateThTarget');
    if (!thS || !thT) return;
    thS.textContent = editorI18n('translate_col_source', { lang: this._translateLangLabel(fromCode) });
    thT.textContent = editorI18n('translate_col_target', { lang: this._translateLangLabel(toCode) });
  },

  _targetTranslateFieldStyle(toCode) {
    if (toCode === 'ar') {
      return 'width:100%;resize:vertical;text-align:right;direction:rtl;font-family:inherit;';
    }
    return 'width:100%;resize:vertical;text-align:left;direction:ltr;font-family:sans-serif;';
  },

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
  },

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
  },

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
  },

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
});
