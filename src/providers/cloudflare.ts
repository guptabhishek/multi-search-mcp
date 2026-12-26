import axios from 'axios';
import type { Provider } from '../types.js';

export const cloudflareProvider: Provider = {
  name: 'cloudflare',
  capabilities: ['scrape'],
  supportsJs: true,
  defaultWeight: 500,
  isConfigured: (env = process.env) => Boolean(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN),
  async scrape(input, env = process.env) {
    const accountId = env.CLOUDFLARE_ACCOUNT_ID;
    const token = env.CLOUDFLARE_API_TOKEN;
    if (!accountId || !token) throw new Error('cloudflare: CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required');
    let res: any;
    try {
      res = await axios.post(`https://api.cloudflare.com/client/v4/accounts/${accountId}/browser-rendering/markdown`, { url: input.url },
        { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, timeout: 30000 });
    } catch (e: any) { throw new Error(`cloudflare: ${e?.response?.data?.errors?.[0]?.message || e?.response?.data?.error || e?.message || e}`); }
    let markdown: string | undefined;
    if (typeof res.data === 'string') markdown = res.data;
    else {
      if (res.data?.success === false) throw new Error(`cloudflare: Browser rendering failed for ${input.url}: ${JSON.stringify(res.data?.errors || res.data?.error || 'unknown')}`);
      markdown = typeof res.data?.result === 'string' ? res.data.result : res.data?.result?.markdown;
    }
    if (!markdown?.trim()) throw new Error(`cloudflare: Empty markdown scraping ${input.url}`);
    return { provider: 'cloudflare', url: input.url, markdown };
  },
};
