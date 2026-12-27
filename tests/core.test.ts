import { isPrivateAddress } from '../src/htmlToMarkdown.js';
import { redactMessage } from '../src/redact.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadEnvFile, parseEnvContent } from '../src/env.js';
import { parseWeights, loadConfig, DEFAULT_PROVIDER_WEIGHTS, KNOWN_PROVIDERS } from '../src/config.js';
import { SmoothWeightedPicker, pickWeightedRandom } from '../src/weighted.js';
import { assertSafeHttpUrl, htmlToMarkdown } from '../src/htmlToMarkdown.js';
import { Router } from '../src/router.js';
import type { Provider } from '../src/types.js';

const defaults = { tavily: 1000, exa: 1500, brave: 1000 };
const known = ['tavily', 'exa', 'brave'];

test('parseWeights valid overrides and 0 disables', () => {
  assert.deepEqual(parseWeights('tavily:0,exa:500', known, defaults), { tavily: 0, exa: 500, brave: 1000 });
  assert.deepEqual(parseWeights(undefined, known, defaults), defaults);
  assert.deepEqual(parseWeights('', known, defaults), defaults);
  assert.deepEqual(parseWeights(' tavily : 7 ', known, defaults), { tavily: 7, exa: 1500, brave: 1000 });
});
test('parseWeights throws on malformed/negative/non-integer/unknown', () => {
  for (const bad of ['tavily', 'tavily:', ':5', 'tavily:-1', 'tavily:1.5', 'tavily:abc', 'tavily:1:2', 'nope:1', 'tavily:NaN']) {
    assert.throws(() => parseWeights(bad, known, defaults), Error, bad);
  }
});
test('loadConfig defaults and crawling pools', () => {
  const off = loadConfig({});
  assert.equal(off.crawlingEnabled, false);
  assert.deepEqual(off.searchProviders, ['tavily', 'gemini', 'duckduckgo', 'brave', 'linkup', 'exa']);
  assert.equal(off.searchStrategy, 'random');
  assert.equal(off.scrapeStrategy, 'weighted');
  assert.equal(off.defaultNumResults, 10);
  const on = loadConfig({ CRAWLING_ENABLED: 'true' });
  assert.equal(on.crawlingEnabled, true);
  assert.deepEqual(on.searchProviders, ['linkup', 'brave', 'gemini', 'duckduckgo']);
  const exp = loadConfig({ SEARCH_PROVIDERS: 'tavily,exa', SEARCH_STRATEGY: 'priority', SCRAPE_STRATEGY: 'random' });
  assert.deepEqual(exp.searchProviders, ['tavily', 'exa']);
  assert.equal(exp.explicitSearchProviders, true);
  assert.equal(exp.searchStrategy, 'priority');
  assert.equal(exp.scrapeStrategy, 'random');
  assert.deepEqual(DEFAULT_PROVIDER_WEIGHTS.linkup, 4000);
  assert.ok(KNOWN_PROVIDERS.includes('local_http'));
});

test('SmoothWeightedPicker exact 2:1 sequence', () => {
  const p = new SmoothWeightedPicker();
  const items = [{ name: 'X', weight: 2 }, { name: 'Y', weight: 1 }];
  const seq = Array.from({ length: 6 }, () => p.pick(items).name);
  assert.deepEqual(seq, ['X', 'Y', 'X', 'X', 'Y', 'X']);
  assert.throws(() => p.pick([{ name: 'Z', weight: 0 }]), Error);
  assert.throws(() => p.pick([]), Error);
});
test('pickWeightedRandom respects rng and proportions', () => {
  const items = [{ name: 'X', weight: 2 }, { name: 'Y', weight: 1 }];
  assert.equal(pickWeightedRandom(items, () => 0).name, 'X');
  assert.equal(pickWeightedRandom(items, () => 0.99).name, 'Y');
  assert.equal(pickWeightedRandom([{ name: 'Z', weight: 0 }, { name: 'X', weight: 1 }], () => 0).name, 'X');
  assert.throws(() => pickWeightedRandom([{ name: 'Z', weight: 0 }]), Error);
  const counts = { X: 0, Y: 0 };
  for (let i = 0; i < 6000; i++) counts[pickWeightedRandom(items).name as 'X' | 'Y']++;
  assert.ok(counts.X > 3500 && counts.X < 4500, JSON.stringify(counts));
});

