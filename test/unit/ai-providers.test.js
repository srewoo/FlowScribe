const {
  normalizeBaseUrl, isAIReady, getProviderName, getModelsRequest, parseModels, describeHttpError
} = require('../../src/utils/ai-providers.js');

const ids = (provider, data) => parseModels(provider, data).map(m => m.value);

describe('normalizeBaseUrl', () => {
  it.each([
    ['https://openrouter.ai/api/v1/', 'https://openrouter.ai/api/v1'],
    [' http://localhost:11434/v1 ', 'http://localhost:11434/v1'],
    ['http://127.0.0.1:1234/v1/chat/completions', 'http://127.0.0.1:1234/v1'],
    ['http://[::1]:8080/v1/models?x=1#y', 'http://[::1]:8080/v1']
  ])('accepts %s', (input, url) => expect(normalizeBaseUrl(input)).toEqual({ url }));

  it.each(['', undefined, 'openrouter.ai', 'http://example.com/v1', 'http://localhost.evil.com/v1',
    'http://127.0.0.1.evil.com', 'ftp://localhost/v1', 'javascript:alert(1)', 'https://user:pass@host/v1'
  ])('rejects %s', (input) => expect(normalizeBaseUrl(input).error).toBeTruthy());
});

describe('isAIReady', () => {
  const base = { enableAI: true, aiProvider: 'openai', aiModel: 'm', apiKeys: { openai: 'k' } };
  it('needs the key of the chosen provider, not of another one', () => {
    expect(isAIReady(base)).toBe(true);
    expect(isAIReady({ ...base, aiProvider: 'anthropic' })).toBe(false);
  });
  it('needs a model and the switch', () => {
    expect(isAIReady({ ...base, aiModel: '' })).toBe(false);
    expect(isAIReady({ ...base, enableAI: false })).toBe(false);
  });
  it('custom needs a valid address but no key', () => {
    const custom = { enableAI: true, aiProvider: 'custom', aiModel: 'm' };
    expect(isAIReady({ ...custom, customBaseUrl: 'http://localhost:11434/v1' })).toBe(true);
    expect(isAIReady({ ...custom, customBaseUrl: 'http://example.com' })).toBe(false);
  });
});

describe('getModelsRequest', () => {
  it('never puts a key in the URL', () => {
    ['openai', 'anthropic', 'google', 'custom'].forEach(aiProvider => {
      const { url, headers } = getModelsRequest({ aiProvider, apiKey: 'SECRET', customBaseUrl: 'https://x.dev/v1' });
      expect(url).not.toContain('SECRET');
      expect(JSON.stringify(headers)).toContain('SECRET');
    });
  });
  it('sends no Authorization header without a key', () => {
    expect(getModelsRequest({ aiProvider: 'custom', apiKey: '', customBaseUrl: 'http://localhost:1/v1' }))
      .toEqual({ url: 'http://localhost:1/v1/models', headers: {} });
  });
  it('refuses unknown providers and unsafe addresses', () => {
    expect(() => getModelsRequest({ aiProvider: 'nope' })).toThrow('Unknown provider');
    expect(() => getModelsRequest({ aiProvider: 'custom', customBaseUrl: 'http://example.com' })).toThrow('https');
  });
});

describe('parseModels', () => {
  it('openai: newest first by date, chat models only, fine-tunes kept', () => {
    expect(ids('openai', { data: [
      { id: 'gpt-4', created: 1 }, { id: 'gpt-4.1', created: 3 }, { id: 'ft:gpt-4.1:acme', created: 4 }, { id: 'o3', created: 2 },
      { id: 'gpt-image-1', created: 9 }, { id: 'o1-pro', created: 9 }, { id: 'text-embedding-3', created: 9 }, { id: 'whisper-1', created: 9 }
    ] })).toEqual(['ft:gpt-4.1:acme', 'gpt-4.1', 'o3', 'gpt-4']);
  });
  it('anthropic: newest first with display names', () => {
    expect(parseModels('anthropic', { data: [
      { id: 'a', display_name: 'A', created_at: '2024-01-01' }, { id: 'b', display_name: 'B', created_at: '2025-01-01' }
    ] })).toEqual([{ value: 'b', label: 'B' }, { value: 'a', label: 'A' }]);
  });
  it('google: highest version first, text generation only', () => {
    const gen = ['generateContent'];
    expect(ids('google', { models: [
      { name: 'models/gemini-2.0-flash', supportedGenerationMethods: gen }, { name: 'models/gemini-2.5-flash', supportedGenerationMethods: gen },
      { name: 'models/gemini-2.5-pro', supportedGenerationMethods: gen }, { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: gen },
      { name: 'models/gemma-3', supportedGenerationMethods: gen }, { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] }
    ] })).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemma-3']);
  });
  it('custom: accepts the common shapes and ignores junk', () => {
    expect(ids('custom', { data: [{ id: 'llama3.1' }, { id: 'nomic-embed-text' }] })).toEqual(['llama3.1']);
    expect(ids('custom', { models: [{ name: 'qwen' }] })).toEqual(['qwen']);
    expect(ids('custom', [{ id: 'x' }, null, {}])).toEqual(['x']);
    [null, {}, { data: 'oops' }, 'text'].forEach(data => expect(ids('custom', data)).toEqual([]));
  });
});

describe('messages', () => {
  it('names the custom server by its address', () => {
    expect(getProviderName({ aiProvider: 'custom', customBaseUrl: 'http://localhost:11434/v1' })).toBe('localhost:11434');
    expect(getProviderName({ aiProvider: 'google' })).toBe('Google AI');
  });
  it('separates a rejected key from a server problem', () => {
    expect(describeHttpError({ aiProvider: 'openai' }, 401)).toContain('did not accept the key');
    expect(describeHttpError({ aiProvider: 'openai' }, 500)).toBe('OpenAI answered with HTTP 500.');
    expect(describeHttpError({ aiProvider: 'custom' }, 403)).toContain('OLLAMA_ORIGINS');
  });
});
