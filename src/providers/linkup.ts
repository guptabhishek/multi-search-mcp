import axios from 'axios';
import type { Provider, SearchItem } from '../types.js';

export const linkupProvider: Provider = {
  name: 'linkup',
  capabilities: ['search'],
  defaultWeight: 4000,
  isConfigured: (env = process.env) => Boolean(env.LINKUP_API_KEY),
  async search(input, env = process.env) {
    const key = env.LINKUP_API_KEY;
    if (!key) throw new Error('linkup: LINKUP_API_KEY is missing');
    let res: any;
    try {
      res = await axios.post('https://api.linkup.so/v1/search',
        { q: input.query, depth: 'standard', outputType: 'searchResults' },
        { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, timeout: 30000 });
    } catch (e: any) { throw new Error(`linkup: ${e?.response?.data?.message || e?.message || e}`); }
    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    return results.map((r: any): SearchItem => ({
      title: r.name || r.title || '', link: r.url || '', snippet: r.content || '', provider: 'linkup',
    })).filter((i: SearchItem) => i.title && i.link).slice(0, input.numResults);
  },
};
