/**
 * Steptut editor — Screenshot annotation editor (arrows, shapes, text, numbers, highlight, pixelate).
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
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
  },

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
  },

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
  },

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
  },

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
  },

  annMove(e) {
    if (!this.isDrawing || !this.currentAnn) return;
    var r = this.canvas.getBoundingClientRect();
    this.currentAnn.w = (e.clientX - r.left) - this.currentAnn.x;
    this.currentAnn.h = (e.clientY - r.top) - this.currentAnn.y;
    if (this._annRaf) return;
    var self = this;
    this._annRaf = requestAnimationFrame(function () { self._annRaf = null; self.redrawAnns(true); });
  },

  annEnd() {
    if (!this.isDrawing || !this.currentAnn) return;
    this.isDrawing = false;
    if (Math.abs(this.currentAnn.w) > 3 || Math.abs(this.currentAnn.h) > 3) {
      this.anns.push({ type: this.currentAnn.type, x: this.currentAnn.x, y: this.currentAnn.y, w: this.currentAnn.w, h: this.currentAnn.h, color: this.currentAnn.color, size: this.currentAnn.size });
      this._annBaseDirty = true;
    }
    this.currentAnn = null; this.redrawAnns();
  },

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
});
