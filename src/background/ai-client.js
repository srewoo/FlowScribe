/**
 * ai-client.js: talks to the AI provider the user configured, with their key.
 */
import {
  getApiKey, getProviderName, getOpenAIEndpoint, getModelsRequest, parseModels, describeHttpError
} from '../utils/ai-providers.js';

const MAX_OUTPUT_TOKENS = 8192;

export class AIClient {
  /** @param {object} settings  @param {AbortController} [abort] cancels a running request */
  constructor(settings, abort = null) {
    this.settings = settings;
    this.abort = abort;
  }

  complete(prompt, images = []) {
    const { aiProvider, aiModel } = this.settings;
    if (aiProvider === 'anthropic') return this.callAnthropic(aiModel, prompt, images);
    if (aiProvider === 'google') return this.callGoogleAI(aiModel, prompt, images);
    return this.callOpenAI(aiModel, prompt, images);
  }

  async fetchWithRetry(url, options, { timeout = 120000, retries = 1 } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      // Link the active generation controller so "Stop Generation" aborts this fetch.
      const onGenAbort = () => controller.abort();
      if (this.abort) this.abort.signal.addEventListener('abort', onGenAbort);
      try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        clearTimeout(timer);
        if (this.abort) this.abort.signal.removeEventListener('abort', onGenAbort);
        if ((response.status === 429 || response.status >= 500) && attempt < retries) {
          lastError = new Error(`HTTP ${response.status}`);
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
          continue;
        }
        return response;
      } catch (error) {
        clearTimeout(timer);
        if (this.abort) this.abort.signal.removeEventListener('abort', onGenAbort);
        // If the user cancelled generation, stop immediately (no retry).
        if (this.abort?.signal.aborted) {
          throw new Error('Generation cancelled');
        }
        lastError = error?.name === 'AbortError'
          ? new Error(`Request timed out after ${timeout / 1000} seconds`)
          : error;
        if (attempt < retries) {
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
          continue;
        }
        throw lastError;
      }
    }
    throw lastError;
  }

  /**
   * Call OpenAI API
   */
  async callOpenAI(model, prompt, images = []) {
    const userContent = images.length
      ? [
          { type: 'text', text: prompt },
          ...images.map(url => ({ type: 'image_url', image_url: { url } }))
        ]
      : prompt;
    const messages = [
      {
        role: 'system',
        content: 'You are a test automation expert. You improve generated test scripts without changing what they do.'
      },
      { role: 'user', content: userContent }
    ];

    // Newer OpenAI models (o-series, gpt-5, and some gpt-4.1 variants) reject
    // `max_tokens` (require `max_completion_tokens`) and only allow the default
    // temperature. Build the body accordingly and fall back on that error so
    // whatever "latest" model the user selected keeps working.
    const { baseUrl, headers } = getOpenAIEndpoint({ ...this.settings, apiKey: getApiKey(this.settings) });
    const name = getProviderName(this.settings);
    const send = (useCompletionTokens) => {
      const body = { model, messages };
      if (useCompletionTokens) {
        body.max_completion_tokens = MAX_OUTPUT_TOKENS;
      } else {
        body.max_tokens = MAX_OUTPUT_TOKENS;
        body.temperature = 0.3;
      }
      return this.fetchWithRetry(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body)
      }, this.settings.aiProvider === 'custom' ? { timeout: 180000 } : {}); // local models are slow
    };

    let response = await send(false);
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      const msg = error.error?.message ? `${name}: ${error.error.message}` : describeHttpError(this.settings, response.status);
      // Retry once with the newer parameter shape when the model demands it.
      if (/max_completion_tokens|max_tokens.*not supported|unsupported parameter/i.test(msg)) {
        response = await send(true);
        if (!response.ok) {
          const err2 = await response.json().catch(() => ({}));
          throw new Error(`${name}: ${err2.error?.message || response.statusText}`);
        }
      } else {
        throw new Error(msg);
      }
    }

    const data = await response.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  }

  /**
   * Call Anthropic API
   */
  async callAnthropic(model, prompt, images = []) {
    const content = images.length
      ? [
          { type: 'text', text: prompt },
          ...images.map(url => ({
            type: 'image',
            source: { type: 'base64', media_type: 'image/jpeg', data: url.split(',')[1] }
          }))
        ]
      : prompt;
    const response = await this.fetchWithRetry('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': getApiKey(this.settings),
        'anthropic-version': '2023-06-01',
        // Required for calls originating from a browser/extension context
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        messages: [
          {
            role: 'user',
            content: content
          }
        ]
      })
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`Anthropic API error: ${error.error?.message || response.statusText}`);
    }

    const data = await response.json();
    return data.content?.find(block => block.type === 'text')?.text?.trim() || null;
  }

  /**
   * Call Google AI (Gemini) API
   */
  async callGoogleAI(model, prompt, images = []) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    const parts = [{ text: prompt }];
    images.forEach(u => parts.push({ inline_data: { mime_type: 'image/jpeg', data: u.split(',')[1] } }));

    const response = await this.fetchWithRetry(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': getApiKey(this.settings)
      },
      body: JSON.stringify({
        contents: [
          {
            parts: parts
          }
        ],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: MAX_OUTPUT_TOKENS
        }
      })
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`Google AI API error: ${error.error?.message || response.statusText}`);
    }

    const data = await response.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  }

  async timedFetch(url, options = {}, timeout = 15000) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeout);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(t);
    }
  }

  /** Models the key can use, straight from the provider. Throws a readable reason. */
  async listModels(settings) {
    const { url, headers } = getModelsRequest(settings);
    let response;
    try {
      response = await this.timedFetch(url, { headers });
    } catch (error) {
      const name = getProviderName(settings);
      throw new Error(error.name === 'AbortError' ? `${name} took too long to answer.` : `Could not reach ${name}.`);
    }
    if (!response.ok) throw new Error(describeHttpError(settings, response.status));
    const data = await response.json().catch(() => {
      throw new Error(`${getProviderName(settings)} did not return a model list.`);
    });
    return parseModels(settings.aiProvider, data);
  }
}
