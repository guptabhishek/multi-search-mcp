import type { SelectionStrategy } from './types.js';

export const KNOWN_PROVIDERS = [
  'local_http',
  'jina',
  'cloudflare',
  'firecrawl',
  'tavily',
  'exa',
  'linkup',
  'brave',
  'duckduckgo',
  'gemini',
] as const;

export const DEFAULT_PROVIDER_WEIGHTS: Record<string, number> = {
  local_http: 1000,
  jina: 1000,
  firecrawl: 1000,
  tavily: 1000,
  exa: 1500,
  cloudflare: 500,
  linkup: 4000,
  brave: 1000,
  duckduckgo: 0,
  gemini: 1000,
};

export const DEFAULT_NUM_RESULTS = 10;

const LEGACY_DEFAULT_PROVIDERS = ['tavily', 'gemini', 'duckduckgo', 'brave'];

function parseLegacyProviders(val: string | undefined): string[] {
  if (!val) return [...LEGACY_DEFAULT_PROVIDERS];
  return val.split(',').map((p) => p.trim()).filter(Boolean);
}

export const PROVIDER_LIST: string[] = parseLegacyProviders(process.env.SEARCH_PROVIDERS);

export const SEARCH_STRATEGY: 'priority' | 'random' =
  process.env.SEARCH_STRATEGY === 'priority' ? 'priority' : 'random';

export function parseWeights(
  raw: string | undefined,
  knownNames: readonly string[],
  defaults: Record<string, number>,
): Record<string, number> {
  const result: Record<string, number> = { ...defaults };
  if (raw === undefined || raw.trim() === '') return result;
  const known = new Set(knownNames);
  for (const pairRaw of raw.split(',')) {
    const pair = pairRaw.trim();
    if (pair === '') {
      throw new Error(`parseWeights: malformed weight entry "" in "${raw}" (expected name:int)`);
    }
    const parts = pair.split(':');
    if (parts.length !== 2) {
      throw new Error(`parseWeights: malformed weight entry "${pair}" (expected name:int)`);
    }
    const name = parts[0].trim();
    const valueStr = parts[1].trim();
    if (name === '' || valueStr === '') {
      throw new Error(`parseWeights: malformed weight entry "${pair}" (expected name:int)`);
    }
    if (!known.has(name)) {
      throw new Error(`parseWeights: unknown provider "${name}" in weights "${raw}"`);
    }
    if (!/^-?\d+$/.test(valueStr)) {
      throw new Error(`parseWeights: weight for "${name}" must be a non-negative integer, got "${valueStr}"`);
    }
    const value = Number(valueStr);
    if (!Number.isInteger(value) || Number.isNaN(value) || value < 0) {
      throw new Error(`parseWeights: weight for "${name}" must be a non-negative integer, got "${valueStr}"`);
    }
    result[name] = value;
  }
  return result;
}

export interface AppConfig {
  crawlingEnabled: boolean;
  searchProviders: string[];
  explicitSearchProviders: boolean;
  searchStrategy: SelectionStrategy;
  scrapeStrategy: SelectionStrategy;
  providerWeights: Record<string, number>;
  defaultNumResults: number;
}

function parseStrategy(val: string | undefined, fallback: SelectionStrategy): SelectionStrategy {
  if (val === 'weighted' || val === 'priority' || val === 'random') return val;
  return fallback;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  knownNames: readonly string[] = KNOWN_PROVIDERS,
  defaultWeights: Record<string, number> = DEFAULT_PROVIDER_WEIGHTS,
): AppConfig {
  const crawlingEnabled = env.CRAWLING_ENABLED === 'true' || env.CRAWLING_ENABLED === '1';
  const explicitSearchProviders = env.SEARCH_PROVIDERS !== undefined && env.SEARCH_PROVIDERS.trim() !== '';
  let searchProviders: string[];
  if (explicitSearchProviders) {
    searchProviders = env.SEARCH_PROVIDERS!.split(',').map((p) => p.trim()).filter(Boolean);
  } else if (crawlingEnabled) {
    searchProviders = ['linkup', 'brave', 'gemini', 'duckduckgo'];
  } else {
    searchProviders = ['tavily', 'gemini', 'duckduckgo', 'brave', 'linkup', 'exa'];
  }
  const weightsEnv = env.PROVIDER_WEIGHTS;
  return {
    crawlingEnabled,
    searchProviders,
    explicitSearchProviders,
    searchStrategy: parseStrategy(env.SEARCH_STRATEGY, 'random'),
    scrapeStrategy: parseStrategy(env.SCRAPE_STRATEGY, 'weighted'),
    providerWeights: parseWeights(weightsEnv, knownNames, defaultWeights),
    defaultNumResults: DEFAULT_NUM_RESULTS,
  };
}
