/**
 * ai-providers.js — what differs between AI providers: names, the request that
 * lists models, and how to read the reply. Pure: no network and no chrome APIs.
 */

const PROVIDER_NAMES = { openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google AI', custom: 'Custom server' };
const OPENAI_BASE_URL = 'https://api.openai.com/v1';

// Listed by the providers, but not usable for writing a script through chat.
const OPENAI_NOT_CHAT = /audio|realtime|transcribe|image|tts|embed|moderation|search|instruct|codex|deep-research|-pro\b/i;
const GOOGLE_NOT_TEXT = /tts|image|embed|audio|live|robotics|computer-use/i;
const CUSTOM_NOT_CHAT = /embed|whisper|tts/i;

const isLocalHost = (hostname) => /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(hostname);

/** Returns { url } without a trailing slash, or { error } to show under the field. */
function normalizeBaseUrl(input) {
  const text = String(input ?? '').trim();
  if (!text) return { error: 'Enter the base URL of your server.' };
  let url;
  try {
    url = new URL(text);
  } catch {
    return { error: 'Enter a full URL, for example https://openrouter.ai/api/v1.' };
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname))) {
    return { error: 'Use https. Plain http is only allowed for localhost.' };
  }
  if (url.username || url.password) return { error: 'Put the key in the API key field, not in the URL.' };
  // People often paste the full endpoint.
  const path = url.pathname.replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '');
  return { url: url.origin + path };
}

const getApiKey = (settings) => settings.apiKeys?.[settings.aiProvider] || '';

/** AI can run: switched on, a model is chosen, and there is a key (or an address for custom). */
function isAIReady(settings) {
  if (!settings.enableAI || !settings.aiModel) return false;
  return settings.aiProvider === 'custom'
    ? Boolean(normalizeBaseUrl(settings.customBaseUrl).url)
    : Boolean(getApiKey(settings));
}

/** Name to show the user; for a custom server that is the address data goes to. */
function getProviderName({ aiProvider, customBaseUrl }) {
  if (aiProvider === 'custom') {
    const { url } = normalizeBaseUrl(customBaseUrl);
    if (url) return new URL(url).host;
  }
  return PROVIDER_NAMES[aiProvider] || 'AI';
}

/** Address and headers for OpenAI-style APIs. Local servers often need no key. */
function getOpenAIEndpoint({ aiProvider, customBaseUrl, apiKey }) {
  const { url, error } = aiProvider === 'custom' ? normalizeBaseUrl(customBaseUrl) : { url: OPENAI_BASE_URL };
  if (error) throw new Error(error);
  return { baseUrl: url, headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} };
}

/** The request that lists the models a key can use. */
function getModelsRequest({ aiProvider, customBaseUrl, apiKey }) {
  switch (aiProvider) {
    case 'openai':
    case 'custom': {
      const { baseUrl, headers } = getOpenAIEndpoint({ aiProvider, customBaseUrl, apiKey });
      return { url: `${baseUrl}/models`, headers };
    }
    case 'anthropic':
      return {
        url: 'https://api.anthropic.com/v1/models?limit=1000',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        }
      };
    case 'google':
      return {
        url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
        headers: { 'x-goog-api-key': apiKey }
      };
    default:
      throw new Error('Unknown provider');
  }
}

const asOption = (id, label) => ({ value: id, label: label || id });
const newestFirst = (a, b) => (b.created || 0) - (a.created || 0);

/** Google gives no dates: highest version first, then the plainest name. */
function compareGoogle(a, b) {
  const version = ({ id }) => Number(id.match(/^gemini-(\d+(\.\d+)?)/)?.[1] || 0);
  return version(b) - version(a) || a.id.length - b.id.length || a.id.localeCompare(b.id);
}

/** Read a provider's reply into [{ value, label }], best default first. */
function parseModels(aiProvider, data) {
  if (aiProvider === 'google') {
    return (data?.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => ({ id: String(m.name).replace('models/', ''), label: m.displayName }))
      .filter(m => !GOOGLE_NOT_TEXT.test(m.id))
      .sort(compareGoogle)
      .map(m => asOption(m.id, m.label));
  }
  if (aiProvider === 'anthropic') {
    return [...(data?.data || [])]
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .map(m => asOption(m.id, m.display_name));
  }
  if (aiProvider === 'openai') {
    return (data?.data || [])
      .filter(m => /^(ft:)?(gpt-|o\d|chatgpt)/i.test(m.id) && !OPENAI_NOT_CHAT.test(m.id))
      .sort(newestFirst)
      .map(m => asOption(m.id));
  }
  const list = Array.isArray(data) ? data : data?.data || data?.models || [];
  return (Array.isArray(list) ? list : [])
    .map(m => ({ ...m, id: m?.id || m?.name }))
    .filter(m => typeof m.id === 'string' && !CUSTOM_NOT_CHAT.test(m.id))
    .sort(newestFirst)
    .map(m => asOption(m.id));
}

/** Plain-language reason for a failed request. */
function describeHttpError(settings, status) {
  const name = getProviderName(settings);
  if (settings.aiProvider === 'custom' && status === 403) {
    return `${name} refused the request (HTTP 403). The key may be wrong, or the server may block browser extensions. For Ollama, allow them with OLLAMA_ORIGINS=chrome-extension://*`;
  }
  if (status === 401 || status === 403 || (settings.aiProvider === 'google' && status === 400)) {
    return `${name} did not accept the key (HTTP ${status}).`;
  }
  return `${name} answered with HTTP ${status}.`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeBaseUrl, getApiKey, isAIReady, getProviderName, getOpenAIEndpoint,
    getModelsRequest, parseModels, describeHttpError
  };
}
