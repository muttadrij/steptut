/**
 * Steptut editor — Bakes click markers and logo watermarks into images for export.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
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
  },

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
  },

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
});
