import { parseDuckDuckGo } from '../src/providers/duckduckgo.js';
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { firecrawlProvider } from '../src/providers/firecrawl.js';
import { tavilyProvider } from '../src/providers/tavily.js';
import { exaProvider } from '../src/providers/exa.js';
import { linkupProvider } from '../src/providers/linkup.js';
import { cloudflareProvider } from '../src/providers/cloudflare.js';
import { jinaProvider } from '../src/providers/jina.js';
import { localHttpProvider } from '../src/providers/localHttp.js';
import { ALL_PROVIDERS, DEFAULT_WEIGHTS } from '../src/providers/registry.js';

const origGet = axios.get;
const origPost = axios.post;
afterEach(() => {
  (axios as any).get = origGet;
  (axios as any).post = origPost;
});
const env = (o: Record<string, string> = {}) => ({ ...o } as NodeJS.ProcessEnv);
const resp = (data: any, status = 200, headers: any = {}) => ({ data, status, headers, statusText: 'OK', config: {} } as any);

test('firecrawl v2 scrape success', async () => {
  let body: any, cfg: any;
  (axios as any).post = async (url: string, b: any, c: any) => { body = b; cfg = c; return resp({ success: true, data: { markdown: '# Hi', metadata: { title: 'T' } } }); };
  const r = await firecrawlProvider.scrape!({ url: 'https://example.com/a' }, env({ FIRECRAWL_API_KEY: 'k' }));
  assert.equal(r.markdown, '# Hi'); assert.equal(r.title, 'T'); assert.equal(r.provider, 'firecrawl');
  assert.deepEqual(body, { url: 'https://example.com/a', formats: ['markdown'] });
  assert.equal(cfg.headers.Authorization, 'Bearer k'); assert.equal(cfg.timeout, 30000);
});
test('firecrawl empty/failed on HTTP 200 throws', async () => {
  (axios as any).post = async () => resp({ success: true, data: { markdown: '  ' } });
  await assert.rejects(() => firecrawlProvider.scrape!({ url: 'https://e.com' }, env({ FIRECRAWL_API_KEY: 'k' })), /firecrawl.*[Ee]mpty/);
  (axios as any).post = async () => resp({ success: false, error: 'bad url', data: { markdown: 'x' } });
  await assert.rejects(() => firecrawlProvider.scrape!({ url: 'https://e.com' }, env({ FIRECRAWL_API_KEY: 'k' })), /firecrawl/);
});

test('tavily extract success', async () => {
  let body: any;
  (axios as any).post = async (_u: string, b: any) => { body = b; return resp({ results: [{ raw_content: '# Tav', url: 'https://e.com' }], failed_results: [] }); };
  const r = await tavilyProvider.scrape!({ url: 'https://e.com/p' }, env({ TAVILY_API_KEY: 'k' }));
  assert.equal(r.markdown, '# Tav'); assert.deepEqual(body, { urls: ['https://e.com/p'], format: 'markdown' });
});
test('tavily failed_results on HTTP 200 throws', async () => {
  (axios as any).post = async () => resp({ results: [], failed_results: [{ url: 'https://e.com', error: 'failed' }] });
  await assert.rejects(() => tavilyProvider.scrape!({ url: 'https://e.com' }, env({ TAVILY_API_KEY: 'k' })), /tavily/);
});
test('tavily search wraps searchTavily', async () => {
  (axios as any).post = async () => resp({ results: [{ title: 'A', url: 'https://a.com', content: 'snip' }] });
  const items = await tavilyProvider.search!({ query: 'q', numResults: 5 }, env({ TAVILY_API_KEY: 'k' }));
  assert.deepEqual(items, [{ title: 'A', link: 'https://a.com', snippet: 'snip', provider: 'tavily' }]);
});

test('exa search success', async () => {
  let body: any, cfg: any;
  (axios as any).post = async (_u: string, b: any, c: any) => { body = b; cfg = c; return resp({ results: [{ title: 'A', url: 'https://a.com', text: 'txt' }, { title: 'B', url: 'https://b.com', summary: 'sum' }] }); };
  const items = await exaProvider.search!({ query: 'q', numResults: 2 }, env({ EXA_API_KEY: 'k' }));
  assert.deepEqual(items, [
    { title: 'A', link: 'https://a.com', snippet: 'txt', provider: 'exa' },
    { title: 'B', link: 'https://b.com', snippet: 'sum', provider: 'exa' },
  ]);
  assert.equal(body.numResults, 2); assert.equal(cfg.headers['x-api-key'], 'k');
});
test('exa contents success + empty on 200 throws', async () => {
  (axios as any).post = async () => resp({ results: [{ title: 'T', text: '# Exa' }] });
  const r = await exaProvider.scrape!({ url: 'https://e.com' }, env({ EXA_API_KEY: 'k' }));
  assert.equal(r.markdown, '# Exa'); assert.equal(r.title, 'T');
  (axios as any).post = async () => resp({ results: [{ title: 'T', text: '' }] });
  await assert.rejects(() => exaProvider.scrape!({ url: 'https://e.com' }, env({ EXA_API_KEY: 'k' })), /exa/);
  (axios as any).post = async () => resp({ results: [] });
  await assert.rejects(() => exaProvider.scrape!({ url: 'https://e.com' }, env({ EXA_API_KEY: 'k' })), /exa/);
});

