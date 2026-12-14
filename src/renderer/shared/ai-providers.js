'use strict';
/**
 * Shared AI provider and model metadata. Loaded by the renderer and required by the main process.
 * Keep provider endpoints, labels and model heuristics in one place.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SteptutAiProviders = api;
})(typeof window !== 'undefined' ? window : null, function () {
  var PROVIDERS = [
    { id: 'openrouter', label: 'OpenRouter', i18n: 'ai_opt_openrouter', modelsUrl: 'https://openrouter.ai/api/v1/models', chatUrl: 'https://openrouter.ai/api/v1/chat/completions' },
    { id: 'openai', label: 'OpenAI', i18n: 'ai_opt_openai', modelsUrl: 'https://api.openai.com/v1/models', chatUrl: 'https://api.openai.com/v1/chat/completions' },
    { id: 'anthropic', label: 'Anthropic', i18n: 'ai_opt_anthropic', modelsUrl: 'https://api.anthropic.com/v1/models?limit=100', chatUrl: 'https://api.anthropic.com/v1/messages' },
    { id: 'gemini', label: 'Google Gemini', i18n: 'ai_opt_gemini' },
    { id: 'groq', label: 'Groq', i18n: 'ai_opt_groq', modelsUrl: 'https://api.groq.com/openai/v1/models', chatUrl: 'https://api.groq.com/openai/v1/chat/completions' },
    { id: 'deepseek', label: 'DeepSeek', i18n: 'ai_opt_deepseek', modelsUrl: 'https://api.deepseek.com/models', chatUrl: 'https://api.deepseek.com/chat/completions' },
    { id: 'mistral', label: 'Mistral AI', i18n: 'ai_opt_mistral', modelsUrl: 'https://api.mistral.ai/v1/models', chatUrl: 'https://api.mistral.ai/v1/chat/completions' },
    { id: 'together', label: 'Together AI', i18n: 'ai_opt_together', modelsUrl: 'https://api.together.xyz/v1/models', chatUrl: 'https://api.together.xyz/v1/chat/completions' },
    { id: 'fireworks', label: 'Fireworks AI', i18n: 'ai_opt_fireworks', modelsUrl: 'https://api.fireworks.ai/inference/v1/models', chatUrl: 'https://api.fireworks.ai/inference/v1/chat/completions' },
    { id: 'cerebras', label: 'Cerebras', i18n: 'ai_opt_cerebras', modelsUrl: 'https://api.cerebras.ai/v1/models', chatUrl: 'https://api.cerebras.ai/v1/chat/completions' },
    { id: 'deepinfra', label: 'DeepInfra', i18n: 'ai_opt_deepinfra', modelsUrl: 'https://api.deepinfra.com/v1/openai/models', chatUrl: 'https://api.deepinfra.com/v1/openai/chat/completions' },
    { id: 'novita', label: 'Novita AI', i18n: 'ai_opt_novita', modelsUrl: 'https://api.novita.ai/v3/openai/models', chatUrl: 'https://api.novita.ai/v3/openai/chat/completions' },
    { id: 'nvidia', label: 'NVIDIA NIM', i18n: 'ai_opt_nvidia', modelsUrl: 'https://integrate.api.nvidia.com/v1/models', chatUrl: 'https://integrate.api.nvidia.com/v1/chat/completions' },
    { id: 'opencode', label: 'OpenCode Zen', i18n: 'ai_opt_opencode', modelsUrl: 'https://opencode.ai/zen/v1/models', chatUrl: 'https://opencode.ai/zen/v1/chat/completions', keyless: true },
    { id: 'custom', label: 'Custom URL', i18n: 'ai_opt_custom', custom: true, keyless: true }
  ];

  var VISION_CATALOG = [
    /(^|[^a-z])vision([^a-z]|$)/, /-vl\b/, /-vl-/, /\.vl\b/, /multimodal/,
    /llava/, /cogvlm/, /molmo/, /internvl/, /pixtral/, /qwen.*-vl/, /qwen\d*\.?\d*-vl/,
    /deepseek-vl/, /gpt-4o/, /gpt-4-turbo/, /gpt-4\.1/, /gpt-4\.5/, /gpt-5/,
    /claude-3/, /claude-4/, /claude-5/, /claude-(sonnet|opus|haiku|fable)/,
    /gemini-(1\.5|2\.|3\.|flash|pro)/, /gemma-3/, /llama-4/, /llama4/,
    /llama-3\.2-.*vision/, /glm-4v/, /kimi-k2/, /kimi-k3/, /minimax-m2/,
    /grok-4/, /grok-vision/, /muse-spark/, /scout/, /maverick/
  ];
  var NON_VISION_CATALOG = [
    /embedding/, /whisper/, /tts/, /audio/, /transcribe/, /dall-e/, /image-search/,
    /moderation/, /rerank/, /guard/, /realtime/, /speech/, /voxtral/
  ];
  var NON_CHAT_CATALOG = [
    /embed/, /whisper/, /(?:^|[\/_-])tts(?:[\/_.-]|$)/, /transcribe/, /speech-to-text/,
    /text-to-speech/, /dall-e/, /gpt-image/, /image-search/, /moderation/,
    /rerank/, /(?:^|[\/_-])ocr(?:[\/_.-]|$)/, /sora/, /realtime/
  ];

  function getProvider(id) {
    return PROVIDERS.find(function (p) { return p.id === id; }) || null;
  }

  function isValidProvider(id) { return !!getProvider(id); }
  function requiresApiKey(id) { var p = getProvider(id); return !!(p && !p.keyless); }

  function customEndpoint(baseUrl, kind) {
    var parsed = new URL(String(baseUrl || ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Invalid API URL');
    var path = parsed.pathname.replace(/\/+$/, '');
    var suffix = kind === 'models' ? '/models' : '/chat/completions';
    if (path.slice(-suffix.length) === suffix) return parsed.origin + path + parsed.search;
    return parsed.origin + path + suffix;
  }

  function providerEndpoint(id, kind, customBaseUrl) {
    var p = getProvider(id);
    if (!p) throw new Error('Unknown AI provider: ' + id);
    if (p.custom) return customEndpoint(customBaseUrl, kind);
    return kind === 'models' ? p.modelsUrl : p.chatUrl;
  }

  function detectVisionFromCatalog(modelId) {
    var lower = String(modelId || '').toLowerCase();
    if (!lower) return null;
    if (NON_VISION_CATALOG.some(function (re) { return re.test(lower); })) return false;
    if (VISION_CATALOG.some(function (re) { return re.test(lower); })) return true;
    return null;
  }

  /** Exclude models that cannot serve the app's chat/vision workflows; keep unknown future models. */
  function isChatModel(model) {
    var m = typeof model === 'string' ? { id: model } : (model || {});
    var id = String(m.id || m.name || '').replace(/^models\//, '');
    if (!id || NON_CHAT_CATALOG.some(function (re) { return re.test(id.toLowerCase()); })) return false;
    var capabilities = m.capabilities;
    if (capabilities && typeof capabilities === 'object' && !Array.isArray(capabilities)) {
      if (capabilities.completion_chat === false || capabilities.chat === false) return false;
    }
    var architecture = m.architecture || {};
    var outputs = m.output_modalities || architecture.output_modalities;
    if (Array.isArray(outputs) && outputs.length && !outputs.some(function (x) { return /text/i.test(String(x)); })) return false;
    var modality = String(m.modality || architecture.modality || '').toLowerCase();
    if (modality && modality.indexOf('->') !== -1) {
      var output = modality.split('->').pop();
      if (output && output.indexOf('text') === -1) return false;
    }
    return true;
  }

  function isFreeOpenCodeModel(id) {
    id = String(id || '').replace(/^opencode\//i, '');
    return id === 'big-pickle' || /-free$/i.test(id) || /free/i.test(id);
  }

  function sortModels(models, provider) {
    return (models || []).slice().sort(function (a, b) {
      if (provider === 'opencode') {
        var aFree = isFreeOpenCodeModel(a.id), bFree = isFreeOpenCodeModel(b.id);
        if (aFree && !bFree) return -1;
        if (!aFree && bFree) return 1;
      }
      if (a.vision === true && b.vision !== true) return -1;
      if (a.vision !== true && b.vision === true) return 1;
      return String(a.id).localeCompare(String(b.id));
    });
  }

  return {
    PROVIDERS: PROVIDERS,
    getProvider: getProvider,
    isValidProvider: isValidProvider,
    requiresApiKey: requiresApiKey,
    providerEndpoint: providerEndpoint,
    detectVisionFromCatalog: detectVisionFromCatalog,
    isChatModel: isChatModel,
    isFreeOpenCodeModel: isFreeOpenCodeModel,
    sortModels: sortModels
  };
});
