import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { Router } from './router.js';
import { ALL_PROVIDERS } from './providers/registry.js';
import type { ScrapeMode } from './types.js';

const SCRAPE_MODES = ['auto', 'static', 'js'] as const;

function buildTools(router: Router) {
  const searchProviders = router.providers.filter((p) => p.capabilities.includes('search')).map((p) => p.name);
  const scrapeProviders = router.providers.filter((p) => p.capabilities.includes('scrape')).map((p) => p.name);
  return [
    {
      name: 'search',
      description: 'Search the web using a configured provider. If provider is omitted, one eligible provider is selected (no fallback chain).',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The search query.' },
          provider: { type: 'string', enum: searchProviders, description: 'Optional provider to use directly.' },
          num_results: { type: 'integer', default: 10, minimum: 1, maximum: 20, description: 'Number of results desired (default: 10).' },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
    {
      name: 'scrape',
      description: 'Scrape a URL and return markdown. If provider is omitted, one eligible provider is selected for the requested mode.',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'The URL to scrape.' },
          mode: { type: 'string', enum: [...SCRAPE_MODES], default: 'auto', description: 'Scrape mode: auto, static, or js.' },
          provider: { type: 'string', enum: scrapeProviders, description: 'Optional provider to use directly.' },
        },
        required: ['url'],
        additionalProperties: false,
      },
    },
    {
      name: 'providers',
      description: 'List search and crawler provider pools, configuration, weights, and eligibility.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
  ];
}

function toMcpError(err: unknown): McpError {
  if (err instanceof McpError) return err;
  const message = err instanceof Error ? err.message : String(err);
  const invalidPatterns = [
    /unknown provider/i,
    /does not support/i,
    /not configured/i,
    /disabled \(weight 0\)/i,
    /crawler\/scrape provider and cannot be used for search/i,
    /no eligible providers/i,
    /assertSafeHttpUrl:/i,
    /invalid URL/i,
  ];
  const code = invalidPatterns.some((p) => p.test(message))
    ? ErrorCode.InvalidParams
    : ErrorCode.InternalError;
  return new McpError(code, message);
}

function assertAllowedKeys(args: Record<string, unknown>, allowed: readonly string[], tool: string): void {
  const allowSet = new Set(allowed);
  for (const key of Object.keys(args)) {
    if (!allowSet.has(key)) {
      throw new McpError(ErrorCode.InvalidParams, `Unexpected argument "${key}" for tool "${tool}"`);
    }
  }
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new McpError(ErrorCode.InvalidParams, `Missing or invalid required argument: ${field} (non-empty string)`);
  }
  return value;
}

function parseOptionalProvider(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new McpError(ErrorCode.InvalidParams, 'Invalid argument: provider must be a non-empty string');
  }
  return value.trim();
}

export function createMcpServer(router: Router = new Router(ALL_PROVIDERS, process.env, 'mcp')): Server {
  const tools = buildTools(router);
  const server = new Server(
    { name: 'mcp-search-server', version: '3.0.0' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

  server.setRequestHandler(CallToolRequestSchema, async (request: any) => {
    const name = request.params?.name as string;
    const rawArgs = request.params?.arguments ?? {};
    if (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs)) {
      throw new McpError(ErrorCode.InvalidParams, 'Tool arguments must be an object');
    }
    const args = rawArgs as Record<string, unknown>;

    try {
      if (name === 'search') {
        assertAllowedKeys(args, ['query', 'provider', 'num_results'], 'search');
        const query = requireNonEmptyString(args.query, 'query');
        let numResults = 10;
        if (args.num_results !== undefined) {
          if (typeof args.num_results !== 'number' || !Number.isInteger(args.num_results) || args.num_results < 1 || args.num_results > 20) {
            throw new McpError(ErrorCode.InvalidParams, 'Invalid argument: num_results must be an integer between 1 and 20');
          }
          numResults = args.num_results;
        }
        const provider = parseOptionalProvider(args.provider);
        const result = await router.search({ query, numResults, provider });
        if (result.items.length === 0) {
          throw new McpError(ErrorCode.InternalError, `Search returned no results (provider: ${result.provider})`);
        }
        return {
          content: result.items.map((item) => ({
            type: 'text' as const,
            text: `Title: ${item.title}\nLink: ${item.link}\nSnippet: ${item.snippet}\nSource: ${item.provider}`,
          })),
          data: {
            fallbackTriggered: !provider,
            providersAttemptedOrder: [result.provider],
            successfulProvider: result.provider,
          },
        } as any;
      }

      if (name === 'scrape') {
        assertAllowedKeys(args, ['url', 'mode', 'provider'], 'scrape');
        const url = requireNonEmptyString(args.url, 'url');
        let mode: ScrapeMode = 'auto';
        if (args.mode !== undefined) {
          if (typeof args.mode !== 'string' || !(SCRAPE_MODES as readonly string[]).includes(args.mode)) {
            throw new McpError(ErrorCode.InvalidParams, `Invalid argument: mode must be one of ${SCRAPE_MODES.join(', ')}`);
          }
          mode = args.mode as ScrapeMode;
        }
        const provider = parseOptionalProvider(args.provider);
        const res = await router.scrape({ url, mode, provider });
        return {
          content: [{ type: 'text' as const, text: res.markdown }],
          data: { provider: res.provider, url: res.url, title: res.title },
        } as any;
      }

      if (name === 'providers') {
        assertAllowedKeys(args, [], 'providers');
        const info = router.listProviders();
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(info, null, 2) }],
          data: info,
        } as any;
      }

      throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
    } catch (err) {
      throw toMcpError(err);
    }
  });

  return server;
}

export async function startMcpServer(router?: Router): Promise<void> {
  const server = createMcpServer(router);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('MCP Search Server running on stdio');
}
