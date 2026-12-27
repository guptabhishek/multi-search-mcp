import axios from 'axios';
import type { Provider, SearchItem } from '../types.js';

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const geminiProvider: Provider = {
  name: 'gemini',
  capabilities: ['search'],
  defaultWeight: 1000,
  isConfigured: (env = process.env) => Boolean(env.GEMINI_API_KEY),
  async search(input, env = process.env): Promise<SearchItem[]> {
    const apiKey = env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('Gemini API key is missing');
    const model = env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    let res: any;
    try {
      res = await axios.post(
      url,
      {
        contents: [
          {
            parts: [
              {
                text: `Search the web and provide concise factual findings for: ${input.query}`,
              },
            ],
          },
        ],
        tools: [{ google_search: {} }],
      },
      {
        timeout: 30000,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
      },
    );
    } catch (err: any) {
      const apiMsg = err?.response?.data?.error?.message;
      throw new Error(apiMsg ? `gemini: ${apiMsg}` : `gemini: ${err?.message || String(err)}`);
    }

    const candidate = res?.data?.candidates?.[0];
    const parts: any[] = candidate?.content?.parts ?? [];
    const fallbackText = parts
      .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();

    const meta = candidate?.groundingMetadata;
    const chunks: any[] = Array.isArray(meta?.groundingChunks) ? meta.groundingChunks : [];
    const supports: any[] = Array.isArray(meta?.groundingSupports) ? meta.groundingSupports : [];

    // Collect supporting snippets per chunk index
    const snippetsByChunk = new Map<number, string[]>();
    for (const sup of supports) {
      const segText = typeof sup?.segment?.text === 'string' ? sup.segment.text.trim() : '';
      const indices: number[] = Array.isArray(sup?.groundingChunkIndices) ? sup.groundingChunkIndices : [];
      if (!segText) continue;
      for (const idx of indices) {
        const list = snippetsByChunk.get(idx) ?? [];
        if (!list.includes(segText)) list.push(segText);
        snippetsByChunk.set(idx, list);
      }
    }

    const items: SearchItem[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < chunks.length; i++) {
      const web = chunks[i]?.web;
      const link = typeof web?.uri === 'string' ? web.uri.trim() : '';
      const title = typeof web?.title === 'string' ? web.title.trim() : link;
      if (!link || seen.has(link)) continue;
      seen.add(link);
      const snippet = (snippetsByChunk.get(i)?.join(' ') || fallbackText || title).slice(0, 1000);
      items.push({ title, link, snippet, provider: 'gemini' });
      if (items.length >= input.numResults) break;
    }

    if (items.length === 0) {
      throw new Error('gemini: No grounded web search results returned');
    }
    return items;
  },
};