test('assertSafeHttpUrl allows public, rejects unsafe', () => {
  assert.equal(assertSafeHttpUrl('https://example.com/a').hostname, 'example.com');
  assert.equal(assertSafeHttpUrl('http://8.8.8.8/').hostname, '8.8.8.8');
  assert.equal(assertSafeHttpUrl('https://172.32.0.1/').hostname, '172.32.0.1');
  const bad = [
    'http://localhost/x', 'http://foo.local/x', 'http://127.0.0.1/x', 'http://127.5.0.1/x',
    'http://10.0.0.1/x', 'http://192.168.1.1/x', 'http://169.254.1.1/x', 'http://172.16.0.1/x',
    'http://172.31.255.255/x', 'http://0.0.0.0/x', 'http://[::1]/x', 'http://[::ffff:127.0.0.1]/x',
    'http://[::ffff:10.0.0.1]/x', 'http://[::ffff:192.168.0.1]/x', 'http://[::ffff:169.254.0.1]/x',
    'http://[::ffff:172.20.0.1]/x', 'http://[fd00::1]/x', 'http://[fc00::1]/x', 'http://[fe80::1]/x',
    'file:///etc/passwd', 'ftp://example.com/x', 'https://user:pass@example.com/x', 'not a url',
  ];
  for (const u of bad) assert.throws(() => assertSafeHttpUrl(u), Error, u);
});

test('htmlToMarkdown article and short/fallback pages', () => {
  const long = '<p>' + 'Readable article body text with enough words to satisfy readability heuristics. '.repeat(12) + '</p>';
  const article = htmlToMarkdown(`<html><head><title>My Article</title></head><body><article><h1>Heading</h1>${long}</article></body></html>`, 'https://example.com/a');
  assert.match(article.markdown, /Readable article body/);
  const short = htmlToMarkdown('<html><head><title>Example Domain</title></head><body><h1>Example Domain</h1><p>Example text here.</p></body></html>', 'https://example.com');
  assert.match(short.markdown, /Example text here/);
  assert.equal(short.title, 'Example Domain');
  const tiny = htmlToMarkdown('<html><body><p>hi</p></body></html>', 'https://example.com');
  assert.match(tiny.markdown, /hi/);
});

function fakeProvider(over: Partial<Provider> & { name: string }): Provider {
  return {
    capabilities: ['search'],
    defaultWeight: 1000,
    isConfigured: () => true,
    search: async () => [{ title: 't', link: 'https://example.com', snippet: 's', provider: over.name }],
    ...over,
  };
}
const crawler = (name: string, supportsJs?: boolean, extra: Partial<Provider> = {}): Provider =>
  fakeProvider({
    name, capabilities: ['search', 'scrape'], supportsJs,
    scrape: async (input) => ({ provider: name, url: input.url, title: 'T', markdown: '# hi' }),
    ...extra,
  });

test('Router v2 search-only default pool', () => {
  const r = new Router([fakeProvider({ name: 'tavily' }), fakeProvider({ name: 'brave' }), crawler('firecrawl')], {});
  assert.deepEqual(r.getEligibleProviders('search').map((e) => e.provider.name), ['tavily', 'brave']);
  const info = r.listProviders();
  assert.equal(info.crawlingEnabled, false);
  assert.equal(info.searchPool.find((p) => p.name === 'tavily')?.eligible, true);
});

test('Router CRAWLING_ENABLED pool split and explicit SEARCH_PROVIDERS empty pool', async () => {
  const providers = [crawler('tavily'), crawler('exa'), fakeProvider({ name: 'brave' })];
  const r = new Router(providers, { CRAWLING_ENABLED: 'true' });
  assert.deepEqual(r.getEligibleProviders('search').map((e) => e.provider.name), ['brave']);
  assert.throws(() => r.selectProvider('search', { provider: 'tavily' }), /crawler|CRAWLING_ENABLED/);
  const empty = new Router(providers, { CRAWLING_ENABLED: '1', SEARCH_PROVIDERS: 'tavily,exa' });
  assert.deepEqual(empty.getEligibleProviders('search'), []);
  assert.throws(() => empty.selectProvider('search'), /no eligible/);
  await assert.rejects(empty.search({ query: 'q', numResults: 1 }), /no eligible/);
});

test('Router scrape mode js/static filtering and explicit violations', async () => {
  const providers = [crawler('firecrawl', true), crawler('jina', false)];
  const r = new Router(providers, { SCRAPE_STRATEGY: 'priority' });
  assert.deepEqual(r.getEligibleProviders('scrape', { mode: 'js' }).map((e) => e.provider.name), ['firecrawl']);
  assert.deepEqual(r.getEligibleProviders('scrape', { mode: 'static' }).map((e) => e.provider.name), ['jina']);
  assert.equal((await r.scrape({ url: 'https://example.com', mode: 'js' })).provider, 'firecrawl');
  assert.equal((await r.scrape({ url: 'https://example.com', mode: 'static' })).provider, 'jina');
  assert.throws(() => r.selectProvider('scrape', { provider: 'jina', mode: 'js' }), Error);
  assert.throws(() => r.selectProvider('scrape', { provider: 'firecrawl', mode: 'static' }), Error);
  await assert.rejects(r.scrape({ url: 'http://127.0.0.1/x' }), Error);
});

