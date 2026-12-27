import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';

/** True for any IP that is not globally routable unicast. Non-IP strings return false. */
export function isPrivateAddress(ip: string): boolean {
  const host = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (!isIP(host)) return false;
  // process() unwraps IPv4-mapped IPv6 before classifying.
  return ipaddr.process(host).range() !== 'unicast';
}

export function assertSafeHttpUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`assertSafeHttpUrl: invalid URL "${rawUrl}"`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`assertSafeHttpUrl: only http: and https: URLs are allowed, got "${url.protocol}" in "${rawUrl}"`);
  }
  if (url.username || url.password) {
    throw new Error(`assertSafeHttpUrl: URLs with embedded credentials are not allowed: "${rawUrl}"`);
  }
  let host = url.hostname.toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (host.endsWith('.')) host = host.slice(0, -1);

  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error(`assertSafeHttpUrl: blocked local hostname "${host}"`);
  }
  if (isPrivateAddress(host)) {
    throw new Error(`assertSafeHttpUrl: blocked private/loopback address "${host}"`);
  }
  return url;
}

export function htmlToMarkdown(html: string, url: string): { title?: string; markdown: string } {
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  let contentHtml = html;
  let title: string | undefined;

  try {
    const { document } = parseHTML(html) as any;
    document.title = document.title || undefined;
    let article: any = null;
    try {
      article = new Readability(document).parse();
    } catch {
      article = null;
    }
    if (article && typeof article.content === 'string' && article.content.trim() !== '') {
      contentHtml = article.content;
      title = article.title || document.title || undefined;
    } else {
      contentHtml = document.body?.innerHTML || html;
      title = document.title || undefined;
    }
  } catch {
    contentHtml = html;
    title = undefined;
  }

  const markdown = turndown.turndown(contentHtml).replace(/\n{3,}/g, '\n\n').trim();
  return { title: title || undefined, markdown };
}
