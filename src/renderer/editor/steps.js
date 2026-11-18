/**
 * Steptut editor — Step list rendering and step operations (select, reorder, upload, copy…).
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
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
  },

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
  },

  /** Sidebar/preview thumbnail for a stored screenshot (generated once by the main process). */
  _thumbUrl(src) {
    var m = /^steptut:\/\/app\/media\/([a-f0-9-]{36})\.(?:png|jpe?g|webp|gif)$/.exec(src || '');
    return m ? 'steptut://app/media/thumbs/' + m[1] + '.jpg' : src;
  },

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
  },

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
  },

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
  },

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
  },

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
  },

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
  },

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
  },

  updateStep(id, field, val) { for (var i = 0; i < this.guide.steps.length; i++) { if (this.guide.steps[i].id === id) { this.guide.steps[i][field] = val; this.pushHistory(); break; } } },

  addManualStep() {
    var n = this.guide.steps.length + 1;
    var step = { id: Date.now().toString(), number: n, screenshot: '', title: editorI18n('default_step_title', { n: n }), pageTitle: '', pageUrl: '', timestamp: new Date().toISOString(), annotations: [], clickInfo: null };
    this.guide.steps.push(step);
    this.selectedStepId = step.id;
    this.pushHistory(); this.render();
    this.showToast(editorI18n('toast_step_added'), 'success');
  },

  async deleteStep(id) {
    var s = null;
    for (var i = 0; i < this.guide.steps.length; i++) { if (this.guide.steps[i].id === id) { s = this.guide.steps[i]; break; } }
    if (!s || !(await appConfirm(editorI18n('confirm_delete_step', { title: s.title }), editorI18n('dialog_confirm_title')))) return;
    this.guide.steps = this.guide.steps.filter(function (x) { return x.id !== id; });
    this.renumber();
    if (this.selectedStepId === id) this.selectedStepId = null;
    this.pushHistory(); this.render();
  },

  duplicateStep(id) {
    var s = null, idx = -1;
    for (var i = 0; i < this.guide.steps.length; i++) { if (this.guide.steps[i].id === id) { s = this.guide.steps[i]; idx = i; break; } }
    if (!s) return;
    var c = JSON.parse(JSON.stringify(s));
    c.id = Date.now().toString(); c.title += editorI18n('copy_suffix');
    this.guide.steps.splice(idx + 1, 0, c);
    this.renumber(); this.pushHistory(); this.render();
  },

  moveStep(id, dir) {
    var i = -1;
    for (var k = 0; k < this.guide.steps.length; k++) { if (this.guide.steps[k].id === id) { i = k; break; } }
    var j = i + dir;
    if (j < 0 || j >= this.guide.steps.length) return;
    var temp = this.guide.steps[i];
    this.guide.steps[i] = this.guide.steps[j];
    this.guide.steps[j] = temp;
    this.renumber(); this.pushHistory(); this.render();
  },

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
  },

  renumber() { for (var i = 0; i < this.guide.steps.length; i++) this.guide.steps[i].number = i + 1; },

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
  },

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
  },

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
  },

  openDesigner() {
    if (!this.guide) { this.showToast(editorI18n('toast_save_guide_first'), 'error'); return; }
    this.saveGuide(true).then(() => {
      window.location.href = 'designer.html?id=' + encodeURIComponent(this.guide.id);
    });
  },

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
});
