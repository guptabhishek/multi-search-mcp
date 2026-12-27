import axios from 'axios';
import type { Provider, SearchItem } from '../types.js';

export const exaProvider: Provider = {
  name: 'exa',
  capabilities: ['search', 'scrape'],
  supportsJs: true,
  defaultWeight: 1500,
  isConfigured: (env = process.env) => Boolean(env.EXA_API_KEY),
  async search(input, env = process.env) {
    const key = env.EXA_API_KEY;
    if (!key) throw new Error('exa: EXA_API_KEY is missing');
    let res: any;
    try {
      res = await axios.post('https://api.exa.ai/search',
        { query: input.query, numResults: input.numResults, type: 'auto', contents: { text: { maxCharacters: 1000 } } },
        { headers: { 'x-api-key': key, 'Content-Type': 'application/json' }, timeout: 30000 });
    } catch (e: any) { throw new Error(`exa: ${e?.response?.data?.message || e?.message || e}`); }
    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    return results.map((r: any): SearchItem => ({
      title: r.title || '', link: r.url || r.link || '', snippet: r.text || r.summary || '', provider: 'exa',
    })).filter((i: SearchItem) => i.title && i.link);
  },
  async scrape(input, env = process.env) {
    const key = env.EXA_API_KEY;
    if (!key) throw new Error('exa: EXA_API_KEY is missing');
    let res: any;
    try {
      res = await axios.post('https://api.exa.ai/contents', { urls: [input.url], text: true },
        { headers: { 'x-api-key': key, 'Content-Type': 'application/json' }, timeout: 30000 });
    } catch (e: any) { throw new Error(`exa: ${e?.response?.data?.message || e?.message || e}`); }
    const first = res.data?.results?.[0];
    const markdown: string | undefined = first?.text;
    if (!markdown?.trim()) throw new Error(`exa: Empty content scraping ${input.url}: ${res.data?.status || 'no results'}`);
    return { provider: 'exa', url: input.url, title: first?.title || undefined, markdown };
  },
};
