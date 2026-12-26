import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';

function isPrivateIPv4(octets: number[]): boolean {
  const [a, b, c] = octets;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  void c;
  return false;
}

function parseIPv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    octets.push(n);
  }
  return octets;
}

/** Expand an IPv6 address (without brackets) to 8 groups, or null if unparsable. */
function expandIPv6(host: string): number[] | null {
  let h = host.toLowerCase();
  // IPv4-embedded tail, e.g. ::ffff:127.0.0.1 -> convert to two hex groups
  const lastColon = h.lastIndexOf(':');
  const tail = lastColon >= 0 ? h.slice(lastColon + 1) : h;
  if (tail.includes('.')) {
    const v4 = parseIPv4(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    h = `${h.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = h.split('::');
  if (halves.length > 2) return null;
  const parsePart = (s: string): number[] | null => {
    if (s === '') return [];
    const out: number[] = [];
    for (const g of s.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  if (halves.length === 1) {
    const groups = parsePart(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }
  const left = parsePart(halves[0]);
  const right = parsePart(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array(missing).fill(0), ...right];
}

function isPrivateIPv6(groups: number[]): boolean {
  if (groups.every((g) => g === 0)) return true; // :: unspecified
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1
  // IPv4-mapped ::ffff:a.b.c.d (groups[5] === 0xffff)
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const v4 = [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff];
    if (isPrivateIPv4(v4)) return true;
  }
  const first = groups[0];
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  return false;
}


export function isPrivateAddress(ip: string): boolean {
  let host = ip.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  const v4 = parseIPv4(host);
  if (v4) return isPrivateIPv4(v4);
  if (host.includes(":")) {
    const groups = expandIPv6(host);
    if (groups) return isPrivateIPv6(groups);
  }
  return false;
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
  const v4 = parseIPv4(host);
  if (v4 && isPrivateIPv4(v4)) {
    throw new Error(`assertSafeHttpUrl: blocked private/loopback address "${host}"`);
  }
  if (host.includes(':')) {
    const groups = expandIPv6(host);
    if (groups && isPrivateIPv6(groups)) {
      throw new Error(`assertSafeHttpUrl: blocked private/loopback address "${host}"`);
    }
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
