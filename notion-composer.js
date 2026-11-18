(function () {
  'use strict';

  if (window.__steptut_notion_composer) return;
  window.__steptut_notion_composer = true;

  var LOG = '[Steptut-Notion]';
  var guideData = null;
  var panel = null;
  var isRunning = false;
  var totalSteps = 0;
  var imageQueue = [];
  // Plain alphanumeric markers - Notion can't reformat these
  function makeMarker(n) { return 'STEPTUTIMG' + n + 'HERE'; }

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

  window.electronAPI.getNotionData().then(function (result) {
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
      } else if (attempts >= 90) {
        clearInterval(interval);
        showPanel();
      }
    }, 1000);
  }

  function findEditor() {
    var selectors = [
      '.notion-page-content [contenteditable="true"]',
      '.notion-frame [contenteditable="true"]',
      '[data-block-id] [contenteditable="true"]',
      'div[contenteditable="true"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var els = document.querySelectorAll(selectors[i]);
      for (var j = 0; j < els.length; j++) {
        if (els[j].offsetHeight > 10 && els[j].offsetWidth > 50) return els[j];
      }
    }
    return null;
  }

  // ─── SYNTHETIC paste (like Medium) — avoids popups entirely ───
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

  // ─── PHASE 1: Paste all text with markers via synthetic paste ───
  async function startCompose() {
    var U = composerUi();
    isRunning = true;
    imageQueue = [];
    updateProgress(U.pasteText || '…', 0);

    var editor = findEditor();
    if (!editor) {
      updateProgress(U.editorMissing || '!', 0);
      isRunning = false;
      showRetry();
      return;
    }

    editor.focus();
    editor.click();
    await delay(400);

    // Set the page title
    var title = guideData.title || guideData.name || '';
    if (title) {
      setPageTitle(title);
      await delay(500);
      // Re-focus editor body
      editor = findEditor();
      if (editor) {
        editor.focus();
        editor.click();
        await delay(300);
      }
    }

    // Build ONE big text with all steps + image markers (no title in body)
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
        var marker = makeMarker(stepNum);
        allHtml += '<p>' + marker + '</p>';
        allPlain += marker + '\n';
        imageQueue.push({ stepNum: stepNum, screenshot: step.screenshot, marker: marker });
      }
    }

    // SINGLE synthetic paste for ALL text (like Medium approach)
    editor = findEditor();
    if (editor) {
      pasteText(editor, allHtml, allPlain);
      await delay(1500);
      console.log(LOG, 'All text pasted via synthetic ClipboardEvent');
    }

    // Verify markers exist
    var pageContent = document.querySelector('.notion-page-content') || document.body;
    var pageText = pageContent.innerText;
    for (var m = 0; m < imageQueue.length; m++) {
      var exists = pageText.indexOf(imageQueue[m].marker) !== -1;
      console.log(LOG, 'Marker', imageQueue[m].marker, exists ? 'EXISTS' : 'MISSING');
    }

    // Phase 2: Replace markers with images
    if (imageQueue.length > 0) {
      await pasteAllImages();
    } else {
      showDone();
    }
  }

  // ─── PHASE 2: For each marker, click on it, paste image ───
  async function pasteAllImages() {
    var U = composerUi();
    for (var i = 0; i < imageQueue.length; i++) {
      if (!isRunning) break;
      var item = imageQueue[i];
      updateProgress(fmtProg(U.imageProgTpl, i + 1, imageQueue.length), (i + 0.5) / imageQueue.length);

      // Find the marker block and click on it to move NATIVE cursor there
      var markerBlock = findMarkerBlock(item.marker);
      if (!markerBlock) {
        console.log(LOG, 'Marker block NOT FOUND for step', item.stepNum);
        continue;
      }

      // CLICK the block to move native cursor there
      markerBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await delay(300);
      markerBlock.focus();
      markerBlock.click();
      await delay(300);

      // Select all text in this block
      var sel = window.getSelection();
      var range = document.createRange();
      range.selectNodeContents(markerBlock);
      sel.removeAllRanges();
      sel.addRange(range);
      await delay(200);

      // Write image to clipboard
      try {
        await window.electronAPI.writeImageToClipboard(item.screenshot);
        console.log(LOG, 'Image on clipboard for step', item.stepNum);
      } catch (e) {
        console.error(LOG, 'Clipboard write failed:', e);
        continue;
      }

      await delay(200);

      // Native Ctrl+V — pastes image near marker
      await window.electronAPI.simulateCtrlV();
      console.log(LOG, 'Image Ctrl+V for step', item.stepNum);
      await delay(3500);

      // After image is pasted, find and delete the marker text
      await deleteMarkerText(item.marker);
    }

    // Final cleanup: delete any remaining markers
    await cleanupRemainingMarkers();

    updateProgress(composerUi().statusDone || 'OK', 1);
    showDone();
  }

  // Delete marker text by finding it, selecting it, and pressing backspace
  async function deleteMarkerText(marker) {
    var searchRoot = document.querySelector('.notion-page-content') || document.body;
    var walker = document.createTreeWalker(searchRoot, NodeFilter.SHOW_TEXT, null, false);
    var node;
    while (node = walker.nextNode()) {
      var idx = node.textContent.indexOf(marker);
      if (idx !== -1) {
        // Found the marker text - select it
        var parentBlock = node.parentElement;
        if (parentBlock) {
          parentBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
          parentBlock.focus();
          parentBlock.click();
          await delay(200);

          // Select the marker text
          var sel = window.getSelection();
          var range = document.createRange();
          // Select the entire parent if it's just the marker
          if (parentBlock.textContent.trim() === marker) {
            range.selectNodeContents(parentBlock);
          } else {
            range.setStart(node, idx);
            range.setEnd(node, idx + marker.length);
          }
          sel.removeAllRanges();
          sel.addRange(range);
          await delay(200);

          // Delete via backspace
          await window.electronAPI.simulateBackspace();
          console.log(LOG, 'Marker text deleted:', marker);
          await delay(500);
        }
        return;
      }
    }
    console.log(LOG, 'Marker text already gone:', marker);
  }

  async function cleanupRemainingMarkers() {
    for (var i = 0; i < imageQueue.length; i++) {
      await deleteMarkerText(imageQueue[i].marker);
    }
  }

  // Set the Notion page title
  function setPageTitle(title) {
    // Notion's page title is a special contenteditable div with placeholder "Untitled" or "New page"
    var titleEl = document.querySelector('.notion-page-content [placeholder="Untitled"]') ||
                  document.querySelector('.notion-page-content [placeholder]') ||
                  document.querySelector('.notion-frame .notranslate[contenteditable][data-root]') ||
                  document.querySelector('.notion-page-controls + div [contenteditable="true"]');

    // Fallback: find the first large contenteditable above the page content
    if (!titleEl) {
      var allEditables = document.querySelectorAll('[contenteditable="true"]');
      for (var i = 0; i < allEditables.length; i++) {
        var el = allEditables[i];
        if (el.getAttribute('data-root') === 'true' || 
            el.closest('.notion-page-block') ||
            el.getAttribute('placeholder') === 'Untitled') {
          titleEl = el;
          break;
        }
      }
    }

    if (titleEl) {
      titleEl.focus();
      titleEl.click();
      // Use synthetic paste for title too
      var dt = new DataTransfer();
      dt.setData('text/plain', title);
      dt.setData('text/html', title);
      var evt = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
      titleEl.dispatchEvent(evt);
      console.log(LOG, 'Page title set to:', title);
      return true;
    }
    console.log(LOG, 'Title element not found');
    return false;
  }

  function findMarkerBlock(marker) {
    var searchRoot = document.querySelector('.notion-page-content') ||
                     document.querySelector('.notion-frame') ||
                     document.body;

    // Find contenteditable blocks containing the marker
    var editables = searchRoot.querySelectorAll('[contenteditable="true"]');
    for (var i = 0; i < editables.length; i++) {
      var txt = editables[i].textContent;
      if (txt && txt.indexOf(marker) !== -1 && txt.trim().length < marker.length + 5) {
        console.log(LOG, 'Marker block found (editable):', editables[i].tagName, editables[i].id);
        return editables[i];
      }
    }

    // Try all divs/p
    var blocks = searchRoot.querySelectorAll('div, p');
    for (var b = 0; b < blocks.length; b++) {
      var txt2 = blocks[b].textContent;
      if (txt2 && txt2.indexOf(marker) !== -1 && txt2.trim().length < marker.length + 5) {
        // Find the nearest contenteditable parent
        var parent = blocks[b].closest('[contenteditable="true"]');
        if (parent) {
          console.log(LOG, 'Marker block found (parent editable):', parent.tagName);
          return parent;
        }
        console.log(LOG, 'Marker block found (raw):', blocks[b].tagName);
        return blocks[b];
      }
    }

    return null;
  }

  // ─── PANEL ───
  function showPanel() {
    if (document.getElementById('st-panel')) return;
    var U = composerUi();
    panel = document.createElement('div');
    panel.id = 'st-panel';
    panel.style.direction = U.dir || 'rtl';
    var style = document.createElement('style');
    style.textContent = css();
    document.head.appendChild(style);

    var logoHeader = U.logo
      ? '<img class="st-logo" src="' + U.logo + '" alt="">'
      : '<span class="st-badge">' + escapeHtml(U.product || 'Steptut') + '</span>';

    panel.innerHTML =
      '<div class="st-h" id="stDrag">' +
      '<div class="st-h-r">' + logoHeader + '<span class="st-h-t">' + escapeHtml(U.headerNotion || 'Steptut') + '</span></div>' +
      '<div class="st-h-l"><button class="st-hb" id="stMin">\u2500</button><button class="st-hb" id="stX">\u2715</button></div>' +
      '</div>' +
      '<div class="st-b" id="stBody">' +
      '<div class="st-info">' +
      '<div class="st-info-t">' + escapeHtml(guideData.title || guideData.name || '') + '</div>' +
      '<div class="st-info-m">' + escapeHtml(U.metaLine || '') + '</div>' +
      '</div>' +
      '<div class="st-desc">' + escapeHtml(U.desc || '') + '</div>' +
      '<button class="st-go" id="stGo">' + escapeHtml(U.btnStart || 'Start') + '</button>' +
      '<div class="st-pw" id="stPW" style="display:none">' +
      '<div class="st-pt" id="stPT"></div>' +
      '<div class="st-pb"><div class="st-pbf" id="stPB"></div></div>' +
      '</div>' +
      '<div id="stArea"></div>' +
      '</div>';

    document.body.appendChild(panel);
    makeDraggable();

    document.getElementById('stGo').addEventListener('click', function () {
      this.style.display = 'none';
      document.getElementById('stPW').style.display = '';
      startCompose();
    });
    document.getElementById('stMin').addEventListener('click', function () {
      var b = document.getElementById('stBody');
      b.style.display = b.style.display === 'none' ? '' : 'none';
    });
    document.getElementById('stX').addEventListener('click', function () { isRunning = false; cleanup(); });
  }

  function updateProgress(msg, frac) {
    var t = document.getElementById('stPT');
    var b = document.getElementById('stPB');
    if (t) t.textContent = msg;
    if (b) b.style.width = Math.round((frac || 0) * 100) + '%';
  }

  function showRetry() {
    var U = composerUi();
    var area = document.getElementById('stArea');
    if (!area) return;
    area.innerHTML = '<button class="st-go" id="stR">' + escapeHtml(U.retry || 'Retry') + '</button>';
    document.getElementById('stR').addEventListener('click', function () { area.innerHTML = ''; startCompose(); });
  }

  function showDone() {
    var U = composerUi();
    isRunning = false;
    var area = document.getElementById('stArea');
    if (!area) return;
    area.innerHTML =
      '<div class="st-ok"><div class="st-ok-i">&#10003;</div>' +
      '<div class="st-ok-t">' + escapeHtml(U.doneMsg || '') + '</div>' +
      '<button class="st-sm" id="stEnd">' + escapeHtml(U.close || 'Close') + '</button></div>';
    document.getElementById('stEnd').addEventListener('click', cleanup);
  }

  function escapeHtml(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function cleanup() { if (panel) panel.remove(); window.__steptut_notion_composer = false; }

  function makeDraggable() {
    var h = document.getElementById('stDrag'), d = false, sx, sy, sl, st;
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
    return '#st-panel{position:fixed;bottom:20px;left:20px;width:400px;max-height:80vh;' +
      'background:#0f172a;color:#e2e8f0;border-radius:16px;box-shadow:0 25px 60px rgba(0,0,0,.5);' +
      'z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;' +
      'border:1px solid #1e293b;display:flex;flex-direction:column;overflow:hidden}' +
      '.st-h{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;' +
      'background:linear-gradient(135deg,#1e1b4b,#312e81);cursor:move;user-select:none;flex-shrink:0}' +
      '.st-h-r{display:flex;align-items:center;gap:12px;min-width:0}.st-h-l{display:flex;align-items:center;gap:2px}' +
      '.st-logo{height:44px;width:auto;max-width:140px;object-fit:contain;border-radius:10px;flex-shrink:0;box-shadow:0 4px 20px rgba(0,0,0,.35)}' +
      '.st-badge{background:linear-gradient(135deg,#8b5cf6,#6d28d9);color:#fff;font-weight:800;font-size:11px;padding:4px 9px;border-radius:6px;flex-shrink:0}' +
      '.st-h-t{font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.st-hb{background:none;border:none;color:#94a3b8;font-size:14px;cursor:pointer;padding:2px 6px;border-radius:4px}' +
      '.st-hb:hover{background:rgba(255,255,255,.1);color:#fff}' +
      '.st-b{padding:14px;overflow-y:auto;flex:1}' +
      '.st-info{background:#1e293b;border-radius:10px;padding:11px 13px;margin-bottom:10px}' +
      '.st-info-t{font-size:14px;font-weight:700;margin-bottom:1px}.st-info-m{font-size:11px;color:#64748b}' +
      '.st-desc{font-size:12px;color:#94a3b8;line-height:1.6;margin-bottom:12px;padding:9px 11px;' +
      'background:rgba(139,92,246,.08);border-radius:8px;border-right:3px solid #8b5cf6}' +
      '.st-go{background:linear-gradient(135deg,#8b5cf6,#6d28d9);color:#fff;border:none;padding:13px;' +
      'width:100%;border-radius:10px;font-weight:700;font-size:15px;cursor:pointer;font-family:inherit;' +
      'box-shadow:0 4px 15px rgba(139,92,246,.35);margin-bottom:10px}' +
      '.st-go:hover{transform:translateY(-1px)}' +
      '.st-pw{margin-bottom:10px}.st-pt{font-size:12px;color:#94a3b8;text-align:center;margin-bottom:6px}' +
      '.st-pb{height:4px;background:#1e293b;border-radius:4px;overflow:hidden}' +
      '.st-pbf{height:100%;background:linear-gradient(90deg,#8b5cf6,#a78bfa);border-radius:4px;transition:width .4s;width:0}' +
      '.st-ok{text-align:center;padding:14px 0}.st-ok-i{font-size:32px;color:#22c55e;margin-bottom:4px}' +
      '.st-ok-t{font-size:13px;color:#94a3b8;margin-bottom:8px}' +
      '.st-sm{background:#334155;color:#e2e8f0;border:none;padding:8px 16px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer;font-family:inherit}';
  }
})();
