import { Router } from './router.js';
import { ALL_PROVIDERS } from './providers/registry.js';
import type { ScrapeMode } from './types.js';

export interface CliDeps {
  router?: Router;
  out?: (s: string) => void;
  err?: (s: string) => void;
}

export const USAGE = `Usage:
  mcp-search-server [mcp]                      Start the MCP server on stdio (default)
  mcp-search-server search <query> [--limit N] [--provider NAME] [--json]
  mcp-search-server scrape <url> [--mode auto|static|js] [--provider NAME] [--json]
  mcp-search-server providers [--json]
  mcp-search-server --help | -h | help         Show this help

Options:
  --limit N       Number of search results (1-20, default 10)
  --provider NAME Use a specific provider
  --mode MODE     Scrape mode: auto, static, or js (default auto)
  --json          Print formatted JSON instead of human-readable text`;

interface Parsed {
  positional: string[];
  limit?: number;
  provider?: string;
  mode?: string;
  json: boolean;
  help: boolean;
  error?: string;
}

function parseArgs(args: string[]): Parsed {
  const p: Parsed = { positional: [], json: false, help: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') p.json = true;
    else if (a === '--help' || a === '-h') p.help = true;
    else if (a === '--limit') {
      const v = args[++i];
      if (v === undefined) { p.error = '--limit requires a value'; return p; }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 20) { p.error = `--limit must be an integer between 1 and 20, got "${v}"`; return p; }
      p.limit = n;
    } else if (a.startsWith('--limit=')) {
      const v = a.slice('--limit='.length);
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 20) { p.error = `--limit must be an integer between 1 and 20, got "${v}"`; return p; }
      p.limit = n;
    } else if (a === '--provider') {
      const v = args[++i];
      if (v === undefined) { p.error = '--provider requires a value'; return p; }
      p.provider = v;
    } else if (a.startsWith('--provider=')) p.provider = a.slice('--provider='.length);
    else if (a === '--mode') {
      const v = args[++i];
      if (v === undefined) { p.error = '--mode requires a value'; return p; }
      p.mode = v;
    } else if (a.startsWith('--mode=')) p.mode = a.slice('--mode='.length);
    else if (a.startsWith('--')) { p.error = `Unknown option: ${a}`; return p; }
    else p.positional.push(a);
  }
  if (p.provider !== undefined && !p.provider.trim()) p.error = '--provider requires a value';
  return p;
}

/** Reject flags that the command would otherwise ignore. */
function unusedFlag(p: Parsed, allowed: Array<'limit' | 'provider' | 'mode'>): string | undefined {
  const flag = (['limit', 'provider', 'mode'] as const).find((f) => p[f] !== undefined && !allowed.includes(f));
  return flag ? `--${flag} is not valid for this command` : undefined;
}

export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const out = deps.out ?? ((s: string) => console.log(s));
  const err = deps.err ?? ((s: string) => console.error(s));
  const router = deps.router ?? new Router(ALL_PROVIDERS, process.env, 'cli');

  const [command, ...rest] = argv;

  if (!command || command === '--help' || command === '-h' || command === 'help') {
    out(USAGE);
    return 0;
  }

  try {
    if (command === 'search') {
      const p = parseArgs(rest);
      if (p.help) { out(USAGE); return 0; }
      const bad = p.error ?? unusedFlag(p, ['limit', 'provider']);
      if (bad) { err(`Error: ${bad}`); err(USAGE); return 1; }
      const query = p.positional.join(' ').trim();
      if (!query) { err('Error: search requires a query'); err(USAGE); return 1; }
      const result = await router.search({ query, numResults: p.limit ?? 10, provider: p.provider });
      if (p.json) {
        out(JSON.stringify({
          provider: result.provider,
          successfulProvider: result.provider,
          fallbackTriggered: false,
          providersAttemptedOrder: [result.provider],
          items: result.items,
        }, null, 2));
      } else {
        for (const item of result.items) {
          out(`Title: ${item.title}`);
          out(`Link: ${item.link}`);
          out(`Snippet: ${item.snippet}`);
          out(`Source: ${item.provider}`);
          out('');
        }
      }
      return 0;
    }

    if (command === 'scrape') {
      const p = parseArgs(rest);
      if (p.help) { out(USAGE); return 0; }
      const bad = p.error ?? unusedFlag(p, ['mode', 'provider']);
      if (bad) { err(`Error: ${bad}`); err(USAGE); return 1; }
      const url = p.positional[0];
      if (!url) { err('Error: scrape requires a URL'); err(USAGE); return 1; }
      if (p.positional.length > 1) { err(`Error: unexpected argument: ${p.positional[1]}`); return 1; }
      let mode: ScrapeMode = 'auto';
      if (p.mode !== undefined) {
        if (p.mode !== 'auto' && p.mode !== 'static' && p.mode !== 'js') {
          err(`Error: --mode must be one of auto, static, js (got "${p.mode}")`);
          return 1;
        }
        mode = p.mode;
      }
      const res = await router.scrape({ url, mode, provider: p.provider });
      if (p.json) {
        out(JSON.stringify({ provider: res.provider, url: res.url, title: res.title, markdown: res.markdown }, null, 2));
      } else {
        out(res.markdown);
      }
      return 0;
    }

    if (command === 'providers') {
      const p = parseArgs(rest);
      if (p.help) { out(USAGE); return 0; }
      const bad = p.error ?? unusedFlag(p, []);
      if (bad) { err(`Error: ${bad}`); err(USAGE); return 1; }
      if (p.positional.length > 0) { err(`Error: unexpected argument: ${p.positional[0]}`); return 1; }
      const info = router.listProviders();
      if (p.json) {
        out(JSON.stringify(info, null, 2));
      } else {
        out(`Crawling enabled: ${info.crawlingEnabled}`);
        out(`Search strategy: ${info.searchStrategy}`);
        out(`Scrape strategy: ${info.scrapeStrategy}`);
        out('');
        out('Search providers:');
        for (const pr of info.searchPool) {
          out(`  ${pr.name}: configured=${pr.configured} weight=${pr.weight} eligible=${pr.eligible}`);
        }
        out('');
        out('Crawler providers:');
        for (const pr of info.crawlerPool) {
          out(`  ${pr.name}: configured=${pr.configured} weight=${pr.weight} eligible=${pr.eligible} supportsJs=${pr.supportsJs}`);
        }
      }
      return 0;
    }

    if (command === 'mcp') {
      err('Error: the "mcp" subcommand is handled by the entrypoint; run without a subcommand to start the MCP server');
      return 1;
    }

    err(`Error: unknown command "${command}"`);
    err(USAGE);
    return 1;
  } catch (e) {
    err(`Error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