test('Router weight 0 blocks explicit, unknown/unconfigured errors', () => {
  const r = new Router([fakeProvider({ name: 'tavily' })], { PROVIDER_WEIGHTS: 'tavily:0' });
  assert.throws(() => r.selectProvider('search', { provider: 'tavily' }), /disabled|weight 0/);
  assert.throws(() => r.selectProvider('search', { provider: 'nope' }), /unknown/);
  const unconf = new Router([fakeProvider({ name: 'tavily', isConfigured: () => false })], {});
  assert.throws(() => unconf.selectProvider('search', { provider: 'tavily' }), /not configured/);
});

test('Router no fallback on search error, empty scrape rejected', async () => {
  let secondCalls = 0;
  const failing = fakeProvider({ name: 'tavily', search: async () => { throw new Error('boom'); } });
  const second = fakeProvider({ name: 'gemini', search: async () => { secondCalls++; return []; } });
  const r = new Router([failing, second], { SEARCH_STRATEGY: 'priority' });
  await assert.rejects(r.search({ query: 'q', numResults: 1 }), /boom/);
  assert.equal(secondCalls, 0);
  const emptyScrape = crawler('jina', false, { scrape: async (i) => ({ provider: 'jina', url: i.url, markdown: '  ' }) });
  const r2 = new Router([emptyScrape], {});
  await assert.rejects(r2.scrape({ url: 'https://example.com/' }), /empty markdown/);
});

test('Router MCP smooth WRR vs CLI weighted random', () => {
  const providers = [fakeProvider({ name: 'brave' }), fakeProvider({ name: 'gemini' })];
  const env = { SEARCH_STRATEGY: 'weighted', SEARCH_PROVIDERS: 'brave,gemini', PROVIDER_WEIGHTS: 'brave:2,gemini:1' };
  const mcp = new Router(providers, env, 'mcp');
  assert.deepEqual(Array.from({ length: 6 }, () => mcp.selectProvider('search').name), ['brave', 'gemini', 'brave', 'brave', 'gemini', 'brave']);
  const cli = new Router(providers, env, 'cli');
  const counts: Record<string, number> = {};
  for (let i = 0; i < 3000; i++) { const n = cli.selectProvider('search').name; counts[n] = (counts[n] ?? 0) + 1; }
  assert.ok(counts.brave > 1700 && counts.brave < 2300, JSON.stringify(counts));
  assert.ok(counts.gemini > 700 && counts.gemini < 1300, JSON.stringify(counts));
});

test('parseEnvContent handles comments, export prefix, and quotes', () => {
  const parsed = parseEnvContent([
    '# comment',
    '',
    'TAVILY_API_KEY=tvly-123',
    'export BRAVE_API_KEY="brave-456"',
    "PROVIDER_WEIGHTS='firecrawl:500,tavily:0'",
    'INVALID LINE',
  ].join('\n'));
  assert.deepEqual(parsed, {
    TAVILY_API_KEY: 'tvly-123',
    BRAVE_API_KEY: 'brave-456',
    PROVIDER_WEIGHTS: 'firecrawl:500,tavily:0',
  });
});

test('loadEnvFile fills missing vars and preserves existing env overrides', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-env-test-'));
  const envFile = path.join(tmpDir, '.env');
  try {
    fs.writeFileSync(envFile, 'TAVILY_API_KEY=from-file\nBRAVE_API_KEY=from-file\nCRAWLING_ENABLED=true\n');
    const target: NodeJS.ProcessEnv = {
      MCP_SEARCH_ENV_FILE: envFile,
      TAVILY_API_KEY: 'from-process',
      BRAVE_API_KEY: '',
    };
    const loaded = loadEnvFile(target);
    assert.equal(loaded, envFile);
    assert.equal(target.TAVILY_API_KEY, 'from-process');
    assert.equal(target.BRAVE_API_KEY, 'from-file');
    assert.equal(target.CRAWLING_ENABLED, 'true');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('loadEnvFile returns null cleanly when file is missing', () => {
  const target: NodeJS.ProcessEnv = { MCP_SEARCH_ENV_FILE: '/tmp/does-not-exist-mcp-search-env' };
  assert.equal(loadEnvFile(target), null);
});

test('non-global addresses are blocked, public ones pass', () => {
  for (const ip of ['100.64.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '64:ff9b::7f00:1', '2002:7f00:1::', '::ffff:10.0.0.1', 'fd00::1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '2606:4700:4700::1111', 'example.com']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('redactMessage strips URL credentials, query and fragment', () => {
  assert.equal(redactMessage('HTTP 403 fetching https://u:p@host.test/a?sig=abc#x'), 'HTTP 403 fetching https://host.test/a');
});

test('router caps long search snippets', async () => {
  const long = { name: 'long', capabilities: ['search' as const], defaultWeight: 1, isConfigured: () => true,
    search: async () => [{ title: 't', link: 'https://example.com', snippet: 'x'.repeat(5000), provider: 'long' }] };
  const router = new Router([long], {}, 'cli');
  const res = await router.search({ query: 'q', numResults: 1, provider: 'long' });
  assert.equal(res.items[0].snippet.length, 1000);
});
