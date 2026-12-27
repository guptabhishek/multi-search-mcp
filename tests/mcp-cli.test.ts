import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { createMcpServer } from '../src/mcp.js';
import { runCli } from '../src/cli.js';
import { Router } from '../src/router.js';
import type { Provider } from '../src/types.js';

// Zod strips unknown keys by default; passthrough keeps the v2-style `data` field.
const passthroughSchema = (CallToolResultSchema as any).passthrough();

function stubProviders(): Provider[] {
  const searchStub: Provider = {
    name: 'tavily',
    capabilities: ['search', 'scrape'],
    supportsJs: true,
    defaultWeight: 1000,
    isConfigured: () => true,
    search: async (input) => [
      { title: 'Stub Result', link: 'https://example.com/stub', snippet: `for ${input.query}`, provider: 'tavily' },
    ],
    scrape: async (input) => ({ provider: 'tavily', url: input.url, title: 'Stub Page', markdown: '# Stub markdown' }),
  };
  const crawlerStub: Provider = {
    name: 'local_http',
    capabilities: ['scrape'],
    supportsJs: false,
    defaultWeight: 1000,
    isConfigured: () => true,
    scrape: async (input) => ({ provider: 'local_http', url: input.url, title: 'Local Page', markdown: '# Local markdown' }),
  };
  return [searchStub, crawlerStub];
}

function makeRouter(): Router {
  return new Router(stubProviders(), {}, 'mcp');
}

async function connectClient(router: Router = makeRouter()) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(router);
  const client = new Client({ name: 'test-client', version: '0.0.1' }, { capabilities: {} });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

test('tools/list returns search, scrape, providers with exact search schema', async () => {
  const { client, server } = await connectClient();
  try {
    const list = await client.listTools();
    assert.deepEqual(list.tools.map((t: any) => t.name), ['search', 'scrape', 'providers']);
    const search: any = list.tools.find((t: any) => t.name === 'search');
    assert.ok(search);
    assert.equal(search.inputSchema.type, 'object');
    assert.equal(search.inputSchema.additionalProperties, false);
    assert.deepEqual(search.inputSchema.required, ['query']);
    const numResults = search.inputSchema.properties.num_results;
    assert.equal(numResults.type, 'integer');
    assert.equal(numResults.default, 10);
    assert.equal(numResults.minimum, 1);
    assert.equal(numResults.maximum, 20);
    assert.deepEqual(search.inputSchema.properties.provider.enum, ['tavily']);
    const scrape: any = list.tools.find((t: any) => t.name === 'scrape');
    assert.deepEqual(scrape.inputSchema.required, ['url']);
    assert.equal(scrape.inputSchema.additionalProperties, false);
    const providers: any = list.tools.find((t: any) => t.name === 'providers');
    assert.deepEqual(providers.inputSchema, { type: 'object', properties: {}, additionalProperties: false });
  } finally {
    await client.close();
    await server.close();
  }
});

test('tools/call search returns v2.0.4 text format and data fields', async () => {
  const { client, server } = await connectClient();
  try {
    const result: any = await client.callTool(
      { name: 'search', arguments: { query: 'hello world' } },
      passthroughSchema,
    );
    assert.equal(result.content[0].type, 'text');
    assert.equal(result.content[0].text, 'Title: Stub Result\nLink: https://example.com/stub\nSnippet: for hello world\nSource: tavily');
    assert.equal(result.data.successfulProvider, 'tavily');
    assert.equal(result.data.fallbackTriggered, false);
    assert.deepEqual(result.data.providersAttemptedOrder, ['tavily']);

    const explicit: any = await client.callTool(
      { name: 'search', arguments: { query: 'hi', provider: 'tavily', num_results: 5 } },
      passthroughSchema,
    );
    assert.equal(explicit.data.fallbackTriggered, false);
    assert.equal(explicit.data.successfulProvider, 'tavily');
  } finally {
    await client.close();
    await server.close();
  }
});

test('tools/call search rejects empty query and bad num_results', async () => {
  const { client, server } = await connectClient();
  try {
    await assert.rejects(
      client.callTool({ name: 'search', arguments: { query: '  ' } }, passthroughSchema),
      /query/,
    );
    await assert.rejects(
      client.callTool({ name: 'search', arguments: { query: 'x', num_results: 99 } }, passthroughSchema),
      /num_results/,
    );
    await assert.rejects(
      client.callTool({ name: 'search', arguments: { query: 'x', provider: 'nope' } }, passthroughSchema),
      /unknown provider/i,
    );
  } finally {
    await client.close();
    await server.close();
  }
});

test('tools/call scrape returns markdown and data.provider/url', async () => {
  const { client, server } = await connectClient();
  try {
    const result: any = await client.callTool(
      { name: 'scrape', arguments: { url: 'https://example.com/page', provider: 'local_http', mode: 'static' } },
      passthroughSchema,
    );
    assert.equal(result.content[0].text, '# Local markdown');
    assert.equal(result.data.provider, 'local_http');
    assert.equal(result.data.url, 'https://example.com/page');
    assert.equal(result.data.title, 'Local Page');
  } finally {
    await client.close();
    await server.close();
  }
});

test('tools/call providers returns pool info', async () => {
  const { client, server } = await connectClient();
  try {
    const result: any = await client.callTool({ name: 'providers', arguments: {} }, passthroughSchema);
    const parsed = JSON.parse(result.content[0].text);
    assert.equal(parsed.crawlingEnabled, false);
    assert.ok(Array.isArray(parsed.searchPool));
    assert.ok(Array.isArray(parsed.crawlerPool));
    assert.equal(result.data.crawlingEnabled, false);
    assert.equal(result.data.searchPool.find((p: any) => p.name === 'tavily')?.eligible, true);
    assert.equal(parsed.crawlerPool.find((p: any) => p.name === 'local_http')?.name, 'local_http');
  } finally {
    await client.close();
    await server.close();
  }
});

