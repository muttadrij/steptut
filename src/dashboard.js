document.addEventListener('DOMContentLoaded', async () => {
    const projectsGrid = document.getElementById('projectsGrid');
    const btnNewGuide = document.getElementById('btnNewGuide');
    const btnLangToggle = document.getElementById('btnLangToggle');
    const currentLangLabel = document.getElementById('currentLangLabel');

    function esc(s) {
        return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // Simple hardcoded translations for the dashboard (full i18n comes next)
    const translations = {
        ar: { new_guide: 'شرح جديد', dash_title: 'شروحاتي ومشاريعي', dash_subtitle: 'اختر شرحاً لتعديله أو ابدأ مشروعاً جديداً', empty: 'لا توجد شروحات بعد', empty_sub: 'انقر على "شرح جديد" للبدء في إنشاء دليلك الأول.', step: 'خطوة' },
        en: { new_guide: 'New Guide', dash_title: 'My Projects & Guides', dash_subtitle: 'Select a guide to edit or start a new project', empty: 'No guides yet', empty_sub: 'Click "New Guide" to start creating your first guide.', step: 'Step' }
    };

    let rawLang = localStorage.getItem('appLang');
    let currentLang = rawLang === 'ar' || rawLang === 'en' ? rawLang : 'en';
    if (rawLang !== currentLang) localStorage.setItem('appLang', currentLang);

    function applyTranslations() {
        document.documentElement.setAttribute('lang', currentLang);
        document.documentElement.setAttribute('dir', currentLang === 'ar' ? 'rtl' : 'ltr');
        currentLangLabel.textContent = currentLang === 'ar' ? 'English' : 'عربي';

        document.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.getAttribute('data-i18n');
            if (translations[currentLang][key]) {
                el.textContent = translations[currentLang][key];
            }
        });
    }

    btnLangToggle.addEventListener('click', () => {
        currentLang = currentLang === 'ar' ? 'en' : 'ar';
        localStorage.setItem('appLang', currentLang);
        applyTranslations();
        renderProjects(); // re-render text
    });

    applyTranslations();

    btnNewGuide.addEventListener('click', () => {
        // Open editor with no guideId
        window.electronAPI.openEditor(null);
    });

    async function loadGuides() {
        // The previous app logic saved an array to chrome.storage.local { guides: [...] }
        // Let's grab it by mimicking the same API `window.chrome.storage.local.get` 
        // Wait, in Dashboard we don't have the chrome-polyfill unless we include it.
        // Instead, let's just use the direct IPC if we can, or load the polyfill.
        // Let's use the explicit electronAPI for saving/loading projects if we wrote it, 
        // but editor relies on chrome.storage.local. Let's just include the polyfill or read global storage.

        // Actually, `chrome.storage.local` saving was routed through `window.electronAPI.saveGlobalSteps(data)`
        // where `data.guides` holds the array of guides.

        const globalData = await window.electronAPI.getGlobalSteps() || {};
        return globalData.guides || [];
    }

    async function handleProjectDelete(e, guideId) {
        e.stopPropagation(); // prevent opening
        const confirmMsg = currentLang === 'ar' ? 'هل أنت متأكد من حذف هذا الشرح نهائياً؟' : 'Are you sure you want to permanently delete this guide?';
        if (!confirm(confirmMsg)) return;

        const globalData = await window.electronAPI.getGlobalSteps() || {};
        let guides = globalData.guides || [];
        guides = guides.filter(g => g.id !== guideId);
        globalData.guides = guides;
        await window.electronAPI.saveGlobalSteps(globalData);
        renderProjects();
    }

    async function renderProjects() {
        const guides = await loadGuides();
        projectsGrid.innerHTML = '';

        if (!guides || guides.length === 0) {
            projectsGrid.style.display = 'block';
            projectsGrid.innerHTML = `
        <div class="empty-state">
          <i class="bi bi-folder2-open"></i>
          <h3>${translations[currentLang].empty}</h3>
          <p>${translations[currentLang].empty_sub}</p>
        </div>
      `;
            return;
        }

        projectsGrid.style.display = 'grid';

        // Sort by newest first
        guides.sort((a, b) => b.id - a.id);

        guides.forEach(guide => {
            // Find thumbnail
            let thumbImg = '';
            if (guide.steps && guide.steps.length > 0) {
                thumbImg = guide.steps[0].screenshot;
            }

            const card = document.createElement('div');
            card.className = 'project-card';
            card.innerHTML = `
        <div class="card-thumb">
          ${thumbImg ? `<img src="${esc(thumbImg)}" alt="Thumbnail">` : `<i class="bi bi-image placeholder-icon"></i>`}
          <div class="card-actions">
            <button class="action-btn delete" title="Delete"><i class="bi bi-trash"></i></button>
          </div>
        </div>
        <div class="card-body">
          <h3 class="card-title">${esc(guide.name || (currentLang === 'ar' ? 'بدون عنوان' : 'Untitled'))}</h3>
          <div class="card-meta">
            <span class="meta-item"><i class="bi bi-layers"></i> ${(guide.steps || []).length} ${translations[currentLang].step}</span>
            <span class="meta-item"><i class="bi bi-clock"></i> ${new Date(parseInt(guide.id)).toLocaleDateString(currentLang === 'ar' ? 'ar-EG' : 'en-US')}</span>
          </div>
        </div>
      `;

            card.addEventListener('click', () => {
                window.electronAPI.openEditor(guide.id);
            });

            card.querySelector('.delete').addEventListener('click', (e) => handleProjectDelete(e, guide.id));

            projectsGrid.appendChild(card);
        });
    }

    renderProjects();
});
