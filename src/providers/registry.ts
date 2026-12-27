import axios from 'axios';
import type { Provider } from '../types.js';
import { localHttpProvider } from './localHttp.js';
import { jinaProvider } from './jina.js';
import { cloudflareProvider } from './cloudflare.js';
import { firecrawlProvider } from './firecrawl.js';
import { tavilyProvider } from './tavily.js';
import { exaProvider } from './exa.js';
import { linkupProvider } from './linkup.js';
import { braveProvider } from './brave.js';
import { duckduckgoProvider } from './duckduckgo.js';
import { geminiProvider } from './gemini.js';

// Never forward API key headers across a redirect, and bound every provider request.
axios.defaults.maxRedirects = 0;
axios.defaults.timeout = 30000;
axios.defaults.maxContentLength = 10 * 1024 * 1024;

export const ALL_PROVIDERS: readonly Provider[] = [
  localHttpProvider,
  jinaProvider,
  cloudflareProvider,
  firecrawlProvider,
  tavilyProvider,
  exaProvider,
  linkupProvider,
  braveProvider,
  duckduckgoProvider,
  geminiProvider,
];

export const DEFAULT_WEIGHTS: Record<string, number> = Object.fromEntries(
  ALL_PROVIDERS.map((p) => [p.name, p.defaultWeight]),
);
