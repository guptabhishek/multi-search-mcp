import axios from 'axios';
import { parseHTML } from 'linkedom';

export async function searchDuckDuckGo(query: string, numResults: number): Promise<any[]> {
  const baseUrl = 'https://html.duckduckgo.com/html';
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
  };

  try {
    const response = await axios.post(baseUrl, `q=${encodeURIComponent(query)}`, { headers });
    // DuckDuckGo answers automated traffic with 202 and a challenge page instead of results.
    if (response.status === 202) throw new Error('blocked by a bot challenge; try another provider');
    return parseDuckDuckGo(response.data, numResults);
  } catch (error: any) {
    console.error('DuckDuckGo Search API Error:', error.message);
    throw new Error(`DuckDuckGo Search API Error: ${error.message}`);
  }
}

export function parseDuckDuckGo(html: string, numResults: number): any[] {
const { document } = parseHTML(html);
const results: any[] = [];
for (const element of document.querySelectorAll('.result')) {
  if (results.length >= numResults) break;

  const titleElem = element.querySelector('.result__title');
  const title = titleElem?.textContent?.trim() || '';
  let link = titleElem?.querySelector('a')?.getAttribute('href') || '';
  const snippet = element.querySelector('.result__snippet')?.textContent?.trim() || '';

  // Clean up DuckDuckGo redirect URLs
  if (link.startsWith('//duckduckgo.com/l/?uddg=')) {
    link = decodeURIComponent(link.split('uddg=')[1].split('&')[0]);
  }

  // Skip ad results (based on the Python reference)
  if (link.includes('y.js')) continue;

  if (title && link && snippet) {
    results.push({ title, link, snippet });
  }
}

return results;
}

import type { Provider } from '../types.js';

export const duckduckgoProvider: Provider = {
  name: 'duckduckgo',
  capabilities: ['search'],
  defaultWeight: 0, // off: DuckDuckGo blocks automated requests; enable with PROVIDER_WEIGHTS=duckduckgo:1000
  isConfigured: () => true,
  async search(input) {
    const raw = await searchDuckDuckGo(input.query, input.numResults);
    return raw.map((r: any) => ({ title: r.title || '', link: r.link || r.url || '', snippet: r.snippet || '', provider: 'duckduckgo' }))
      .filter((i) => i.title && i.link);
  },
};
