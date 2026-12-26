import axios from 'axios';
import type { Provider } from '../types.js';
import { assertSafeHttpUrl, htmlToMarkdown } from '../htmlToMarkdown.js';

function headerValue(headers: any, name: string): string | undefined {
  if (!headers) return undefined;
  const v = headers[name] ?? headers[name.toLowerCase()];
  if (v !== undefined) return Array.isArray(v) ? v[0] : String(v);
  for (const k of Object.keys(headers)) if (k.toLowerCase() === name.toLowerCase()) return String(headers[k]);
  return undefined;
}

export const localHttpProvider: Provider = {
  name: 'local_http',
  capabilities: ['scrape'],
  supportsJs: false,
  defaultWeight: 1000,
  isConfigured: () => true,
  async scrape(input) {
    let current = assertSafeHttpUrl(input.url).href;
    for (let redirect = 0; redirect <= 5; redirect++) {
      const res: any = await axios.get(current, {
        maxRedirects: 0,
        timeout: 15000,
        maxContentLength: 5 * 1024 * 1024,
        maxBodyLength: 5 * 1024 * 1024,
        responseType: 'text',
        validateStatus: () => true,
        headers: {
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8',
          'User-Agent': 'mcp-search-server/3.0 (+https://github.com/guptabhishek/multi-search-mcp)',
        },
      });
      const status = res?.status ?? 0;
      if (status >= 300 && status < 400) {
        const loc = headerValue(res.headers, 'location');
        if (!loc) throw new Error(`local_http: HTTP ${status} redirect without Location header for ${current}`);
        if (redirect === 5) throw new Error(`local_http: Too many redirects (max 5) for ${input.url}`);
        const next = new URL(loc, current).href;
        current = assertSafeHttpUrl(next).href;
        continue;
      }
      if (status < 200 || status >= 300) throw new Error(`local_http: HTTP ${status} fetching ${current}`);
      const body = typeof res.data === 'string' ? res.data : String(res.data ?? '');
      const ct = (headerValue(res.headers, 'content-type') || '').toLowerCase();
      if (ct.includes('text/plain') || ct.includes('application/json')) {
        const markdown = body.trim();
        if (!markdown) throw new Error(`local_http: Empty content from ${current}`);
        return { provider: 'local_http', url: current, markdown: body };
      }
      const converted = htmlToMarkdown(body, current);
      if (!converted.markdown?.trim()) throw new Error(`local_http: Empty markdown extracted from ${current}`);
      return { provider: 'local_http', url: current, title: converted.title, markdown: converted.markdown };
    }
    throw new Error(`local_http: Too many redirects for ${input.url}`);
  },
};
