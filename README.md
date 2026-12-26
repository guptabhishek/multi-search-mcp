# MCP Search Server (v3)

A unified, stateless MCP server **and** CLI for web search and scraping across
free-quota providers. One eligible provider is selected per request by strategy
and weight — there is no fallback chain and no provider is retried behind the
scenes. If the selected provider fails, the error is returned to the caller.

## Features

- 3 MCP tools: `search`, `scrape`, `providers` (stdio transport)
- Thin CLI with `search`, `scrape`, and `providers` subcommands
- 10 providers: search (`tavily`, `exa`, `linkup`, `brave`, `duckduckgo`, `gemini`)
  and crawlers (`local_http`, `jina`, `cloudflare`, `firecrawl`), with `tavily`/`exa`
  capable of both
- Weighted/random/priority provider selection, overridable per provider
- Optional pool split so crawler-capable providers are kept out of search

## Install & run

```bash
npm install
npm run build
```

### MCP server (default)

With no subcommand (or an explicit `mcp` subcommand), the binary starts the MCP
server on stdio. Configure it in your MCP client, e.g. Claude Desktop / Cline:

```json
{
  "mcpServers": {
    "search": {
      "command": "npx",
      "args": ["-y", "@abhishekguptain/mcp-search-server"],
      "env": {
        "TAVILY_API_KEY": "...",
        "BRAVE_API_KEY": "..."
      }
    }
  }
}
```

### CLI

```bash
node build/index.js search "typescript release notes" --limit 5
node build/index.js search "typescript release notes" --provider tavily --json
node build/index.js scrape https://example.com --mode js
node build/index.js scrape https://example.com --provider firecrawl --json
node build/index.js providers
node build/index.js providers --json
node build/index.js --help
```

Default CLI output is human-readable (`scrape` prints raw markdown); `--json`
prints formatted JSON. Exit code is `0` on success and `1` on any error
(missing/invalid arguments, unknown provider, provider failure, …).

## MCP tools

### `search`

Backwards-compatible with v2.0.4.

- `query` (string, required, non-empty)
- `provider` (optional enum: `gemini`, `tavily`, `duckduckgo`, `brave`, `linkup`, `exa`)
- `num_results` (integer, optional, default `10`, min `1`, max `20`)

Returns one text content block per result in the v2.0.4 format:

```text
Title: <title>
Link: <link>
Snippet: <snippet>
Source: <provider>
```

…plus a `data` field: `{ fallbackTriggered, providersAttemptedOrder, successfulProvider }`.
`fallbackTriggered` is `true` when no provider was specified (the router picked one).
An empty result set is an `InternalError`; invalid arguments and router validation
errors (unknown/disabled/unconfigured provider, pool split, …) are `InvalidParams`.

### `scrape`

- `url` (string, required, non-empty; must be a safe public http/https URL)
- `mode` (optional enum: `auto`, `static`, `js`; default `auto`)
  - `js` requires a JS-capable provider; `static` requires a non-JS provider; `auto` allows either.
- `provider` (optional enum: `local_http`, `jina`, `cloudflare`, `firecrawl`, `tavily`, `exa`)

Returns the page markdown as text content, plus `data: { provider, url, title }`.

### `providers`

No arguments. Returns the search and crawler pools as formatted JSON text (and in
`data`): per provider `configured`, `weight`, `eligible`, `supportsJs`, plus
`crawlingEnabled`, `searchStrategy`, `scrapeStrategy`, and `runtimeMode`.

## Provider selection

Selection is stateless per request: exactly one eligible provider handles each
call. A provider is eligible when it supports the operation, is configured,
has weight > 0, is in the active pool (see below), and matches the scrape mode.

Strategies (`SEARCH_STRATEGY` / `SCRAPE_STRATEGY`):

| Strategy | Meaning |
|---|---|
| `random` (default for search) | Uniform random pick among eligible providers |
| `weighted` (default for scrape) | Pick proportionally to weight (smooth weighted round-robin in MCP mode) |
| `priority` | First eligible provider in the configured provider order |

### `CRAWLING_ENABLED` pool split

By default (`CRAWLING_ENABLED` unset/false), search uses
`tavily, google, duckduckgo, brave` (or your `SEARCH_PROVIDERS` list), and
crawler-capable providers such as `tavily`/`exa` may also serve search.

With `CRAWLING_ENABLED=true`, the pools split: search uses only search-only
providers (`linkup, brave, duckduckgo, google` by default), and providers with a
`scrape` capability (`tavily`, `exa`) are excluded from search — requesting one
explicitly for search is an error. Use this when you want to reserve dual-capability
providers for scraping. `SEARCH_PROVIDERS`, when set, overrides the search pool
in both modes.

### `PROVIDER_WEIGHTS`

Comma-separated `name:weight` overrides, e.g. `PROVIDER_WEIGHTS=firecrawl:500,tavily:0`.
Weight `0` disables a provider. Unknown names, negative, or non-integer weights
are configuration errors.

## Environment variables

Pass these via your MCP client's `env` block or your shell — not a `.env` file
the server does not load.

| Provider | Capability | Env vars | Notes |
|---|---|---|---|
| `local_http` | scrape | — | Always configured; static HTTP fetch + readability |
| `jina` | scrape (JS) | `JINA_API_KEY` (optional) | Keyless works; key raises rate limits |
| `cloudflare` | scrape (JS) | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Browser Rendering API |
| `firecrawl` | scrape (JS) | `FIRECRAWL_API_KEY` | |
| `tavily` | search + scrape (JS) | `TAVILY_API_KEY` | |
| `exa` | search + scrape (JS) | `EXA_API_KEY` | |
| `linkup` | search | `LINKUP_API_KEY` | Highest default search weight |
| `brave` | search | `BRAVE_API_KEY` | |
| `duckduckgo` | search | — | Always configured; no key |
| `gemini` | search | `GEMINI_API_KEY` (optional `GEMINI_MODEL`) | Custom Search API + engine ID |

General configuration:

| Variable | Default | Meaning |
|---|---|---|
| `CRAWLING_ENABLED` | unset (off) | `true`/`1` splits search/crawler pools (see above) |
| `SEARCH_PROVIDERS` | per pool, see above | Comma-separated search provider order/pool |
| `SEARCH_STRATEGY` | `random` | `random` \| `weighted` \| `priority` |
| `SCRAPE_STRATEGY` | `weighted` | `random` \| `weighted` \| `priority` |
| `PROVIDER_WEIGHTS` | built-in defaults | `name:weight` overrides; `0` disables |

## Development

```bash
npm run build   # tsc → build/ (build/index.js is executable, shebang included)
npm test        # builds tests and runs node:test suites in tests/
```

## Common env file (optional)

Instead of duplicating API keys across every MCP client config, put them once in `~/.config/multi-search-mcp/.env` (or point `MCP_SEARCH_ENV_FILE` to any `.env` file):

```env
TAVILY_API_KEY=...
BRAVE_API_KEY=...
FIRECRAWL_API_KEY=...
CRAWLING_ENABLED=true
PROVIDER_WEIGHTS=firecrawl:1000,tavily:1000,jina:1000
```

Process / MCP `env` variables always take precedence over values in the file.
