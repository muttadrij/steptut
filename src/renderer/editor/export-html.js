/**
 * Steptut editor — Designer blocks rendering and standalone HTML export.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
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
  },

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
  },

  adjustColor(hex, amount) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    r = Math.max(0, Math.min(255, r + amount));
    g = Math.max(0, Math.min(255, g + amount));
    b = Math.max(0, Math.min(255, b + amount));
    return '#' + r.toString(16).padStart(2, '0') + g.toString(16).padStart(2, '0') + b.toString(16).padStart(2, '0');
  },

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
  },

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
  },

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
});