test('linkup search success + slicing', async () => {
  (axios as any).post = async () => resp({ results: [
    { name: 'A', url: 'https://a.com', content: 'ca' },
    { title: 'B', url: 'https://b.com', content: 'cb' },
    { title: 'C', url: 'https://c.com', content: 'cc' },
  ] });
  const e = env({ LINKUP_API_KEY: 'k' });
  const all = await linkupProvider.search!({ query: 'q', numResults: 3 }, e);
  assert.equal(all.length, 3); assert.equal(all[0].title, 'A'); assert.equal(all[1].title, 'B'); assert.equal(all[0].provider, 'linkup');
  const sliced = await linkupProvider.search!({ query: 'q', numResults: 1 }, e);
  assert.equal(sliced.length, 1);
});

test('cloudflare markdown success (envelope + raw string) + error', async () => {
  const e = env({ CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'tok' });
  let urlSeen = '';
  (axios as any).post = async (u: string) => { urlSeen = u; return resp({ success: true, result: '# CF' }); };
  const r = await cloudflareProvider.scrape!({ url: 'https://e.com' }, e);
  assert.equal(r.markdown, '# CF'); assert.match(urlSeen, /accounts\/acc\/browser-rendering\/markdown/);
  (axios as any).post = async () => resp('# raw');
  assert.equal((await cloudflareProvider.scrape!({ url: 'https://e.com' }, e)).markdown, '# raw');
  (axios as any).post = async () => resp({ success: false, errors: [{ message: 'bad' }] });
  await assert.rejects(() => cloudflareProvider.scrape!({ url: 'https://e.com' }, e), /cloudflare/);
  (axios as any).post = async () => resp({ success: true, result: '' });
  await assert.rejects(() => cloudflareProvider.scrape!({ url: 'https://e.com' }, e), /cloudflare.*[Ee]mpty/);
});

test('jina keyless, keyed, and empty rejection', async () => {
  let cfg: any, urlSeen = '';
  (axios as any).get = async (u: string, c: any) => { urlSeen = u; cfg = c; return resp('# Jina'); };
  const r = await jinaProvider.scrape!({ url: 'https://e.com/p' }, env());
  assert.equal(r.markdown, '# Jina'); assert.equal(urlSeen, 'https://r.jina.ai/https://e.com/p');
  assert.equal(cfg.headers.Accept, 'text/markdown'); assert.equal(cfg.headers.Authorization, undefined);
  await jinaProvider.scrape!({ url: 'https://e.com/p' }, env({ JINA_API_KEY: 'jk' }));
  assert.equal(cfg.headers.Authorization, 'Bearer jk');
  (axios as any).get = async () => resp('   ');
  await assert.rejects(() => jinaProvider.scrape!({ url: 'https://e.com/p' }, env()), /jina.*[Ee]mpty/);
});

test('localHttp blocks redirect to loopback via assertSafeHttpUrl', async () => {
  let calls = 0;
  (axios as any).get = async () => { calls++; return resp('', 302, { location: 'http://127.0.0.1/admin' }); };
  await assert.rejects(() => localHttpProvider.scrape!({ url: 'https://example.com/start' }));
  assert.equal(calls, 1);
});
test('localHttp non-2xx error', async () => {
  (axios as any).get = async () => resp('nope', 404, { 'content-type': 'text/html' });
  await assert.rejects(() => localHttpProvider.scrape!({ url: 'https://example.com/missing' }), /404/);
});
test('localHttp plain text pass-through', async () => {
  let cfg: any;
  (axios as any).get = async (_u: string, c: any) => { cfg = c; return resp('plain body', 200, { 'content-type': 'text/plain; charset=utf-8' }); };
  const r = await localHttpProvider.scrape!({ url: 'https://example.com/plain.txt' });
  assert.equal(r.markdown, 'plain body'); assert.equal(r.provider, 'local_http');
  assert.equal(cfg.maxRedirects, 0); assert.equal(cfg.timeout, 15000); assert.equal(cfg.responseType, 'text');
  assert.equal(cfg.maxContentLength, 5 * 1024 * 1024);
});
test('localHttp follows safe redirect then converts', async () => {
  let n = 0;
  (axios as any).get = async () => (++n === 1
    ? resp('', 301, { location: 'https://example.com/final' })
    : resp('<html><head><title>Hi</title></head><body><p>Hello world this is content.</p></body></html>', 200, { 'content-type': 'text/html' }));
  const r = await localHttpProvider.scrape!({ url: 'https://example.com/start' });
  assert.equal(n, 2); assert.match(r.markdown, /Hello world/); assert.equal(r.url, 'https://example.com/final');
});

