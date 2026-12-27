import type {
  Operation,
  Provider,
  RuntimeMode,
  ScrapeInput,
  ScrapeMode,
  ScrapeResult,
  SearchInput,
  SearchResult,
} from './types.js';
import { loadConfig, type AppConfig } from './config.js';
import { SmoothWeightedPicker, pickWeightedRandom } from './weighted.js';
import { assertSafeHttpUrl } from './htmlToMarkdown.js';
import { redactMessage } from './redact.js';

export interface ProviderInfo {
  name: string;
  configured: boolean;
  weight: number;
  eligible: boolean;
  supportsJs: boolean;
}

export interface ProviderListInfo {
  crawlingEnabled: boolean;
  searchStrategy: AppConfig['searchStrategy'];
  scrapeStrategy: AppConfig['scrapeStrategy'];
  runtimeMode: RuntimeMode;
  searchPool: ProviderInfo[];
  crawlerPool: ProviderInfo[];
}


const DEFAULT_TIMEOUT_MS = 30000;
const MAX_SNIPPET_CHARS = 1000;

function redacted(error: unknown): never {
  throw new Error(redactMessage(error instanceof Error ? error.message : String(error)));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export class Router {
  readonly config: AppConfig;
  private readonly searchPicker = new SmoothWeightedPicker();
  private readonly scrapePicker = new SmoothWeightedPicker();

  constructor(
    readonly providers: readonly Provider[],
    readonly env: NodeJS.ProcessEnv = process.env,
    readonly runtimeMode: RuntimeMode = 'mcp',
  ) {
    const knownNames = providers.map((p) => p.name);
    const defaultWeights = Object.fromEntries(providers.map((p) => [p.name, p.defaultWeight]));
    this.config = loadConfig(env, knownNames, defaultWeights);
  }

  weightFor(provider: Provider): number {
    const w = this.config.providerWeights[provider.name];
    return w !== undefined ? w : provider.defaultWeight;
  }

  private blockedByPoolSplit(provider: Provider, op: Operation): boolean {
    return (
      op === 'search' &&
      this.config.crawlingEnabled &&
      provider.capabilities.includes('scrape')
    );
  }

  private violatesMode(provider: Provider, mode?: ScrapeMode): boolean {
    if (mode === 'js') return provider.supportsJs !== true;
    if (mode === 'static') return Boolean(provider.supportsJs);
    return false;
  }

  getEligibleProviders(
    op: Operation,
    opts?: { mode?: ScrapeMode },
  ): Array<{ provider: Provider; weight: number }> {
    let eligible = this.providers.filter((p) => {
      if (!p.capabilities.includes(op)) return false;
      if (!p.isConfigured(this.env)) return false;
      if (this.weightFor(p) <= 0) return false;
      if (this.blockedByPoolSplit(p, op)) return false;
      if (op === 'scrape' && this.violatesMode(p, opts?.mode)) return false;
      return true;
    });
    if (op === 'search') {
      const order = new Map(this.config.searchProviders.map((n, i) => [n, i] as const));
      eligible = eligible
        .filter((p) => order.has(p.name))
        .sort((a, b) => order.get(a.name)! - order.get(b.name)!);
    }
    return eligible.map((provider) => ({ provider, weight: this.weightFor(provider) }));
  }

  selectProvider(op: Operation, opts?: { provider?: string; mode?: ScrapeMode }): Provider {
    if (opts?.provider) {
      const name = opts.provider;
      const provider = this.providers.find((p) => p.name === name);
      if (!provider) {
        throw new Error(`Router: unknown provider "${name}" for ${op}`);
      }
      if (!provider.capabilities.includes(op)) {
        throw new Error(`Router: provider "${name}" does not support ${op}`);
      }
      if (!provider.isConfigured(this.env)) {
        throw new Error(`Router: provider "${name}" is not configured`);
      }
      if (this.weightFor(provider) === 0) {
        throw new Error(`Router: provider "${name}" is disabled (weight 0)`);
      }
      if (op === 'search' && this.env.SEARCH_PROVIDERS?.trim() && !this.config.searchProviders.includes(name)) {
        throw new Error(`Router: provider "${name}" is not listed in SEARCH_PROVIDERS`);
      }
      if (this.blockedByPoolSplit(provider, op)) {
        throw new Error(
          `Router: provider "${name}" is a crawler/scrape provider and cannot be used for search when CRAWLING_ENABLED=true`,
        );
      }
      if (op === 'scrape' && this.violatesMode(provider, opts.mode)) {
        throw new Error(`Router: provider "${name}" does not support scrape mode "${opts.mode}"`);
      }
      return provider;
    }

    const eligible = this.getEligibleProviders(op, opts);
    if (eligible.length === 0) {
      throw new Error(`Router: no eligible providers for ${op}`);
    }
    const strategy = op === 'search' ? this.config.searchStrategy : this.config.scrapeStrategy;
    if (strategy === 'priority') return eligible[0].provider;
    if (strategy === 'random') {
      return eligible[Math.floor(Math.random() * eligible.length)].provider;
    }
    // weighted
    const items = eligible.map((e) => ({ name: e.provider.name, weight: e.weight, provider: e.provider }));
    if (this.runtimeMode === 'mcp') {
      const picker = op === 'search' ? this.searchPicker : this.scrapePicker;
      return picker.pick(items).provider;
    }
    return pickWeightedRandom(items).provider;
  }

  async search(input: SearchInput): Promise<SearchResult> {
    const provider = this.selectProvider('search', { provider: input.provider });
    if (!provider.search) {
      throw new Error(`Router: provider "${provider.name}" does not support search`);
    }
    const items = await withTimeout(provider.search(input, this.env), DEFAULT_TIMEOUT_MS, `${provider.name} search`).catch(redacted);
    // Some providers return whole pages as snippets; cap them to keep agent context small.
    return {
      provider: provider.name,
      items: items.map((item) => ({ ...item, snippet: item.snippet.slice(0, MAX_SNIPPET_CHARS) })),
    };
  }

  async scrape(input: ScrapeInput): Promise<ScrapeResult> {
    try {
      assertSafeHttpUrl(input.url);
    } catch (error) {
      redacted(error);
    }
    const provider = this.selectProvider('scrape', { provider: input.provider, mode: input.mode });
    if (!provider.scrape) {
      throw new Error(`Router: provider "${provider.name}" does not support scrape`);
    }
    const res = await withTimeout(provider.scrape(input, this.env), DEFAULT_TIMEOUT_MS, `${provider.name} scrape`).catch(redacted);
    if (!res.markdown || res.markdown.trim().length === 0) {
      throw new Error(`Router: provider "${provider.name}" returned empty markdown for ${input.url}`);
    }
    return { ...res, provider: provider.name, url: res.url || input.url };
  }

  listProviders(): ProviderListInfo {
    const info = (op: Operation): ProviderInfo[] => {
      const eligibleNames = new Set(this.getEligibleProviders(op).map((e) => e.provider.name));
      let list = this.providers.filter((p) => p.capabilities.includes(op)).map((p) => ({
        name: p.name,
        configured: p.isConfigured(this.env),
        weight: this.weightFor(p),
        eligible: eligibleNames.has(p.name),
        supportsJs: Boolean(p.supportsJs),
      }));
      if (op === 'search') {
        const order = new Map(this.config.searchProviders.map((n, i) => [n, i] as const));
        list = [...list].sort((a, b) => {
          const ia = order.get(a.name) ?? Number.MAX_SAFE_INTEGER;
          const ib = order.get(b.name) ?? Number.MAX_SAFE_INTEGER;
          return ia - ib;
        });
      }
      return list;
    };
    return {
      crawlingEnabled: this.config.crawlingEnabled,
      searchStrategy: this.config.searchStrategy,
      scrapeStrategy: this.config.scrapeStrategy,
      runtimeMode: this.runtimeMode,
      searchPool: info('search'),
      crawlerPool: info('scrape'),
    };
  }
}
