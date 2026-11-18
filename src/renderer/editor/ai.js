/**
 * Steptut editor — AI step titles and AI article writer.
 * Part of EditorController (see editor/core.js). Methods are attached to the prototype.
 */
'use strict';

Object.assign(EditorController.prototype, {
  // =====================
  // AI TITLES GENERATION
  // =====================
  async generateAITitles() {
    var titleBtn = document.getElementById('aiGenerateBtn');
    var progress = document.getElementById('aiProgress');
    var progressText = document.getElementById('aiProgressText');
    
    var provider = document.getElementById('aiProvider').value;
    var apiKey = document.getElementById('aiApiKey').value.trim();
    var model = document.getElementById('aiModelName').value.trim();
    if (provider === 'custom') {
        model = document.getElementById('aiCustomModelName').value.trim();
    }

    if (!apiKey) { this.showToast(editorI18n('err_api_key_required'), 'error'); return; }
    if (!model) { this.showToast(editorI18n('err_model_required'), 'error'); return; }

    // Save config - Key is saved securely, rest in local storage
    var configToSave = { provider: provider, model: model };
    if (provider === 'custom') {
        configToSave.customBaseUrl = document.getElementById('aiCustomBaseUrl').value.trim();
    }
    window.electronAPI.setSettings({ ai_config: configToSave });
    if (window.electronAPI && window.electronAPI.saveSecureKey) {
        await window.electronAPI.saveSecureKey(provider, apiKey);
    }

    titleBtn.disabled = true;
    progress.style.display = 'block';
    
    var self = this;
    var validSteps = this.guide.steps.filter(function(s) { return !!s.screenshot; });
    
    if (validSteps.length === 0) {
      progress.style.display = 'none';
      titleBtn.disabled = false;
      this.showToast(editorI18n('err_no_screenshot_steps'), 'error');
      return;
    }

    // Process one by one to avoid payload limits and "too many images" errors on certain models
    var totalGenerated = 0;

    for (var i = 0; i < validSteps.length; i++) {
      var step = validSteps[i];
      progressText.textContent = editorI18n('ai_analyzing_step', { cur: i + 1, total: validSteps.length });

      var promptText = (window.AppI18n && AppI18n.currentLang === 'en')
        ? editorI18n('ai_prompt_en')
        : editorI18n('ai_prompt_ar');
      
      var contentItems = [
        { type: "text", text: promptText },
        { type: "image_url", image_url: { url: step.screenshot } }
      ];

      var messages = [{ role: "user", content: contentItems }];

      try {
        var completionArgs = {
          provider: provider,
          apiKey: apiKey,
          model: model,
          messages: messages
        };
        if (provider === 'custom') {
          completionArgs.customBaseUrl = document.getElementById('aiCustomBaseUrl').value.trim();
        }
        var res = await window.electronAPI.aiChatCompletion(completionArgs);

        if (res.error) {
          throw new Error(res.error);
        }

        var text = (res.text || '').replace(/^"|"$/g, '').trim(); // Remove surrounding quotes if any
        if (text) {
          step.title = text;
          totalGenerated++;
        } else {
          console.warn(`[AI] Empty response for step ${i+1}`);
        }
      } catch (e) {
        console.error(`[AI] Generation error on step ${i+1}:`, e);
        // Continue to the next step if this is just a single image failure, unless it's an auth error or vision model error
        var errMsg = e.message.toLowerCase();
        if (errMsg.includes('401') || errMsg.includes('api key')) {
           this.showToast(editorI18n('err_invalid_api_key'), 'error');
           break;
        } else if (errMsg.includes('string') && (errMsg.includes('message') || errMsg.includes('content'))) {
           this.showToast(editorI18n('err_model_not_vision'), 'error');
           break;
        } else {
           this.showToast(editorI18n('warn_model_parse_toast', { error: e.message }), 'warning');
        }
      }
      await new Promise(function (r) { setTimeout(r, 800); });
    }

    progress.style.display = 'none';
    titleBtn.disabled = false;
    this.hideModal('aiSettingsModalOverlay');
    
    if (totalGenerated > 0) {
      this.pushHistory();
      this.render();
      this.saveGuide(true);
      this.showToast(editorI18n('toast_titles_generated', { n: totalGenerated }), 'success');
    }
  },

  // =====================
  // AI ARTICLE WRITER
  // =====================
  openAIArticleModal() {
    if (!this.guide || !this.guide.steps || this.guide.steps.length === 0) {
      this.showToast(editorI18n('art_err_no_steps'), 'error');
      return;
    }
    var self = this;
    var hasVideo = !!(this.guide.video && (this.guide.video.filePath || this.guide.video.path || this.guide.video.dataUrl));
    document.getElementById('artUseVideo').disabled = !hasVideo;
    document.getElementById('artVideoInfo').style.display = hasVideo ? 'none' : 'block';

    window.electronAPI.getSettings('ai_config').then(async function (r) {
      if (r.ai_config) {
        var provider = r.ai_config.provider || 'openrouter';
        document.getElementById('artProvider').value = provider;
        if (provider === 'custom') {
          document.getElementById('artCustomUrlGroup').style.display = 'block';
          document.getElementById('artModelName').style.display = 'none';
          document.getElementById('artCustomModelName').style.display = 'block';
          document.getElementById('artCustomModelName').value = r.ai_config.model || '';
          if (r.ai_config.customBaseUrl) document.getElementById('artCustomBaseUrl').value = r.ai_config.customBaseUrl;
        } else {
          document.getElementById('artCustomUrlGroup').style.display = 'none';
          document.getElementById('artModelName').style.display = 'block';
          document.getElementById('artCustomModelName').style.display = 'none';
        }
      }
      if (window.electronAPI && window.electronAPI.getSecureKey) {
        var secureKey = await window.electronAPI.getSecureKey(document.getElementById('artProvider').value);
        document.getElementById('artApiKey').value = secureKey || '';
        if (secureKey && self._artAutoFetchModels) self._artAutoFetchModels();
      }
    });
    this._artShowSettingsView();
    this.showModal('aiArticleModalOverlay');
  },

  _artShowSettingsView() {
    document.getElementById('artSettingsView').style.display = 'flex';
    document.getElementById('artResultView').style.display = 'none';
    document.getElementById('artProgress').style.display = 'none';
    document.getElementById('artGenerateBtn').disabled = false;
  },

  _artSwitchTab(tab) {
    var editBtn = document.getElementById('artTabEdit');
    var prevBtn = document.getElementById('artTabPreview');
    var ta = document.getElementById('artResultText');
    var pv = document.getElementById('artResultPreview');
    if (tab === 'preview') {
      editBtn.style.background = 'none'; editBtn.style.color = '#64748b';
      prevBtn.style.background = 'white'; prevBtn.style.color = '#0f172a';
      this._artRenderPreview();
      ta.style.display = 'none';
      pv.style.display = 'block';
    } else {
      prevBtn.style.background = 'none'; prevBtn.style.color = '#64748b';
      editBtn.style.background = 'white'; editBtn.style.color = '#0f172a';
      pv.style.display = 'none';
      ta.style.display = 'block';
    }
  },

  _artApplyResultLangDir() {
    var lang = document.getElementById('artLang').value;
    var rtl = String(lang).indexOf('ar') === 0;
    var ta = document.getElementById('artResultText');
    var pv = document.getElementById('artResultPreview');
    ta.style.direction = rtl ? 'rtl' : 'ltr';
    ta.style.textAlign = rtl ? 'right' : 'left';
    pv.style.direction = rtl ? 'rtl' : 'ltr';
    pv.style.textAlign = rtl ? 'right' : 'left';
  },

  _downscaleImage(dataUrl, maxWidth, quality) {
    return new Promise(function (resolve) {
      if (!dataUrl) { resolve(null); return; }
      var img = new Image();
      img.onload = function () {
        try {
          var iw = img.width || maxWidth;
          var ih = img.height || maxWidth;
          var scale = Math.min(1, maxWidth / iw);
          var w = Math.max(1, Math.round(iw * scale));
          var h = Math.max(1, Math.round(ih * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality || 0.72));
        } catch (e) { resolve(dataUrl); }
      };
      img.onerror = function () { resolve(null); };
      img.src = dataUrl;
    });
  },

  _artBuildPrompt(settings) {
    var lang = settings.lang;
    var isEn = lang === 'en';

    var langText;
    if (lang === 'ar-eg') {
      langText = 'اكتب المقال كله بالعامية المصرية البسيطة والمفهومة — أسلوب شخص مصري بيشرح لصاحبه بشطف وطبيعي. مسموح بالكلمات التقنية الإنجليزية الشائعة بس من غير جمل إنجليزية كاملة.';
    } else if (lang === 'ar') {
      langText = 'اكتب المقال كله بالعربية الفصحى المبسطة والقريبة من القارئ — من غير تكلّف أو ترقى لغوي.';
    } else {
      langText = 'Write the entire article in English.';
    }

    var toneText;
    if (settings.tone === 'friendly') {
      toneText = isEn
        ? 'Writing style: warm and friendly — like an experienced colleague patiently teaching a junior. Natural human voice.'
        : 'الأسلوب: ودود وتعليمي — كأن شخص خبير بشرح بصبر لزميل جديد. صوت بشري طبيعي دافئ.';
    } else if (settings.tone === 'professional') {
      toneText = isEn
        ? 'Writing style: clear, professional documentation tone — precise and confident.'
        : 'الأسلوب: احترافي رسمي واضح ودقيق وموثوق.';
    } else if (settings.tone === 'casual') {
      toneText = isEn
        ? 'Writing style: casual first-person blog post — relaxed and personable.'
        : 'الأسلوب: مقال بلوج عفوي بضمير المتكلم — مرتاح وشخصي.';
    } else {
      toneText = isEn
        ? 'Writing style: detailed step-by-step walkthrough — thorough, leaving no step unexplained.'
        : 'الأسلوب: شرح تفصيلي خطوة بخطوة — شامل ومفيهوش خطوة من غير شرح.';
    }

    var lenText;
    if (settings.length === 'short') {
      lenText = isEn ? 'Target length: keep it concise and to the point — only as long as needed to cover every step clearly.' : 'الطول المستهدف: مختصر ومباشر — بس بالطول اللي يكفي تغطية كل الخطوات بوضوح.';
    } else if (settings.length === 'long') {
      lenText = isEn ? 'Target length: comprehensive article with an introduction, detailed sections, and a conclusion — cover every step thoroughly.' : 'الطول المستهدف: مقال شامل بمقدمة وأقسام مفصلة وخاتمة — غطِّ كل خطوة بإسهاب.';
    } else {
      lenText = isEn ? 'Target length: complete article that fully explains the tutorial — no fixed word budget.' : 'الطول المستهدف: مقال مكتمل يشرح الشرح بالكامل — من غير حد ثابت للكلمات.';
    }

    var isEnSteps = isEn;
    var stepLines = this.guide.steps.map(function (s, idx) {
      var t = s.title || (isEnSteps ? 'Step ' + (idx + 1) : 'الخطوة ' + (idx + 1));
      var el = s.clickInfo && s.clickInfo.element && s.clickInfo.element.text ? s.clickInfo.element.text : '';
      var url = s.pageUrl || '';
      return (idx + 1) + '. ' + t + (el && el !== t ? ' — ' + el : '') + (url ? ' | ' + url : '');
    }).join('\n');

    var prompt = '';
    prompt += (isEn
      ? 'You are an expert educational content writer who writes natural, human articles. A user recorded a step-by-step software tutorial, and wants you to turn it into a complete article ready for publication (blog / Medium / documentation).'
      : 'أنت كاتب محتوى تعليمي خبير بيكتب مقالات بأسلوب بشري طبيعي جداً. مستخدم سجّل شرحاً خطوة بخطوة لبرنامج، وعايزك تحوّله لمقال كامل جاهز للنشر (بلوج / Medium / توثيق).');
    prompt += '\n\n' + langText + '\n' + toneText + '\n' + lenText;
    prompt += '\n\n' + (isEn ? 'Guide title: ' : 'عنوان الدليل: ') + (this.guide.name || '');
    prompt += '\n' + (isEn ? 'The guide steps (in order):' : 'خطوات الدليل (بالترتيب):') + '\n' + stepLines;

    if (settings.useImages) {
      prompt += '\n\n' + (isEn
        ? 'Attached: screenshots of the steps, each labeled with its step number — look at them carefully to understand what the user actually did and what the interface looks like, and reference real UI elements from them in your writing.'
        : 'مرفق صور لخطوات الشرح، كل صورة معاها رقم الخطوة — بصّ فيها كويس عشان تفهم المستخدم عمل إيه بالظبط وشكل الواجهة، واستشهد بعناصر حقيقية من الصور في كتابتك.');
    }
    if (settings.useVideo) {
      prompt += '\n\n' + (isEn
        ? 'Also attached: frames extracted from the actual screen-recording video of this tutorial at different moments — use them to understand the flow of how things happened (mouse path, timing, what changed between steps) and reflect that naturally in your writing.'
        : 'وكمان مرفق فريمات مستخرجة من فيديو التسجيل الفعلي للشرح في لحظات مختلفة — استخدمها عشان تفهم الدنيا كانت ماشية إزاي (حركة الماوس، التوقيت، إيه اللي اتغير بين كل خطوة والتانية) وتعكس ده بشكل طبيعي في كتابتك.');
    }

    if (settings.embedImages) {
      prompt += '\n\n' + (isEn
        ? 'IMPORTANT — images in the article: place the marker [IMAGE:N] (where N is the step number) exactly where that step\'s screenshot should appear. Use [IMAGE:N] at most once per step, and only for steps where the screenshot adds real value (not necessarily every step), at a natural position right after the paragraph explaining that step. The markers will be replaced with the real images automatically — never mention or describe the marker itself in the text.'
        : 'مهم جداً — الصور في المقال: حط العلامة [IMAGE:N] (حيث N هو رقم الخطوة) في المكان اللي المفروض تظهر فيه صورة الخطوة دي بالظبط. استخدم [IMAGE:N] مرة واحدة لكل خطوة كحد أقصى، وبس للخطوات اللي صورتها بتضيف قيمة حقيقية (مش شرط كل الخطوات)، في مكان طبيعي مباشرة بعد الفقرة اللي بتشرح الخطوة دي. العلامات هتتستبدل بالصور الحقيقية تلقائياً — عمرك ما تكتب العلامة نفسها أو تصفها في النص.');
    } else {
      prompt += '\n\n' + (isEn
        ? 'Do NOT use any image markers — this is a text-only article.'
        : 'ماتستخدمش أي علامات صور — المقال ده نصي فقط.');
    }

    if (settings.instructions) {
      prompt += '\n\n' + (isEn ? 'Extra instructions from the user (follow them with high priority): ' : 'تعليمات إضافية من المستخدم (التزم بيها بأولوية عالية): ') + settings.instructions;
    }

    prompt += '\n\n' + (isEn
      ? 'Output requirements: Respond with the article in Markdown format ONLY — no code fences, no explanation before or after. Start with a single # main title, use ## for section headings. Write like a real human who actually performed these steps: vary sentence length, be concrete (mention real button names, menus, and UI elements seen in the screenshots), avoid AI clichés and generic filler, and never invent steps that are not in the list.'
      : 'متطلبات المخرجات: اكتب الرد بالمقال بصيغة Markdown فقط — من غير code fences ومن غير أي شرح قبل أو بعد المقال. ابدأ بعنوان رئيسي واحد بعلامة # واستخدم ## لعناوين الأقسام. اكتب كأنك إنسان حقيقي عمل الخطوات دي فعلاً: نوّع في طول الجمل، كن ملموساً (اذكر أسماء أزرار وقوائم وعناصر حقيقية من الصور)، تجنب العبارات المستهلكة الخاصة بالـ AI والحشو العام، ولا تخترع خطوات غير موجودة في القائمة.');

    return prompt;
  },

  async generateAIArticle() {
    var provider = document.getElementById('artProvider').value;
    var apiKey = document.getElementById('artApiKey').value.trim();
    var model = document.getElementById('artModelName').value.trim();
    if (provider === 'custom') {
      model = document.getElementById('artCustomModelName').value.trim();
    }
    if (!apiKey) { this.showToast(editorI18n('err_api_key_required'), 'error'); return; }
    if (!model) { this.showToast(editorI18n('err_model_required'), 'error'); return; }

    var settings = {
      lang: document.getElementById('artLang').value,
      tone: document.getElementById('artTone').value,
      length: document.getElementById('artLength').value,
      instructions: document.getElementById('artInstructions').value.trim(),
      useImages: document.getElementById('artUseImages').checked,
      embedImages: document.getElementById('artEmbedImages').checked,
      useVideo: document.getElementById('artUseVideo').checked && !document.getElementById('artUseVideo').disabled
    };

    // Vision guard: don't silently send screenshots to a model known to be text-only
    if (settings.useImages && this._artVisionMap && this._artVisionMap[model] === false) {
      var proceed = false;
      try {
        proceed = await window.appConfirm(
          editorI18n('art_warn_no_vision', { model: model }),
          editorI18n('art_warn_no_vision_title')
        );
      } catch (e) { proceed = false; }
      if (!proceed) return;
    }

    // Save config — same pattern as AI titles (key securely, rest in ai_config)
    var configToSave = { provider: provider, model: model };
    if (provider === 'custom') {
      configToSave.customBaseUrl = document.getElementById('artCustomBaseUrl').value.trim();
    }
    window.electronAPI.setSettings({ ai_config: configToSave });
    if (window.electronAPI && window.electronAPI.saveSecureKey) {
      await window.electronAPI.saveSecureKey(provider, apiKey);
    }

    var genBtn = document.getElementById('artGenerateBtn');
    var progress = document.getElementById('artProgress');
    var progressText = document.getElementById('artProgressText');
    genBtn.disabled = true;
    progress.style.display = 'block';
    this._artStreamBuf = '';
    this._artUserEditedResult = false;

    try {
      var self = this;

      // 1. Step screenshots — downscaled for the AI request, plus embedding-quality copies
      var imgMap = {};
      var contentItems = [];
      var imgSteps = this.guide.steps.filter(function (s) { return !!s.screenshot; });

      if (settings.embedImages) {
        imgSteps.forEach(function (st) { imgMap[st.number] = st.annotatedScreenshot || st.screenshot; });
      }
      if (settings.useImages) {
        progressText.textContent = editorI18n('art_progress');
        for (var ii = 0; ii < imgSteps.length; ii++) {
          var st2 = imgSteps[ii];
          var small = await this._downscaleImage(st2.screenshot, 800, 0.72);
          if (small) {
            contentItems.push({ type: 'text', text: (settings.lang === 'en' ? 'Screenshot of step ' : 'لقطة الخطوة ') + st2.number + ':' });
            contentItems.push({ type: 'image_url', image_url: { url: small } });
          }
        }
      }

      // 2. Video frames — every step timestamp, no sampling cap
      if (settings.useVideo && window.electronAPI && window.electronAPI.extractVideoFrame) {
        var video = this.guide.video;
        var filePath = video && (video.filePath || video.path);
        if (filePath) {
          var ts = video.stepTimestamps || [];
          var points = [];
          if (ts.length > 0) {
            for (var tj = 0; tj < ts.length; tj++) points.push(ts[tj].time);
          } else {
            var dur = video.duration || 0;
            points = [0, Math.round(dur * 0.25), Math.round(dur * 0.5), Math.round(dur * 0.75)];
          }
          for (var pk = 0; pk < points.length; pk++) {
            try {
              var frame = await window.electronAPI.extractVideoFrame(filePath, points[pk], 1024);
              if (frame) {
                var fsmall = await this._downscaleImage(frame, 800, 0.7);
                if (fsmall) {
                  var sec = Math.round(points[pk] / 1000);
                  contentItems.push({ type: 'text', text: (settings.lang === 'en' ? 'Recording video moment at second ' : 'لحظة من فيديو التسجيل عند الثانية ') + sec + ':' });
                  contentItems.push({ type: 'image_url', image_url: { url: fsmall } });
                }
              }
            } catch (e) { /* skip frame */ }
          }
        }
      }

      // 3. Prompt + request
      var promptText = this._artBuildPrompt(settings);
      var messages = [{ role: 'user', content: [{ type: 'text', text: promptText }].concat(contentItems) }];
      var maxTokens = settings.length === 'short' ? 4000 : (settings.length === 'long' ? 12000 : 8000);

      var completionArgs = {
        provider: provider,
        apiKey: apiKey,
        model: model,
        messages: messages,
        maxTokens: maxTokens,
        temperature: 0.7,
        timeoutMs: 300000,
        stream: true
      };
      if (provider === 'custom') {
        completionArgs.customBaseUrl = document.getElementById('artCustomBaseUrl').value.trim();
      }
      var res = await window.electronAPI.aiChatCompletion(completionArgs);
      if (res.error) {
        // Keep any partially streamed text visible instead of discarding it
        if (this._artStreamBuf) {
          document.getElementById('artResultText').value = this._artStreamBuf;
          document.getElementById('artSettingsView').style.display = 'none';
          document.getElementById('artResultView').style.display = 'flex';
          this._artSwitchTab('edit');
          this.showToast(editorI18n('art_err_partial', { error: res.error }), 'warning');
          return;
        }
        throw new Error(res.error);
      }

      var md = (res.text || '').trim();
      md = md.replace(/^```(?:markdown|md)?\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
      if (!md) md = this._artStreamBuf;
      if (!md) throw new Error('empty response');

      this._aiArticle = { markdown: md, lang: settings.lang, embedImages: settings.embedImages };
      document.getElementById('artResultText').value = md;
      this._artApplyResultLangDir();
      document.getElementById('artSettingsView').style.display = 'none';
      document.getElementById('artResultView').style.display = 'flex';
      this._artSwitchTab('edit');
      this.showToast(editorI18n('toast_art_generated'), 'success');
    } catch (e) {
      console.error('[AI Article]', e);
      if (this._artStreamBuf) {
        document.getElementById('artResultText').value = this._artStreamBuf;
        document.getElementById('artSettingsView').style.display = 'none';
        document.getElementById('artResultView').style.display = 'flex';
        this._artSwitchTab('edit');
        this.showToast(editorI18n('art_err_partial', { error: e.message }), 'warning');
      } else {
        this.showToast(editorI18n('art_err_failed', { error: e.message }), 'error');
        document.getElementById('artSettingsView').style.display = 'flex';
        document.getElementById('artResultView').style.display = 'none';
      }
    }
    progress.style.display = 'none';
    genBtn.disabled = false;
  },

  _artCollectEmbedMap() {
    var imgMap = {};
    if (this._aiArticle && this._aiArticle.embedImages && this.guide) {
      var self = this;
      this.guide.steps.forEach(function (st) {
        if (st.screenshot) imgMap[st.number] = st.annotatedScreenshot || st.screenshot;
      });
    }
    return imgMap;
  },

  _artRenderPreview() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    document.getElementById('artResultPreview').innerHTML =
      this._artMdToHtml(md, this._artCollectEmbedMap(), art.lang);
  },

  _artMdToHtml(md, imgMap, lang) {
    var self = this;
    var rtl = lang && String(lang).indexOf('ar') === 0;
    var out = [];
    var inCode = false;
    var codeBuf = [];
    var listOpen = null;

    function closeList() { if (listOpen) { out.push('</' + listOpen + '>'); listOpen = null; } }
    function inline(s) {
      s = self.esc(s);
      s = s.replace(/\[IMAGE:(\d+)\]/g, function (m, n) {
        var src = imgMap && imgMap[n];
        if (!src) return '';
        return '<img src="' + src + '" alt="' + (rtl ? 'صورة الخطوة ' : 'Step ') + n + '" style="max-width:100%;height:auto;border-radius:10px;margin:12px 0;box-shadow:0 1px 6px rgba(0,0,0,.12);" />';
      });
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
      s = s.replace(/`([^`\n]+)`/g, '<code style="background:#f1f5f9;border:1px solid #e2e8f0;padding:2px 6px;border-radius:4px;direction:ltr;unicode-bidi:embed;font-size:0.9em;">$1</code>');
      s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:#7c3aed;">$1</a>');
      return s;
    }

    var lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];

      if (/^```/.test(line)) {
        if (inCode) {
          out.push('<pre style="background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:8px;overflow-x:auto;direction:ltr;text-align:left;font-size:13px;line-height:1.6;"><code>' + self.esc(codeBuf.join('\n')) + '</code></pre>');
          codeBuf = []; inCode = false;
        } else { closeList(); inCode = true; }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }

      var h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        closeList();
        var level = h[1].length;
        var sizes = ['1.9em', '1.55em', '1.3em', '1.12em'];
        var mTop = level === 1 ? '10px' : '22px';
        out.push('<h' + (level + 1) + ' style="font-size:' + sizes[level - 1] + ';margin:' + mTop + ' 0 10px;color:#0f172a;font-weight:700;">' + inline(h[2]) + '</h' + (level + 1) + '>');
        continue;
      }

      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        closeList();
        out.push('<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />');
        continue;
      }

      var quote = line.match(/^\s*>\s?(.*)$/);
      if (quote) {
        closeList();
        if (quote[1].trim()) {
          out.push('<blockquote style="border-inline-start:4px solid #8b5cf6;background:#f5f3ff;margin:12px 0;padding:10px 16px;border-radius:6px;color:#4c1d95;">' + inline(quote[1]) + '</blockquote>');
        }
        continue;
      }

      var ulItem = line.match(/^\s*[-*+]\s+(.*)$/);
      var olItem = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ulItem || olItem) {
        var want = ulItem ? 'ul' : 'ol';
        if (listOpen !== want) {
          closeList();
          out.push('<' + want + ' style="margin:10px 0;padding-inline-start:24px;">');
          listOpen = want;
        }
        out.push('<li style="margin:6px 0;">' + inline(ulItem ? ulItem[1] : olItem[1]) + '</li>');
        continue;
      }

      if (!line.trim()) { closeList(); continue; }

      out.push('<p style="margin:10px 0;">' + inline(line) + '</p>');
    }
    closeList();
    if (inCode && codeBuf.length) {
      out.push('<pre style="background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:8px;overflow-x:auto;direction:ltr;text-align:left;font-size:13px;"><code>' + self.esc(codeBuf.join('\n')) + '</code></pre>');
    }
    return out.join('\n');
  },

  _artBuildStandaloneHtml(bodyHtml, lang) {
    var rtl = lang && String(lang).indexOf('ar') === 0;
    var title = this.guide ? (this.guide.name || (rtl ? 'مقال' : 'Article')) : (rtl ? 'مقال' : 'Article');
    var fontLink = rtl ? '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&display=swap" rel="stylesheet">\n' : '';
    var fontStack = rtl ? "'Cairo','Tajawal',Tahoma,'Segoe UI',sans-serif" : "'Segoe UI',system-ui,-apple-system,sans-serif";
    return '<!DOCTYPE html>\n<html lang="' + (rtl ? 'ar' : 'en') + '" dir="' + (rtl ? 'rtl' : 'ltr') + '">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>' + this.escAttr(title) + '</title>\n' + fontLink +
      '<style>\n' +
      '*{box-sizing:border-box;}\n' +
      'body{max-width:820px;margin:0 auto;padding:48px 24px;background:#ffffff;color:#1e293b;font-family:' + fontStack + ';line-height:1.9;font-size:16px;}\n' +
      'img{max-width:100%;height:auto;}\n' +
      'a{color:#7c3aed;}\n' +
      'h1,h2,h3,h4{color:#0f172a;line-height:1.4;}\n' +
      '@media print{ body{padding:0;max-width:none;} }\n' +
      '</style>\n</head>\n<body>\n' + bodyHtml + '\n</body>\n</html>';
  },

  async _artCopyRich() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var html = this._artMdToHtml(md, this._artCollectEmbedMap(), art.lang);
    var ok = false;
    if (window.electronAPI && window.electronAPI.writeClipboardHtml) {
      ok = await window.electronAPI.writeClipboardHtml({ html: html, text: md });
    } else if (navigator.clipboard) {
      try { await navigator.clipboard.writeText(md); ok = true; } catch (e) { }
    }
    if (ok) this.showToast(editorI18n('toast_art_copied'), 'success');
    else this.showToast(editorI18n('art_err_failed', { error: 'clipboard' }), 'error');
  },

  async _artSaveMarkdown() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var imgMap = this._artCollectEmbedMap();
    var out;
    if (art.embedImages) {
      out = md.replace(/\[IMAGE:(\d+)\]/g, function (m, n) {
        var src = imgMap[n];
        return src ? '![' + ((this.guide && this.guide.name) || 'Guide') + ' - ' + n + '](' + src + ')' : '';
      }.bind(this));
    } else {
      out = md.replace(/\[IMAGE:(\d+)\]/g, '');
    }
    var name = ((this.guide && this.guide.name) || 'article') + '-ai.md';
    if (window.electronAPI && window.electronAPI.saveTextFile) {
      var p = await window.electronAPI.saveTextFile({
        content: out, defaultName: name,
        filters: [{ name: 'Markdown', extensions: ['md'] }, { name: 'All Files', extensions: ['*'] }]
      });
      if (p) this.showToast(editorI18n('toast_art_md'), 'success');
    } else {
      this.dl(new Blob([out], { type: 'text/markdown;charset=utf-8' }), name);
      this.showToast(editorI18n('toast_art_md'), 'success');
    }
  },

  async _artSaveHtml() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var bodyHtml = this._artMdToHtml(md, this._artCollectEmbedMap(), art.lang);
    var html = this._artBuildStandaloneHtml(bodyHtml, art.lang);
    var name = ((this.guide && this.guide.name) || 'article') + '-ai.html';
    if (window.electronAPI && window.electronAPI.saveTextFile) {
      var p = await window.electronAPI.saveTextFile({
        content: html, defaultName: name,
        filters: [{ name: 'HTML', extensions: ['html'] }, { name: 'All Files', extensions: ['*'] }]
      });
      if (p) this.showToast(editorI18n('toast_art_html'), 'success');
    } else {
      this.dl(new Blob([html], { type: 'text/html;charset=utf-8' }), name);
      this.showToast(editorI18n('toast_art_html'), 'success');
    }
  },

  async _artSavePdf() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var bodyHtml = this._artMdToHtml(md, this._artCollectEmbedMap(), art.lang);
    var html = this._artBuildStandaloneHtml(bodyHtml, art.lang);
    var name = ((this.guide && this.guide.name) || 'article') + '-ai.pdf';
    if (window.electronAPI && window.electronAPI.articleExportPdf) {
      var r = await window.electronAPI.articleExportPdf({ html: html, suggestedName: name });
      if (r && r.ok) this.showToast(editorI18n('toast_art_pdf'), 'success');
      else if (r && r.canceled) { /* user cancelled save dialog */ }
      else this.showToast(editorI18n('art_err_failed', { error: (r && r.error) || 'PDF' }), 'error');
    } else {
      // Browser fallback: open the built-in print dialog
      var w = window.open('', '_blank');
      if (!w) { this.showToast(editorI18n('art_err_failed', { error: 'popup blocked' }), 'error'); return; }
      w.document.write(html);
      w.document.close();
      w.focus();
      setTimeout(function () { w.print(); }, 400);
    }
  },

  async _artSendToMedium() {
    var art = this._aiArticle;
    if (!art) return;
    var md = document.getElementById('artResultText').value || art.markdown;
    var imgMap = this._artCollectEmbedMap();
    var rtl = art.lang && String(art.lang).indexOf('ar') === 0;
    var queue = [];
    var markerPrefix = '\u25B6\uFE0F\u{1F4F7}';
    // Replace [IMAGE:N] placeholders with paste-markers the composer can find and fill
    var mdForMedium = md.replace(/\[IMAGE:(\d+)\]/g, function (m, n) {
      var src = imgMap[n];
      if (!src) return '';
      var marker = markerPrefix + (rtl ? ' صورة ' : ' image ') + n;
      queue.push({ stepNum: Number(n), screenshot: src, marker: marker });
      return '\n\n' + marker + '\n\n';
    });
    var html = this._artMdToHtml(mdForMedium, {}, art.lang);
    var g = JSON.parse(JSON.stringify(this.guide || {}));
    g.aiArticleHtml = html;
    g.aiArticleTitle = (this.guide && (this.guide.name || this.guide.title)) || (rtl ? 'مقال' : 'Article');
    g.aiArticleImages = queue;
    if (window.electronAPI && window.electronAPI.openMediumComposer) {
      await this._attachComposerUi(g);
      this.showToast(editorI18n('toast_art_medium_prep'), 'success');
      window.electronAPI.openMediumComposer(g);
    } else {
      this.showToast(editorI18n('toast_medium_unavailable'), 'error');
    }
  }
});