test('registry completeness', () => {
  assert.deepEqual(ALL_PROVIDERS.map((p) => p.name), ['local_http', 'jina', 'cloudflare', 'firecrawl', 'tavily', 'exa', 'linkup', 'brave', 'duckduckgo', 'gemini']);
  assert.equal(ALL_PROVIDERS.length, 10);
  assert.equal(DEFAULT_WEIGHTS.cloudflare, 500);
  assert.equal(DEFAULT_WEIGHTS.exa, 1500);
  assert.equal(DEFAULT_WEIGHTS.linkup, 4000);
  assert.equal(DEFAULT_WEIGHTS.local_http, 1000);
  for (const p of ALL_PROVIDERS) assert.equal(DEFAULT_WEIGHTS[p.name], p.defaultWeight);
  const byName = Object.fromEntries(ALL_PROVIDERS.map((p) => [p.name, p]));
  assert.equal(byName.local_http.isConfigured(env()), true);
  assert.equal(byName.jina.isConfigured(env()), true);
  assert.equal(byName.firecrawl.isConfigured(env()), false);
  assert.equal(byName.firecrawl.isConfigured(env({ FIRECRAWL_API_KEY: 'k' })), true);
  assert.equal(byName.cloudflare.isConfigured(env({ CLOUDFLARE_ACCOUNT_ID: 'a' })), false);
  assert.equal(byName.gemini.isConfigured(env()), false);
  assert.equal(byName.gemini.isConfigured(env({ GEMINI_API_KEY: 'k' })), true);
  assert.equal(byName.duckduckgo.isConfigured(env()), true);
  assert.ok(byName.tavily.capabilities.includes('search') && byName.tavily.capabilities.includes('scrape'));
  assert.ok(byName.exa.capabilities.includes('search') && byName.exa.capabilities.includes('scrape'));
  assert.equal(byName.local_http.supportsJs, false);
  assert.equal(byName.jina.supportsJs, true);
});

test('gemini grounding search parses chunks and supports', async () => {
  const { geminiProvider } = await import('../src/providers/gemini.js');
  const origPost = (await import('axios')).default.post;
  const axiosMod = (await import('axios')).default;
  axiosMod.post = (async () => ({
    status: 200,
    data: {
      candidates: [
        {
          content: { parts: [{ text: 'Fallback summary' }] },
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: 'https://example.com/a', title: 'Site A' } },
              { web: { uri: 'https://example.com/b', title: 'Site B' } },
            ],
            groundingSupports: [
              { segment: { text: 'Fact about A.' }, groundingChunkIndices: [0] },
            ],
          },
        },
      ],
    },
  })) as any;
  try {
    const items = await geminiProvider.search!({ query: 'test', numResults: 2 }, { GEMINI_API_KEY: 'k' });
    assert.equal(items.length, 2);
    assert.equal(items[0].title, 'Site A');
    assert.equal(items[0].link, 'https://example.com/a');
    assert.equal(items[0].snippet, 'Fact about A.');
    assert.equal(items[0].provider, 'gemini');
    assert.equal(items[1].snippet, 'Fallback summary');
  } finally {
    axiosMod.post = origPost;
  }
});

test('duckduckgo parser extracts results, unwraps redirects, skips ads', () => {
  const block = (href: string, title: string) =>
    `<div class="result"><h2 class="result__title"><a href="${href}">${title}</a></h2><a class="result__snippet">A <b>snippet</b></a></div>`;
  const html = `<html><body>${block('https://duckduckgo.com/y.js?ad=1', 'Ad')}${block('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&amp;rut=x', 'One')}${block('https://example.org', 'Two')}${block('https://example.net', 'Three')}</body></html>`;
  assert.deepEqual(parseDuckDuckGo(html, 2), [
    { title: 'One', link: 'https://example.com/a', snippet: 'A snippet' },
    { title: 'Two', link: 'https://example.org', snippet: 'A snippet' },
  ]);
});