function capture() {
  const lines: string[] = [];
  const errs: string[] = [];
  return {
    lines,
    errs,
    out: (s: string) => lines.push(s),
    err: (s: string) => errs.push(s),
    deps: (router: Router) => ({ router, out: (s: string) => lines.push(s), err: (s: string) => errs.push(s) }),
  };
}

test('runCli search --json', async () => {
  const c = capture();
  const code = await runCli(['search', 'hello', 'world', '--json'], c.deps(makeRouter()));
  assert.equal(code, 0);
  const parsed = JSON.parse(c.lines.join('\n'));
  assert.equal(parsed.provider, 'tavily');
  assert.equal(parsed.successfulProvider, 'tavily');
  assert.equal(parsed.fallbackTriggered, false);
  assert.equal(parsed.items[0].title, 'Stub Result');
  assert.equal(c.errs.length, 0);
});

test('runCli search human-readable and scrape raw markdown', async () => {
  const c1 = capture();
  assert.equal(await runCli(['search', 'hello'], c1.deps(makeRouter())), 0);
  assert.match(c1.lines.join('\n'), /Title: Stub Result\nLink: https:\/\/example\.com\/stub/);

  const c2 = capture();
  assert.equal(await runCli(['scrape', 'https://example.com/page', '--provider', 'local_http'], c2.deps(makeRouter())), 0);
  assert.equal(c2.lines.join('\n'), '# Local markdown');
});

test('runCli providers --json and human summary', async () => {
  const c = capture();
  assert.equal(await runCli(['providers', '--json'], c.deps(makeRouter())), 0);
  const parsed = JSON.parse(c.lines.join('\n'));
  assert.equal(parsed.crawlingEnabled, false);
  assert.ok(parsed.searchPool.length > 0);

  const c2 = capture();
  assert.equal(await runCli(['providers'], c2.deps(makeRouter())), 0);
  assert.match(c2.lines.join('\n'), /Search providers:/);
  assert.match(c2.lines.join('\n'), /tavily/);
});

test('runCli --help returns 0 and missing/invalid args return 1', async () => {
  for (const argv of [['--help'], ['-h'], ['help']]) {
    const c = capture();
    assert.equal(await runCli(argv, c.deps(makeRouter())), 0, argv.join(' '));
    assert.match(c.lines.join('\n'), /Usage:/);
  }
  const missingSearch = capture();
  assert.equal(await runCli(['search'], missingSearch.deps(makeRouter())), 1);
  assert.match(missingSearch.errs.join('\n'), /requires a query/);

  const missingScrape = capture();
  assert.equal(await runCli(['scrape'], missingScrape.deps(makeRouter())), 1);

  const badLimit = capture();
  assert.equal(await runCli(['search', 'q', '--limit', '99'], badLimit.deps(makeRouter())), 1);

  const unknown = capture();
  assert.equal(await runCli(['bogus'], unknown.deps(makeRouter())), 1);

  const failing = capture();
  assert.equal(await runCli(['search', 'q', '--provider', 'nope'], failing.deps(makeRouter())), 1);
  assert.match(failing.errs.join('\n'), /unknown provider/i);
});

test('tools/call rejects malformed provider and unexpected extra arguments with InvalidParams', async () => {
  const { client, server } = await connectClient();
  try {
    await assert.rejects(
      client.callTool({ name: 'search', arguments: { query: 'hi', provider: 123 as any } }, passthroughSchema),
      /provider must be a non-empty string/i,
    );
    await assert.rejects(
      client.callTool({ name: 'scrape', arguments: { url: 'https://example.com', provider: '' } }, passthroughSchema),
      /provider must be a non-empty string/i,
    );
    await assert.rejects(
      client.callTool({ name: 'search', arguments: { query: 'hi', bogus: true } as any }, passthroughSchema),
      /Unexpected argument "bogus"/i,
    );
    await assert.rejects(
      client.callTool({ name: 'providers', arguments: { extra: 1 } as any }, passthroughSchema),
      /Unexpected argument "extra"/i,
    );
  } finally {
    await client.close();
    await server.close();
  }
});

test('tools/call scrape uses smooth weighted round-robin across repeated MCP calls', async () => {
  const router = new Router(stubProviders(), { PROVIDER_WEIGHTS: 'tavily:2,local_http:1', SCRAPE_STRATEGY: 'weighted' }, 'mcp');
  const { client, server } = await connectClient(router);
  try {
    const picked: string[] = [];
    for (let i = 0; i < 6; i++) {
      const res: any = await client.callTool(
        { name: 'scrape', arguments: { url: 'https://example.com' } },
        passthroughSchema,
      );
      picked.push(res.data.provider);
    }
    assert.deepEqual(picked, ['tavily', 'local_http', 'tavily', 'tavily', 'local_http', 'tavily']);
  } finally {
    await client.close();
    await server.close();
  }
});

test('runCli rejects flags the command does not use, and an empty provider', async () => {
  for (const argv of [['search', 'x', '--mode', 'js'], ['scrape', 'https://example.com', '--limit', '2'], ['providers', '--provider', 'brave'], ['search', 'x', '--provider=']]) {
    assert.equal(await runCli(argv, { out: () => {}, err: () => {} }), 1, argv.join(' '));
  }
});
