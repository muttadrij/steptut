var Designer = (function () {
  var guideId = null;
  var target = 'cover';
  var blocks = [];
  var selectedBlockId = null;
  var history = [];
  var historyIdx = -1;
  var dragSrcIdx = null;

  // =====================
  // BLOCK DEFINITIONS
  // =====================
  var blockDefaults = {
    hero: {
      label: (window.AppI18n ? AppI18n.get('k_50ac317d') : 'عنوان رئيسي'),
      content: { title: (window.AppI18n ? AppI18n.get('k_b7a606cf') : 'عنوان الدليل'), subtitle: (window.AppI18n ? AppI18n.get('k_97726080') : 'وصف قصير عن محتوى الدليل') },
      style: { bg: '#312e81', color: '#ffffff', subtitleColor: '#c7d2fe', fontSize: '32', subtitleSize: '16', padding: '60', align: 'center' }
    },
    badge: {
      label: (window.AppI18n ? AppI18n.get('k_cec325c8') : 'شارة'),
      content: { text: (window.AppI18n ? AppI18n.get('k_91dca051') : 'دليل تفاعلي') },
      style: { bg: '#ddd6fe', color: '#6366f1', fontSize: '13', padding: '8', borderRadius: '20' }
    },
    stats: {
      label: (window.AppI18n ? AppI18n.get('k_ec198cea') : 'إحصائيات'),
      content: { items: (window.AppI18n ? AppI18n.get('k_4e6aea82') : '{steps} خطوة | {date}') },
      style: { bg: 'transparent', color: '#94a3b8', fontSize: '13', padding: '8' }
    },
    divider: {
      label: (window.AppI18n ? AppI18n.get('k_66080a01') : 'فاصل'),
      content: { type: 'line' },
      style: { color: '#e2e8f0', thickness: '1', width: '80', padding: '16', margin: '0' }
    },
    text: {
      label: (window.AppI18n ? AppI18n.get('k_ea433dcf') : 'نص'),
      content: { text: (window.AppI18n ? AppI18n.get('k_7d872b51') : 'أدخل النص هنا...') },
      style: { color: '#334155', fontSize: '15', padding: '16', align: 'center', lineHeight: '1.7', fontWeight: '400' }
    },
    image: {
      label: (window.AppI18n ? AppI18n.get('k_22d88250') : 'صورة'),
      content: { src: '', alt: (window.AppI18n ? AppI18n.get('k_22d88250') : 'صورة') },
      style: { width: '80', borderRadius: '12', padding: '16', align: 'center' }
    },
    brand: {
      label: (window.AppI18n ? AppI18n.get('k_31f04713') : 'علامة تجارية'),
      content: { text: 'Steptut' },
      style: { color: '#94a3b8', fontSize: '12', padding: '20', align: 'center' }
    },
    spacer: {
      label: (window.AppI18n ? AppI18n.get('k_8787e393') : 'مسافة'),
      content: {},
      style: { height: '40' }
    },
    icontext: {
      label: (window.AppI18n ? AppI18n.get('k_7b454748') : 'أيقونة + نص'),
      content: { icon: '🎯', text: (window.AppI18n ? AppI18n.get('k_5f6140d0') : 'نص توضيحي') },
      style: { color: '#334155', fontSize: '15', iconSize: '28', padding: '16', gap: '12', align: 'center' }
    },
    cta: {
      label: (window.AppI18n ? AppI18n.get('k_f43ec96a') : 'زر CTA'),
      content: { text: (window.AppI18n ? AppI18n.get('k_faf9eee2') : 'ابدأ الآن'), url: '#' },
      style: { bg: '#4f46e5', color: '#ffffff', fontSize: '15', padding: '12', borderRadius: '8', width: '200', align: 'center' }
    },
    customhtml: {
      label: (window.AppI18n ? AppI18n.get('k_caf3ad20') : 'HTML مخصص'),
      content: { html: '<div style="padding:20px;text-align:center;color:#64748b;">HTML مخصص</div>' },
      style: { padding: '0' }
    },
    gradienthero: {
      label: (window.AppI18n ? AppI18n.get('k_fd65c5f3') : 'عنوان متدرج'),
      content: { title: (window.AppI18n ? AppI18n.get('k_f854d85e') : 'دليل إرشادي احترافي'), subtitle: (window.AppI18n ? AppI18n.get('k_029ac666') : 'تعلم خطوة بخطوة كيفية إنجاز المهمة') },
      style: { gradFrom: '#4f46e5', gradTo: '#7c3aed', color: '#ffffff', subtitleColor: '#e0e7ff', fontSize: '36', subtitleSize: '16', padding: '80', align: 'center' }
    },
    featuregrid: {
      label: (window.AppI18n ? AppI18n.get('k_a36bb14a') : 'شبكة مميزات'),
      content: { items: (window.AppI18n ? AppI18n.get('k_4d088d19') : '📋 خطوات واضحة|📸 صور توضيحية|⚡ سريع وسهل|🎯 نتائج مضمونة') },
      style: { bg: '#f8fafc', color: '#1e293b', fontSize: '14', padding: '24', columns: '2', gap: '12', itemBg: '#ffffff', itemRadius: '10' }
    },
    quote: {
      label: (window.AppI18n ? AppI18n.get('k_88050128') : 'اقتباس'),
      content: { text: (window.AppI18n ? AppI18n.get('k_6a8a3b53') : 'أفضل طريقة للتعلم هي الممارسة خطوة بخطوة.'), author: 'Steptut' },
      style: { bg: '#f1f5f9', color: '#334155', authorColor: '#6366f1', fontSize: '18', padding: '32', borderColor: '#6366f1', align: 'center' }
    },
    progress: {
      label: (window.AppI18n ? AppI18n.get('k_ec2063a5') : 'شريط تقدم'),
      content: { label: (window.AppI18n ? AppI18n.get('k_2a88fd7c') : 'نسبة الإنجاز'), value: '100' },
      style: { bg: '#f1f5f9', barColor: '#4f46e5', color: '#1e293b', fontSize: '13', padding: '16', height: '10', radius: '8' }
    },
    sociallinks: {
      label: (window.AppI18n ? AppI18n.get('k_14c5a0a2') : 'روابط تواصل'),
      content: { items: (window.AppI18n ? AppI18n.get('k_6825d2cf') : '🌐 الموقع|✉️ البريد|📱 تويتر') },
      style: { bg: 'transparent', color: '#4f46e5', fontSize: '13', padding: '16', gap: '12', align: 'center' }
    },
    twocol: {
      label: (window.AppI18n ? AppI18n.get('k_87f7989c') : 'عمودين'),
      content: { right: (window.AppI18n ? AppI18n.get('k_74a73fe9') : 'المحتوى الأيمن - يمكنك كتابة نص هنا'), left: (window.AppI18n ? AppI18n.get('k_aaf2a65d') : 'المحتوى الأيسر - أو وصف إضافي') },
      style: { bg: '#ffffff', color: '#334155', fontSize: '14', padding: '24', gap: '20', colBg: '#f8fafc', colRadius: '10', colPadding: '20' }
    },
    alert: {
      label: (window.AppI18n ? AppI18n.get('k_5540ce43') : 'تنبيه'),
      content: { text: (window.AppI18n ? AppI18n.get('k_9de95748') : 'ملاحظة: تأكد من اتباع الخطوات بالترتيب للحصول على أفضل نتيجة.'), type: 'info' },
      style: { fontSize: '14', padding: '16', borderRadius: '10' }
    },
    checklist: {
      label: (window.AppI18n ? AppI18n.get('k_72f8edd2') : 'قائمة مهام'),
      content: { items: (window.AppI18n ? AppI18n.get('k_44d7abe5') : 'اقرأ التعليمات|اتبع الخطوات|تحقق من النتيجة|احفظ العمل') },
      style: { bg: '#ffffff', color: '#334155', fontSize: '14', padding: '16', checkColor: '#22c55e' }
    },
    timeline: {
      label: (window.AppI18n ? AppI18n.get('k_125b985f') : 'جدول زمني'),
      content: { items: (window.AppI18n ? AppI18n.get('k_8cd40107') : 'البداية: افتح التطبيق|الخطوة الأولى: اختر القالب|الخطوة الثانية: عدّل المحتوى|النهاية: احفظ وصدّر') },
      style: { bg: '#ffffff', color: '#1e293b', lineColor: '#4f46e5', dotColor: '#4f46e5', fontSize: '14', padding: '24' }
    },
    testimonial: {
      label: (window.AppI18n ? AppI18n.get('k_a2095ac8') : 'شهادة عميل'),
      content: { text: (window.AppI18n ? AppI18n.get('k_a5f990f8') : 'أداة رائعة ساعدتني في إنشاء أدلة احترافية بسرعة فائقة!'), author: (window.AppI18n ? AppI18n.get('k_dd087501') : 'أحمد محمد'), role: (window.AppI18n ? AppI18n.get('k_bf613b54') : 'مدير منتج'), avatar: '👤' },
      style: { bg: '#f8fafc', color: '#334155', authorColor: '#4f46e5', fontSize: '16', padding: '32', borderRadius: '16', align: 'center' }
    },
    numberedlist: {
      label: (window.AppI18n ? AppI18n.get('k_8ba51608') : 'قائمة مرقمة'),
      content: { items: (window.AppI18n ? AppI18n.get('k_da24092c') : 'افتح التطبيق أو الموقع المطلوب|اتبع الخطوات الموضحة بالترتيب|تحقق من كل خطوة قبل الانتقال|احفظ عملك عند الانتهاء') },
      style: { bg: '#ffffff', color: '#334155', numBg: '#4f46e5', numColor: '#ffffff', fontSize: '15', padding: '20', gap: '12' }
    },
    iconsgrid: {
      label: (window.AppI18n ? AppI18n.get('k_560b37d5') : 'شبكة أيقونات'),
      content: { items: (window.AppI18n ? AppI18n.get('k_7e362b44') : '📸 لقطات شاشة|📝 شروحات مفصلة|🎨 تصميم احترافي|📤 تصدير متعدد|🎯 دقة عالية|⚡ سريع وسهل') },
      style: { bg: '#f1f5f9', color: '#1e293b', fontSize: '13', iconSize: '32', padding: '24', columns: '3', gap: '12', itemBg: '#ffffff', itemRadius: '12' }
    },
    codeblock: {
      label: (window.AppI18n ? AppI18n.get('k_56935717') : 'كود برمجي'),
      content: { code: '// مثال على كود برمجي\nconst guide = new Steptut();\nguide.start();\nguide.captureStep("الخطوة الأولى");', lang: 'javascript' },
      style: { bg: '#1e293b', color: '#e2e8f0', fontSize: '13', padding: '20', borderRadius: '10' }
    },
    accordion: {
      label: (window.AppI18n ? AppI18n.get('k_72b60eb3') : 'أسئلة متكررة'),
      content: { items: (window.AppI18n ? AppI18n.get('k_b5a39230') : 'ما هو Steptut؟=أداة لإنشاء أدلة تفاعلية خطوة بخطوة|كيف أبدأ التسجيل؟=اضغط على زر بدء التسجيل ثم تصفح عادي|ما صيغ التصدير المتاحة؟=PDF, HTML, Markdown, JSON, GIF, وأكثر') },
      style: { bg: '#ffffff', color: '#1e293b', headerBg: '#f8fafc', accentColor: '#4f46e5', fontSize: '14', padding: '20', borderRadius: '10', gap: '8' }
    },
    ribbon: {
      label: (window.AppI18n ? AppI18n.get('k_0fa2c28d') : 'شريط مميز'),
      content: { text: (window.AppI18n ? AppI18n.get('k_1a7bcce3') : 'الأكثر استخداماً'), subtitle: (window.AppI18n ? AppI18n.get('k_51c5b9c8') : 'موثوق من أكثر من 10,000 مستخدم') },
      style: { gradFrom: '#f59e0b', gradTo: '#ef4444', color: '#ffffff', subtitleColor: '#fef3c7', fontSize: '18', subtitleSize: '13', padding: '20', align: 'center' }
    },
    stepsoverview: {
      label: (window.AppI18n ? AppI18n.get('k_0cb9c9a3') : 'نظرة على الخطوات'),
      content: { items: (window.AppI18n ? AppI18n.get('k_a4ac261a') : 'إعداد البيئة|🔧|تنفيذ الخطوات|⚙️|مراجعة النتائج|📋|التصدير النهائي|📤') },
      style: { bg: '#f8fafc', color: '#1e293b', accentColor: '#4f46e5', fontSize: '13', padding: '24', gap: '16' }
    },
    qrcode: {
      label: (window.AppI18n ? AppI18n.get('k_6fe77abd') : 'رمز QR'),
      content: { url: 'https://example.com', label: (window.AppI18n ? AppI18n.get('k_62d587ad') : 'امسح للوصول السريع') },
      style: { size: '160', fg: '#000000', bg: '#ffffff', padding: '24', align: 'center', labelColor: '#64748b', labelSize: '13' }
    },
    pricing: {
      label: (window.AppI18n ? AppI18n.get('k_c52851d7') : 'بطاقة سعر'),
      content: { plan: (window.AppI18n ? AppI18n.get('k_bd98ce60') : 'احترافي'), price: '$29', period: (window.AppI18n ? AppI18n.get('k_cc6fa4ec') : '/شهرياً'), features: (window.AppI18n ? AppI18n.get('k_14486eb4') : 'تصدير غير محدود|دعم فني 24/7|ميزات متقدمة|بدون علامة مائية'), cta: (window.AppI18n ? AppI18n.get('k_faf9eee2') : 'ابدأ الآن') },
      style: { bg: '#ffffff', color: '#1e293b', accentColor: '#6366f1', borderColor: '#e2e8f0', borderRadius: '16', padding: '32', featured: 'false' }
    },
    videoEmbed: {
      label: (window.AppI18n ? AppI18n.get('k_50b93068') : 'فيديو مضمن'),
      content: { url: 'https://www.youtube.com/embed/dQw4w9WgXcQ', title: (window.AppI18n ? AppI18n.get('k_9656f7cd') : 'شاهد الشرح') },
      style: { bg: '#000000', padding: '24', borderRadius: '12', maxWidth: '720', aspectRatio: '56.25' }
    },
    tableblock: {
      label: (window.AppI18n ? AppI18n.get('k_64b2ab32') : 'جدول'),
      content: { headers: (window.AppI18n ? AppI18n.get('k_e7196939') : 'الميزة|المجاني|المدفوع'), rows: (window.AppI18n ? AppI18n.get('k_9c11b26a') : 'عدد الشروحات|5|غير محدود
التصدير PDF|لا|نعم
التصدير GIF|لا|نعم
اللوجو|لا|نعم') },
      style: { bg: '#ffffff', color: '#1e293b', headerBg: '#6366f1', headerColor: '#ffffff', borderColor: '#e2e8f0', fontSize: '13', padding: '0', borderRadius: '12' }
    },
    marquee: {
      label: (window.AppI18n ? AppI18n.get('k_791fae5b') : 'شريط متحرك'),
      content: { text: (window.AppI18n ? AppI18n.get('k_0ec29aab') : 'Steptut — أقوى أداة لإنشاء الشروحات التفاعلية — جرّب الآن مجاناً —') },
      style: { bg: '#6366f1', color: '#ffffff', fontSize: '14', padding: '10', speed: '30' }
    },
    teamgrid: {
      label: (window.AppI18n ? AppI18n.get('k_cd54bc26') : 'فريق العمل'),
      content: { members: (window.AppI18n ? AppI18n.get('k_1d004827') : 'أحمد محمد|مطور رئيسي|👨‍💻
سارة أحمد|مصممة UI|👩‍🎨
محمد علي|مدير المنتج|👨‍💼') },
      style: { bg: '#f8fafc', color: '#1e293b', subtitleColor: '#64748b', accentColor: '#6366f1', columns: '3', padding: '32', gap: '20', borderRadius: '12' }
    },
    toc: {
      label: (window.AppI18n ? AppI18n.get('k_db326b67') : 'فهرس تلقائي'),
      content: { title: (window.AppI18n ? AppI18n.get('k_232ae0af') : 'فهرس الخطوات'), subtitle: (window.AppI18n ? AppI18n.get('k_69a86b5d') : 'المحتويات') },
      style: { bg: '#ffffff', color: '#1e293b', accentColor: '#6366f1', fontSize: '14', titleSize: '28', padding: '40' }
    },
    linkbutton: {
      label: (window.AppI18n ? AppI18n.get('k_34f56ab5') : 'زر رابط'),
      content: { text: (window.AppI18n ? AppI18n.get('k_96b9fd4d') : 'افتح الرابط'), url: 'https://example.com', icon: '🔗' },
      style: { bg: '#6366f1', color: '#ffffff', fontSize: '16', borderRadius: '12', padding: '16', width: '280', align: 'center' }
    },
    callout: {
      label: (window.AppI18n ? AppI18n.get('k_d7c6d7e9') : 'صندوق تنبيه'),
      content: { title: (window.AppI18n ? AppI18n.get('k_2686628f') : 'ملاحظة مهمة'), text: (window.AppI18n ? AppI18n.get('k_89ec2135') : 'هذا نص توضيحي مهم يظهر بشكل بارز'), icon: '💡' },
      style: { bg: '#eff6ff', accentColor: '#3b82f6', color: '#1e293b', titleColor: '#1d4ed8', fontSize: '14', borderRadius: '12', padding: '24' }
    },
    pattern: {
      label: (window.AppI18n ? AppI18n.get('k_9d8826cb') : 'زخرفة / نمط'),
      content: { patternType: 'dots' },
      style: { color1: '#6366f1', color2: '#818cf8', opacity: '0.15', scale: '30', height: '120', bgColor: 'transparent' }
    }
  };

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
      var name = prompt((window.AppI18n ? AppI18n.get('k_dc7fa1bc') : 'اسم الصفحة الجديدة:'), 'صفحة ' + (document.getElementById('editTarget').options.length - 1));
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
      // Save current page blocks first, THEN switch to new page
      savePageList();
      // Save old target's blocks first (sequential via storageChain)
      saveBlocks();
      // Now switch target and save empty blocks for new page
      setTimeout(function () {
        target = pageId;
        sel.value = pageId;
        blocks = [];
        history = [JSON.stringify(blocks)]; historyIdx = 0;
        renderCanvas();
        saveBlocks();
        updateRemovePageBtn();
        showToast('تم إنشاء "' + name + '"');
      }, 150); // Small delay to let the first save complete
    });

    document.getElementById('removePageBtn').addEventListener('click', function () {
      var sel = document.getElementById('editTarget');
      if (sel.value === 'cover' || sel.value === 'conclusion') return;
      if (!confirm((window.AppI18n ? AppI18n.get('k_0ae03c83') : 'حذف هذه الصفحة ومحتواها؟'))) return;
      var pageId = sel.value;
      // Remove from storage
      chrome.storage.local.get('designerBlocks', function (result) {
        var all = result.designerBlocks || {};
        delete all[guideId + '_' + pageId];
        chrome.storage.local.set({ designerBlocks: all });
      });
      // Remove option
      sel.querySelector('option[value="' + pageId + '"]').remove();
      sel.value = 'cover';
      target = 'cover';
      loadBlocks();
      savePageList();
      updateRemovePageBtn();
      showToast((window.AppI18n ? AppI18n.get('k_c0e4a669') : 'تم حذف الصفحة'));
    });

    // Load custom pages
    loadCustomPages();

    document.getElementById('saveDesigner').addEventListener('click', function () {
      saveBlocks();
      showToast((window.AppI18n ? AppI18n.get('k_7b9c60b6') : 'تم الحفظ'));
      setTimeout(function () { goBack(); }, 800);
    });
    document.getElementById('backToEditor').addEventListener('click', function () {
      if (blocks.length > 0) saveBlocks();
      goBack();
    });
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

    loadBlocks();
  }

  // =====================
  // STORAGE
  // =====================
  function loadBlocks() {
    chrome.storage.local.get('designerBlocks', function (result) {
      var all = result.designerBlocks || {};
      var key = guideId + '_' + target;
      blocks = all[key] || [];
      history = [JSON.stringify(blocks)];
      historyIdx = 0;
      renderCanvas();
      deselectBlock();
    });
  }

  function saveBlocks() {
    chrome.storage.local.get('designerBlocks', function (result) {
      var all = result.designerBlocks || {};
      var key = guideId + '_' + target;
      all[key] = blocks;
      chrome.storage.local.set({ designerBlocks: all });
    });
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
  }

  function undo() {
    if (historyIdx <= 0) return;
    historyIdx--;
    blocks = JSON.parse(history[historyIdx]);
    renderCanvas();
    showProps();
  }

  function redo() {
    if (historyIdx >= history.length - 1) return;
    historyIdx++;
    blocks = JSON.parse(history[historyIdx]);
    renderCanvas();
    showProps();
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
    var def = blockDefaults[type];
    if (!def) return;
    var block = {
      id: 'blk_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      type: type,
      content: JSON.parse(JSON.stringify(def.content)),
      style: JSON.parse(JSON.stringify(def.style))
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
        '<button class="ds-block-action-btn" data-action="up" title=(window.AppI18n ? AppI18n.get("k_545f4697") : "لأعلى")><i class="bi bi-chevron-up"></i></button>' +
        '<button class="ds-block-action-btn" data-action="down" title=(window.AppI18n ? AppI18n.get("k_061987d8") : "لأسفل")><i class="bi bi-chevron-down"></i></button>' +
        '<button class="ds-block-action-btn" data-action="dup" title=(window.AppI18n ? AppI18n.get("k_ce0055eb") : "تكرار")><i class="bi bi-copy"></i></button>' +
        '<button class="ds-block-action-btn" data-action="del" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف") style="background:#ef4444;"><i class="bi bi-trash3"></i></button>' +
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
        var src = c.src || 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAwIiBoZWlnaHQ9IjIwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZTJlOGYwIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGRvbWluYW50LWJhc2VsaW5lPSJtaWRkbGUiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZpbGw9IiM5NGEzYjgiIGZvbnQtc2l6ZT0iMjAiIGZvbnQtZmFtaWx5PSJzYW5zLXNlcmlmIj7Ytdi12YjYsdipPC90ZXh0Pjwvc3ZnPg==';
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
          soHtml += '<div style="font-size:11px;color:' + s.accentColor + ';font-weight:700;margin-bottom:4px;">خطوة ' + stepNum + '</div>';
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
        if (featured) pHtml += '<div style="position:absolute;top:12px;right:-30px;background:' + s.accentColor + ';color:white;padding:4px 40px;font-size:10px;font-weight:700;transform:rotate(45deg);">مميز</div>';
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
        tocHtml += '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px dashed ' + s.accentColor + '40;"><span style="color:' + s.accentColor + ';font-weight:700;font-size:' + s.fontSize + 'px;">1</span><span style="color:' + s.color + ';font-size:' + s.fontSize + 'px;">الخطوة الأولى</span></div>';
        tocHtml += '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px dashed ' + s.accentColor + '40;"><span style="color:' + s.accentColor + ';font-weight:700;font-size:' + s.fontSize + 'px;">2</span><span style="color:' + s.color + ';font-size:' + s.fontSize + 'px;">الخطوة الثانية</span></div>';
        tocHtml += '<div style="display:flex;align-items:center;gap:10px;padding:10px 0;"><span style="color:' + s.accentColor + ';font-weight:700;font-size:' + s.fontSize + 'px;">3</span><span style="color:' + s.color + ';font-size:' + s.fontSize + 'px;">الخطوة الثالثة</span></div>';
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
        return '<div style="padding:16px;color:#94a3b8;">بلوك غير معروف</div>';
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

    var html = '<div style="font-weight:700;font-size:13px;margin-bottom:12px;color:#818cf8;">' +
      blockDefaults[block.type].label + '</div>';

    var contentFields = getContentFields(block.type);
    contentFields.forEach(function (f) {
      html += renderPropField(f, block.content[f.key], 'content', block);
    });

    var styleFields = getStyleFields(block.type);
    if (styleFields.length) {
      html += '<div style="font-size:11px;font-weight:700;color:#64748b;margin:14px 0 6px;padding-top:10px;border-top:1px solid #334155;">التنسيق</div>';
      styleFields.forEach(function (f) {
        html += renderPropField(f, block.style[f.key], 'style', block);
      });
    }

    html += '<button class="ds-delete-block" id="propDeleteBlock"><i class="bi bi-trash3"></i> حذف البلوك</button>';
    propsContent.innerHTML = html;

    // Standard inputs (text, color, range, select)
    propsContent.querySelectorAll('input[data-prop-key], select[data-prop-key], textarea[data-prop-key]').forEach(function (input) {
      if (input.closest('.ds-itemlist, .ds-iconlist, .ds-pairlist, .ds-tableinput, .ds-memberlist')) return;
      input.addEventListener('input', function () {
        var category = input.dataset.propCat;
        var key = input.dataset.propKey;
        block[category][key] = input.type === 'checkbox' ? input.checked : input.value;
        renderCanvas();
        saveBlocks();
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
          renderCanvas();
          saveBlocks();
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
        renderCanvas();
        saveBlocks();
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
        var row = document.createElement('div');
        row.className = 'ds-itemlist-row';
        row.innerHTML = '<span class="ds-itemlist-num">' + (count + 1) + '</span>' +
          '<input type="text" class="ds-itemlist-input" value="" data-idx="' + count + '" placeholder="...">' +
          '<button class="ds-itemlist-remove" data-idx="' + count + '" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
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
        renderCanvas();
        saveBlocks();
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
        var row = document.createElement('div');
        row.className = 'ds-iconlist-row';
        row.innerHTML = '<input type="text" class="ds-iconlist-icon" value="" placeholder="Icon">' +
          '<input type="text" class="ds-iconlist-text" value="" placeholder=(window.AppI18n ? AppI18n.get("k_09cff955") : "النص")>' +
          '<button class="ds-itemlist-remove" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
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
        renderCanvas();
        saveBlocks();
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
        var row = document.createElement('div');
        row.className = 'ds-pairlist-row';
        row.innerHTML = '<div class="ds-pairlist-fields">' +
          '<input type="text" class="ds-pairlist-key" value="" placeholder=(window.AppI18n ? AppI18n.get("k_39be2a6d") : "السؤال")>' +
          '<textarea class="ds-pairlist-value" placeholder=(window.AppI18n ? AppI18n.get("k_3563142e") : "الإجابة")></textarea></div>' +
          '<button class="ds-itemlist-remove" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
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
        renderCanvas();
        saveBlocks();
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
          headerInput.dataset.col = newIdx; headerInput.placeholder = 'عمود ' + (newIdx + 1);
          headerInput.addEventListener('input', syncTable);
          addColBtn.parentNode.insertBefore(headerInput, addColBtn);
          // Add cell to each data row
          tableEl.querySelectorAll('.ds-table-data-row').forEach(function (row) {
            var cell = document.createElement('input');
            cell.type = 'text'; cell.className = 'ds-table-data-cell';
            cell.dataset.row = row.dataset.row; cell.dataset.col = newIdx;
            cell.placeholder = '...';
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
            cellsHtml += '<input type="text" class="ds-table-data-cell" value="" data-row="' + rowCount + '" data-col="' + c + '" placeholder="...">';
          }
          cellsHtml += '<button class="ds-itemlist-remove ds-table-remove-row" data-row="' + rowCount + '" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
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
        renderCanvas();
        saveBlocks();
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
        row.innerHTML = '<input type="text" class="ds-member-avatar" value="" placeholder="Emoji">' +
          '<div class="ds-member-fields">' +
          '<input type="text" class="ds-member-name" value="" placeholder=(window.AppI18n ? AppI18n.get("k_2e8b171b") : "الاسم")>' +
          '<input type="text" class="ds-member-role" value="" placeholder=(window.AppI18n ? AppI18n.get("k_c4c51026") : "المنصب")>' +
          '</div>' +
          '<button class="ds-itemlist-remove" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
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
        { key: 'title', label: (window.AppI18n ? AppI18n.get('k_6dc65880') : 'العنوان'), type: 'text' },
        { key: 'subtitle', label: (window.AppI18n ? AppI18n.get('k_8d742d50') : 'العنوان الفرعي'), type: 'text' }
      ];
      case 'badge': return [{ key: 'text', label: (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص'), type: 'text' }];
      case 'stats': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_c783411c') : 'المحتوى ({steps}, {date})'), type: 'text', hint: (window.AppI18n ? AppI18n.get('k_fa102f8b') : 'استخدم {steps} لعدد الخطوات و {date} للتاريخ') }];
      case 'divider': return [{ key: 'type', label: (window.AppI18n ? AppI18n.get('k_a70b0172') : 'النوع'), type: 'select', options: [{ v: 'line', l: (window.AppI18n ? AppI18n.get('k_05d27768') : 'خط') }, { v: 'dashed', l: (window.AppI18n ? AppI18n.get('k_0e995b15') : 'متقطع') }, { v: 'dotted', l: (window.AppI18n ? AppI18n.get('k_36a84cfe') : 'منقط') }] }];
      case 'text': return [{ key: 'text', label: (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص'), type: 'textarea' }];
      case 'image': return [
        { key: 'src', label: (window.AppI18n ? AppI18n.get('k_d31448ad') : 'رفع صورة'), type: 'file' },
        { key: 'alt', label: (window.AppI18n ? AppI18n.get('k_f1e40a47') : 'النص البديل'), type: 'text' }
      ];
      case 'brand': return [{ key: 'text', label: (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص'), type: 'text' }];
      case 'spacer': return [];
      case 'icontext': return [
        { key: 'icon', label: (window.AppI18n ? AppI18n.get('k_0c26ee69') : 'الأيقونة (emoji)'), type: 'text' },
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص'), type: 'text' }
      ];
      case 'cta': return [
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_a955d706') : 'نص الزر'), type: 'text' },
        { key: 'url', label: (window.AppI18n ? AppI18n.get('k_615e66bc') : 'الرابط'), type: 'text' }
      ];
      case 'customhtml': return [{ key: 'html', label: (window.AppI18n ? AppI18n.get('k_a0e741d8') : 'كود HTML'), type: 'textarea' }];
      case 'gradienthero': return [
        { key: 'title', label: (window.AppI18n ? AppI18n.get('k_6dc65880') : 'العنوان'), type: 'text' },
        { key: 'subtitle', label: (window.AppI18n ? AppI18n.get('k_8d742d50') : 'العنوان الفرعي'), type: 'text' }
      ];
      case 'featuregrid': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_65d289f5') : 'العناصر'), type: 'itemlist', sep: '|', placeholder: (window.AppI18n ? AppI18n.get('k_c6045b4d') : 'عنصر جديد') }];
      case 'quote': return [
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_12b5ecd6') : 'الاقتباس'), type: 'textarea' },
        { key: 'author', label: (window.AppI18n ? AppI18n.get('k_9283ea61') : 'الكاتب'), type: 'text' }
      ];
      case 'progress': return [
        { key: 'label', label: (window.AppI18n ? AppI18n.get('k_6dc65880') : 'العنوان'), type: 'text' },
        { key: 'value', label: (window.AppI18n ? AppI18n.get('k_a912aa6d') : 'النسبة (0-100)'), type: 'text' }
      ];
      case 'sociallinks': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_4a3cd7de') : 'الروابط'), type: 'itemlist', sep: '|', placeholder: (window.AppI18n ? AppI18n.get('k_1823f024') : 'رابط جديد') }];
      case 'twocol': return [
        { key: 'right', label: (window.AppI18n ? AppI18n.get('k_e742652a') : 'العمود الأيمن'), type: 'textarea' },
        { key: 'left', label: (window.AppI18n ? AppI18n.get('k_7b47d222') : 'العمود الأيسر'), type: 'textarea' }
      ];
      case 'alert': return [
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص'), type: 'textarea' },
        { key: 'type', label: (window.AppI18n ? AppI18n.get('k_a70b0172') : 'النوع'), type: 'select', options: [{ v: 'info', l: (window.AppI18n ? AppI18n.get('k_bfecd1ea') : 'معلومة') }, { v: 'warning', l: (window.AppI18n ? AppI18n.get('k_b34a4153') : 'تحذير') }, { v: 'success', l: (window.AppI18n ? AppI18n.get('k_04c0c5b5') : 'نجاح') }, { v: 'error', l: (window.AppI18n ? AppI18n.get('k_dc5b8b3a') : 'خطأ') }] }
      ];
      case 'checklist': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_06c67a18') : 'عناصر القائمة'), type: 'itemlist', sep: '|', placeholder: (window.AppI18n ? AppI18n.get('k_c6045b4d') : 'عنصر جديد') }];
      case 'timeline': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_ac3a57a6') : 'الأحداث'), type: 'itemlist', sep: '|', placeholder: (window.AppI18n ? AppI18n.get('k_3c651d98') : 'حدث جديد') }];
      case 'testimonial': return [
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_32f89832') : 'الشهادة'), type: 'textarea' },
        { key: 'author', label: (window.AppI18n ? AppI18n.get('k_2e8b171b') : 'الاسم'), type: 'text' },
        { key: 'role', label: (window.AppI18n ? AppI18n.get('k_c4c51026') : 'المنصب'), type: 'text' },
        { key: 'avatar', label: (window.AppI18n ? AppI18n.get('k_0c26ee69') : 'الأيقونة (emoji)'), type: 'text' }
      ];
      case 'numberedlist': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_65d289f5') : 'العناصر'), type: 'itemlist', sep: '|', placeholder: (window.AppI18n ? AppI18n.get('k_c6045b4d') : 'عنصر جديد') }];
      case 'iconsgrid': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_65d289f5') : 'العناصر'), type: 'iconlist', sep: '|', placeholder: (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص'), iconPlaceholder: (window.AppI18n ? AppI18n.get('k_54d72731') : 'الأيقونة') }];
      case 'codeblock': return [
        { key: 'code', label: (window.AppI18n ? AppI18n.get('k_1f41be38') : 'الكود'), type: 'textarea' },
        { key: 'lang', label: (window.AppI18n ? AppI18n.get('k_ceb2bb8d') : 'اللغة'), type: 'text' }
      ];
      case 'accordion': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_1bdaafff') : 'الأسئلة والإجابات'), type: 'pairlist', sep: '|', keySep: '=', keyLabel: (window.AppI18n ? AppI18n.get('k_39be2a6d') : 'السؤال'), valueLabel: (window.AppI18n ? AppI18n.get('k_3563142e') : 'الإجابة') }];
      case 'ribbon': return [
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_0d44b10e') : 'النص الرئيسي'), type: 'text' },
        { key: 'subtitle', label: (window.AppI18n ? AppI18n.get('k_d31bde86') : 'النص الفرعي'), type: 'text' }
      ];
      case 'stepsoverview': return [{ key: 'items', label: (window.AppI18n ? AppI18n.get('k_73b4cc17') : 'الخطوات'), type: 'iconlist', sep: '|', placeholder: (window.AppI18n ? AppI18n.get('k_6b5fb56f') : 'اسم الخطوة'), iconPlaceholder: 'Emoji' }];
      case 'qrcode': return [
        { key: 'url', label: (window.AppI18n ? AppI18n.get('k_8939674f') : 'الرابط أو النص'), type: 'text' },
        { key: 'label', label: (window.AppI18n ? AppI18n.get('k_5f6140d0') : 'نص توضيحي'), type: 'text' }
      ];
      case 'pricing': return [
        { key: 'plan', label: (window.AppI18n ? AppI18n.get('k_384df087') : 'اسم الخطة'), type: 'text' },
        { key: 'price', label: (window.AppI18n ? AppI18n.get('k_fa59c355') : 'السعر'), type: 'text' },
        { key: 'period', label: (window.AppI18n ? AppI18n.get('k_6079fc6b') : 'الفترة'), type: 'text' },
        { key: 'features', label: (window.AppI18n ? AppI18n.get('k_eb4a0a7b') : 'المميزات'), type: 'itemlist', sep: '|', placeholder: (window.AppI18n ? AppI18n.get('k_c5bfa1cf') : 'ميزة جديدة') },
        { key: 'cta', label: (window.AppI18n ? AppI18n.get('k_a955d706') : 'نص الزر'), type: 'text' }
      ];
      case 'videoEmbed': return [
        { key: 'url', label: (window.AppI18n ? AppI18n.get('k_046f39f6') : 'رابط الفيديو (embed)'), type: 'text' },
        { key: 'title', label: (window.AppI18n ? AppI18n.get('k_6dc65880') : 'العنوان'), type: 'text' }
      ];
      case 'tableblock': return [
        { key: '_table', label: (window.AppI18n ? AppI18n.get('k_831e72c2') : 'بيانات الجدول'), type: 'tableinput', headersKey: 'headers', rowsKey: 'rows' }
      ];
      case 'marquee': return [
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص'), type: 'text' }
      ];
      case 'teamgrid': return [
        { key: 'members', label: (window.AppI18n ? AppI18n.get('k_f1a79583') : 'أعضاء الفريق'), type: 'memberlist' }
      ];
      case 'toc': return [
        { key: 'title', label: (window.AppI18n ? AppI18n.get('k_a77bed44') : 'عنوان الفهرس'), type: 'text' },
        { key: 'subtitle', label: (window.AppI18n ? AppI18n.get('k_6f106e0d') : 'نص فرعي'), type: 'text' }
      ];
      case 'linkbutton': return [
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_a955d706') : 'نص الزر'), type: 'text' },
        { key: 'url', label: (window.AppI18n ? AppI18n.get('k_615e66bc') : 'الرابط'), type: 'text' },
        { key: 'icon', label: (window.AppI18n ? AppI18n.get('k_d2ff9131') : 'أيقونة (emoji)'), type: 'text' }
      ];
      case 'callout': return [
        { key: 'title', label: (window.AppI18n ? AppI18n.get('k_6dc65880') : 'العنوان'), type: 'text' },
        { key: 'text', label: (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص'), type: 'textarea' },
        { key: 'icon', label: (window.AppI18n ? AppI18n.get('k_d2ff9131') : 'أيقونة (emoji)'), type: 'text' }
      ];
      case 'pattern': return [
        { key: 'patternType', label: (window.AppI18n ? AppI18n.get('k_cc57b7d6') : 'نوع الزخرفة'), type: 'select', options: [
          { v: 'dots', l: (window.AppI18n ? AppI18n.get('k_9f7c7039') : 'نقاط') }, { v: 'grid', l: (window.AppI18n ? AppI18n.get('k_2a62eb3a') : 'شبكة') }, { v: 'diagonal', l: (window.AppI18n ? AppI18n.get('k_7a5f22b5') : 'خطوط مائلة') },
          { v: 'waves', l: (window.AppI18n ? AppI18n.get('k_91b35bce') : 'أمواج') }, { v: 'diamonds', l: (window.AppI18n ? AppI18n.get('k_fd5d0292') : 'معيّنات') }, { v: 'triangles', l: (window.AppI18n ? AppI18n.get('k_575ca709') : 'مثلثات') },
          { v: 'crosses', l: (window.AppI18n ? AppI18n.get('k_02b6a498') : 'صلبان') }, { v: 'hexagons', l: (window.AppI18n ? AppI18n.get('k_aea2e04e') : 'سداسيات') }, { v: 'zigzag', l: (window.AppI18n ? AppI18n.get('k_ef43d8cb') : 'متعرج') },
          { v: 'circles', l: (window.AppI18n ? AppI18n.get('k_f2d45997') : 'دوائر') }, { v: 'confetti', l: (window.AppI18n ? AppI18n.get('k_ceaaefce') : 'قصاصات') }
        ]}
      ];
      default: return [];
    }
  }

  function getStyleFields(type) {
    var common = [
      { key: 'padding', label: (window.AppI18n ? AppI18n.get('k_bf7a3b9a') : 'الهامش الداخلي'), type: 'range', min: 0, max: 80 }
    ];
    switch (type) {
      case 'hero': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_b51bfb65') : 'لون الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'subtitleColor', label: (window.AppI18n ? AppI18n.get('k_51fa845f') : 'لون العنوان الفرعي'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_aa04cbf5') : 'حجم العنوان'), type: 'range', min: 16, max: 60 },
        { key: 'subtitleSize', label: (window.AppI18n ? AppI18n.get('k_7771db7d') : 'حجم العنوان الفرعي'), type: 'range', min: 10, max: 30 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'badge': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_b51bfb65') : 'لون الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 30 },
        ...common
      ];
      case 'stats': return [
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_4851a7c0') : 'اللون'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        ...common
      ];
      case 'divider': return [
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_4851a7c0') : 'اللون'), type: 'color' },
        { key: 'thickness', label: (window.AppI18n ? AppI18n.get('k_0def6e7f') : 'السمك'), type: 'range', min: 1, max: 8 },
        { key: 'width', label: (window.AppI18n ? AppI18n.get('k_5e85c01a') : 'العرض (%)'), type: 'range', min: 20, max: 100 },
        ...common
      ];
      case 'text': return [
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_4851a7c0') : 'اللون'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 36 },
        { key: 'lineHeight', label: (window.AppI18n ? AppI18n.get('k_e167b738') : 'ارتفاع السطر'), type: 'select', options: [{ v: '1.2', l: (window.AppI18n ? AppI18n.get('k_6d695519') : 'ضيق') }, { v: '1.5', l: (window.AppI18n ? AppI18n.get('k_50f1c2d0') : 'عادي') }, { v: '1.7', l: (window.AppI18n ? AppI18n.get('k_180fbdd6') : 'مريح') }, { v: '2', l: (window.AppI18n ? AppI18n.get('k_9e49e847') : 'واسع') }] },
        { key: 'fontWeight', label: (window.AppI18n ? AppI18n.get('k_0def6e7f') : 'السمك'), type: 'select', options: [{ v: '300', l: (window.AppI18n ? AppI18n.get('k_c606be47') : 'خفيف') }, { v: '400', l: (window.AppI18n ? AppI18n.get('k_50f1c2d0') : 'عادي') }, { v: '600', l: (window.AppI18n ? AppI18n.get('k_14184253') : 'متوسط') }, { v: '700', l: (window.AppI18n ? AppI18n.get('k_c61cb82d') : 'عريض') }, { v: '800', l: (window.AppI18n ? AppI18n.get('k_0764a494') : 'أعرض') }] },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'image': return [
        { key: 'width', label: (window.AppI18n ? AppI18n.get('k_5e85c01a') : 'العرض (%)'), type: 'range', min: 20, max: 100 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 30 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'brand': return [
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_4851a7c0') : 'اللون'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'spacer': return [
        { key: 'height', label: (window.AppI18n ? AppI18n.get('k_f0782094') : 'الارتفاع'), type: 'range', min: 10, max: 120 }
      ];
      case 'icontext': return [
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_4851a7c0') : 'اللون'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_924fa4eb') : 'حجم النص'), type: 'range', min: 10, max: 30 },
        { key: 'iconSize', label: (window.AppI18n ? AppI18n.get('k_86440214') : 'حجم الأيقونة'), type: 'range', min: 16, max: 60 },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 4, max: 30 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'cta': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_b51bfb65') : 'لون الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 12, max: 24 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 30 },
        { key: 'width', label: (window.AppI18n ? AppI18n.get('k_7ac53c7f') : 'العرض (px)'), type: 'range', min: 100, max: 500 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'customhtml': return [...common];
      case 'gradienthero': return [
        { key: 'gradFrom', label: (window.AppI18n ? AppI18n.get('k_dc11906c') : 'لون التدرج (من)'), type: 'color' },
        { key: 'gradTo', label: (window.AppI18n ? AppI18n.get('k_e417f429') : 'لون التدرج (إلى)'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'subtitleColor', label: (window.AppI18n ? AppI18n.get('k_51fa845f') : 'لون العنوان الفرعي'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_aa04cbf5') : 'حجم العنوان'), type: 'range', min: 20, max: 60 },
        { key: 'subtitleSize', label: (window.AppI18n ? AppI18n.get('k_e7f13dc8') : 'حجم الفرعي'), type: 'range', min: 10, max: 30 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'featuregrid': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_b51bfb65') : 'لون الخلفية'), type: 'color' },
        { key: 'itemBg', label: (window.AppI18n ? AppI18n.get('k_004c80b1') : 'لون خلفية العنصر'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        { key: 'columns', label: (window.AppI18n ? AppI18n.get('k_fe4124df') : 'عدد الأعمدة'), type: 'select', options: [{ v: '2', l: '2' }, { v: '3', l: '3' }, { v: '4', l: '4' }] },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 4, max: 30 },
        { key: 'itemRadius', label: (window.AppI18n ? AppI18n.get('k_1892d0da') : 'استدارة العنصر'), type: 'range', min: 0, max: 20 },
        ...common
      ];
      case 'quote': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'authorColor', label: (window.AppI18n ? AppI18n.get('k_7a78f4cc') : 'لون الكاتب'), type: 'color' },
        { key: 'borderColor', label: (window.AppI18n ? AppI18n.get('k_6a355a2c') : 'لون الحد'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 12, max: 30 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'progress': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'barColor', label: (window.AppI18n ? AppI18n.get('k_482a3fd7') : 'لون الشريط'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'height', label: (window.AppI18n ? AppI18n.get('k_5db5f85a') : 'ارتفاع الشريط'), type: 'range', min: 4, max: 24 },
        { key: 'radius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 16 },
        ...common
      ];
      case 'sociallinks': return [
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_4851a7c0') : 'اللون'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 20 },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 4, max: 20 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'twocol': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'colBg', label: (window.AppI18n ? AppI18n.get('k_1501a857') : 'خلفية العمود'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 4, max: 40 },
        { key: 'colRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 20 },
        { key: 'colPadding', label: (window.AppI18n ? AppI18n.get('k_c3a1b708') : 'هامش العمود'), type: 'range', min: 8, max: 40 },
        ...common
      ];
      case 'alert': return [
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 20 },
        ...common
      ];
      case 'checklist': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'checkColor', label: (window.AppI18n ? AppI18n.get('k_8d216a0d') : 'لون العلامة'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        ...common
      ];
      case 'timeline': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'lineColor', label: (window.AppI18n ? AppI18n.get('k_a34cc25e') : 'لون الخط'), type: 'color' },
        { key: 'dotColor', label: (window.AppI18n ? AppI18n.get('k_ad9a8d22') : 'لون النقطة'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        ...common
      ];
      case 'testimonial': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'authorColor', label: (window.AppI18n ? AppI18n.get('k_c4f3a70b') : 'لون الاسم'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 12, max: 24 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 30 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'numberedlist': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'numBg', label: (window.AppI18n ? AppI18n.get('k_5640b8ad') : 'لون خلفية الرقم'), type: 'color' },
        { key: 'numColor', label: (window.AppI18n ? AppI18n.get('k_500013f7') : 'لون الرقم'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 4, max: 24 },
        ...common
      ];
      case 'iconsgrid': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'itemBg', label: (window.AppI18n ? AppI18n.get('k_23528b2b') : 'خلفية العنصر'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_924fa4eb') : 'حجم النص'), type: 'range', min: 10, max: 24 },
        { key: 'iconSize', label: (window.AppI18n ? AppI18n.get('k_86440214') : 'حجم الأيقونة'), type: 'range', min: 16, max: 60 },
        { key: 'columns', label: (window.AppI18n ? AppI18n.get('k_526227ab') : 'الأعمدة'), type: 'select', options: [{ v: '2', l: '2' }, { v: '3', l: '3' }, { v: '4', l: '4' }] },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 4, max: 24 },
        { key: 'itemRadius', label: (window.AppI18n ? AppI18n.get('k_1892d0da') : 'استدارة العنصر'), type: 'range', min: 0, max: 24 },
        ...common
      ];
      case 'codeblock': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_d21191c5') : 'لون الكود'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 20 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 20 },
        ...common
      ];
      case 'accordion': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'headerBg', label: (window.AppI18n ? AppI18n.get('k_bcecf64c') : 'خلفية العنوان'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'accentColor', label: (window.AppI18n ? AppI18n.get('k_90f66ec9') : 'لون التأكيد'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 20 },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 4, max: 20 },
        ...common
      ];
      case 'ribbon': return [
        { key: 'gradFrom', label: (window.AppI18n ? AppI18n.get('k_dc11906c') : 'لون التدرج (من)'), type: 'color' },
        { key: 'gradTo', label: (window.AppI18n ? AppI18n.get('k_e417f429') : 'لون التدرج (إلى)'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'subtitleColor', label: (window.AppI18n ? AppI18n.get('k_5942d2cd') : 'لون النص الفرعي'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_aa04cbf5') : 'حجم العنوان'), type: 'range', min: 12, max: 36 },
        { key: 'subtitleSize', label: (window.AppI18n ? AppI18n.get('k_e7f13dc8') : 'حجم الفرعي'), type: 'range', min: 10, max: 20 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'stepsoverview': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'accentColor', label: (window.AppI18n ? AppI18n.get('k_90f66ec9') : 'لون التأكيد'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 20 },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 8, max: 30 },
        ...common
      ];
      case 'qrcode': return [
        { key: 'size', label: (window.AppI18n ? AppI18n.get('k_6237729d') : 'الحجم (px)'), type: 'range', min: 80, max: 300 },
        { key: 'fg', label: (window.AppI18n ? AppI18n.get('k_4df9d18e') : 'لون الـ QR'), type: 'color' },
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_b51bfb65') : 'لون الخلفية'), type: 'color' },
        { key: 'labelColor', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'labelSize', label: (window.AppI18n ? AppI18n.get('k_924fa4eb') : 'حجم النص'), type: 'range', min: 10, max: 20 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'pricing': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'accentColor', label: (window.AppI18n ? AppI18n.get('k_90f66ec9') : 'لون التأكيد'), type: 'color' },
        { key: 'borderColor', label: (window.AppI18n ? AppI18n.get('k_6a355a2c') : 'لون الحد'), type: 'color' },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 30 },
        { key: 'featured', label: (window.AppI18n ? AppI18n.get('k_5b8bbdeb') : 'مميزة'), type: 'select', options: [{ v: 'false', l: (window.AppI18n ? AppI18n.get('k_b27ea934') : 'لا') }, { v: 'true', l: (window.AppI18n ? AppI18n.get('k_e1dadf4c') : 'نعم') }] },
        ...common
      ];
      case 'videoEmbed': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 30 },
        { key: 'maxWidth', label: (window.AppI18n ? AppI18n.get('k_b1d9aa89') : 'أقصى عرض (px)'), type: 'range', min: 300, max: 900 },
        { key: 'aspectRatio', label: (window.AppI18n ? AppI18n.get('k_621c7bd0') : 'نسبة الارتفاع (%)'), type: 'range', min: 40, max: 80 },
        ...common
      ];
      case 'tableblock': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'headerBg', label: (window.AppI18n ? AppI18n.get('k_42d6beea') : 'خلفية الرأس'), type: 'color' },
        { key: 'headerColor', label: (window.AppI18n ? AppI18n.get('k_649d76cf') : 'لون نص الرأس'), type: 'color' },
        { key: 'borderColor', label: (window.AppI18n ? AppI18n.get('k_6a355a2c') : 'لون الحد'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 20 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 20 },
        ...common
      ];
      case 'marquee': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 30 },
        { key: 'speed', label: (window.AppI18n ? AppI18n.get('k_c2657df5') : 'السرعة (ثانية)'), type: 'range', min: 5, max: 60 },
        ...common
      ];
      case 'teamgrid': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'subtitleColor', label: (window.AppI18n ? AppI18n.get('k_a9ee1a80') : 'لون المنصب'), type: 'color' },
        { key: 'accentColor', label: (window.AppI18n ? AppI18n.get('k_90f66ec9') : 'لون التأكيد'), type: 'color' },
        { key: 'columns', label: (window.AppI18n ? AppI18n.get('k_526227ab') : 'الأعمدة'), type: 'select', options: [{ v: '2', l: '2' }, { v: '3', l: '3' }, { v: '4', l: '4' }] },
        { key: 'gap', label: (window.AppI18n ? AppI18n.get('k_576b79d8') : 'المسافة'), type: 'range', min: 8, max: 40 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 30 },
        ...common
      ];
      case 'toc': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'accentColor', label: (window.AppI18n ? AppI18n.get('k_90f66ec9') : 'لون التأكيد'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_924fa4eb') : 'حجم النص'), type: 'range', min: 10, max: 24 },
        { key: 'titleSize', label: (window.AppI18n ? AppI18n.get('k_aa04cbf5') : 'حجم العنوان'), type: 'range', min: 16, max: 48 },
        ...common
      ];
      case 'linkbutton': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_b51bfb65') : 'لون الخلفية'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 12, max: 24 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 30 },
        { key: 'width', label: (window.AppI18n ? AppI18n.get('k_7ac53c7f') : 'العرض (px)'), type: 'range', min: 100, max: 500 },
        { key: 'align', label: (window.AppI18n ? AppI18n.get('k_82b89ec2') : 'المحاذاة'), type: 'select', options: [{ v: 'center', l: (window.AppI18n ? AppI18n.get('k_e3c8abcb') : 'وسط') }, { v: 'right', l: (window.AppI18n ? AppI18n.get('k_7135ce85') : 'يمين') }, { v: 'left', l: (window.AppI18n ? AppI18n.get('k_a6a4df3d') : 'يسار') }] },
        ...common
      ];
      case 'callout': return [
        { key: 'bg', label: (window.AppI18n ? AppI18n.get('k_61a955d4') : 'الخلفية'), type: 'color' },
        { key: 'accentColor', label: (window.AppI18n ? AppI18n.get('k_90f66ec9') : 'لون التأكيد'), type: 'color' },
        { key: 'color', label: (window.AppI18n ? AppI18n.get('k_b11ae536') : 'لون النص'), type: 'color' },
        { key: 'titleColor', label: (window.AppI18n ? AppI18n.get('k_0bf03508') : 'لون العنوان'), type: 'color' },
        { key: 'fontSize', label: (window.AppI18n ? AppI18n.get('k_e3ebfe45') : 'الحجم'), type: 'range', min: 10, max: 24 },
        { key: 'borderRadius', label: (window.AppI18n ? AppI18n.get('k_eaa55909') : 'الاستدارة'), type: 'range', min: 0, max: 24 },
        ...common
      ];
      case 'pattern': return [
        { key: 'color1', label: (window.AppI18n ? AppI18n.get('k_a71da15d') : 'اللون الأساسي'), type: 'color' },
        { key: 'color2', label: (window.AppI18n ? AppI18n.get('k_d50e66f3') : 'اللون الثانوي'), type: 'color' },
        { key: 'bgColor', label: (window.AppI18n ? AppI18n.get('k_b51bfb65') : 'لون الخلفية'), type: 'color' },
        { key: 'opacity', label: (window.AppI18n ? AppI18n.get('k_dcfa857c') : 'الشفافية'), type: 'range', min: 5, max: 100 },
        { key: 'scale', label: (window.AppI18n ? AppI18n.get('k_f0bca672') : 'حجم النمط'), type: 'range', min: 10, max: 80 },
        { key: 'height', label: (window.AppI18n ? AppI18n.get('k_f0782094') : 'الارتفاع'), type: 'range', min: 20, max: 300 }
      ];
      default: return common;
    }
  }

  function renderPropField(field, value, category, block) {
    var html = '<div class="ds-prop-group">';
    html += '<label class="ds-prop-label">' + field.label + '</label>';
    if (field.hint) html += '<small style="display:block;color:#64748b;font-size:10px;margin:-2px 0 4px;">' + field.hint + '</small>';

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
        html += '<option value="' + opt.v + '"' + (value === opt.v ? ' selected' : '') + '>' + opt.l + '</option>';
      });
      html += '</select>';
    } else if (field.type === 'file') {
      html += '<input type="file" accept="image/*" class="ds-prop-input" data-file-upload="true" style="padding:4px;">';

    } else if (field.type === 'itemlist') {
      // Interactive list: each item gets its own input + remove button + add button
      var items = (value || '').split(field.sep || '|').filter(function (s) { return s.trim(); });
      html += '<div class="ds-itemlist" data-prop-key="' + field.key + '" data-prop-cat="' + category + '" data-sep="' + (field.sep || '|') + '">';
      items.forEach(function (item, idx) {
        html += '<div class="ds-itemlist-row">';
        html += '<span class="ds-itemlist-num">' + (idx + 1) + '</span>';
        html += '<input type="text" class="ds-itemlist-input" value="' + esc(item.trim()) + '" data-idx="' + idx + '">';
        html += '<button class="ds-itemlist-remove" data-idx="' + idx + '" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add"><i class="bi bi-plus-lg"></i> ' + (field.placeholder || (window.AppI18n ? AppI18n.get('k_b9508aa2') : 'إضافة')) + '</button>';
      html += '</div>';

    } else if (field.type === 'iconlist') {
      // List with icon (emoji) + text for each item
      var iconItems = (value || '').split(field.sep || '|').filter(function (s) { return s.trim(); });
      html += '<div class="ds-iconlist" data-prop-key="' + field.key + '" data-prop-cat="' + category + '" data-sep="' + (field.sep || '|') + '">';
      iconItems.forEach(function (item, idx) {
        var parts = item.trim().split(' ');
        var icon = parts.length > 1 ? parts[0] : '';
        var text = parts.length > 1 ? parts.slice(1).join(' ') : item.trim();
        html += '<div class="ds-iconlist-row">';
        html += '<input type="text" class="ds-iconlist-icon" value="' + esc(icon) + '" data-idx="' + idx + '" placeholder="' + esc(field.iconPlaceholder || 'Icon') + '">';
        html += '<input type="text" class="ds-iconlist-text" value="' + esc(text) + '" data-idx="' + idx + '" placeholder="' + esc(field.placeholder || (window.AppI18n ? AppI18n.get('k_09cff955') : 'النص')) + '">';
        html += '<button class="ds-itemlist-remove" data-idx="' + idx + '" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add"><i class="bi bi-plus-lg"></i> إضافة</button>';
      html += '</div>';

    } else if (field.type === 'pairlist') {
      // List with key=value pairs (for accordion)
      var pairItems = (value || '').split(field.sep || '|').filter(function (s) { return s.trim(); });
      html += '<div class="ds-pairlist" data-prop-key="' + field.key + '" data-prop-cat="' + category + '" data-sep="' + (field.sep || '|') + '" data-keysep="' + (field.keySep || '=') + '">';
      pairItems.forEach(function (item, idx) {
        var parts = item.split(field.keySep || '=');
        var k = parts[0] || '';
        var v = parts.slice(1).join(field.keySep || '=') || '';
        html += '<div class="ds-pairlist-row">';
        html += '<div class="ds-pairlist-fields">';
        html += '<input type="text" class="ds-pairlist-key" value="' + esc(k.trim()) + '" data-idx="' + idx + '" placeholder="' + esc(field.keyLabel || (window.AppI18n ? AppI18n.get('k_9bfa1a8d') : 'المفتاح')) + '">';
        html += '<textarea class="ds-pairlist-value" data-idx="' + idx + '" placeholder="' + esc(field.valueLabel || (window.AppI18n ? AppI18n.get('k_931f803b') : 'القيمة')) + '">' + esc(v.trim()) + '</textarea>';
        html += '</div>';
        html += '<button class="ds-itemlist-remove" data-idx="' + idx + '" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add"><i class="bi bi-plus-lg"></i> إضافة</button>';
      html += '</div>';

    } else if (field.type === 'tableinput') {
      // Interactive table editor
      var headersVal = (block && block.content[field.headersKey]) || '';
      var rowsVal = (block && block.content[field.rowsKey]) || '';
      var headers = headersVal.split('|').filter(function (s) { return s.trim(); });
      var rows = rowsVal.split('\n').filter(function (s) { return s.trim(); });
      var colCount = Math.max(headers.length, 2);

      html += '<div class="ds-tableinput" data-headers-key="' + field.headersKey + '" data-rows-key="' + field.rowsKey + '">';
      // Headers
      html += '<div class="ds-table-section"><small style="color:#818cf8;font-weight:600;font-size:11px;">رؤوس الأعمدة</small>';
      html += '<div class="ds-table-header-row">';
      for (var hi = 0; hi < colCount; hi++) {
        html += '<input type="text" class="ds-table-header-cell" value="' + esc((headers[hi] || '').trim()) + '" data-col="' + hi + '" placeholder="عمود ' + (hi + 1) + '">';
      }
      html += '<button class="ds-table-add-col" title=(window.AppI18n ? AppI18n.get("k_f256376f") : "إضافة عمود")><i class="bi bi-plus"></i></button>';
      html += '</div></div>';

      // Rows
      html += '<div class="ds-table-section"><small style="color:#818cf8;font-weight:600;font-size:11px;">الصفوف</small>';
      rows.forEach(function (row, ri) {
        var cells = row.split('|');
        html += '<div class="ds-table-data-row" data-row="' + ri + '">';
        for (var ci = 0; ci < colCount; ci++) {
          html += '<input type="text" class="ds-table-data-cell" value="' + esc((cells[ci] || '').trim()) + '" data-row="' + ri + '" data-col="' + ci + '" placeholder="...">';
        }
        html += '<button class="ds-itemlist-remove ds-table-remove-row" data-row="' + ri + '" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add ds-table-add-row"><i class="bi bi-plus-lg"></i> إضافة صف</button>';
      html += '</div></div>';

    } else if (field.type === 'memberlist') {
      // Team member list: name | role | avatar per member
      var members = (value || '').split('\n').filter(function (s) { return s.trim(); });
      html += '<div class="ds-memberlist" data-prop-key="' + field.key + '" data-prop-cat="' + category + '">';
      members.forEach(function (m, idx) {
        var parts = m.split('|');
        var name = (parts[0] || '').trim();
        var role = (parts[1] || '').trim();
        var avatar = (parts[2] || '').trim();
        html += '<div class="ds-member-row">';
        html += '<input type="text" class="ds-member-avatar" value="' + esc(avatar) + '" data-idx="' + idx + '" placeholder="Emoji">';
        html += '<div class="ds-member-fields">';
        html += '<input type="text" class="ds-member-name" value="' + esc(name) + '" data-idx="' + idx + '" placeholder=(window.AppI18n ? AppI18n.get("k_2e8b171b") : "الاسم")>';
        html += '<input type="text" class="ds-member-role" value="' + esc(role) + '" data-idx="' + idx + '" placeholder=(window.AppI18n ? AppI18n.get("k_c4c51026") : "المنصب")>';
        html += '</div>';
        html += '<button class="ds-itemlist-remove" data-idx="' + idx + '" title=(window.AppI18n ? AppI18n.get("k_3b9854e1") : "حذف")><i class="bi bi-x-lg"></i></button>';
        html += '</div>';
      });
      html += '<button class="ds-itemlist-add"><i class="bi bi-plus-lg"></i> إضافة عضو</button>';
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
    html += '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4">';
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
  function generateQrDataUrl(text, size, fg, bg) {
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
    var d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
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
    chrome.storage.local.get('designerPages', function (result) {
      var all = result.designerPages || {};
      all[guideId] = pages;
      chrome.storage.local.set({ designerPages: all });
    });
  }

  function loadCustomPages() {
    chrome.storage.local.get('designerPages', function (result) {
      var all = result.designerPages || {};
      var pages = all[guideId] || [];
      var sel = document.getElementById('editTarget');
      pages.forEach(function (p) {
        var opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        sel.appendChild(opt);
      });
      // Check URL for target parameter
      var params = new URLSearchParams(window.location.search);
      var urlTarget = params.get('target');
      if (urlTarget) {
        sel.value = urlTarget;
        target = urlTarget;
        loadBlocks();
      }
      updateRemovePageBtn();
    });
  }

  function updateRemovePageBtn() {
    var btn = document.getElementById('removePageBtn');
    var sel = document.getElementById('editTarget');
    btn.style.display = (sel.value !== 'cover' && sel.value !== 'conclusion') ? 'inline-flex' : 'none';
  }

  function goBack() {
    var editorUrl = chrome.runtime.getURL('editor.html') + (guideId ? '?id=' + guideId : '');
    window.location.href = editorUrl;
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
