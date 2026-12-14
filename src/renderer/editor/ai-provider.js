'use strict';
/** Shared provider/model picker used by AI titles, articles and voiceover scripts. */
(function () {
  var PREFS_KEY = 'ai_model_preferences';
  var saveQueue = Promise.resolve();

  function queuedSave(work) {
    var result = saveQueue.then(work, work);
    saveQueue = result.catch(function () { });
    return result;
  }

  function text(key, vars) {
    return typeof editorI18n === 'function' ? editorI18n(key, vars) : key;
  }

  class AIProviderPicker {
    constructor(opts) {
      this.settingsKey = opts.settingsKey || 'ai_config';
      this.fallbackSettingsKey = opts.fallbackSettingsKey || null;
      this.preferVision = !!opts.preferVision;
      this.onModels = typeof opts.onModels === 'function' ? opts.onModels : null;
      this.provider = document.getElementById(opts.provider);
      this.apiKey = document.getElementById(opts.apiKey);
      this.model = document.getElementById(opts.model);
      this.customModel = document.getElementById(opts.customModel);
      this.customUrlGroup = document.getElementById(opts.customUrlGroup);
      this.customBaseUrl = document.getElementById(opts.customBaseUrl);
      this.spinner = document.getElementById(opts.spinner);
      this.count = document.getElementById(opts.count);
      this.refreshButton = opts.refresh ? document.getElementById(opts.refresh) : null;
      this.visionMap = {};
      this._models = [];
      this._preferredModel = '';
      this._requestId = 0;
      this._restoreId = 0;
      this._saveTimer = null;
      this._renderProviders();
      this._bind();
      this._setProvider('openrouter', {});
      var self = this;
      window.addEventListener('languageChanged', function () { self.refreshLanguage(); });
    }

    refreshLanguage() {
      var selected = this.getConfig().model;
      this._renderProviders();
      if (this._models.length) {
        this._renderModels(this._models, selected);
        this.count.textContent = text('ai_models_count', { n: this._models.length });
      }
    }

    _renderProviders() {
      var current = this.provider.value;
      this.provider.textContent = '';
      SteptutAiProviders.PROVIDERS.forEach(function (p) {
        var option = document.createElement('option');
        option.value = p.id;
        option.textContent = p.i18n ? text(p.i18n) : p.label;
        if (p.i18n) option.setAttribute('data-i18n', p.i18n);
        this.provider.appendChild(option);
      }, this);
      this.provider.value = SteptutAiProviders.isValidProvider(current) ? current : 'openrouter';
    }

    _bind() {
      var self = this;
      this.provider.addEventListener('change', function () { self._providerChanged().catch(function (e) { console.warn('[AI] provider change failed:', e); }); });
      this.model.addEventListener('change', function () {
        self._preferredModel = self.model.value;
        if (self.provider.value === 'custom') self.customModel.value = self.model.value;
        self.persist().catch(function () { });
      });
      this.customModel.addEventListener('input', function () {
        self._preferredModel = self.customModel.value.trim();
        clearTimeout(self._saveTimer);
        self._saveTimer = setTimeout(function () { self.persist().catch(function () { }); }, 350);
      });
      this.customModel.addEventListener('change', function () { self.persist().catch(function () { }); });
      this.customBaseUrl.addEventListener('change', function () {
        self.persist().catch(function () { });
        self.fetchModels().catch(function () { });
      });
      this.apiKey.addEventListener('blur', function () { self._saveKeyAndFetch().catch(function () { }); });
      this.apiKey.addEventListener('paste', function () { setTimeout(function () { self._saveKeyAndFetch().catch(function () { }); }, 100); });
      if (this.refreshButton) this.refreshButton.addEventListener('click', function () { self.fetchModels().catch(function () { }); });
    }

    async _saveKeyAndFetch() {
      var provider = this.provider.value;
      var key = this.apiKey.value.trim();
      if (window.electronAPI && window.electronAPI.saveSecureKey) {
        await window.electronAPI.saveSecureKey(provider, key);
      }
      await this.fetchModels();
    }

    async _providerChanged() {
      var provider = this.provider.value;
      this._requestId++;
      this.apiKey.value = '';
      this.customModel.value = '';
      this._preferredModel = '';
      this._setProvider(provider, {});
      var prefs = await this._preferences();
      if (this.provider.value !== provider) return;
      var pref = prefs[provider] || {};
      this._preferredModel = pref.model || '';
      if (provider === 'custom') {
        this.customModel.value = pref.model || '';
        this.customBaseUrl.value = pref.customBaseUrl || '';
      }
      this._placeholder('ai_enter_api_key');
      if (window.electronAPI && window.electronAPI.getSecureKey) {
        var key = await window.electronAPI.getSecureKey(provider);
        if (this.provider.value !== provider) return;
        this.apiKey.value = key || '';
      }
      await this.fetchModels();
      await this.persist();
    }

    _setProvider(provider, cfg) {
      if (!SteptutAiProviders.isValidProvider(provider)) provider = 'openrouter';
      this.provider.value = provider;
      var custom = provider === 'custom';
      this.customUrlGroup.style.display = custom ? 'block' : 'none';
      this.customModel.style.display = custom ? 'block' : 'none';
      this.model.style.display = 'block';
      this._models = [];
      this.visionMap = {};
      if (this.onModels) this.onModels(this.visionMap, []);
      this._preferredModel = cfg.model || '';
      if (custom) {
        this.customBaseUrl.value = cfg.customBaseUrl || '';
        this.customModel.value = cfg.model || '';
      }
      this._placeholder(custom ? 'ai_custom_model_or_fetch' : 'ai_enter_api_key');
    }

    _placeholder(key) {
      var preferred = this._preferredModel;
      this.model.textContent = '';
      if (preferred) {
        var saved = document.createElement('option');
        saved.value = preferred;
        saved.textContent = preferred + ' · ' + text('ai_model_saved');
        this.model.appendChild(saved);
        this.model.value = preferred;
      } else {
        var option = document.createElement('option');
        option.value = '';
        option.textContent = text(key);
        this.model.appendChild(option);
      }
    }

    async _preferences() {
      if (!window.electronAPI || !window.electronAPI.getSettings) return {};
      var r = await window.electronAPI.getSettings(PREFS_KEY);
      return r[PREFS_KEY] || {};
    }

    async restore() {
      var restoreId = ++this._restoreId;
      this._requestId++;
      var keys = [this.settingsKey, PREFS_KEY];
      if (this.fallbackSettingsKey && keys.indexOf(this.fallbackSettingsKey) === -1) keys.push(this.fallbackSettingsKey);
      var stored = await window.electronAPI.getSettings(keys);
      if (restoreId !== this._restoreId) return this;
      var own = stored[this.settingsKey] || {};
      var fallback = this.fallbackSettingsKey ? (stored[this.fallbackSettingsKey] || {}) : {};
      var cfg = SteptutAiProviders.isValidProvider(own.provider) && own.model ? own
        : (SteptutAiProviders.isValidProvider(fallback.provider) ? fallback : own);
      var prefs = stored[PREFS_KEY] || {};
      var provider = SteptutAiProviders.isValidProvider(cfg.provider) ? cfg.provider : 'openrouter';
      var pref = prefs[provider] || {};
      var model = (cfg.provider === provider && cfg.model) || pref.model || '';
      var baseUrl = provider === 'custom' ? (cfg.customBaseUrl || pref.customBaseUrl || '') : '';
      this._setProvider(provider, { model: model, customBaseUrl: baseUrl });
      var key = '';
      if (window.electronAPI && window.electronAPI.getSecureKey) key = await window.electronAPI.getSecureKey(provider);
      if (restoreId !== this._restoreId || this.provider.value !== provider) return this;
      this.apiKey.value = key || '';
      await this.fetchModels();
      return this;
    }

    _renderModels(models, selected) {
      this.model.textContent = '';
      this.visionMap = {};
      if (!models.length) {
        this._placeholder('ai_no_models');
        if (this.onModels) this.onModels(this.visionMap, []);
        return;
      }
      models.forEach(function (m) {
        this.visionMap[m.id] = m.vision === true ? true : (m.vision === false ? false : null);
        var option = document.createElement('option');
        option.value = m.id;
        var tags = '';
        if (this.provider.value === 'opencode' && SteptutAiProviders.isFreeOpenCodeModel(m.id)) tags += '🆓 ';
        if (m.vision === true) tags += '👓 ';
        var name = m.name || m.id;
        option.textContent = tags + name + (name !== m.id ? ' · ' + m.id : '') + (m.unlisted ? ' · ' + text('ai_model_unlisted') : '');
        this.model.appendChild(option);
      }, this);
      var hasSelected = !!(selected && models.some(function (m) { return m.id === selected; }));
      if (hasSelected) {
        this.model.value = selected;
      } else if (this.preferVision) {
        var vision = models.find(function (m) { return m.vision === true; });
        this.model.value = vision ? vision.id : models[0].id;
      } else {
        this.model.selectedIndex = 0;
      }
      this._preferredModel = this.model.value;
      if (this.provider.value === 'custom' && !this.customModel.value.trim()) this.customModel.value = this.model.value;
      if (this.onModels) this.onModels(this.visionMap, models.slice());
    }

    async fetchModels() {
      var requestId = ++this._requestId;
      var provider = this.provider.value;
      var apiKey = this.apiKey.value.trim();
      this.spinner.style.display = 'none';
      this.model.disabled = false;
      if (SteptutAiProviders.requiresApiKey(provider) && !apiKey) {
        this._placeholder('ai_enter_api_key');
        this.count.textContent = '';
        return { models: [] };
      }
      var customBaseUrl = provider === 'custom' ? this.customBaseUrl.value.trim() : '';
      if (provider === 'custom' && !customBaseUrl) {
        this._placeholder('ai_custom_model_or_fetch');
        this.count.textContent = text('ai_enter_base_url');
        return { models: [] };
      }

      var preferred = this.getConfig().model || this._preferredModel;
      this.spinner.style.display = 'inline';
      this.count.textContent = '';
      this._placeholder('ai_fetching_models');
      this.model.disabled = true;
      try {
        var res = await window.electronAPI.fetchAiModels({ provider: provider, apiKey: apiKey, customBaseUrl: customBaseUrl || undefined });
        if (requestId !== this._requestId || provider !== this.provider.value) return res;
        if (res.error) {
          this._renderModels(preferred ? [{ id: preferred, name: preferred, vision: SteptutAiProviders.detectVisionFromCatalog(preferred), unlisted: true }] : [], preferred);
          if (!preferred) this._placeholder('ai_fetch_failed');
          this.count.textContent = text('ai_fetch_failed', { error: res.error });
          this.count.title = String(res.error);
          return res;
        }
        var seen = new Set();
        var models = (res.models || []).filter(function (m) {
          if (!m || !m.id || !SteptutAiProviders.isChatModel(m) || seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
        models = SteptutAiProviders.sortModels(models, provider);
        if (preferred && !seen.has(preferred)) {
          models.unshift({ id: preferred, name: preferred, vision: SteptutAiProviders.detectVisionFromCatalog(preferred), unlisted: true });
        }
        this._models = models;
        this._renderModels(models, preferred);
        this.count.textContent = text('ai_models_count', { n: models.length });
        this.count.title = '';
        return { models: models };
      } catch (e) {
        if (requestId === this._requestId) {
          this._renderModels(preferred ? [{ id: preferred, name: preferred, vision: SteptutAiProviders.detectVisionFromCatalog(preferred), unlisted: true }] : [], preferred);
          this.count.textContent = text('ai_connection_error') + (e.message ? ': ' + e.message : '');
        }
        return { error: e.message || String(e) };
      } finally {
        if (requestId === this._requestId) {
          this.spinner.style.display = 'none';
          this.model.disabled = false;
        }
      }
    }

    getConfig() {
      var provider = this.provider.value;
      return {
        provider: provider,
        model: provider === 'custom' ? (this.customModel.value.trim() || this.model.value.trim()) : this.model.value.trim(),
        customBaseUrl: provider === 'custom' ? this.customBaseUrl.value.trim() : ''
      };
    }

    visionFor(model) {
      if (Object.prototype.hasOwnProperty.call(this.visionMap, model)) return this.visionMap[model];
      return SteptutAiProviders.detectVisionFromCatalog(model);
    }

    persist() {
      var self = this;
      var cfg = this.getConfig();
      this._preferredModel = cfg.model;
      return queuedSave(async function () {
        var keys = [self.settingsKey, PREFS_KEY];
        var stored = await window.electronAPI.getSettings(keys);
        var prefs = stored[PREFS_KEY] || {};
        prefs[cfg.provider] = { model: cfg.model };
        if (cfg.provider === 'custom') prefs[cfg.provider].customBaseUrl = cfg.customBaseUrl;
        var next = Object.assign({}, stored[self.settingsKey] || {}, cfg);
        var writes = {};
        writes[self.settingsKey] = next;
        writes[PREFS_KEY] = prefs;
        await window.electronAPI.setSettings(writes);
        return next;
      });
    }
  }

  window.AIProviderPicker = AIProviderPicker;
})();
