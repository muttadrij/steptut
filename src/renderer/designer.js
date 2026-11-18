var Designer = (function () {
  var guideId = null;
  var target = 'cover';
  var blocks = [];
  var selectedBlockId = null;
  var history = [];
  var historyIdx = -1;
  /** Designer document for this guide: { pages: [{id, name}], blocks: { cover, conclusion, <pageId> } } */
  var doc = { pages: [], blocks: {} };
  var saveTimer = null;
  var renderQueued = false;
  var historyTimer = null;

  function dsT(key, vars) {
    if (!window.AppI18n) return key;
    return vars ? AppI18n.format(key, vars) : AppI18n.get(key);
  }

  // =====================
  // BLOCK DEFINITIONS
  // =====================
  function htmlEscape(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function svgPlaceholderDataUrl(label) {
    var safe = htmlEscape(label);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="100%" height="100%" fill="#e2e8f0"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#94a3b8" font-size="20" font-family="sans-serif">' + safe + '</text></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  var blockStyleDefaults = {
    hero: { bg: '#312e81', color: '#ffffff', subtitleColor: '#c7d2fe', fontSize: '32', subtitleSize: '16', padding: '60', align: 'center' },
    badge: { bg: '#ddd6fe', color: '#6366f1', fontSize: '13', padding: '8', borderRadius: '20' },
    stats: { bg: 'transparent', color: '#94a3b8', fontSize: '13', padding: '8' },
    divider: { color: '#e2e8f0', thickness: '1', width: '80', padding: '16', margin: '0' },
    text: { color: '#334155', fontSize: '15', padding: '16', align: 'center', lineHeight: '1.7', fontWeight: '400' },
    image: { width: '80', borderRadius: '12', padding: '16', align: 'center' },
    brand: { color: '#94a3b8', fontSize: '12', padding: '20', align: 'center' },
    spacer: { height: '40' },
    icontext: { color: '#334155', fontSize: '15', iconSize: '28', padding: '16', gap: '12', align: 'center' },
    cta: { bg: '#4f46e5', color: '#ffffff', fontSize: '15', padding: '12', borderRadius: '8', width: '200', align: 'center' },
    customhtml: { padding: '0' },
    gradienthero: { gradFrom: '#4f46e5', gradTo: '#7c3aed', color: '#ffffff', subtitleColor: '#e0e7ff', fontSize: '36', subtitleSize: '16', padding: '80', align: 'center' },
    featuregrid: { bg: '#f8fafc', color: '#1e293b', fontSize: '14', padding: '24', columns: '2', gap: '12', itemBg: '#ffffff', itemRadius: '10' },
    quote: { bg: '#f1f5f9', color: '#334155', authorColor: '#6366f1', fontSize: '18', padding: '32', borderColor: '#6366f1', align: 'center' },
    progress: { bg: '#f1f5f9', barColor: '#4f46e5', color: '#1e293b', fontSize: '13', padding: '16', height: '10', radius: '8' },
    sociallinks: { bg: 'transparent', color: '#4f46e5', fontSize: '13', padding: '16', gap: '12', align: 'center' },
    twocol: { bg: '#ffffff', color: '#334155', fontSize: '14', padding: '24', gap: '20', colBg: '#f8fafc', colRadius: '10', colPadding: '20' },
    alert: { fontSize: '14', padding: '16', borderRadius: '10' },
    checklist: { bg: '#ffffff', color: '#334155', fontSize: '14', padding: '16', checkColor: '#22c55e' },
    timeline: { bg: '#ffffff', color: '#1e293b', lineColor: '#4f46e5', dotColor: '#4f46e5', fontSize: '14', padding: '24' },
    testimonial: { bg: '#f8fafc', color: '#334155', authorColor: '#4f46e5', fontSize: '16', padding: '32', borderRadius: '16', align: 'center' },
    numberedlist: { bg: '#ffffff', color: '#334155', numBg: '#4f46e5', numColor: '#ffffff', fontSize: '15', padding: '20', gap: '12' },
    iconsgrid: { bg: '#f1f5f9', color: '#1e293b', fontSize: '13', iconSize: '32', padding: '24', columns: '3', gap: '12', itemBg: '#ffffff', itemRadius: '12' },
    codeblock: { bg: '#1e293b', color: '#e2e8f0', fontSize: '13', padding: '20', borderRadius: '10' },
    accordion: { bg: '#ffffff', color: '#1e293b', headerBg: '#f8fafc', accentColor: '#4f46e5', fontSize: '14', padding: '20', borderRadius: '10', gap: '8' },
    ribbon: { gradFrom: '#f59e0b', gradTo: '#ef4444', color: '#ffffff', subtitleColor: '#fef3c7', fontSize: '18', subtitleSize: '13', padding: '20', align: 'center' },
    stepsoverview: { bg: '#f8fafc', color: '#1e293b', accentColor: '#4f46e5', fontSize: '13', padding: '24', gap: '16' },
    qrcode: { size: '160', fg: '#000000', bg: '#ffffff', padding: '24', align: 'center', labelColor: '#64748b', labelSize: '13' },
    pricing: { bg: '#ffffff', color: '#1e293b', accentColor: '#6366f1', borderColor: '#e2e8f0', borderRadius: '16', padding: '32', featured: 'false' },
    videoEmbed: { bg: '#000000', padding: '24', borderRadius: '12', maxWidth: '720', aspectRatio: '56.25' },
    tableblock: { bg: '#ffffff', color: '#1e293b', headerBg: '#6366f1', headerColor: '#ffffff', borderColor: '#e2e8f0', fontSize: '13', padding: '0', borderRadius: '12' },
    marquee: { bg: '#6366f1', color: '#ffffff', fontSize: '14', padding: '10', speed: '30' },
    teamgrid: { bg: '#f8fafc', color: '#1e293b', subtitleColor: '#64748b', accentColor: '#6366f1', columns: '3', padding: '32', gap: '20', borderRadius: '12' },
    toc: { bg: '#ffffff', color: '#1e293b', accentColor: '#6366f1', fontSize: '14', titleSize: '28', padding: '40' },
    linkbutton: { bg: '#6366f1', color: '#ffffff', fontSize: '16', borderRadius: '12', padding: '16', width: '280', align: 'center' },
    callout: { bg: '#eff6ff', accentColor: '#3b82f6', color: '#1e293b', titleColor: '#1d4ed8', fontSize: '14', borderRadius: '12', padding: '24' },
    pattern: { color1: '#6366f1', color2: '#818cf8', opacity: '0.15', scale: '30', height: '120', bgColor: 'transparent' }
  };

  function getDefaultBlockContent(type) {
    switch (type) {
      case 'hero': return { title: dsT('ds_def_hero_title'), subtitle: dsT('ds_def_hero_subtitle') };
      case 'badge': return { text: dsT('ds_def_badge_text') };
      case 'stats': return { items: dsT('ds_def_stats_items') };
      case 'divider': return { type: 'line' };
      case 'text': return { text: dsT('ds_def_text_placeholder') };
      case 'image': return { src: '', alt: dsT('ds_def_image_alt') };
      case 'brand': return { text: 'Steptut' };
      case 'spacer': return {};
      case 'icontext': return { icon: '🎯', text: dsT('ds_def_icontext_text') };
      case 'cta': return { text: dsT('ds_def_cta_text'), url: '#' };
      case 'customhtml': return { html: dsT('ds_def_customhtml') };
      case 'gradienthero': return { title: dsT('ds_def_gradienthero_title'), subtitle: dsT('ds_def_gradienthero_subtitle') };
      case 'featuregrid': return { items: dsT('ds_def_featuregrid_items') };
      case 'quote': return { text: dsT('ds_def_quote_text'), author: dsT('ds_def_quote_author') };
      case 'progress': return { label: dsT('ds_def_progress_label'), value: '100' };
      case 'sociallinks': return { items: dsT('ds_def_sociallinks_items') };
      case 'twocol': return { right: dsT('ds_def_twocol_right'), left: dsT('ds_def_twocol_left') };
      case 'alert': return { text: dsT('ds_def_alert_text'), type: 'info' };
      case 'checklist': return { items: dsT('ds_def_checklist_items') };
      case 'timeline': return { items: dsT('ds_def_timeline_items') };
      case 'testimonial': return { text: dsT('ds_def_testimonial_text'), author: dsT('ds_def_testimonial_author'), role: dsT('ds_def_testimonial_role'), avatar: '👤' };
      case 'numberedlist': return { items: dsT('ds_def_numberedlist_items') };
      case 'iconsgrid': return { items: dsT('ds_def_iconsgrid_items') };
      case 'codeblock': return { code: dsT('ds_def_codeblock_code'), lang: 'javascript' };
      case 'accordion': return { items: dsT('ds_def_accordion_items') };
      case 'ribbon': return { text: dsT('ds_def_ribbon_text'), subtitle: dsT('ds_def_ribbon_subtitle') };
      case 'stepsoverview': return { items: dsT('ds_def_stepsoverview_items') };
      case 'qrcode': return { url: 'https://example.com', label: dsT('ds_def_qrcode_label') };
      case 'pricing': return { plan: dsT('ds_def_pricing_plan'), price: '$29', period: dsT('ds_def_pricing_period'), features: dsT('ds_def_pricing_features'), cta: dsT('ds_def_pricing_cta') };
      case 'videoEmbed': return { url: 'https://www.youtube.com/embed/dQw4w9WgXcQ', title: dsT('ds_def_video_title') };
      case 'tableblock': return { headers: dsT('ds_def_table_headers'), rows: dsT('ds_def_table_rows') };
      case 'marquee': return { text: dsT('ds_def_marquee_text') };
      case 'teamgrid': return { members: dsT('ds_def_teamgrid_members') };
      case 'toc': return { title: dsT('ds_def_toc_title'), subtitle: dsT('ds_def_toc_subtitle') };
      case 'linkbutton': return { text: dsT('ds_def_linkbutton_text'), url: 'https://example.com', icon: '🔗' };
      case 'callout': return { title: dsT('ds_def_callout_title'), text: dsT('ds_def_callout_text'), icon: '💡' };
      case 'pattern': return { patternType: 'dots' };
      default: return {};
    }
  }

  // =====================
  // INITIALIZATION
  // =====================
  function init() {
    var params = new URLSearchParams(window.location.search);
    guideId = params.get('id');

    document.getElementById('editTarget').addEventListener('change', function (e) {
      saveBlocks();
      target = e.target.value;
      loadBlocks();
      updateRemovePageBtn();
    });

    // Custom page management
    document.getElementById('addPageBtn').addEventListener('click', function () {
      var defN = document.getElementById('editTarget').options.length - 1;
      var name = prompt(dsT('ds_prompt_page_name'), dsT('ds_prompt_page_default', { n: defN }));
      if (!name) return;
      var pageId = 'page_' + Date.now();
      var sel = document.getElementById('editTarget');
      var opt = document.createElement('option');
      opt.value = pageId;
      opt.textContent = name;
      // Insert before conclusion if it exists
      var conclusionOpt = sel.querySelector('option[value="conclusion"]');
      if (conclusionOpt) {
        sel.insertBefore(opt, conclusionOpt);
      } else {
        sel.appendChild(opt);
      }
      saveBlocks();      // current page
      savePageList();
      target = pageId;
      sel.value = pageId;
      blocks = [];
      history = [JSON.stringify(blocks)]; historyIdx = 0;
      renderCanvas();
      saveBlocks();
      updateRemovePageBtn();
      showToast(dsT('ds_toast_page_created', { name: name }));
    });

    document.getElementById('removePageBtn').addEventListener('click', function () {
      var sel = document.getElementById('editTarget');
      if (sel.value === 'cover' || sel.value === 'conclusion') return;
      if (!confirm(dsT('ds_confirm_delete_page'))) return;
      var pageId = sel.value;
      delete doc.blocks[pageId];
      // Remove option
      sel.querySelector('option[value="' + pageId + '"]').remove();
      sel.value = 'cover';
      target = 'cover';
      loadBlocks();
      savePageList();
      updateRemovePageBtn();
      showToast(dsT('ds_toast_page_deleted'));
    });

    document.getElementById('saveDesigner').addEventListener('click', function () {
      saveBlocks();
      showToast(dsT('ds_toast_saved'));
      setTimeout(function () { goBack(); }, 500);
    });
    document.getElementById('backToEditor').addEventListener('click', function () {
      saveBlocks();
      goBack();
    });

    // Inline (contenteditable) edits on the canvas are written back to the block (v1 lost them).
    var canvasBlocksEl = document.getElementById('canvasBlocks');
    canvasBlocksEl.addEventListener('focusout', function (e) {
      var el = e.target.closest && e.target.closest('[contenteditable="true"][data-field]');
      if (!el) return;
      var wrap = el.closest('[data-block-id]');
      var block = wrap && blocks.find(function (b) { return b.id === wrap.dataset.blockId; });
      if (!block) return;
      var val = el.innerText.replace(/\u00a0/g, ' ').trim();
      if (block.content[el.dataset.field] === val) return;
      block.content[el.dataset.field] = val;
      pushHistory();
      saveBlocks();
      if (selectedBlockId === block.id) showProps();
    });
    canvasBlocksEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && e.target.closest('[contenteditable="true"]')) { e.preventDefault(); e.target.blur(); }
    });

    window.addEventListener('beforeunload', function () { flushSave(true); });
    document.getElementById('undoDesigner').addEventListener('click', undo);
    document.getElementById('redoDesigner').addEventListener('click', redo);
    document.getElementById('previewDesigner').addEventListener('click', showPreview);
    document.getElementById('closePreview').addEventListener('click', function () { document.getElementById('previewOverlay').style.display = 'none'; });

    initDragFromLibrary();
    initCanvasDrop();

    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') { e.preventDefault(); redo(); }
      if (e.key === 'Delete' && selectedBlockId) { removeBlock(selectedBlockId); }
    });

    loadDoc();

    window.addEventListener('languageChanged', function () {
      renderCanvas();
      if (selectedBlockId) showProps();
    });
  }

  // =====================
  // STORAGE
  // =====================
  // The whole designer document is loaded once and edited in memory; writes are debounced
  // (v1 re-read and re-wrote the entire app data store on every keystroke and slider move).
  async function loadDoc() {
    try { doc = await window.electronAPI.getDesigner(guideId); } catch (e) { console.error('[Designer] load failed', e); }
    if (!doc || typeof doc !== 'object') doc = {};
    if (!Array.isArray(doc.pages)) doc.pages = [];
    if (!doc.blocks || typeof doc.blocks !== 'object') doc.blocks = {};
    loadCustomPages();
    loadBlocks();
  }

  function loadBlocks() {
    blocks = (doc.blocks[target] || []).slice();
    history = [JSON.stringify(blocks)];
    historyIdx = 0;
    renderCanvas();
    deselectBlock();
  }

  function saveBlocks() {
    doc.blocks[target] = blocks;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { flushSave(false); }, 400);
  }

  function flushSave(sync) {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!guideId) return Promise.resolve();
    doc.blocks[target] = blocks;
    if (sync && window.electronAPI.saveDesignerSync) { window.electronAPI.saveDesignerSync(guideId, doc); return Promise.resolve(); }
    return window.electronAPI.saveDesigner(guideId, doc).catch(function (e) { console.error('[Designer] save failed', e); });
  }

  /** Coalesce canvas re-renders to one per frame while typing / dragging sliders. */
  function renderCanvasSoon() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(function () { renderQueued = false; renderCanvas(); });
  }

  /** Property edits become one undo step per editing burst. */
  function pushHistorySoon() {
    clearTimeout(historyTimer);
    historyTimer = setTimeout(pushHistory, 500);
  }

  // =====================
  // HISTORY (UNDO/REDO)
  // =====================
  function pushHistory() {
    var snap = JSON.stringify(blocks);
    history = history.slice(0, historyIdx + 1);
    history.push(snap);
    if (history.length > 50) history.shift();
    historyIdx = history.length - 1;
    saveBlocks();
  }

  function undo() {
    if (historyIdx <= 0) return;
    historyIdx--;
    blocks = JSON.parse(history[historyIdx]);
    renderCanvas();
    showProps();
    saveBlocks();
  }

  function redo() {
    if (historyIdx >= history.length - 1) return;
    historyIdx++;
    blocks = JSON.parse(history[historyIdx]);
    renderCanvas();
    showProps();
    saveBlocks();
  }

  // =====================
  // DRAG FROM LIBRARY
  // =====================
  function initDragFromLibrary() {
    document.querySelectorAll('.ds-block-item').forEach(function (item) {
      item.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('block-type', item.dataset.type);
        e.dataTransfer.effectAllowed = 'copy';
      });
    });
  }

  // =====================
  // CANVAS DROP
  // =====================
  function initCanvasDrop() {
    var canvas = document.getElementById('designCanvas');

    canvas.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = e.dataTransfer.types.includes('block-type') ? 'copy' : 'move';
      canvas.classList.add('drag-over');
    });

    canvas.addEventListener('dragleave', function () {
      canvas.classList.remove('drag-over');
    });

    canvas.addEventListener('drop', function (e) {
      e.preventDefault();
      canvas.classList.remove('drag-over');

      var type = e.dataTransfer.getData('block-type');
      var moveIdx = e.dataTransfer.getData('block-move-idx');

      if (type) {
        addBlock(type);
      } else if (moveIdx !== '') {
        var fromIdx = parseInt(moveIdx);
        var toIdx = getDropIndex(e, canvas);
        if (fromIdx !== toIdx && fromIdx !== toIdx - 1) {
          var block = blocks.splice(fromIdx, 1)[0];
          var adjustedIdx = toIdx > fromIdx ? toIdx - 1 : toIdx;
          blocks.splice(adjustedIdx, 0, block);
          pushHistory();
          renderCanvas();
        }
      }
    });
  }

  function getDropIndex(e, canvas) {
    var blocksEl = document.getElementById('canvasBlocks');
    var children = blocksEl.children;
    for (var i = 0; i < children.length; i++) {
      var rect = children[i].getBoundingClientRect();
      if (e.clientY < rect.top + rect.height / 2) return i;
    }
    return blocks.length;
  }

  // =====================
  // BLOCK MANAGEMENT
  // =====================
  function addBlock(type, index) {
    if (!blockStyleDefaults[type]) return;
    var block = {
      id: 'blk_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      type: type,
      content: getDefaultBlockContent(type),
      style: JSON.parse(JSON.stringify(blockStyleDefaults[type]))
    };
    if (index !== undefined) blocks.splice(index, 0, block);
    else blocks.push(block);
    pushHistory();
    renderCanvas();
    selectBlock(block.id);
    document.getElementById('canvasEmpty').style.display = 'none';
  }

  function removeBlock(id) {
    blocks = blocks.filter(function (b) { return b.id !== id; });
    if (selectedBlockId === id) deselectBlock();
    pushHistory();
    renderCanvas();
  }

  function duplicateBlock(id) {
    var idx = blocks.findIndex(function (b) { return b.id === id; });
    if (idx < 0) return;
    var clone = JSON.parse(JSON.stringify(blocks[idx]));
    clone.id = 'blk_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    blocks.splice(idx + 1, 0, clone);
    pushHistory();
    renderCanvas();
    selectBlock(clone.id);
  }

  function moveBlock(id, dir) {
    var idx = blocks.findIndex(function (b) { return b.id === id; });
    if (idx < 0) return;
    var newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= blocks.length) return;
    var tmp = blocks[idx];
    blocks[idx] = blocks[newIdx];
    blocks[newIdx] = tmp;
    pushHistory();
    renderCanvas();
  }

  // =====================
  // SELECT/DESELECT
  // =====================
  function selectBlock(id) {
    selectedBlockId = id;
    document.querySelectorAll('.ds-block').forEach(function (el) { el.classList.remove('selected'); });
    var el = document.querySelector('[data-block-id="' + id + '"]');
    if (el) el.classList.add('selected');
    showProps();
  }

  function deselectBlock() {
    selectedBlockId = null;
    document.querySelectorAll('.ds-block').forEach(function (el) { el.classList.remove('selected'); });
    document.getElementById('propsEmpty').style.display = '';
    document.getElementById('propsContent').style.display = 'none';
  }

  // =====================
  // RENDER CANVAS
  // =====================
  function renderCanvas() {
    var container = document.getElementById('canvasBlocks');
    container.innerHTML = '';
    document.getElementById('canvasEmpty').style.display = blocks.length ? 'none' : '';

    blocks.forEach(function (block, idx) {
      var wrapper = document.createElement('div');
      wrapper.className = 'ds-block' + (block.id === selectedBlockId ? ' selected' : '');
      wrapper.dataset.blockId = block.id;
      wrapper.draggable = true;

      wrapper.innerHTML = '<div class="ds-block-actions">' +
        '<button class="ds-block-action-btn" data-action="up" title="' + esc(dsT('ds_act_up')) + '"><i class="bi bi-chevron-up"></i></button>' +
        '<button class="ds-block-action-btn" data-action="down" title="' + esc(dsT('ds_act_down')) + '"><i class="bi bi-chevron-down"></i></button>' +
        '<button class="ds-block-action-btn" data-action="dup" title="' + esc(dsT('ds_act_dup')) + '"><i class="bi bi-copy"></i></button>' +
        '<button class="ds-block-action-btn" data-action="del" title="' + esc(dsT('ds_btn_delete')) + '" style="background:#ef4444;"><i class="bi bi-trash3"></i></button>' +
        '</div>';

      var content = document.createElement('div');
      content.innerHTML = renderBlockContent(block);
      wrapper.appendChild(content);

      wrapper.addEventListener('click', function (e) {
        if (e.target.closest('.ds-block-action-btn')) return;
        selectBlock(block.id);
      });

      wrapper.querySelectorAll('.ds-block-action-btn').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var action = btn.dataset.action;
          if (action === 'del') removeBlock(block.id);
          else if (action === 'dup') duplicateBlock(block.id);
          else if (action === 'up') moveBlock(block.id, -1);
          else if (action === 'down') moveBlock(block.id, 1);
        });
      });

      wrapper.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('block-move-idx', String(idx));
        e.dataTransfer.effectAllowed = 'move';
      });

      container.appendChild(wrapper);
    });
  }

  // =====================
  // BLOCK RENDERERS
  // =====================
  function renderBlockContent(block) {
    var s = block.style;
    var c = block.content;
    switch (block.type) {
      case 'hero':
        return '<div style="background:' + s.bg + ';color:' + s.color + ';padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">' +
          '<div style="font-size:' + s.fontSize + 'px;font-weight:800;line-height:1.3;margin-bottom:8px;" contenteditable="true" data-field="title">' + esc(c.title) + '</div>' +
          '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';opacity:0.85;" contenteditable="true" data-field="subtitle">' + esc(c.subtitle) + '</div>' +
          '</div>';
      case 'badge':
        return '<div style="text-align:center;padding:' + s.padding + 'px;">' +
          '<span style="display:inline-block;padding:5px 18px;border-radius:' + s.borderRadius + 'px;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;font-weight:700;">' + esc(c.text) + '</span></div>';
      case 'stats':
        return '<div style="text-align:center;padding:' + s.padding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(c.items) + '</div>';
      case 'divider':
        return '<div style="padding:' + s.padding + 'px ' + ((100 - parseInt(s.width)) / 2) + '%;"><hr style="border:none;border-top:' + s.thickness + 'px solid ' + s.color + ';"></div>';
      case 'text':
        return '<div style="padding:' + s.padding + 'px 24px;color:' + s.color + ';font-size:' + s.fontSize + 'px;text-align:' + s.align + ';line-height:' + s.lineHeight + ';font-weight:' + s.fontWeight + ';" contenteditable="true" data-field="text">' + esc(c.text) + '</div>';
      case 'image':
        var src = c.src || svgPlaceholderDataUrl(dsT('ds_img_placeholder'));
        return '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;"><img src="' + src + '" alt="' + esc(c.alt) + '" style="width:' + s.width + '%;border-radius:' + s.borderRadius + 'px;max-width:100%;display:inline-block;"></div>';
      case 'brand':
        return '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;opacity:0.6;">' + esc(c.text) + '</div>';
      case 'spacer':
        return '<div style="height:' + s.height + 'px;"></div>';
      case 'icontext':
        return '<div style="display:flex;align-items:center;justify-content:' + (s.align === 'center' ? 'center' : s.align === 'left' ? 'flex-start' : 'flex-end') + ';gap:' + s.gap + 'px;padding:' + s.padding + 'px 24px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' +
          '<span style="font-size:' + s.iconSize + 'px;">' + c.icon + '</span>' +
          '<span contenteditable="true" data-field="text">' + esc(c.text) + '</span></div>';
      case 'cta':
        return '<div style="text-align:' + s.align + ';padding:' + s.padding + 'px;">' +
          '<a href="' + esc(c.url) + '" style="display:inline-block;padding:12px 24px;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;border-radius:' + s.borderRadius + 'px;text-decoration:none;font-weight:700;min-width:' + s.width + 'px;text-align:center;">' + esc(c.text) + '</a></div>';
      case 'customhtml':
        return '<div style="padding:' + s.padding + 'px;">' + c.html + '</div>';
      case 'gradienthero':
        return '<div style="background:linear-gradient(135deg,' + s.gradFrom + ',' + s.gradTo + ');color:' + s.color + ';padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">' +
          '<div style="font-size:' + s.fontSize + 'px;font-weight:800;line-height:1.3;margin-bottom:10px;">' + esc(c.title) + '</div>' +
          '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';opacity:0.9;">' + esc(c.subtitle) + '</div></div>';
      case 'featuregrid':
        var items = (c.items || '').split('|');
        var gridHtml = '<div style="display:grid;grid-template-columns:repeat(' + (s.columns || 2) + ',1fr);gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">';
        items.forEach(function (item) {
          gridHtml += '<div style="background:' + s.itemBg + ';border-radius:' + s.itemRadius + 'px;padding:16px;text-align:center;color:' + s.color + ';font-size:' + s.fontSize + 'px;box-shadow:0 1px 3px rgba(0,0,0,.06);">' + esc(item.trim()) + '</div>';
        });
        gridHtml += '</div>';
        return gridHtml;
      case 'quote':
        return '<div style="padding:' + s.padding + 'px;background:' + s.bg + ';text-align:' + s.align + ';">' +
          '<div style="border-right:4px solid ' + s.borderColor + ';padding:16px 20px;margin:0 auto;max-width:500px;">' +
          '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';font-style:italic;line-height:1.6;margin-bottom:8px;">"' + esc(c.text) + '"</div>' +
          '<div style="font-size:13px;color:' + s.authorColor + ';font-weight:600;">— ' + esc(c.author) + '</div></div></div>';
      case 'progress':
        var pct = Math.min(100, Math.max(0, parseInt(c.value) || 0));
        return '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">' +
          '<div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:' + s.fontSize + 'px;color:' + s.color + ';"><span>' + esc(c.label) + '</span><span>' + pct + '%</span></div>' +
          '<div style="height:' + s.height + 'px;background:#e2e8f0;border-radius:' + s.radius + 'px;overflow:hidden;">' +
          '<div style="width:' + pct + '%;height:100%;background:' + s.barColor + ';border-radius:' + s.radius + 'px;transition:width 0.3s;"></div></div></div>';
      case 'sociallinks':
        var links = (c.items || '').split('|');
        var linksHtml = '<div style="display:flex;flex-wrap:wrap;justify-content:' + (s.align === 'center' ? 'center' : s.align === 'left' ? 'flex-start' : 'flex-end') + ';gap:' + s.gap + 'px;padding:' + s.padding + 'px;">';
        links.forEach(function (l) {
          var href = l.trim();
          if (href && !href.startsWith('http')) href = 'https://' + href;
          linksHtml += '<a href="' + esc(href) + '" target="_blank" style="padding:6px 14px;border:1px solid ' + s.color + '30;border-radius:20px;font-size:' + s.fontSize + 'px;color:' + s.color + ';cursor:pointer;text-decoration:none;">' + esc(l.trim()) + '</a>';
        });
        linksHtml += '</div>';
        return linksHtml;
      case 'twocol':
        return '<div style="display:grid;grid-template-columns:1fr 1fr;gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">' +
          '<div style="background:' + s.colBg + ';border-radius:' + s.colRadius + 'px;padding:' + s.colPadding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(c.right) + '</div>' +
          '<div style="background:' + s.colBg + ';border-radius:' + s.colRadius + 'px;padding:' + s.colPadding + 'px;color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(c.left) + '</div></div>';
      case 'alert':
        var alertColors = { info: { bg: '#eff6ff', border: '#3b82f6', icon: 'ℹ️' }, warning: { bg: '#fffbeb', border: '#f59e0b', icon: '⚠️' }, success: { bg: '#f0fdf4', border: '#22c55e', icon: '✅' }, error: { bg: '#fef2f2', border: '#ef4444', icon: '❌' } };
        var ac = alertColors[c.type] || alertColors.info;
        return '<div style="padding:' + s.padding + 'px 24px;"><div style="background:' + ac.bg + ';border-right:4px solid ' + ac.border + ';border-radius:' + s.borderRadius + 'px;padding:14px 18px;font-size:' + s.fontSize + 'px;color:#334155;display:flex;gap:10px;align-items:flex-start;">' +
          '<span style="font-size:18px;">' + ac.icon + '</span><span>' + esc(c.text) + '</span></div></div>';
      case 'checklist':
        var checkItems = (c.items || '').split('|');
        var checkHtml = '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
        checkItems.forEach(function (item) {
          checkHtml += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;font-size:' + s.fontSize + 'px;color:' + s.color + ';border-bottom:1px solid #f1f5f9;">' +
            '<span style="color:' + s.checkColor + ';font-size:18px;">✓</span><span>' + esc(item.trim()) + '</span></div>';
        });
        checkHtml += '</div>';
        return checkHtml;
      case 'timeline':
        var tlItems = (c.items || '').split('|');
        var tlHtml = '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';position:relative;">';
        tlItems.forEach(function (item, idx) {
          var isLast = idx === tlItems.length - 1;
          tlHtml += '<div style="display:flex;gap:16px;position:relative;padding-bottom:' + (isLast ? '0' : '20') + 'px;">';
          tlHtml += '<div style="display:flex;flex-direction:column;align-items:center;flex-shrink:0;">';
          tlHtml += '<div style="width:14px;height:14px;border-radius:50%;background:' + s.dotColor + ';border:3px solid ' + s.dotColor + '40;flex-shrink:0;"></div>';
          if (!isLast) tlHtml += '<div style="width:2px;flex:1;background:' + s.lineColor + '30;margin-top:4px;"></div>';
          tlHtml += '</div>';
          tlHtml += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';padding-top:0px;line-height:1.6;">' + esc(item.trim()) + '</div>';
          tlHtml += '</div>';
        });
        tlHtml += '</div>';
        return tlHtml;
      case 'testimonial':
        return '<div style="padding:' + s.padding + 'px;background:' + s.bg + ';text-align:' + s.align + ';">' +
          '<div style="max-width:500px;margin:0 auto;background:white;border-radius:' + s.borderRadius + 'px;padding:28px;box-shadow:0 2px 12px rgba(0,0,0,.06);">' +
          '<div style="font-size:36px;margin-bottom:12px;">' + esc(c.avatar) + '</div>' +
          '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';font-style:italic;line-height:1.7;margin-bottom:16px;">"' + esc(c.text) + '"</div>' +
          '<div style="font-size:14px;font-weight:700;color:' + s.authorColor + ';">' + esc(c.author) + '</div>' +
          '<div style="font-size:12px;color:#94a3b8;">' + esc(c.role) + '</div>' +
          '</div></div>';
      case 'numberedlist':
        var nlItems = (c.items || '').split('|');
        var nlHtml = '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';">';
        nlItems.forEach(function (item, idx) {
          nlHtml += '<div style="display:flex;align-items:flex-start;gap:14px;padding:' + (parseInt(s.gap) / 2) + 'px 0;font-size:' + s.fontSize + 'px;color:' + s.color + ';">' +
            '<div style="width:30px;height:30px;border-radius:50%;background:' + s.numBg + ';color:' + s.numColor + ';display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;flex-shrink:0;">' + (idx + 1) + '</div>' +
            '<span style="padding-top:4px;">' + esc(item.trim()) + '</span></div>';
        });
        nlHtml += '</div>';
        return nlHtml;
      case 'iconsgrid':
        var igItems = (c.items || '').split('|');
        var igHtml = '<div style="display:grid;grid-template-columns:repeat(' + (s.columns || 3) + ',1fr);gap:' + s.gap + 'px;padding:' + s.padding + 'px;background:' + s.bg + ';">';
        igItems.forEach(function (item) {
          var parts = item.trim().split(' ');
          var icon = parts[0] || '';
          var text = parts.slice(1).join(' ') || item.trim();
          igHtml += '<div style="background:' + s.itemBg + ';border-radius:' + s.itemRadius + 'px;padding:20px 12px;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.05);">' +
            '<div style="font-size:' + s.iconSize + 'px;margin-bottom:8px;">' + icon + '</div>' +
            '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';font-weight:600;">' + esc(text) + '</div></div>';
        });
        igHtml += '</div>';
        return igHtml;
      case 'codeblock':
        var codeLines = (c.code || '').split('\n');
        var codeHtml = '<div style="padding:' + s.padding + 'px;"><div style="background:' + s.bg + ';border-radius:' + s.borderRadius + 'px;overflow:hidden;">';
        codeHtml += '<div style="display:flex;align-items:center;gap:6px;padding:10px 16px;background:rgba(255,255,255,.06);"><span style="width:10px;height:10px;border-radius:50%;background:#ef4444;"></span><span style="width:10px;height:10px;border-radius:50%;background:#f59e0b;"></span><span style="width:10px;height:10px;border-radius:50%;background:#22c55e;"></span><span style="flex:1;"></span><span style="font-size:11px;color:#94a3b8;">' + esc(c.lang) + '</span></div>';
        codeHtml += '<pre style="margin:0;padding:16px;overflow-x:auto;font-family:\'Fira Code\',monospace;font-size:' + s.fontSize + 'px;color:' + s.color + ';line-height:1.6;">';
        codeLines.forEach(function (line) { codeHtml += esc(line) + '\n'; });
        codeHtml += '</pre></div></div>';
        return codeHtml;
      case 'accordion':
        var accItems = (c.items || '').split('|');
        var accHtml = '<div style="padding:' + s.padding + 'px 24px;background:' + s.bg + ';display:flex;flex-direction:column;gap:' + s.gap + 'px;">';
        accItems.forEach(function (item) {
          var parts = item.split('=');
          var q = parts[0] || '';
          var a = parts[1] || '';
          accHtml += '<div style="border-radius:' + s.borderRadius + 'px;overflow:hidden;border:1px solid #e2e8f0;">' +
            '<div style="padding:14px 18px;background:' + s.headerBg + ';font-size:' + s.fontSize + 'px;font-weight:700;color:' + s.color + ';display:flex;justify-content:space-between;align-items:center;">' +
            '<span>' + esc(q.trim()) + '</span><span style="color:' + s.accentColor + ';">▾</span></div>' +
            '<div style="padding:14px 18px;font-size:' + (parseInt(s.fontSize) - 1) + 'px;color:#64748b;line-height:1.6;border-top:1px solid #e2e8f0;">' + esc(a.trim()) + '</div></div>';
        });
        accHtml += '</div>';
        return accHtml;
      case 'ribbon':
        return '<div style="background:linear-gradient(135deg,' + s.gradFrom + ',' + s.gradTo + ');color:' + s.color + ';padding:' + s.padding + 'px 30px;text-align:' + s.align + ';">' +
          '<div style="font-size:' + s.fontSize + 'px;font-weight:800;">' + esc(c.text) + '</div>' +
          '<div style="font-size:' + s.subtitleSize + 'px;color:' + s.subtitleColor + ';margin-top:4px;opacity:0.9;">' + esc(c.subtitle) + '</div></div>';
      case 'stepsoverview':
        var soItems = (c.items || '').split('|');
        var soHtml = '<div style="padding:' + s.padding + 'px;background:' + s.bg + ';">';
        soHtml += '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:' + s.gap + 'px;">';
        for (var si = 0; si < soItems.length; si += 2) {
          var soLabel = soItems[si] || '';
          var soIcon = soItems[si + 1] || '📌';
          var stepNum = Math.floor(si / 2) + 1;
          soHtml += '<div style="background:white;border-radius:12px;padding:20px 16px;text-align:center;min-width:120px;flex:1;max-width:180px;box-shadow:0 2px 8px rgba(0,0,0,.06);">';
          soHtml += '<div style="font-size:28px;margin-bottom:8px;">' + soIcon.trim() + '</div>';
          soHtml += '<div style="font-size:11px;color:' + s.accentColor + ';font-weight:700;margin-bottom:4px;">' + esc(dsT('ds_canvas_step', { n: stepNum })) + '</div>';
          soHtml += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';font-weight:600;">' + esc(soLabel.trim()) + '</div></div>';
        }
        soHtml += '</div></div>';
        return soHtml;
      case 'qrcode':
        var qrId = 'qr-' + block.id;
        var qrSize = parseInt(s.size) || 160;
        var qrDataUrl = generateQrDataUrl(c.url || 'https://example.com', qrSize, s.fg, s.bg);
        var qrHtml = '<div style="padding:' + s.padding + 'px;text-align:' + s.align + ';">';
        if (qrDataUrl) {
          qrHtml += '<img src="' + qrDataUrl + '" style="width:' + qrSize + 'px;height:' + qrSize + 'px;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.08);display:inline-block;" id="' + qrId + '">';
        } else {
          qrHtml += '<div id="' + qrId + '" style="display:inline-block;"></div>';
          setTimeout(function () {
            var el = document.getElementById(qrId);
            if (el && typeof QRCode !== 'undefined') {
              el.innerHTML = '';
              new QRCode(el, {
                text: c.url || 'https://example.com',
                width: qrSize,
                height: qrSize,
                colorDark: s.fg || '#000000',
                colorLight: s.bg || '#ffffff',
                correctLevel: QRCode.CorrectLevel.H
              });
            }
          }, 50);
        }
        if (c.label) {
          qrHtml += '<div style="margin-top:8px;font-size:' + s.labelSize + 'px;color:' + s.labelColor + ';">' + esc(c.label) + '</div>';
        }
        qrHtml += '</div>';
        return qrHtml;
      case 'pricing':
        var featured = s.featured === 'true';
        var feats = (c.features || '').split('|');
        var pHtml = '<div style="background:' + s.bg + ';color:' + s.color + ';border:' + (featured ? '2px solid ' + s.accentColor : '1px solid ' + s.borderColor) + ';border-radius:' + s.borderRadius + 'px;padding:' + s.padding + 'px;text-align:center;position:relative;overflow:hidden;">';
        if (featured) pHtml += '<div style="position:absolute;top:12px;right:-30px;background:' + s.accentColor + ';color:white;padding:4px 40px;font-size:10px;font-weight:700;transform:rotate(45deg);">' + esc(dsT('ds_badged_featured')) + '</div>';
        pHtml += '<div contenteditable="true" data-field="plan" style="font-size:18px;font-weight:800;margin-bottom:8px;">' + esc(c.plan) + '</div>';
        pHtml += '<div style="margin-bottom:16px;"><span contenteditable="true" data-field="price" style="font-size:42px;font-weight:900;color:' + s.accentColor + ';">' + esc(c.price) + '</span><span contenteditable="true" data-field="period" style="font-size:14px;color:#94a3b8;">' + esc(c.period) + '</span></div>';
        pHtml += '<div style="text-align:right;margin-bottom:20px;">';
        feats.forEach(function (f) { if (f.trim()) pHtml += '<div style="padding:6px 0;border-bottom:1px solid ' + s.borderColor + ';font-size:13px;display:flex;align-items:center;gap:8px;"><span style="color:' + s.accentColor + ';">&#10003;</span> ' + esc(f.trim()) + '</div>'; });
        pHtml += '</div>';
        pHtml += '<div contenteditable="true" data-field="cta" style="background:' + s.accentColor + ';color:white;padding:10px 24px;border-radius:8px;font-weight:700;font-size:14px;display:inline-block;">' + esc(c.cta) + '</div>';
        pHtml += '</div>';
        return pHtml;

      case 'videoEmbed':
        var vUrl = c.url || '';
        var vHtml = '<div style="background:' + s.bg + ';padding:' + s.padding + 'px;text-align:center;">';
        if (c.title) vHtml += '<div contenteditable="true" data-field="title" style="color:white;font-size:18px;font-weight:700;margin-bottom:12px;">' + esc(c.title) + '</div>';
        vHtml += '<div style="max-width:' + s.maxWidth + 'px;margin:0 auto;border-radius:' + s.borderRadius + 'px;overflow:hidden;position:relative;padding-bottom:' + s.aspectRatio + '%;height:0;">';
        vHtml += '<iframe src="' + esc(vUrl) + '" style="position:absolute;top:0;left:0;width:100%;height:100%;border:none;" allowfullscreen></iframe>';
        vHtml += '</div></div>';
        return vHtml;

      case 'tableblock':
        var headers = (c.headers || '').split('|');
        var rows = (c.rows || '').split('\n');
        var tHtml = '<div style="padding:' + s.padding + 'px;overflow:hidden;border-radius:' + s.borderRadius + 'px;border:1px solid ' + s.borderColor + ';">';
        tHtml += '<table style="width:100%;border-collapse:collapse;font-size:' + s.fontSize + 'px;color:' + s.color + ';">';
        tHtml += '<thead><tr>';
        headers.forEach(function (h) { tHtml += '<th style="background:' + s.headerBg + ';color:' + s.headerColor + ';padding:10px 14px;text-align:right;font-weight:700;">' + esc(h.trim()) + '</th>'; });
        tHtml += '</tr></thead><tbody>';
        rows.forEach(function (row, ri) {
          var cols = row.split('|');
          tHtml += '<tr style="background:' + (ri % 2 === 0 ? s.bg : '#f8fafc') + ';">';
          cols.forEach(function (cell) { tHtml += '<td style="padding:8px 14px;border-top:1px solid ' + s.borderColor + ';">' + esc(cell.trim()) + '</td>'; });
          tHtml += '</tr>';
        });
        tHtml += '</tbody></table></div>';
        return tHtml;

      case 'marquee':
        var mText = (c.text || '') + ' ';
        var mHtml = '<div style="background:' + s.bg + ';color:' + s.color + ';padding:' + s.padding + 'px 0;overflow:hidden;white-space:nowrap;">';
        mHtml += '<div style="display:inline-block;animation:marquee ' + s.speed + 's linear infinite;font-size:' + s.fontSize + 'px;font-weight:600;">';
        mHtml += esc(mText).repeat(3);
        mHtml += '</div></div>';
        mHtml += '<style>@keyframes marquee{0%{transform:translateX(100%)}100%{transform:translateX(-100%)}}</style>';
        return mHtml;

      case 'teamgrid':
        var members = (c.members || '').split('\n');
        var tgHtml = '<div style="background:' + s.bg + ';padding:' + s.padding + 'px;">';
        tgHtml += '<div style="display:grid;grid-template-columns:repeat(' + s.columns + ',1fr);gap:' + s.gap + 'px;">';
        members.forEach(function (m) {
          var parts = m.split('|');
          var name = parts[0] || '';
          var role = parts[1] || '';
          var avatar = parts[2] || '';
          tgHtml += '<div style="text-align:center;padding:20px;background:white;border-radius:' + s.borderRadius + 'px;box-shadow:0 2px 8px rgba(0,0,0,.04);border:1px solid #f1f5f9;">';
          tgHtml += '<div style="width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,' + s.accentColor + ',' + s.accentColor + '40);display:flex;align-items:center;justify-content:center;margin:0 auto 10px;font-size:28px;">' + esc(avatar) + '</div>';
          tgHtml += '<div style="font-weight:700;font-size:14px;color:' + s.color + ';">' + esc(name.trim()) + '</div>';
          tgHtml += '<div style="font-size:12px;color:' + s.subtitleColor + ';margin-top:2px;">' + esc(role.trim()) + '</div>';
          tgHtml += '</div>';
        });
        tgHtml += '</div></div>';
        return tgHtml;

      case 'toc':
        var tocHtml = '<div style="background:' + s.bg + ';padding:' + s.padding + 'px;text-align:center;">';
        tocHtml += '<div style="font-size:' + s.titleSize + 'px;font-weight:800;color:' + s.color + ';margin-bottom:8px;" contenteditable="true" data-field="title">' + esc(c.title) + '</div>';
        if (c.subtitle) tocHtml += '<div style="font-size:' + (parseInt(s.fontSize) + 1) + 'px;color:' + s.accentColor + ';margin-bottom:20px;" contenteditable="true" data-field="subtitle">' + esc(c.subtitle) + '</div>';
        tocHtml += '<div style="text-align:right;max-width:400px;margin:0 auto;">';
        tocHtml += '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px dashed ' + s.accentColor + '40;"><span style="color:' + s.accentColor + ';font-weight:700;font-size:' + s.fontSize + 'px;">1</span><span style="color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(dsT('ds_toc_demo_1')) + '</span></div>';
        tocHtml += '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px dashed ' + s.accentColor + '40;"><span style="color:' + s.accentColor + ';font-weight:700;font-size:' + s.fontSize + 'px;">2</span><span style="color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(dsT('ds_toc_demo_2')) + '</span></div>';
        tocHtml += '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;"><span style="color:' + s.accentColor + ';font-weight:700;font-size:' + s.fontSize + 'px;">3</span><span style="color:' + s.color + ';font-size:' + s.fontSize + 'px;">' + esc(dsT('ds_toc_demo_3')) + '</span></div>';
        tocHtml += '</div></div>';
        return tocHtml;

      case 'linkbutton':
        var lbAlign = s.align || 'center';
        var href = (c.url || '').trim();
        if (href && !href.startsWith('http') && href !== '#') { href = 'https://' + href; }
        else if (!href) { href = '#'; }
        var lbHtml = '<div style="padding:' + s.padding + 'px;text-align:' + lbAlign + ';">';
        lbHtml += '<a href="' + esc(href) + '" target="_blank" style="display:inline-block;background:' + s.bg + ';color:' + s.color + ';font-size:' + s.fontSize + 'px;padding:14px 28px;border-radius:' + s.borderRadius + 'px;text-decoration:none;font-weight:700;min-width:' + s.width + 'px;text-align:center;box-shadow:0 4px 14px ' + s.bg + '40;transition:transform 0.2s;">';
        if (c.icon) lbHtml += '<span style="margin-left:8px;">' + esc(c.icon) + '</span>';
        lbHtml += esc(c.text);
        lbHtml += '</a></div>';
        return lbHtml;

      case 'callout':
        var coHtml = '<div style="background:' + s.bg + ';border-radius:' + s.borderRadius + 'px;padding:' + s.padding + 'px;border-right:4px solid ' + s.accentColor + ';display:flex;gap:16px;align-items:flex-start;">';
        if (c.icon) coHtml += '<div style="font-size:28px;flex-shrink:0;margin-top:2px;">' + esc(c.icon) + '</div>';
        coHtml += '<div>';
        coHtml += '<div style="font-weight:700;font-size:' + (parseInt(s.fontSize) + 2) + 'px;color:' + (s.titleColor || s.accentColor) + ';margin-bottom:6px;" contenteditable="true" data-field="title">' + esc(c.title) + '</div>';
        coHtml += '<div style="font-size:' + s.fontSize + 'px;color:' + s.color + ';line-height:1.7;" contenteditable="true" data-field="text">' + esc(c.text) + '</div>';
        coHtml += '</div></div>';
        return coHtml;

      case 'pattern':
        var patSvg = generatePatternSvg(c.patternType, s.color1, s.color2, parseFloat(s.opacity), parseInt(s.scale));
        var patBg = s.bgColor && s.bgColor !== 'transparent' ? 'background-color:' + s.bgColor + ';' : '';
        return '<div style="height:' + s.height + 'px;' + patBg + 'background-image:url(&quot;data:image/svg+xml,' + encodeURIComponent(patSvg) + '&quot;);background-repeat:repeat;background-size:' + s.scale + 'px ' + s.scale + 'px;"></div>';

      default:
        return '<div style="padding:16px;color:#94a3b8;">' + esc(dsT('ds_unknown_block')) + '</div>';
    }
  }

  function generatePatternSvg(type, c1, c2, opacity, size) {
    var s = size || 30;
    var o = opacity || 0.15;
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
        for (var i = 0; i < 6; i++) {
          var a = (Math.PI / 3) * i - Math.PI / 6;
          pts.push((cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1));
        }
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><polygon points="' + pts.join(' ') + '" fill="none" stroke="' + c1 + '" stroke-width="1" opacity="' + o + '"/></svg>';
      case 'zigzag':
        var q = s / 4;
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><polyline points="0,' + (s * 0.7) + ' ' + q + ',' + (s * 0.3) + ' ' + (q * 2) + ',' + (s * 0.7) + ' ' + (q * 3) + ',' + (s * 0.3) + ' ' + s + ',' + (s * 0.7) + '" fill="none" stroke="' + c1 + '" stroke-width="1.5" opacity="' + o + '"/></svg>';
      case 'circles':
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><circle cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + (s * 0.35) + '" fill="none" stroke="' + c1 + '" stroke-width="1" opacity="' + o + '"/><circle cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + (s * 0.15) + '" fill="' + c2 + '" opacity="' + (o * 0.5) + '"/></svg>';
      case 'confetti':
        var confSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (s * 2) + '" height="' + (s * 2) + '">';
        var seed = s * 7;
        for (var ci = 0; ci < 8; ci++) {
          var px = ((seed * (ci + 1) * 13) % (s * 2)).toFixed(1);
          var py = ((seed * (ci + 1) * 17) % (s * 2)).toFixed(1);
          var rot = ((seed * (ci + 1) * 23) % 360).toFixed(0);
          var color = ci % 2 === 0 ? c1 : c2;
          confSvg += '<rect x="' + px + '" y="' + py + '" width="' + (s * 0.15) + '" height="' + (s * 0.06) + '" rx="1" fill="' + color + '" opacity="' + o + '" transform="rotate(' + rot + ' ' + px + ' ' + py + ')"/>';
        }
        confSvg += '</svg>';
        return confSvg;
      default:
        return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '"><circle cx="' + (s / 2) + '" cy="' + (s / 2) + '" r="' + (s * 0.12) + '" fill="' + c1 + '" opacity="' + o + '"/></svg>';
    }
  }

  // =====================
  // PROPERTIES PANEL
  // =====================
  function showProps() {
    var propsEmpty = document.getElementById('propsEmpty');
    var propsContent = document.getElementById('propsContent');
    if (!selectedBlockId) {
      propsEmpty.style.display = '';
      propsContent.style.display = 'none';
      return;
    }
    propsEmpty.style.display = 'none';
    propsContent.style.display = '';

    var block = blocks.find(function (b) { return b.id === selectedBlockId; });
    if (!block) return;

    var blkKey = 'ds_blk_' + block.type;
    var typeTitle = dsT(blkKey);
    var html = '<div style="font-weight:700;font-size:13px;margin-bottom:12px;color:#818cf8;">' +
      typeTitle + '</div>';

    var contentFields = getContentFields(block.type);
    contentFields.forEach(function (f) {
      html += renderPropField(f, block.content[f.key], 'content', block);
    });

    var styleFields = getStyleFields(block.type);
    if (styleFields.length) {
      html += '<div style="font-size:11px;font-weight:700;color:#64748b;margin:14px 0 6px;padding-top:10px;border-top:1px solid #334155;">' + esc(dsT('ds_styling_section')) + '</div>';
      styleFields.forEach(function (f) {
        html += renderPropField(f, block.style[f.key], 'style', block);
      });
    }

    html += '<button class="ds-delete-block" id="propDeleteBlock"><i class="bi bi-trash3"></i> ' + esc(dsT('ds_delete_block')) + '</button>';
    propsContent.innerHTML = html;

    // Standard inputs (text, color, range, select)
    propsContent.querySelectorAll('input[data-prop-key], select[data-prop-key], textarea[data-prop-key]').forEach(function (input) {
      if (input.closest('.ds-itemlist, .ds-iconlist, .ds-pairlist, .ds-tableinput, .ds-memberlist')) return;
      input.addEventListener('input', function () {
        var category = input.dataset.propCat;
        var key = input.dataset.propKey;
        block[category][key] = input.type === 'checkbox' ? input.checked : input.value;
        renderCanvasSoon();
        saveBlocks();
        pushHistorySoon();
      });
    });

    // File input
    var imgInput = propsContent.querySelector('[data-file-upload]');
    if (imgInput) {
      imgInput.addEventListener('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          block.content.src = reader.result;
          renderCanvasSoon();
          saveBlocks();
          pushHistorySoon();
        };
        reader.readAsDataURL(file);
      });
    }

    // ── Interactive list (itemlist) ──
    propsContent.querySelectorAll('.ds-itemlist').forEach(function (listEl) {
      var key = listEl.dataset.propKey;
      var cat = listEl.dataset.propCat;
      var sep = listEl.dataset.sep || '|';

      function syncList() {
        var inputs = listEl.querySelectorAll('.ds-itemlist-input');
        var vals = [];
        inputs.forEach(function (inp) { if (inp.value.trim()) vals.push(inp.value.trim()); });
        block[cat][key] = vals.join(sep);
        renderCanvasSoon();
        saveBlocks();
        pushHistorySoon();
      }

      listEl.querySelectorAll('.ds-itemlist-input').forEach(function (inp) {
        inp.addEventListener('input', syncList);
      });
      listEl.querySelectorAll('.ds-itemlist-remove').forEach(function (btn) {
        btn.addEventListener('click', function () {
          btn.closest('.ds-itemlist-row').remove();
          // Re-number
          listEl.querySelectorAll('.ds-itemlist-row').forEach(function (row, i) {
            row.querySelector('.ds-itemlist-num').textContent = i + 1;
            row.querySelector('.ds-itemlist-input').dataset.idx = i;
          });
          syncList();
        });
      });
      listEl.querySelector('.ds-itemlist-add').addEventListener('click', function () {
        var count = listEl.querySelectorAll('.ds-itemlist-row').length;
        var phLk = listEl.getAttribute('data-ph-lk');
        var phAttr = phLk ? ' placeholder="' + esc(dsT(phLk)) + '"' : '';
        var row = document.createElement('div');
        row.className = 'ds-itemlist-row';
        row.innerHTML = '<span class="ds-itemlist-num">' + (count + 1) + '</span>' +
          '<input type="text" class="ds-itemlist-input" value="" data-idx="' + count + '"' + phAttr + '>' +
          '<button class="ds-itemlist-remove" data-idx="' + count + '" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        listEl.insertBefore(row, listEl.querySelector('.ds-itemlist-add'));
        row.querySelector('.ds-itemlist-input').addEventListener('input', syncList);
        row.querySelector('.ds-itemlist-remove').addEventListener('click', function () {
          row.remove();
          listEl.querySelectorAll('.ds-itemlist-row').forEach(function (r, i) {
            r.querySelector('.ds-itemlist-num').textContent = i + 1;
          });
          syncList();
        });
        row.querySelector('.ds-itemlist-input').focus();
      });
    });

    // ── Icon list (iconlist) ──
    propsContent.querySelectorAll('.ds-iconlist').forEach(function (listEl) {
      var key = listEl.dataset.propKey;
      var cat = listEl.dataset.propCat;
      var sep = listEl.dataset.sep || '|';

      function syncIconList() {
        var rows = listEl.querySelectorAll('.ds-iconlist-row');
        var vals = [];
        rows.forEach(function (row) {
          var icon = row.querySelector('.ds-iconlist-icon').value.trim();
          var text = row.querySelector('.ds-iconlist-text').value.trim();
          if (icon || text) vals.push((icon ? icon + ' ' : '') + text);
        });
        block[cat][key] = vals.join(sep);
        renderCanvasSoon();
        saveBlocks();
        pushHistorySoon();
      }

      listEl.querySelectorAll('.ds-iconlist-icon, .ds-iconlist-text').forEach(function (inp) {
        inp.addEventListener('input', syncIconList);
      });
      listEl.querySelectorAll('.ds-itemlist-remove').forEach(function (btn) {
        btn.addEventListener('click', function () {
          btn.closest('.ds-iconlist-row').remove();
          syncIconList();
        });
      });
      listEl.querySelector('.ds-itemlist-add').addEventListener('click', function () {
        var iconPhLk = listEl.getAttribute('data-icon-ph-lk') || 'ds_ph_icon';
        var textPhLk = listEl.getAttribute('data-text-ph-lk') || 'ds_ph_text';
        var row = document.createElement('div');
        row.className = 'ds-iconlist-row';
        row.innerHTML = '<input type="text" class="ds-iconlist-icon" value="" placeholder="' + esc(dsT(iconPhLk)) + '">' +
          '<input type="text" class="ds-iconlist-text" value="" placeholder="' + esc(dsT(textPhLk)) + '">' +
          '<button class="ds-itemlist-remove" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        listEl.insertBefore(row, listEl.querySelector('.ds-itemlist-add'));
        row.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', syncIconList); });
        row.querySelector('.ds-itemlist-remove').addEventListener('click', function () { row.remove(); syncIconList(); });
        row.querySelector('.ds-iconlist-icon').focus();
      });
    });

    // ── Pair list (pairlist - accordion) ──
    propsContent.querySelectorAll('.ds-pairlist').forEach(function (listEl) {
      var key = listEl.dataset.propKey;
      var cat = listEl.dataset.propCat;
      var sep = listEl.dataset.sep || '|';
      var keySep = listEl.dataset.keysep || '=';

      function syncPairList() {
        var rows = listEl.querySelectorAll('.ds-pairlist-row');
        var vals = [];
        rows.forEach(function (row) {
          var k = row.querySelector('.ds-pairlist-key').value.trim();
          var v = row.querySelector('.ds-pairlist-value').value.trim();
          if (k || v) vals.push(k + keySep + v);
        });
        block[cat][key] = vals.join(sep);
        renderCanvasSoon();
        saveBlocks();
        pushHistorySoon();
      }

      listEl.querySelectorAll('.ds-pairlist-key, .ds-pairlist-value').forEach(function (inp) {
        inp.addEventListener('input', syncPairList);
      });
      listEl.querySelectorAll('.ds-itemlist-remove').forEach(function (btn) {
        btn.addEventListener('click', function () {
          btn.closest('.ds-pairlist-row').remove();
          syncPairList();
        });
      });
      listEl.querySelector('.ds-itemlist-add').addEventListener('click', function () {
        var pkLk = listEl.getAttribute('data-key-ph-lk') || 'ds_pair_key';
        var pvLk = listEl.getAttribute('data-val-ph-lk') || 'ds_pair_value';
        var row = document.createElement('div');
        row.className = 'ds-pairlist-row';
        row.innerHTML = '<div class="ds-pairlist-fields">' +
          '<input type="text" class="ds-pairlist-key" value="" placeholder="' + esc(dsT(pkLk)) + '">' +
          '<textarea class="ds-pairlist-value" placeholder="' + esc(dsT(pvLk)) + '"></textarea></div>' +
          '<button class="ds-itemlist-remove" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        listEl.insertBefore(row, listEl.querySelector('.ds-itemlist-add'));
        row.querySelectorAll('input, textarea').forEach(function (i) { i.addEventListener('input', syncPairList); });
        row.querySelector('.ds-itemlist-remove').addEventListener('click', function () { row.remove(); syncPairList(); });
        row.querySelector('.ds-pairlist-key').focus();
      });
    });

    // ── Table input ──
    propsContent.querySelectorAll('.ds-tableinput').forEach(function (tableEl) {
      var hKey = tableEl.dataset.headersKey;
      var rKey = tableEl.dataset.rowsKey;

      function getColCount() {
        return tableEl.querySelectorAll('.ds-table-header-cell').length;
      }

      function syncTable() {
        var headers = [];
        tableEl.querySelectorAll('.ds-table-header-cell').forEach(function (inp) {
          headers.push(inp.value.trim() || '');
        });
        block.content[hKey] = headers.join('|');

        var rows = [];
        var dataRows = tableEl.querySelectorAll('.ds-table-data-row');
        dataRows.forEach(function (row) {
          var cells = [];
          row.querySelectorAll('.ds-table-data-cell').forEach(function (cell) {
            cells.push(cell.value.trim() || '');
          });
          rows.push(cells.join('|'));
        });
        block.content[rKey] = rows.join('\n');
        renderCanvasSoon();
        saveBlocks();
        pushHistorySoon();
      }

      tableEl.querySelectorAll('.ds-table-header-cell, .ds-table-data-cell').forEach(function (inp) {
        inp.addEventListener('input', syncTable);
      });

      // Remove row
      tableEl.querySelectorAll('.ds-table-remove-row').forEach(function (btn) {
        btn.addEventListener('click', function () {
          btn.closest('.ds-table-data-row').remove();
          syncTable();
        });
      });

      // Add column
      var addColBtn = tableEl.querySelector('.ds-table-add-col');
      if (addColBtn) {
        addColBtn.addEventListener('click', function () {
          var newIdx = getColCount();
          // Add header cell
          var headerInput = document.createElement('input');
          headerInput.type = 'text'; headerInput.className = 'ds-table-header-cell';
          headerInput.dataset.col = newIdx; headerInput.placeholder = dsT('ds_table_col_ph', { n: newIdx + 1 });
          headerInput.addEventListener('input', syncTable);
          addColBtn.parentNode.insertBefore(headerInput, addColBtn);
          // Add cell to each data row
          tableEl.querySelectorAll('.ds-table-data-row').forEach(function (row) {
            var cell = document.createElement('input');
            cell.type = 'text'; cell.className = 'ds-table-data-cell';
            cell.dataset.row = row.dataset.row; cell.dataset.col = newIdx;
            cell.placeholder = dsT('ds_ph_cell');
            cell.addEventListener('input', syncTable);
            row.insertBefore(cell, row.querySelector('.ds-table-remove-row'));
          });
          syncTable();
        });
      }

      // Add row
      var addRowBtn = tableEl.querySelector('.ds-table-add-row');
      if (addRowBtn) {
        addRowBtn.addEventListener('click', function () {
          var colCount = getColCount();
          var rowCount = tableEl.querySelectorAll('.ds-table-data-row').length;
          var row = document.createElement('div');
          row.className = 'ds-table-data-row';
          row.dataset.row = rowCount;
          var cellsHtml = '';
          for (var c = 0; c < colCount; c++) {
            cellsHtml += '<input type="text" class="ds-table-data-cell" value="" data-row="' + rowCount + '" data-col="' + c + '" placeholder="' + esc(dsT('ds_ph_cell')) + '">';
          }
          cellsHtml += '<button class="ds-itemlist-remove ds-table-remove-row" data-row="' + rowCount + '" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
          row.innerHTML = cellsHtml;
          row.querySelectorAll('.ds-table-data-cell').forEach(function (inp) { inp.addEventListener('input', syncTable); });
          row.querySelector('.ds-table-remove-row').addEventListener('click', function () { row.remove(); syncTable(); });
          addRowBtn.parentNode.insertBefore(row, addRowBtn);
          syncTable();
        });
      }
    });

    // ── Member list (teamgrid) ──
    propsContent.querySelectorAll('.ds-memberlist').forEach(function (listEl) {
      var key = listEl.dataset.propKey;
      var cat = listEl.dataset.propCat;

      function syncMembers() {
        var rows = listEl.querySelectorAll('.ds-member-row');
        var vals = [];
        rows.forEach(function (row) {
          var name = row.querySelector('.ds-member-name').value.trim();
          var role = row.querySelector('.ds-member-role').value.trim();
          var avatar = row.querySelector('.ds-member-avatar').value.trim();
          if (name || role || avatar) vals.push(name + '|' + role + '|' + avatar);
        });
        block[cat][key] = vals.join('\n');
        renderCanvasSoon();
        saveBlocks();
        pushHistorySoon();
      }

      listEl.querySelectorAll('.ds-member-name, .ds-member-role, .ds-member-avatar').forEach(function (inp) {
        inp.addEventListener('input', syncMembers);
      });
      listEl.querySelectorAll('.ds-itemlist-remove').forEach(function (btn) {
        btn.addEventListener('click', function () {
          btn.closest('.ds-member-row').remove();
          syncMembers();
        });
      });
      listEl.querySelector('.ds-itemlist-add').addEventListener('click', function () {
        var row = document.createElement('div');
        row.className = 'ds-member-row';
        row.innerHTML = '<input type="text" class="ds-member-avatar" value="" placeholder="' + esc(dsT('ds_ph_emoji')) + '">' +
          '<div class="ds-member-fields">' +
          '<input type="text" class="ds-member-name" value="" placeholder="' + esc(dsT('ds_p_name')) + '">' +
          '<input type="text" class="ds-member-role" value="" placeholder="' + esc(dsT('ds_p_role')) + '">' +
          '</div>' +
          '<button class="ds-itemlist-remove" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        listEl.insertBefore(row, listEl.querySelector('.ds-itemlist-add'));
        row.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', syncMembers); });
        row.querySelector('.ds-itemlist-remove').addEventListener('click', function () { row.remove(); syncMembers(); });
        row.querySelector('.ds-member-name').focus();
      });
    });

    document.getElementById('propDeleteBlock').addEventListener('click', function () {
      removeBlock(block.id);
    });
  }

  function getContentFields(type) {
    switch (type) {
      case 'hero': return [
        { key: 'title', lk: 'ds_p_title', type: 'text' },
        { key: 'subtitle', lk: 'ds_p_subtitle', type: 'text' }
      ];
      case 'badge': return [{ key: 'text', lk: 'ds_p_text', type: 'text' }];
      case 'stats': return [{ key: 'items', lk: 'ds_p_stats_content', type: 'text', hintLk: 'ds_p_stats_hint' }];
      case 'divider': return [{ key: 'type', lk: 'ds_p_kind', type: 'select', options: [{ v: 'line', lk: 'ds_div_solid' }, { v: 'dashed', lk: 'ds_div_dashed' }, { v: 'dotted', lk: 'ds_div_dotted' }] }];
      case 'text': return [{ key: 'text', lk: 'ds_p_text', type: 'textarea' }];
      case 'image': return [
        { key: 'src', lk: 'ds_p_upload', type: 'file' },
        { key: 'alt', lk: 'ds_p_alt', type: 'text' }
      ];
      case 'brand': return [{ key: 'text', lk: 'ds_p_text', type: 'text' }];
      case 'spacer': return [];
      case 'icontext': return [
        { key: 'icon', lk: 'ds_p_icon_emoji', type: 'text' },
        { key: 'text', lk: 'ds_p_text', type: 'text' }
      ];
      case 'cta': return [
        { key: 'text', lk: 'ds_p_btn_label', type: 'text' },
        { key: 'url', lk: 'ds_p_link', type: 'text' }
      ];
      case 'customhtml': return [{ key: 'html', lk: 'ds_p_html', type: 'textarea' }];
      case 'gradienthero': return [
        { key: 'title', lk: 'ds_p_title', type: 'text' },
        { key: 'subtitle', lk: 'ds_p_subtitle', type: 'text' }
      ];
      case 'featuregrid': return [{ key: 'items', lk: 'ds_p_items', type: 'itemlist', sep: '|', placeholderLk: 'ds_ph_new_item' }];
      case 'quote': return [
        { key: 'text', lk: 'ds_p_quote', type: 'textarea' },
        { key: 'author', lk: 'ds_p_author', type: 'text' }
      ];
      case 'progress': return [
        { key: 'label', lk: 'ds_p_title', type: 'text' },
        { key: 'value', lk: 'ds_p_percent', type: 'text' }
      ];
      case 'sociallinks': return [{ key: 'items', lk: 'ds_p_links', type: 'itemlist', sep: '|', placeholderLk: 'ds_ph_new_link' }];
      case 'twocol': return [
        { key: 'right', lk: 'ds_p_col_right', type: 'textarea' },
        { key: 'left', lk: 'ds_p_col_left', type: 'textarea' }
      ];
      case 'alert': return [
        { key: 'text', lk: 'ds_p_text', type: 'textarea' },
        { key: 'type', lk: 'ds_p_kind', type: 'select', options: [{ v: 'info', lk: 'ds_alert_info' }, { v: 'warning', lk: 'ds_alert_warn' }, { v: 'success', lk: 'ds_alert_success' }, { v: 'error', lk: 'ds_alert_error' }] }
      ];
      case 'checklist': return [{ key: 'items', lk: 'ds_p_list_items', type: 'itemlist', sep: '|', placeholderLk: 'ds_ph_new_item' }];
      case 'timeline': return [{ key: 'items', lk: 'ds_p_events', type: 'itemlist', sep: '|', placeholderLk: 'ds_ph_new_event' }];
      case 'testimonial': return [
        { key: 'text', lk: 'ds_p_testimonial', type: 'textarea' },
        { key: 'author', lk: 'ds_p_name', type: 'text' },
        { key: 'role', lk: 'ds_p_role', type: 'text' },
        { key: 'avatar', lk: 'ds_p_icon_emoji', type: 'text' }
      ];
      case 'numberedlist': return [{ key: 'items', lk: 'ds_p_items', type: 'itemlist', sep: '|', placeholderLk: 'ds_ph_new_item' }];
      case 'iconsgrid': return [{ key: 'items', lk: 'ds_p_items', type: 'iconlist', sep: '|', placeholderLk: 'ds_ph_text', iconPlaceholderLk: 'ds_ph_icon' }];
      case 'codeblock': return [
        { key: 'code', lk: 'ds_p_code', type: 'textarea' },
        { key: 'lang', lk: 'ds_p_syntax', type: 'text' }
      ];
      case 'accordion': return [{ key: 'items', lk: 'ds_p_faq', type: 'pairlist', sep: '|', keySep: '=', keyLabelLk: 'ds_pair_key', valueLabelLk: 'ds_pair_value' }];
      case 'ribbon': return [
        { key: 'text', lk: 'ds_p_headline', type: 'text' },
        { key: 'subtitle', lk: 'ds_p_tagline', type: 'text' }
      ];
      case 'stepsoverview': return [{ key: 'items', lk: 'ds_p_steps_field', type: 'iconlist', sep: '|', placeholderLk: 'ds_ph_step_name', iconPlaceholderLk: 'ds_ph_emoji' }];
      case 'qrcode': return [
        { key: 'url', lk: 'ds_p_url_or_text', type: 'text' },
        { key: 'label', lk: 'ds_p_caption', type: 'text' }
      ];
      case 'pricing': return [
        { key: 'plan', lk: 'ds_p_plan', type: 'text' },
        { key: 'price', lk: 'ds_p_price', type: 'text' },
        { key: 'period', lk: 'ds_p_period', type: 'text' },
        { key: 'features', lk: 'ds_p_features', type: 'itemlist', sep: '|', placeholderLk: 'ds_ph_new_feature' },
        { key: 'cta', lk: 'ds_p_btn_label', type: 'text' }
      ];
      case 'videoEmbed': return [
        { key: 'url', lk: 'ds_p_video_url', type: 'text' },
        { key: 'title', lk: 'ds_p_title', type: 'text' }
      ];
      case 'tableblock': return [
        { key: '_table', lk: 'ds_p_table', type: 'tableinput', headersKey: 'headers', rowsKey: 'rows' }
      ];
      case 'marquee': return [
        { key: 'text', lk: 'ds_p_text', type: 'text' }
      ];
      case 'teamgrid': return [
        { key: 'members', lk: 'ds_p_team', type: 'memberlist' }
      ];
      case 'toc': return [
        { key: 'title', lk: 'ds_p_toc_title', type: 'text' },
        { key: 'subtitle', lk: 'ds_p_toc_sub', type: 'text' }
      ];
      case 'linkbutton': return [
        { key: 'text', lk: 'ds_p_btn_label', type: 'text' },
        { key: 'url', lk: 'ds_p_link', type: 'text' },
        { key: 'icon', lk: 'ds_p_icon_emoji', type: 'text' }
      ];
      case 'callout': return [
        { key: 'title', lk: 'ds_p_title', type: 'text' },
        { key: 'text', lk: 'ds_p_text', type: 'textarea' },
        { key: 'icon', lk: 'ds_p_icon_emoji', type: 'text' }
      ];
      case 'pattern': return [
        { key: 'patternType', lk: 'ds_p_pattern', type: 'select', options: [
          { v: 'dots', lk: 'pat_dots' }, { v: 'grid', lk: 'pat_grid' }, { v: 'diagonal', lk: 'pat_diagonal' },
          { v: 'waves', lk: 'pat_waves' }, { v: 'diamonds', lk: 'pat_diamonds' }, { v: 'triangles', lk: 'pat_triangles' },
          { v: 'crosses', lk: 'pat_crosses' }, { v: 'hexagons', lk: 'pat_hexagons' }, { v: 'zigzag', lk: 'pat_zigzag' },
          { v: 'circles', lk: 'pat_circles' }, { v: 'confetti', lk: 'pat_confetti' }
        ]}
      ];
      default: return [];
    }
  }

  var alignOpts = [{ v: 'center', lk: 'ds_align_center' }, { v: 'right', lk: 'ds_align_right' }, { v: 'left', lk: 'ds_align_left' }];
  var colOpts = [{ v: '2', lk: '2' }, { v: '3', lk: '3' }, { v: '4', lk: '4' }];

  function getStyleFields(type) {
    var common = [
      { key: 'padding', lk: 'ds_s_padding', type: 'range', min: 0, max: 80 }
    ];
    switch (type) {
      case 'hero': return [
        { key: 'bg', lk: 'ds_s_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'subtitleColor', lk: 'ds_s_subtitle_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_title_size', type: 'range', min: 16, max: 60 },
        { key: 'subtitleSize', lk: 'ds_s_subtitle_size', type: 'range', min: 10, max: 30 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'badge': return [
        { key: 'bg', lk: 'ds_s_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 30 },
        ...common
      ];
      case 'stats': return [
        { key: 'color', lk: 'ds_s_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        ...common
      ];
      case 'divider': return [
        { key: 'color', lk: 'ds_s_color', type: 'color' },
        { key: 'thickness', lk: 'ds_s_thickness', type: 'range', min: 1, max: 8 },
        { key: 'width', lk: 'ds_s_width_pct', type: 'range', min: 20, max: 100 },
        ...common
      ];
      case 'text': return [
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 36 },
        { key: 'lineHeight', lk: 'ds_s_line_height', type: 'select', options: [{ v: '1.2', lk: 'ds_lh_tight' }, { v: '1.5', lk: 'ds_lh_normal' }, { v: '1.7', lk: 'ds_lh_comfy' }, { v: '2', lk: 'ds_lh_loose' }] },
        { key: 'fontWeight', lk: 'ds_s_font_weight', type: 'select', options: [{ v: '300', lk: 'ds_fw_light' }, { v: '400', lk: 'ds_fw_regular' }, { v: '600', lk: 'ds_fw_semibold' }, { v: '700', lk: 'ds_fw_bold' }, { v: '800', lk: 'ds_fw_extrabold' }] },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'image': return [
        { key: 'width', lk: 'ds_s_width_pct', type: 'range', min: 20, max: 100 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 30 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'brand': return [
        { key: 'color', lk: 'ds_s_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'spacer': return [
        { key: 'height', lk: 'ds_s_height', type: 'range', min: 10, max: 120 }
      ];
      case 'icontext': return [
        { key: 'color', lk: 'ds_s_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 30 },
        { key: 'iconSize', lk: 'ds_s_icon_size', type: 'range', min: 16, max: 60 },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 4, max: 30 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'cta': return [
        { key: 'bg', lk: 'ds_s_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 12, max: 24 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 30 },
        { key: 'width', lk: 'ds_s_width_px', type: 'range', min: 100, max: 500 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'customhtml': return [...common];
      case 'gradienthero': return [
        { key: 'gradFrom', lk: 'ds_s_grad_from', type: 'color' },
        { key: 'gradTo', lk: 'ds_s_grad_to', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'subtitleColor', lk: 'ds_s_subtitle_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_title_size', type: 'range', min: 20, max: 60 },
        { key: 'subtitleSize', lk: 'ds_s_subtitle_size', type: 'range', min: 10, max: 30 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'featuregrid': return [
        { key: 'bg', lk: 'ds_s_bg', type: 'color' },
        { key: 'itemBg', lk: 'ds_s_item_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'columns', lk: 'ds_s_columns', type: 'select', options: colOpts },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 4, max: 30 },
        { key: 'itemRadius', lk: 'ds_s_item_radius', type: 'range', min: 0, max: 20 },
        ...common
      ];
      case 'quote': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'authorColor', lk: 'ds_s_author_color', type: 'color' },
        { key: 'borderColor', lk: 'ds_s_border_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 12, max: 30 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'progress': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'barColor', lk: 'ds_s_bar_color', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'height', lk: 'ds_s_bar_height', type: 'range', min: 4, max: 24 },
        { key: 'radius', lk: 'ds_s_radius', type: 'range', min: 0, max: 16 },
        ...common
      ];
      case 'sociallinks': return [
        { key: 'color', lk: 'ds_s_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 20 },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 4, max: 20 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'twocol': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'colBg', lk: 'ds_s_col_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 4, max: 40 },
        { key: 'colRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 20 },
        { key: 'colPadding', lk: 'ds_s_col_pad', type: 'range', min: 8, max: 40 },
        ...common
      ];
      case 'alert': return [
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 20 },
        ...common
      ];
      case 'checklist': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'checkColor', lk: 'ds_s_check_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        ...common
      ];
      case 'timeline': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'lineColor', lk: 'ds_s_line_color', type: 'color' },
        { key: 'dotColor', lk: 'ds_s_dot_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        ...common
      ];
      case 'testimonial': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'authorColor', lk: 'ds_s_name_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 12, max: 24 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 30 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'numberedlist': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'numBg', lk: 'ds_s_num_bg', type: 'color' },
        { key: 'numColor', lk: 'ds_s_num_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 4, max: 24 },
        ...common
      ];
      case 'iconsgrid': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'itemBg', lk: 'ds_s_col_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'iconSize', lk: 'ds_s_icon_size', type: 'range', min: 16, max: 60 },
        { key: 'columns', lk: 'ds_s_columns', type: 'select', options: colOpts },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 4, max: 24 },
        { key: 'itemRadius', lk: 'ds_s_item_radius', type: 'range', min: 0, max: 24 },
        ...common
      ];
      case 'codeblock': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_code_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 20 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 20 },
        ...common
      ];
      case 'accordion': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'headerBg', lk: 'ds_s_header_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'accentColor', lk: 'ds_s_accent', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 20 },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 4, max: 20 },
        ...common
      ];
      case 'ribbon': return [
        { key: 'gradFrom', lk: 'ds_s_grad_from', type: 'color' },
        { key: 'gradTo', lk: 'ds_s_grad_to', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'subtitleColor', lk: 'ds_s_subtitle_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_title_size', type: 'range', min: 12, max: 36 },
        { key: 'subtitleSize', lk: 'ds_s_subtitle_size', type: 'range', min: 10, max: 20 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'stepsoverview': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'accentColor', lk: 'ds_s_accent', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 20 },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 8, max: 30 },
        ...common
      ];
      case 'qrcode': return [
        { key: 'size', lk: 'ds_s_qr_size', type: 'range', min: 80, max: 300 },
        { key: 'fg', lk: 'ds_s_qr_fg', type: 'color' },
        { key: 'bg', lk: 'ds_s_bg', type: 'color' },
        { key: 'labelColor', lk: 'ds_s_label_color', type: 'color' },
        { key: 'labelSize', lk: 'ds_s_label_size', type: 'range', min: 10, max: 20 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'pricing': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'accentColor', lk: 'ds_s_accent', type: 'color' },
        { key: 'borderColor', lk: 'ds_s_border_color', type: 'color' },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 30 },
        { key: 'featured', lk: 'ds_s_featured', type: 'select', options: [{ v: 'false', lk: 'ds_no' }, { v: 'true', lk: 'ds_yes' }] },
        ...common
      ];
      case 'videoEmbed': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 30 },
        { key: 'maxWidth', lk: 'ds_s_max_width', type: 'range', min: 300, max: 900 },
        { key: 'aspectRatio', lk: 'ds_s_aspect', type: 'range', min: 40, max: 80 },
        ...common
      ];
      case 'tableblock': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'headerBg', lk: 'ds_s_header_bg', type: 'color' },
        { key: 'headerColor', lk: 'ds_s_header_text', type: 'color' },
        { key: 'borderColor', lk: 'ds_s_border_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 20 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 20 },
        ...common
      ];
      case 'marquee': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 30 },
        { key: 'speed', lk: 'ds_s_speed', type: 'range', min: 5, max: 60 },
        ...common
      ];
      case 'teamgrid': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'subtitleColor', lk: 'ds_s_role_color', type: 'color' },
        { key: 'accentColor', lk: 'ds_s_accent', type: 'color' },
        { key: 'columns', lk: 'ds_s_columns', type: 'select', options: colOpts },
        { key: 'gap', lk: 'ds_s_gap', type: 'range', min: 8, max: 40 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 30 },
        ...common
      ];
      case 'toc': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'accentColor', lk: 'ds_s_accent', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'titleSize', lk: 'ds_s_heading_size', type: 'range', min: 16, max: 48 },
        ...common
      ];
      case 'linkbutton': return [
        { key: 'bg', lk: 'ds_s_bg', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 12, max: 24 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 30 },
        { key: 'width', lk: 'ds_s_width_px', type: 'range', min: 100, max: 500 },
        { key: 'align', lk: 'ds_s_align', type: 'select', options: alignOpts },
        ...common
      ];
      case 'callout': return [
        { key: 'bg', lk: 'ds_s_panel_bg', type: 'color' },
        { key: 'accentColor', lk: 'ds_s_accent', type: 'color' },
        { key: 'color', lk: 'ds_s_text', type: 'color' },
        { key: 'titleColor', lk: 'ds_s_title_color', type: 'color' },
        { key: 'fontSize', lk: 'ds_s_size', type: 'range', min: 10, max: 24 },
        { key: 'borderRadius', lk: 'ds_s_radius', type: 'range', min: 0, max: 24 },
        ...common
      ];
      case 'pattern': return [
        { key: 'color1', lk: 'ds_s_pattern_c1', type: 'color' },
        { key: 'color2', lk: 'ds_s_pattern_c2', type: 'color' },
        { key: 'bgColor', lk: 'ds_s_bg', type: 'color' },
        { key: 'opacity', lk: 'ds_s_opacity', type: 'range', min: 5, max: 100 },
        { key: 'scale', lk: 'ds_s_pattern_scale', type: 'range', min: 10, max: 80 },
        { key: 'height', lk: 'ds_s_pattern_height', type: 'range', min: 20, max: 300 }
      ];
      default: return common;
    }
  }

  function renderPropField(field, value, category, block) {
    var html = '<div class="ds-prop-group">';
    html += '<label class="ds-prop-label">' + esc(dsT(field.lk)) + '</label>';
    if (field.hintLk) {
      html += '<small style="display:block;color:#64748b;font-size:10px;margin:-2px 0 4px;">' + esc(dsT(field.hintLk)) + '</small>';
    }

    if (field.type === 'text') {
      html += '<input type="text" class="ds-prop-input" value="' + esc(value || '') + '" data-prop-key="' + field.key + '" data-prop-cat="' + category + '">';
    } else if (field.type === 'textarea') {
      html += '<textarea class="ds-prop-textarea" data-prop-key="' + field.key + '" data-prop-cat="' + category + '">' + esc(value || '') + '</textarea>';
    } else if (field.type === 'color') {
      var colorVal = (value || '#000000');
      if (colorVal.length > 7) colorVal = colorVal.substring(0, 7);
      if (!/^#[0-9a-fA-F]{6}$/.test(colorVal)) colorVal = '#000000';
      html += '<input type="color" class="ds-prop-color" value="' + colorVal + '" data-prop-key="' + field.key + '" data-prop-cat="' + category + '">';
    } else if (field.type === 'range') {
      html += '<div class="ds-prop-row"><input type="range" class="ds-prop-range" min="' + (field.min || 0) + '" max="' + (field.max || 100) + '" value="' + (value || 0) + '" data-prop-key="' + field.key + '" data-prop-cat="' + category + '"><span style="font-size:11px;color:#94a3b8;min-width:30px;text-align:center;">' + (value || 0) + '</span></div>';
    } else if (field.type === 'select') {
      html += '<select class="ds-prop-select" data-prop-key="' + field.key + '" data-prop-cat="' + category + '">';
      (field.options || []).forEach(function (opt) {
        var optLabel = opt.lk ? dsT(opt.lk) : (opt.l || '');
        html += '<option value="' + esc(opt.v) + '"' + (String(value) === String(opt.v) ? ' selected' : '') + '>' + esc(optLabel) + '</option>';
      });
      html += '</select>';
    } else if (field.type === 'file') {
      html += '<input type="file" accept="image/*" class="ds-prop-input" data-file-upload="true" style="padding:4px;">';

    } else if (field.type === 'itemlist') {
      var items = (value || '').split(field.sep || '|').filter(function (s) { return s.trim(); });
      var phLk = field.placeholderLk || '';
      html += '<div class="ds-itemlist" data-prop-key="' + field.key + '" data-prop-cat="' + category + '" data-sep="' + (field.sep || '|') + '" data-ph-lk="' + esc(phLk) + '">';
      items.forEach(function (item, idx) {
        html += '<div class="ds-itemlist-row">';
        html += '<span class="ds-itemlist-num">' + (idx + 1) + '</span>';
        html += '<input type="text" class="ds-itemlist-input" value="' + esc(item.trim()) + '" data-idx="' + idx + '"' + (phLk ? ' placeholder="' + esc(dsT(phLk)) + '"' : '') + '>';
        html += '<button class="ds-itemlist-remove" data-idx="' + idx + '" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add"><i class="bi bi-plus-lg"></i> ' + esc(dsT('ds_btn_add')) + '</button>';
      html += '</div>';

    } else if (field.type === 'iconlist') {
      var iconItems = (value || '').split(field.sep || '|').filter(function (s) { return s.trim(); });
      var iconPhLk = field.iconPlaceholderLk || 'ds_ph_icon';
      var textPhLk = field.placeholderLk || 'ds_ph_text';
      html += '<div class="ds-iconlist" data-prop-key="' + field.key + '" data-prop-cat="' + category + '" data-sep="' + (field.sep || '|') + '" data-icon-ph-lk="' + esc(iconPhLk) + '" data-text-ph-lk="' + esc(textPhLk) + '">';
      iconItems.forEach(function (item, idx) {
        var parts = item.trim().split(' ');
        var icon = parts.length > 1 ? parts[0] : '';
        var text = parts.length > 1 ? parts.slice(1).join(' ') : item.trim();
        html += '<div class="ds-iconlist-row">';
        html += '<input type="text" class="ds-iconlist-icon" value="' + esc(icon) + '" data-idx="' + idx + '" placeholder="' + esc(dsT(iconPhLk)) + '">';
        html += '<input type="text" class="ds-iconlist-text" value="' + esc(text) + '" data-idx="' + idx + '" placeholder="' + esc(dsT(textPhLk)) + '">';
        html += '<button class="ds-itemlist-remove" data-idx="' + idx + '" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add"><i class="bi bi-plus-lg"></i> ' + esc(dsT('ds_btn_add')) + '</button>';
      html += '</div>';

    } else if (field.type === 'pairlist') {
      var pairItems = (value || '').split(field.sep || '|').filter(function (s) { return s.trim(); });
      var pkLk = field.keyLabelLk || 'ds_pair_key';
      var pvLk = field.valueLabelLk || 'ds_pair_value';
      html += '<div class="ds-pairlist" data-prop-key="' + field.key + '" data-prop-cat="' + category + '" data-sep="' + (field.sep || '|') + '" data-keysep="' + (field.keySep || '=') + '" data-key-ph-lk="' + esc(pkLk) + '" data-val-ph-lk="' + esc(pvLk) + '">';
      pairItems.forEach(function (item, idx) {
        var parts = item.split(field.keySep || '=');
        var k = parts[0] || '';
        var v = parts.slice(1).join(field.keySep || '=') || '';
        html += '<div class="ds-pairlist-row">';
        html += '<div class="ds-pairlist-fields">';
        html += '<input type="text" class="ds-pairlist-key" value="' + esc(k.trim()) + '" data-idx="' + idx + '" placeholder="' + esc(dsT(pkLk)) + '">';
        html += '<textarea class="ds-pairlist-value" data-idx="' + idx + '" placeholder="' + esc(dsT(pvLk)) + '">' + esc(v.trim()) + '</textarea>';
        html += '</div>';
        html += '<button class="ds-itemlist-remove" data-idx="' + idx + '" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add"><i class="bi bi-plus-lg"></i> ' + esc(dsT('ds_btn_add')) + '</button>';
      html += '</div>';

    } else if (field.type === 'tableinput') {
      var headersVal = (block && block.content[field.headersKey]) || '';
      var rowsVal = (block && block.content[field.rowsKey]) || '';
      var headers = headersVal.split('|').filter(function (s) { return s.trim(); });
      var rows = rowsVal.split('\n').filter(function (s) { return s.trim(); });
      var colCount = Math.max(headers.length, 2);

      html += '<div class="ds-tableinput" data-headers-key="' + field.headersKey + '" data-rows-key="' + field.rowsKey + '">';
      html += '<div class="ds-table-section"><small style="color:#818cf8;font-weight:600;font-size:11px;">' + esc(dsT('ds_table_headers')) + '</small>';
      html += '<div class="ds-table-header-row">';
      for (var hi = 0; hi < colCount; hi++) {
        html += '<input type="text" class="ds-table-header-cell" value="' + esc((headers[hi] || '').trim()) + '" data-col="' + hi + '" placeholder="' + esc(dsT('ds_table_col_ph', { n: hi + 1 })) + '">';
      }
      html += '<button class="ds-table-add-col" title="' + esc(dsT('ds_table_add_col')) + '"><i class="bi bi-plus"></i></button>';
      html += '</div></div>';

      html += '<div class="ds-table-section"><small style="color:#818cf8;font-weight:600;font-size:11px;">' + esc(dsT('ds_table_rows')) + '</small>';
      rows.forEach(function (row, ri) {
        var cells = row.split('|');
        html += '<div class="ds-table-data-row" data-row="' + ri + '">';
        for (var ci = 0; ci < colCount; ci++) {
          html += '<input type="text" class="ds-table-data-cell" value="' + esc((cells[ci] || '').trim()) + '" data-row="' + ri + '" data-col="' + ci + '" placeholder="' + esc(dsT('ds_ph_cell')) + '">';
        }
        html += '<button class="ds-itemlist-remove ds-table-remove-row" data-row="' + ri + '" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add ds-table-add-row"><i class="bi bi-plus-lg"></i> ' + esc(dsT('ds_table_add_row')) + '</button>';
      html += '</div></div>';

    } else if (field.type === 'memberlist') {
      var members = (value || '').split('\n').filter(function (s) { return s.trim(); });
      html += '<div class="ds-memberlist" data-prop-key="' + field.key + '" data-prop-cat="' + category + '">';
      members.forEach(function (m, idx) {
        var parts = m.split('|');
        var name = (parts[0] || '').trim();
        var role = (parts[1] || '').trim();
        var avatar = (parts[2] || '').trim();
        html += '<div class="ds-member-row">';
        html += '<input type="text" class="ds-member-avatar" value="' + esc(avatar) + '" data-idx="' + idx + '" placeholder="' + esc(dsT('ds_ph_emoji')) + '">';
        html += '<div class="ds-member-fields">';
        html += '<input type="text" class="ds-member-name" value="' + esc(name) + '" data-idx="' + idx + '" placeholder="' + esc(dsT('ds_p_name')) + '">';
        html += '<input type="text" class="ds-member-role" value="' + esc(role) + '" data-idx="' + idx + '" placeholder="' + esc(dsT('ds_p_role')) + '">';
        html += '</div>';
        html += '<button class="ds-itemlist-remove" data-idx="' + idx + '" title="' + esc(dsT('ds_btn_delete')) + '"><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add"><i class="bi bi-plus-lg"></i> ' + esc(dsT('ds_member_add')) + '</button>';
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

  // =====================
  // PREVIEW
  // =====================
  function showPreview() {
    var overlay = document.getElementById('previewOverlay');
    var frame = document.getElementById('previewFrame');
    overlay.style.display = 'flex';
    frame.srcdoc = exportToHtml();
  }

  // =====================
  // EXPORT TO HTML
  // =====================
  function exportToHtml() {
    var html = '<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8">';
    html += '<style>*{margin:0;padding:0;box-sizing:border-box;}body{font-family:"Cairo",sans-serif;direction:rtl;}img{max-width:100%;}</style>';
    html += '</head><body>';
    blocks.forEach(function (block) {
      html += renderBlockContent(block);
    });
    html += '</body></html>';
    return html;
  }

  // =====================
  // UTILITIES
  // =====================
  var qrCache = {};
  function generateQrDataUrl(text, size, fg, bg) {
    var cacheKey = [text, size, fg, bg].join('|');
    if (qrCache[cacheKey]) return qrCache[cacheKey];
    var url = generateQrDataUrlUncached(text, size, fg, bg);
    if (url) qrCache[cacheKey] = url;
    return url;
  }

  function generateQrDataUrlUncached(text, size, fg, bg) {
    try {
      if (typeof QRCode === 'undefined') return '';
      var tmp = document.createElement('div');
      tmp.style.cssText = 'position:absolute;left:-9999px;top:-9999px;';
      document.body.appendChild(tmp);
      new QRCode(tmp, {
        text: text,
        width: size,
        height: size,
        colorDark: fg || '#000000',
        colorLight: bg || '#ffffff',
        correctLevel: QRCode.CorrectLevel.H
      });
      var canvas = tmp.querySelector('canvas');
      var dataUrl = canvas ? canvas.toDataURL('image/png') : '';
      document.body.removeChild(tmp);
      return dataUrl;
    } catch (e) {
      return '';
    }
  }

  function esc(s) {
    if (!s) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function savePageList() {
    var sel = document.getElementById('editTarget');
    var pages = [];
    for (var i = 0; i < sel.options.length; i++) {
      var opt = sel.options[i];
      if (opt.value !== 'cover' && opt.value !== 'conclusion') {
        pages.push({ id: opt.value, name: opt.textContent });
      }
    }
    doc.pages = pages;
    saveBlocks();
  }

  function loadCustomPages() {
    var sel = document.getElementById('editTarget');
    var conclusionOpt = sel.querySelector('option[value="conclusion"]');
    doc.pages.forEach(function (p) {
      var opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      if (conclusionOpt) sel.insertBefore(opt, conclusionOpt); else sel.appendChild(opt);
    });
    var urlTarget = new URLSearchParams(window.location.search).get('target');
    if (urlTarget && sel.querySelector('option[value="' + CSS.escape(urlTarget) + '"]')) {
      sel.value = urlTarget;
      target = urlTarget;
    }
    updateRemovePageBtn();
  }

  function updateRemovePageBtn() {
    var btn = document.getElementById('removePageBtn');
    var sel = document.getElementById('editTarget');
    btn.style.display = (sel.value !== 'cover' && sel.value !== 'conclusion') ? 'inline-flex' : 'none';
  }

  function goBack() {
    flushSave(false).then(function () {
      window.location.href = 'editor.html' + (guideId ? '?id=' + encodeURIComponent(guideId) : '');
    });
  }

  function showToast(msg) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#4f46e5;color:white;padding:10px 24px;border-radius:8px;font-size:13px;font-weight:600;z-index:99999;box-shadow:0 4px 12px rgba(0,0,0,.3);';
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2000);
  }

  // =====================
  // PUBLIC API
  // =====================
  return {
    init: init,
    getBlocks: function () { return blocks; },
    exportToHtml: exportToHtml
  };
})();

document.addEventListener('DOMContentLoaded', Designer.init);
