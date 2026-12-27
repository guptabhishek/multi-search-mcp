import axios from 'axios';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import type { Provider } from '../types.js';
import { assertSafeHttpUrl, htmlToMarkdown, isPrivateAddress } from '../htmlToMarkdown.js';

function headerValue(headers: any, name: string): string | undefined {
  if (!headers) return undefined;
  const v = headers[name] ?? headers[name.toLowerCase()];
  if (v !== undefined) return Array.isArray(v) ? v[0] : String(v);
  for (const k of Object.keys(headers)) if (k.toLowerCase() === name.toLowerCase()) return String(headers[k]);
  return undefined;
}

function safeLookup(hostname: string, options: any, cb: any): void {
  const callback = typeof options === 'function' ? options : cb;
  const opts = typeof options === 'object' && options ? options : {};
  dns.lookup(hostname, { all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses || addresses.length === 0) {
      return callback(new Error(`assertSafeHttpUrl: DNS lookup returned no addresses for "${hostname}"`));
    }
    for (const entry of addresses) {
      if (isPrivateAddress(entry.address)) {
        return callback(new Error(`assertSafeHttpUrl: blocked resolved private/loopback address "${entry.address}" for "${hostname}"`));
      }
    }
    if (opts.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

const httpAgent = new http.Agent({ lookup: safeLookup as any });
const httpsAgent = new https.Agent({ lookup: safeLookup as any });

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
        proxy: false,
        maxRedirects: 0,
        timeout: 15000,
        maxContentLength: 5 * 1024 * 1024,
        maxBodyLength: 5 * 1024 * 1024,
        responseType: 'text',
        validateStatus: () => true,
        httpAgent,
        httpsAgent,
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
