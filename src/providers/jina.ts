import axios from 'axios';
import type { Provider } from '../types.js';

export const jinaProvider: Provider = {
  name: 'jina',
  capabilities: ['scrape'],
  supportsJs: true,
  defaultWeight: 1000,
  isConfigured: () => true,
  async scrape(input, env = process.env) {
    const key = env.JINA_API_KEY?.trim() || undefined;
    const url = `https://r.jina.ai/${input.url}`;
    let res: any;
    try {
      res = await axios.get(url, {
        headers: { Accept: 'text/markdown', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        timeout: 30000,
      });
    } catch (e: any) { throw new Error(`jina: ${e?.response?.data || e?.message || e}`); }
    const markdown = typeof res.data === 'string' ? res.data : String(res.data ?? '');
    if (!markdown.trim()) throw new Error(`jina: Empty response scraping ${input.url}`);
    return { provider: 'jina', url: input.url, markdown };
  },
};
