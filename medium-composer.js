(function () {
  'use strict';

  if (window.__steptut_medium_composer) return;
  window.__steptut_medium_composer = true;

  var LOG = '[Steptut-Medium]';
  var guideData = null;
  var panel = null;
  var isRunning = false;
  var totalSteps = 0;
  var imageQueue = [];
  var IMAGE_MARKER_PREFIX = '\u25B6\uFE0F\u{1F4F7}';

  function composerUi() {
    return (guideData && guideData._composerUi) || {};
  }
  function fmtProg(tpl, cur, total) {
    return String(tpl || '').replace(/\{cur\}/g, String(cur)).replace(/\{total\}/g, String(total));
  }
  function stepFallbackTitle(n) {
    var U = composerUi();
    if (U.stepFallbackTpl) return String(U.stepFallbackTpl).replace(/\{\{N\}\}/g, String(n));
    return (U.langEn === true ? 'Step ' : 'الخطوة ') + n;
  }
  function imageMarkerMid() {
    var U = composerUi();
    return U.langEn === true ? ' image ' : ' صورة ';
  }

  window.electronAPI.getMediumData().then(function (result) {
    if (!result) return;
    guideData = result;
    totalSteps = (guideData.steps || []).length;
    console.log(LOG, 'Guide loaded:', totalSteps, 'steps');
    waitForEditor();
  });

  function waitForEditor() {
    var attempts = 0;
    var interval = setInterval(function () {
      attempts++;
      if (findEditor()) {
        clearInterval(interval);
        console.log(LOG, 'Editor found');
        setTimeout(showPanel, 500);
      } else if (attempts >= 60) {
        clearInterval(interval);
        showPanel();
      }
    }, 500);
  }

  function findEditor() {
    var selectors = [
      'article[contenteditable="true"]',
      '[role="textbox"][contenteditable="true"]',
      '.ProseMirror[contenteditable="true"]',
      'div[contenteditable="true"][data-testid]',
      'section[contenteditable="true"]',
      'div[contenteditable="true"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el && el.offsetHeight > 50) return el;
    }
    return null;
  }

  function findTitleField() {
    return document.querySelector('h3[data-default-value]') ||
      document.querySelector('[data-testid="post-title"]') ||
      document.querySelector('h1[contenteditable]') ||
      document.querySelector('h3[contenteditable]');
  }

  // ─── SYNTHETIC TEXT PASTE (safe) ───
  function pasteText(element, html, plain) {
    element.focus();
    moveCursorToEnd(element);
    var dt = new DataTransfer();
    dt.setData('text/html', html);
    dt.setData('text/plain', plain || html.replace(/<[^>]+>/g, ''));
    var evt = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
    element.dispatchEvent(evt);
  }

  function moveCursorToEnd(el) {
    var sel = window.getSelection();
    if (!sel) return;
    var range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // ─── PHASE 1: Paste all text with markers ───
  async function startCompose() {
    var U = composerUi();
    isRunning = true;
    imageQueue = guideData.aiArticleImages ? guideData.aiArticleImages.slice() : [];
    updateProgress(U.pasteText || '…', 0);

    var editor = findEditor();
    if (!editor) {
      updateProgress(U.editorMissing || '!', 0);
      isRunning = false;
      showRetry();
      return;
    }

    // Guide / article title
    var title = guideData.aiArticleTitle || guideData.title || guideData.name || '';
    if (title) {
      var titleEl = findTitleField();
      if (titleEl) {
        titleEl.focus(); titleEl.click();
        await delay(300);
        pasteText(titleEl, title, title);
        await delay(500);
        console.log(LOG, 'Title pasted');
      }
    }

    // Focus body
    editor = findEditor();
    if (!editor) { isRunning = false; return; }
    editor.focus(); editor.click();
    await delay(300);

    // ─── AI ARTICLE MODE: paste the pre-built article HTML (markers for images) ───
    if (guideData.aiArticleHtml) {
      var plainArticle = String(guideData.aiArticleHtml).replace(/<[^>]+>/g, '');
      pasteText(editor, guideData.aiArticleHtml, plainArticle);
      await delay(800);
      console.log(LOG, 'AI article pasted. Images:', imageQueue.length);
      if (imageQueue.length > 0) {
        await pasteAllImages();
      } else {
        showDone();
      }
      return;
    }

    // Build ONE big HTML string with all steps, paste once
    var steps = guideData.steps || [];
    var allHtml = '';
    var allPlain = '';
    for (var i = 0; i < steps.length; i++) {
      var step = steps[i];
      var stepNum = i + 1;
      var heading = escapeHtml(step.description || step.title || stepFallbackTitle(stepNum));
      allHtml += '<p><strong>' + heading + '</strong></p>';
      allPlain += heading + '\n';
      if (step.screenshot) {
        var marker = IMAGE_MARKER_PREFIX + imageMarkerMid() + stepNum;
        allHtml += '<p>' + marker + '</p>';
        allPlain += marker + '\n';
        imageQueue.push({ stepNum: stepNum, screenshot: step.screenshot, marker: marker });
      }
    }

    // Single paste for all content
    editor = findEditor();
    if (editor) {
      pasteText(editor, allHtml, allPlain);
      await delay(800);
    }

    console.log(LOG, 'Text done. Images:', imageQueue.length);

    // Phase 2: paste images
    if (imageQueue.length > 0) {
      await pasteAllImages();
    } else {
      showDone();
    }
  }

  // ─── PHASE 2: For each image - select marker, paste image, delete marker ───
  async function pasteAllImages() {
    var U = composerUi();
    for (var i = 0; i < imageQueue.length; i++) {
      if (!isRunning) break;
      var item = imageQueue[i];
      updateProgress(fmtProg(U.imageProgTpl, i + 1, imageQueue.length), (i + 0.5) / imageQueue.length);
      updateImageList(i);

      // 1) Select the marker
      var found = findAndSelectMarker(item.marker);
      console.log(LOG, 'Marker', found ? 'selected' : 'NOT FOUND', 'for step', item.stepNum);

      // 2) Copy image to clipboard
      try {
        await window.electronAPI.writeImageToClipboard(item.screenshot);
        console.log(LOG, 'Image on clipboard for step', item.stepNum);
      } catch (e) {
        console.error(LOG, 'Clipboard write failed:', e);
        continue;
      }

      await delay(200);

      // 3) Simulate Ctrl+V (image pastes near the marker)
      try {
        await sendMessage({ action: 'simulateCtrlV' });
        console.log(LOG, 'Ctrl+V done for step', item.stepNum);
      } catch (e) {
        console.error(LOG, 'Ctrl+V error:', e);
      }

      await delay(1500);

      // 4) Find marker again and delete via Backspace
      var foundAgain = findAndSelectMarker(item.marker);
      if (foundAgain) {
        console.log(LOG, 'Marker re-selected, deleting via Backspace');
        await delay(200);
        try {
          await sendMessage({ action: 'simulateBackspace' });
          console.log(LOG, 'Marker deleted for step', item.stepNum);
        } catch (e) {
          console.error(LOG, 'Backspace error:', e);
        }
        await delay(500);
      }
    }

    updateProgress(composerUi().statusDone || 'OK', 1);
    showDone();
  }

  function findAndSelectMarker(marker) {
    var editor = findEditor();
    if (!editor) return false;

    // First try: find a P/DIV element whose text is exactly/mostly the marker
    var blocks = editor.querySelectorAll('p, div, span, h2, h3');
    for (var b = 0; b < blocks.length; b++) {
      var txt = blocks[b].textContent.trim();
      if (txt.indexOf(marker) !== -1 && txt.length < marker.length + 10) {
        var sel = window.getSelection();
        var range = document.createRange();
        range.selectNodeContents(blocks[b]);
        sel.removeAllRanges();
        sel.addRange(range);
        blocks[b].scrollIntoView({ behavior: 'smooth', block: 'center' });
        console.log(LOG, 'Marker found in block:', blocks[b].tagName, '| text:', txt.substring(0, 40));
        return true;
      }
    }

    // Fallback: find text node and select just the marker portion
    var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null, false);
    var node;
    while (node = walker.nextNode()) {
      var idx = node.textContent.indexOf(marker);
      if (idx !== -1) {
        var sel2 = window.getSelection();
        var range2 = document.createRange();
        range2.setStart(node, idx);
        range2.setEnd(node, idx + marker.length);
        sel2.removeAllRanges();
        sel2.addRange(range2);
        node.parentElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        console.log(LOG, 'Marker found in text node (fallback), parent:', node.parentElement.tagName);
        return true;
      }
    }
    return false;
  }

  function sendMessage(msg) {
    return new Promise(function (resolve) {
      if (msg.action === 'simulateCtrlV') {
        window.electronAPI.simulateCtrlV().then(resolve);
      } else if (msg.action === 'simulateBackspace') {
        window.electronAPI.simulateBackspace().then(resolve);
      } else {
        resolve();
      }
    });
  }

  // ─── PANEL ───
  function showPanel() {
    var U = composerUi();
    panel = document.createElement('div');
    panel.id = 'gf-panel';
    panel.style.direction = U.dir || 'rtl';
    var style = document.createElement('style');
    style.textContent = css();
    document.head.appendChild(style);

    var logoHeader = U.logo
      ? '<img class="gf-logo" src="' + U.logo + '" alt="">'
      : '<span class="gf-badge">' + escapeHtml(U.product || 'Steptut') + '</span>';

    panel.innerHTML =
      '<div class="gf-h" id="gfDrag">' +
      '<div class="gf-h-r">' + logoHeader + '<span class="gf-h-t">' + escapeHtml(U.headerMedium || 'Steptut') + '</span></div>' +
      '<div class="gf-h-l"><button class="gf-hb" id="gfMin">\u2500</button><button class="gf-hb" id="gfX">\u2715</button></div>' +
      '</div>' +
      '<div class="gf-b" id="gfBody">' +
      '<div class="gf-info">' +
      '<div class="gf-info-t">' + escapeHtml(guideData.title || guideData.name || '') + '</div>' +
      '<div class="gf-info-m">' + escapeHtml(U.metaLine || '') + '</div>' +
      '</div>' +
      '<div class="gf-desc">' + escapeHtml(U.desc || '') + '</div>' +
      '<button class="gf-go" id="gfGo">' + escapeHtml(U.btnStart || 'Start') + '</button>' +
      '<div class="gf-pw" id="gfPW" style="display:none">' +
      '<div class="gf-pt" id="gfPT"></div>' +
      '<div class="gf-pb"><div class="gf-pbf" id="gfPB"></div></div>' +
      '</div>' +
      '<div id="gfArea"></div>' +
      '</div>';

    document.body.appendChild(panel);
    makeDraggable();

    document.getElementById('gfGo').addEventListener('click', function () {
      this.style.display = 'none';
      document.getElementById('gfPW').style.display = '';
      startCompose();
    });
    document.getElementById('gfMin').addEventListener('click', function () {
      var b = document.getElementById('gfBody');
      b.style.display = b.style.display === 'none' ? '' : 'none';
    });
    document.getElementById('gfX').addEventListener('click', function () { isRunning = false; cleanup(); });
  }

  function updateProgress(msg, frac) {
    var t = document.getElementById('gfPT');
    var b = document.getElementById('gfPB');
    if (t) t.textContent = msg;
    if (b) b.style.width = Math.round((frac || 0) * 100) + '%';
  }

  function showRetry() {
    var U = composerUi();
    var area = document.getElementById('gfArea');
    if (!area) return;
    area.innerHTML = '<button class="gf-go" id="gfR">' + escapeHtml(U.retry || 'Retry') + '</button>';
    document.getElementById('gfR').addEventListener('click', function () { area.innerHTML = ''; startCompose(); });
  }

  function updateImageList(currentIdx) {
    var U = composerUi();
    var area = document.getElementById('gfArea');
    if (!area) return;
    var html = '';
    for (var i = 0; i < imageQueue.length; i++) {
      var q = imageQueue[i];
      var done = i < currentIdx, cur = i === currentIdx;
      var st = done ? (U.thumbDone || '') : (cur ? (U.processing || '') : (U.thumbPending || ''));
      html +=
        '<div class="gf-ir' + (done ? ' done' : '') + (cur ? ' active' : '') + '">' +
        '<img class="gf-it" data-qi="' + i + '" src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==">' +
        '<div class="gf-ii"><div class="gf-il">' + escapeHtml((U.stepWord || '') + ' ' + q.stepNum) + '</div>' +
        '<div class="gf-is">' + escapeHtml(st) + '</div></div></div>';
    }
    area.innerHTML = html;
    var thumbs = area.querySelectorAll('.gf-it');
    for (var j = 0; j < thumbs.length; j++) {
      var qi = parseInt(thumbs[j].getAttribute('data-qi'));
      thumbs[j].src = imageQueue[qi].screenshot;
    }
  }

  function showDone() {
    var U = composerUi();
    isRunning = false;
    updateImageList(imageQueue.length);
    var area = document.getElementById('gfArea');
    if (!area) return;
    area.innerHTML +=
      '<div class="gf-ok"><div class="gf-ok-i">&#10003;</div>' +
      '<div class="gf-ok-t">' + escapeHtml(U.doneMsg || '') + '</div>' +
      '<button class="gf-sm" id="gfEnd">' + escapeHtml(U.close || 'Close') + '</button></div>';
    document.getElementById('gfEnd').addEventListener('click', cleanup);
  }

  // ─── HELPERS ───
  function dataUrlToPngBlob(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error('toBlob null')); }, 'image/png');
      };
      img.onerror = function () { reject(new Error('load fail')); };
      img.src = dataUrl;
    });
  }

  function escapeHtml(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function cleanup() {
    if (panel) panel.remove();
    window.__steptut_medium_composer = false;
  }

  function makeDraggable() {
    var h = document.getElementById('gfDrag'), d = false, sx, sy, sl, st;
    h.addEventListener('mousedown', function (e) {
      if (e.target.tagName === 'BUTTON') return;
      d = true; sx = e.clientX; sy = e.clientY;
      var r = panel.getBoundingClientRect(); sl = r.left; st = r.top; e.preventDefault();
    });
    document.addEventListener('mousemove', function (e) {
      if (!d) return;
      panel.style.left = (sl + e.clientX - sx) + 'px';
      panel.style.top = (st + e.clientY - sy) + 'px';
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
    });
    document.addEventListener('mouseup', function () { d = false; });
  }

  function css() {
    return '#gf-panel{position:fixed;bottom:20px;left:20px;width:400px;max-height:80vh;' +
      'background:#0f172a;color:#e2e8f0;border-radius:16px;box-shadow:0 25px 60px rgba(0,0,0,.5);' +
      'z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;' +
      'border:1px solid #1e293b;display:flex;flex-direction:column;overflow:hidden}' +
      '.gf-h{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;' +
      'background:linear-gradient(135deg,#1e1b4b,#312e81);cursor:move;user-select:none;flex-shrink:0}' +
      '.gf-h-r{display:flex;align-items:center;gap:12px;min-width:0}.gf-h-l{display:flex;align-items:center;gap:2px}' +
      '.gf-logo{height:44px;width:auto;max-width:140px;object-fit:contain;border-radius:10px;flex-shrink:0;box-shadow:0 4px 20px rgba(0,0,0,.35)}' +
      '.gf-badge{background:linear-gradient(135deg,#6366f1,#4f46e5);color:#fff;font-weight:800;font-size:11px;padding:4px 9px;border-radius:6px;flex-shrink:0}' +
      '.gf-h-t{font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.gf-hb{background:none;border:none;color:#94a3b8;font-size:14px;cursor:pointer;padding:2px 6px;border-radius:4px}' +
      '.gf-hb:hover{background:rgba(255,255,255,.1);color:#fff}' +
      '.gf-b{padding:14px;overflow-y:auto;flex:1}' +
      '.gf-info{background:#1e293b;border-radius:10px;padding:11px 13px;margin-bottom:10px}' +
      '.gf-info-t{font-size:14px;font-weight:700;margin-bottom:1px}.gf-info-m{font-size:11px;color:#64748b}' +
      '.gf-desc{font-size:12px;color:#94a3b8;line-height:1.6;margin-bottom:12px;padding:9px 11px;' +
      'background:rgba(99,102,241,.08);border-radius:8px;border-right:3px solid #6366f1}' +
      '.gf-go{background:linear-gradient(135deg,#6366f1,#4f46e5);color:#fff;border:none;padding:13px;' +
      'width:100%;border-radius:10px;font-weight:700;font-size:15px;cursor:pointer;font-family:inherit;' +
      'box-shadow:0 4px 15px rgba(99,102,241,.35);margin-bottom:10px}' +
      '.gf-go:hover{transform:translateY(-1px)}' +
      '.gf-pw{margin-bottom:10px}.gf-pt{font-size:12px;color:#94a3b8;text-align:center;margin-bottom:6px}' +
      '.gf-pb{height:4px;background:#1e293b;border-radius:4px;overflow:hidden}' +
      '.gf-pbf{height:100%;background:linear-gradient(90deg,#6366f1,#8b5cf6);border-radius:4px;transition:width .4s;width:0}' +
      '.gf-ir{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:8px;margin-bottom:5px;background:#1e293b;transition:all .2s}' +
      '.gf-ir.active{background:#312e81;border:1px solid #4f46e5}.gf-ir.done{opacity:.5}' +
      '.gf-it{width:46px;height:30px;object-fit:cover;border-radius:5px;border:1px solid #334155;flex-shrink:0}' +
      '.gf-ii{flex:1;min-width:0}.gf-il{font-size:12px;font-weight:600}.gf-is{font-size:10px;color:#64748b;margin-top:1px}' +
      '.gf-ok{text-align:center;padding:14px 0}.gf-ok-i{font-size:32px;color:#22c55e;margin-bottom:4px}' +
      '.gf-ok-t{font-size:13px;color:#94a3b8;margin-bottom:8px}' +
      '.gf-sm{background:#334155;color:#e2e8f0;border:none;padding:8px 16px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer;font-family:inherit}';
  }
})();
