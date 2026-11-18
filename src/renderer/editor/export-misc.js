/**
 * Steptut editor — JSON import/export, Markdown, Notion and Medium publishing.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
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
  },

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
  },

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
  },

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
  },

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
  },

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
});
