/**
 * Dashboard: lists guide summaries (name, step count, dates, thumbnail) straight from SQLite.
 * v1 loaded every guide with every full-size screenshot just to draw these cards.
 */
(function () {
  'use strict';

  var api = window.electronAPI;
  var grid, searchInput;
  var guides = [];

  function t(key, vars) {
    if (!window.AppI18n) return key;
    return vars ? AppI18n.format(key, vars) : AppI18n.get(key);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function locale() { return window.AppI18n && AppI18n.currentLang === 'ar' ? 'ar-EG' : 'en-US'; }

  function formatDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function render() {
    var q = (searchInput && searchInput.value || '').trim().toLowerCase();
    var list = q ? guides.filter(function (g) { return String(g.name || '').toLowerCase().indexOf(q) !== -1; }) : guides;

    if (!guides.length) {
      grid.className = 'projects-grid is-empty';
      grid.innerHTML = '<div class="empty-state"><i class="bi bi-folder2-open"></i><h3>' + esc(t('dash_empty')) + '</h3><p>' +
        esc(t('dash_empty_sub')) + '</p><button class="btn-new btn-center" id="emptyRecordBtn"><i class="bi bi-record-circle"></i> ' +
        esc(t('start_recording')) + '</button></div>';
      var b = document.getElementById('emptyRecordBtn');
      if (b) b.addEventListener('click', startRecording);
      return;
    }

    grid.className = 'projects-grid';
    var html = '';
    list.forEach(function (g) {
      var thumb = g.cover
        ? '<img src="' + esc(g.cover) + '" alt="" loading="lazy" decoding="async">'
        : '<i class="bi bi-image placeholder-icon"></i>';
      html += '<div class="project-card" data-id="' + esc(g.id) + '" tabindex="0">' +
        '<div class="card-thumb">' + thumb +
        (g.hasVideo ? '<span class="video-badge"><i class="bi bi-camera-video-fill"></i> ' + esc(t('dash_video_badge')) + '</span>' : '') +
        '<div class="card-actions"><button class="action-btn delete" data-del="' + esc(g.id) + '" title="' + esc(t('delete') !== 'delete' ? t('delete') : 'Delete') + '"><i class="bi bi-trash"></i></button></div>' +
        '</div>' +
        '<div class="card-body"><h3 class="card-title">' + esc(g.name || t('dash_untitled')) + '</h3>' +
        '<div class="card-meta">' +
        '<span class="meta-item"><i class="bi bi-layers"></i> ' + g.stepCount + ' ' + esc(t('dash_step')) + '</span>' +
        '<span class="meta-item" title="' + esc(t('dash_updated')) + '"><i class="bi bi-clock"></i> ' + esc(formatDate(g.updatedAt || g.createdAt)) + '</span>' +
        '</div></div></div>';
    });
    grid.innerHTML = html || '<div class="empty-state"><i class="bi bi-search"></i><p>—</p></div>';
  }

  async function load() {
    try { guides = await api.listGuides(); } catch (e) { console.error('[Dashboard]', e); guides = []; }
    render();
  }

  async function handleDelete(id) {
    var g = guides.find(function (x) { return x.id === id; });
    var ok = window.confirm(t('dash_confirm_del') + (g && g.name ? '\n\n' + g.name : ''));
    if (!ok) return;
    await api.deleteGuide(id);
    guides = guides.filter(function (x) { return x.id !== id; });
    render();
  }

  function startRecording() {
    var en = !(window.AppI18n && AppI18n.currentLang === 'ar');
    api.startRecording({
      guideId: null,
      existingCount: 0,
      language: en ? 'en' : 'ar',
      defaultName: t('rec_new_guide_name', { time: new Date().toLocaleTimeString(locale()) }),
      stepTitleTpl: t('rec_step_title_tpl'),
      clickLabelTpl: t('rec_click_label_tpl'),
      desktopLabel: t('rec_desktop_label')
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    grid = document.getElementById('projectsGrid');
    searchInput = document.getElementById('guideSearch');

    document.getElementById('btnNewGuide').addEventListener('click', function () { api.openEditor(null); });
    document.getElementById('btnRecord').addEventListener('click', startRecording);
    document.getElementById('btnLangToggle').addEventListener('click', function () { if (window.AppI18n) AppI18n.toggleLanguage(); });
    if (searchInput) searchInput.addEventListener('input', render);

    grid.addEventListener('click', function (e) {
      var del = e.target.closest('[data-del]');
      if (del) { e.stopPropagation(); handleDelete(del.getAttribute('data-del')); return; }
      var card = e.target.closest('.project-card');
      if (card) api.openEditor(card.getAttribute('data-id'));
    });
    grid.addEventListener('keydown', function (e) {
      var card = e.target.closest('.project-card');
      if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); api.openEditor(card.getAttribute('data-id')); }
      if (card && e.key === 'Delete') handleDelete(card.getAttribute('data-id'));
    });

    window.addEventListener('languageChanged', function () {
      if (searchInput) searchInput.placeholder = t('dash_search');
      if (guides) render();
    });
    load();
  });
})();
