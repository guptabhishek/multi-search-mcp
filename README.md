# MCP Search Server (v3)

A unified, lightweight MCP server **and** CLI for web search and URL-to-Markdown scraping across free-quota providers. One eligible provider is selected per request by strategy and weight — there is no hidden fallback chain, no local quota ledger, and no cache. If the selected provider fails, the error is returned directly.

## Features

- **3 MCP tools** (stdio transport): `search`, `scrape`, `providers`
- **Thin CLI** with `search`, `scrape`, and `providers` subcommands
- **10 providers:**
  - Search-only: `linkup`, `brave`, `gemini` (Google Search Grounding), `duckduckgo`
  - Crawler-only: `local_http`, `jina`, `cloudflare`, `firecrawl`
  - Dual (search + scrape): `tavily`, `exa`
- **Weighted / random / priority selection** with per-provider `PROVIDER_WEIGHTS` overrides (in-memory smooth weighted round-robin in MCP mode, weighted random in CLI mode)
- **Pool split (`CRAWLING_ENABLED=true`):** keeps dual providers (`tavily`, `exa`) dedicated to scraping so search doesn't drain crawler credits
- **Common `.env` file support:** configure keys once in `~/.config/multi-search-mcp/.env` (or `MCP_SEARCH_ENV_FILE`) across all MCP clients and CLI sessions

## Install & Run

Requires Node.js 22.12 or later.

```bash
npm install
npm run build
npm link   # optional: exposes `mcp-search-server` globally
```

### MCP Server (Default)

With no subcommand (or `mcp`), the binary starts the MCP server on stdio. Configure it in your MCP client (Claude Code, Codex, Antigravity, Muse Code, Cursor, Cline):

```json
{
  "mcpServers": {
    "web-access": {
      "command": "npx",
      "args": ["-y", "@abhishekguptain/mcp-search-server@3.0.0"],
      "env": {
        "CRAWLING_ENABLED": "true",
        "SEARCH_STRATEGY": "weighted",
        "SCRAPE_STRATEGY": "weighted"
      }
    }
  }
}
```

*(If you store your API keys in `~/.config/multi-search-mcp/.env`, you don't need to repeat them in every MCP client's `env` block.)*

### Common Env File (Optional)

Put shared API keys and settings once in `~/.config/multi-search-mcp/.env` (`chmod 600`) or set `MCP_SEARCH_ENV_FILE=/path/to/your.env`:

```env
TAVILY_API_KEY=...
BRAVE_API_KEY=...
LINKUP_API_KEY=...
FIRECRAWL_API_KEY=...
EXA_API_KEY=...
CRAWLING_ENABLED=true
SEARCH_STRATEGY=weighted
SCRAPE_STRATEGY=weighted
PROVIDER_WEIGHTS=gemini:0
```

Existing non-empty process / MCP `env` variables always take precedence over values in the file.

### CLI

```bash
mcp-search-server search "typescript release notes" --limit 5
mcp-search-server search "typescript release notes" --provider brave --json
mcp-search-server scrape https://example.com --mode js
mcp-search-server scrape https://example.com --provider firecrawl --json
mcp-search-server providers
mcp-search-server providers --json
mcp-search-server --help
```

Default CLI output is human-readable (`scrape` prints raw Markdown); `--json` prints formatted JSON. Exit code is `0` on success and `1` on any error.

## MCP Tools

### `search`

Backwards-compatible with v2.0.4.

- `query` (string, required, non-empty)
- `provider` (optional enum: `tavily`, `exa`, `linkup`, `brave`, `duckduckgo`, `gemini`)
- `num_results` (integer, optional, default `10`, min `1`, max `20`)

Returns one text content block per result in the v2.0.4 format (`Title / Link / Snippet / Source`) plus `data: { fallbackTriggered, providersAttemptedOrder, successfulProvider }`.

### `scrape`

- `url` (string, required, non-empty; must be a safe public `http:`/`https:` URL — loopback and private IPs are blocked on initial URLs, DNS lookups, and redirects)
- `mode` (optional enum: `auto`, `static`, `js`; default `auto`)
  - `js` requires a JS-capable provider; `static` requires a non-JS provider (`local_http`); `auto` allows either.
- `provider` (optional enum: `local_http`, `jina`, `cloudflare`, `firecrawl`, `tavily`, `exa`)

Returns clean Markdown text content plus `data: { provider, url, title }`.

### `providers`

