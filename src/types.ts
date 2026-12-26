export type Operation = 'search' | 'scrape';
export type ScrapeMode = 'auto' | 'static' | 'js';
export type SelectionStrategy = 'random' | 'priority' | 'weighted';
export type RuntimeMode = 'mcp' | 'cli';

export interface SearchInput {
  query: string;
  numResults: number;
  provider?: string;
}

export interface SearchItem {
  title: string;
  link: string;
  snippet: string;
  provider: string;
}

export interface SearchResult {
  provider: string;
  items: SearchItem[];
}

export interface ScrapeInput {
  url: string;
  mode?: ScrapeMode;
  provider?: string;
}

export interface ScrapeResult {
  provider: string;
  url: string;
  title?: string;
  markdown: string;
}

export interface Provider {
  readonly name: string;
  readonly capabilities: readonly Operation[];
  readonly supportsJs?: boolean;
  readonly defaultWeight: number;
  isConfigured(env?: NodeJS.ProcessEnv): boolean;
  search?(input: SearchInput, env?: NodeJS.ProcessEnv): Promise<SearchItem[]>;
  scrape?(input: ScrapeInput, env?: NodeJS.ProcessEnv): Promise<ScrapeResult>;
}
