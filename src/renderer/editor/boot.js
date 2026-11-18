/**
 * Steptut editor — bootstrap (global error toasts, controller instance).
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

window.addEventListener('error', function (ev) {
  console.error('[Steptut]', ev.error || ev.message);
  try {
    var tc = document.getElementById('toastContainer');
    if (!tc) return;
    var m = document.createElement('div');
    m.className = 'toast-item error';
    m.textContent = ev.message || (ev.error && ev.error.message) || 'Unexpected error';
    tc.appendChild(m);
    setTimeout(function () { m.remove(); }, 6000);
  } catch (e) { /* ignore */ }
});
window.addEventListener('unhandledrejection', function (ev) {
  console.error('[Steptut] unhandledrejection', ev.reason);
});

var editorCtrl = new EditorController();
window.steptutEditorCtrl = editorCtrl;
