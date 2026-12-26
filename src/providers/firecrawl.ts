import axios from 'axios';
import type { Provider } from '../types.js';

export const firecrawlProvider: Provider = {
  name: 'firecrawl',
  capabilities: ['scrape'],
  supportsJs: true,
  defaultWeight: 1000,
  isConfigured: (env = process.env) => Boolean(env.FIRECRAWL_API_KEY),
  async scrape(input, env = process.env) {
    const key = env.FIRECRAWL_API_KEY;
    if (!key) throw new Error('firecrawl: FIRECRAWL_API_KEY is missing');
    let res: any;
    try {
      res = await axios.post('https://api.firecrawl.dev/v2/scrape', { url: input.url, formats: ['markdown'] },
        { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, timeout: 30000 });
    } catch (e: any) { throw new Error(`firecrawl: ${e?.response?.data?.error || e?.message || e}`); }
    if (res.data?.success === false) throw new Error(`firecrawl: Scrape failed for ${input.url}: ${res.data?.error || 'unknown error'}`);
    const markdown: string | undefined = res.data?.data?.markdown;
    if (!markdown?.trim()) throw new Error(`firecrawl: Empty markdown scraping ${input.url}`);
    return { provider: 'firecrawl', url: input.url, title: res.data?.data?.metadata?.title || undefined, markdown };
  },
};