No arguments. Returns the search and crawler pools (`configured`, `weight`, `eligible`, `supportsJs`), active strategies, `crawlingEnabled`, and `runtimeMode`.

## Provider Selection & Pool Split

Exactly one eligible provider handles each call (configured, weight > 0, in active pool, and matching scrape mode).

| Strategy | Behavior |
| :--- | :--- |
| `random` *(default for `search`)* | Uniform random pick among eligible providers |
| `weighted` *(default for `scrape`)* | Proportional to weight — smooth weighted round-robin in MCP mode, weighted random in one-shot CLI mode |
| `priority` | First eligible provider in configured order |

### `CRAWLING_ENABLED` Pool Split

- **Off (default):** `search` uses `tavily, gemini, duckduckgo, brave, linkup, exa` (or `SEARCH_PROVIDERS`), and dual providers (`tavily`, `exa`) can serve search.
- **On (`CRAWLING_ENABLED=true`):** `search` uses search-only providers (`linkup, brave, gemini, duckduckgo` by default); dual providers (`tavily`, `exa`) are reserved exclusively for `scrape` (requesting them for `search` returns an error).

### `PROVIDER_WEIGHTS`

Comma-separated `name:weight` overrides, e.g. `PROVIDER_WEIGHTS=firecrawl:1000,tavily:500,gemini:0`.
- Weight `0` disables a provider (including explicit `provider` requests).
- Unknown names, negative numbers, or non-integers fail fast as configuration errors.

## Free-Tier Connectors & Environment Variables

| Provider | Capability | Default Weight | Free Quota | Env Vars | Signup / Notes |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `local_http` | `scrape` (static) | `1000` | Unlimited | — | Always on; HTTP + Readability + Turndown |
| `duckduckgo` | `search` | `0` (off) | No key | — | Often blocked by a bot challenge; enable with `PROVIDER_WEIGHTS=duckduckgo:1000` |
| `jina` | `scrape` (JS) | `1000` | 20 RPM keyless | `JINA_API_KEY` *(optional)* | https://jina.ai/reader (key raises limit to 500 RPM + 10M bonus tokens) |
| `linkup` | `search` | `4000` | ~$20/mo (~4,000 queries) | `LINKUP_API_KEY` | https://app.linkup.so (no card) |
| `firecrawl` | `scrape` (JS) | `1000` | 1,000 credits/mo | `FIRECRAWL_API_KEY` | https://www.firecrawl.dev (v2 `/scrape`, no card) |
| `tavily` | `search` + `scrape` (JS) | `1000` | 1,000 credits/mo | `TAVILY_API_KEY` | https://www.tavily.com (`/search` + `/extract`, no card) |
| `exa` | `search` + `scrape` (JS) | `1500` | $10/mo (~10k pages) | `EXA_API_KEY` | https://dashboard.exa.ai (`/search` + `/contents`, no card) |
| `cloudflare` | `scrape` (JS) | `500` | 10 browser-min/day | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | https://dash.cloudflare.com (Workers Free, Browser Rendering – Edit) |
| `brave` | `search` | `1000` | $5/mo (~1,000 queries) | `BRAVE_API_KEY` | https://brave.com/search/api (card on file) |
| `gemini` | `search` | `1000` | Tier 1 AI Studio | `GEMINI_API_KEY`, `GEMINI_MODEL` *(optional)* | https://aistudio.google.com/apikey (Google Search Grounding; default `gemini-3.5-flash-lite`; set `gemini:0` if unbilled) |

### General Configuration

| Variable | Default | Meaning |
| :--- | :--- | :--- |
| `MCP_SEARCH_ENV_FILE` | `~/.config/multi-search-mcp/.env` | Optional common `.env` file path |
| `CRAWLING_ENABLED` | unset (`false`) | `true`/`1` reserves dual providers (`tavily`, `exa`) for scraping |
| `SEARCH_PROVIDERS` | per pool (see above) | Comma-separated search provider list/order |
| `SEARCH_STRATEGY` | `random` | `random` \| `weighted` \| `priority` |
| `SCRAPE_STRATEGY` | `weighted` | `random` \| `weighted` \| `priority` |
| `PROVIDER_WEIGHTS` | built-in defaults | `name:weight` overrides; `0` disables |

## Development

```bash
npm run build   # tsc → build/ (build/index.js is executable with shebang)
npm test        # compiles and runs all node:test suites in tests/
```
