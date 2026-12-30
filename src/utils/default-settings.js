/** Settings used until the user saves their own, shared by the panel and the background worker. */
export const DEFAULT_SETTINGS = Object.freeze({
  selectedFramework: 'playwright',
  languages: { playwright: 'typescript', cypress: 'javascript', puppeteer: 'javascript', selenium: 'python' },
  enableAI: false,
  aiProvider: 'openai',
  aiModel: '',
  apiKeys: {},
  customBaseUrl: '',
  sendTypedValues: false,
  includeScreenshots: false,
  enableNetworkRecording: true,
  enablePOMGeneration: false
});
