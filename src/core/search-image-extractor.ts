export interface SearchImageMatch {
  url: string;
  preview?: string;
  title?: string;
  width?: number;
  height?: number;
}

const IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|avif|gif|bmp|tiff?)(?:$|[?#])/i;
const HIGH_RES_ATTRS = ['data-full-src', 'data-large-src', 'data-high-res-src', 'data-hires', 'data-zoom-image', 'data-original-url'];

function safeHttpUrl(raw: string | null | undefined, base: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || /^(?:data|blob|javascript|file):/i.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed, base);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

function positiveInt(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

function googleImageFromAnchor(anchor: Element, base: string): SearchImageMatch | undefined {
  const href = anchor.getAttribute('href');
  if (!href) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(href, base);
  } catch {
    return undefined;
  }
  const imgUrl = safeHttpUrl(parsed.searchParams.get('imgurl'), base);
  if (!imgUrl) return undefined;
  return {
    url: imgUrl,
    width: positiveInt(parsed.searchParams.get('w')),
    height: positiveInt(parsed.searchParams.get('h')),
  };
}

function bingImageFromAnchor(anchor: Element, base: string): SearchImageMatch | undefined {
  const raw = anchor.getAttribute('m');
  if (!raw || !raw.includes('murl')) return undefined;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const url = safeHttpUrl(typeof data.murl === 'string' ? data.murl : undefined, base);
    if (!url) return undefined;
    return {
      url,
      preview: safeHttpUrl(typeof data.turl === 'string' ? data.turl : undefined, base),
      title: typeof data.t === 'string' && data.t.trim() ? data.t.trim() : undefined,
      width: positiveInt(data.mw),
      height: positiveInt(data.mh),
    };
  } catch {
    return undefined;
  }
}

function yandexImageFromAnchor(anchor: Element, base: string): SearchImageMatch | undefined {
  const href = anchor.getAttribute('href');
  if (!href) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(href, base);
  } catch {
    return undefined;
  }
  const imgUrl = safeHttpUrl(parsed.searchParams.get('img_url') ?? parsed.searchParams.get('url'), base);
  if (!imgUrl || !IMAGE_EXT_RE.test(imgUrl)) return undefined;
  return { url: imgUrl };
}

function directImageLink(anchor: Element, base: string): SearchImageMatch | undefined {
  const href = anchor.getAttribute('href');
  if (!href) return undefined;
  const full = safeHttpUrl(href, base);
  if (!full || !IMAGE_EXT_RE.test(full)) return undefined;
  return { url: full };
}

function highResAttrOn(element: Element, base: string): SearchImageMatch | undefined {
  for (const attr of HIGH_RES_ATTRS) {
    const url = safeHttpUrl(element.getAttribute(attr), base);
    if (url) return { url };
  }
  return undefined;
}

function collectGoogleDocIds(element: Element): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  let current: Element | null = element;
  while (current) {
    for (const attr of ['data-docid', 'data-tbnid', 'data-id']) {
      const val = current.getAttribute(attr)?.trim();
      if (val && val.length >= 8 && !seen.has(val)) {
        seen.add(val);
        ids.push(val);
      }
    }
    current = current.parentElement;
  }
  return ids;
}

function googleScriptFallback(element: Element, base: string): SearchImageMatch | undefined {
  const docIds = collectGoogleDocIds(element);
  if (!docIds.length) return undefined;
  const doc = element.ownerDocument;
  const scripts = [...doc.querySelectorAll('script')];
  const pairRe = /\[\s*"(https?:\/\/[^"\\]+(?:\\u[0-9a-fA-F]{4}[^"\\]*)*)"\s*,\s*(\d{2,5})\s*,\s*(\d{2,5})\s*\]/g;

  for (const docId of docIds) {
    const marker = `"${docId}"`;
    for (const script of scripts) {
      const text = script.textContent;
      if (!text || !text.includes(marker)) continue;
      let start = text.indexOf(marker);
      while (start !== -1) {
        const slice = text.slice(start + marker.length, start + marker.length + 1200);
        pairRe.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pairRe.exec(slice)) !== null) {
          const decoded = match[1].replace(/\\u003d/gi, '=').replace(/\\u0026/gi, '&').replace(/\\\//g, '/');
          const url = safeHttpUrl(decoded, base);
          if (!url || /gstatic\.com|googleusercontent\.com\/proxy/i.test(url)) continue;
          return {
            url,
            height: positiveInt(match[2]),
            width: positiveInt(match[3]),
          };
        }
        start = text.indexOf(marker, start + marker.length);
      }
    }
  }
  return undefined;
}

export function resolveSearchImage(element: Element, pageUrl = element.ownerDocument?.location?.href ?? ''): SearchImageMatch | undefined {
  const attrMatch = highResAttrOn(element, pageUrl);
  if (attrMatch) return attrMatch;

  const anchor = element.closest('a[href], a.iusc');
  const host = (() => {
    try { return new URL(pageUrl).hostname.toLowerCase(); } catch { return ''; }
  })();
  if (anchor) {
    if (/(?:^|\.)google\./.test(host) || anchor.getAttribute('href')?.includes('/imgres?')) {
      const google = googleImageFromAnchor(anchor, pageUrl);
      if (google) return google;
    }
    if (/(?:^|\.)bing\.com$/.test(host) || anchor.classList.contains('iusc')) {
      const bing = bingImageFromAnchor(anchor, pageUrl);
      if (bing) return bing;
    }
    if (/(?:^|\.)(?:yandex\.|ya\.ru$)/.test(host) || anchor.getAttribute('href')?.includes('img_url=')) {
      const yandex = yandexImageFromAnchor(anchor, pageUrl);
      if (yandex) return yandex;
    }
    if (/(?:^|\.)duckduckgo\.com$/.test(host)) {
      const href = anchor.getAttribute('href') ?? '';
      try {
        const u3 = new URL(href, pageUrl).searchParams.get('u3');
        const full = safeHttpUrl(u3, pageUrl);
        if (full && IMAGE_EXT_RE.test(full)) return { url: full };
      } catch { /* ignore */ }
    }
    const direct = directImageLink(anchor, pageUrl);
    if (direct) return direct;
  }

  if (/(?:^|\.)google\./.test(host)) {
    const scripted = googleScriptFallback(element, pageUrl);
    if (scripted) return scripted;
  }

  return undefined;
}

export function findGoogleLandingPage(element: Element, pageUrl = element.ownerDocument?.location?.href ?? ''): string | undefined {
  const fromAttr = element.closest('[data-lpage]')?.getAttribute('data-lpage');
  const candidate = fromAttr ?? element.closest('a[href]')?.getAttribute('href');
  const safe = safeHttpUrl(candidate, pageUrl);
  if (!safe) return undefined;
  try {
    const host = new URL(safe).hostname.toLowerCase();
    if (/(?:^|\.)google\./.test(host) || /gstatic\.com$/i.test(host)) return undefined;
  } catch {
    return undefined;
  }
  return safe;
}

function decodeHtmlAttr(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

export function extractOgImage(html: string, baseUrl: string): SearchImageMatch | undefined {
  const metaRe = /<meta\b[^>]*>/gi;
  const attrVal = (tag: string, name: string) => {
    const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`, 'i');
    const m = re.exec(tag);
    return m ? decodeHtmlAttr(m[1] ?? m[2] ?? m[3] ?? '') : undefined;
  };
  let imageUrl: string | undefined;
  let title: string | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let match: RegExpExecArray | null;
  while ((match = metaRe.exec(html)) !== null) {
    const tag = match[0];
    const key = (attrVal(tag, 'property') ?? attrVal(tag, 'name') ?? '').toLowerCase();
    const content = attrVal(tag, 'content');
    if (!content) continue;
    if (!imageUrl && (key === 'og:image:secure_url' || key === 'og:image' || key === 'twitter:image' || key === 'twitter:image:src')) {
      imageUrl = safeHttpUrl(content, baseUrl);
    } else if (!title && (key === 'og:title' || key === 'twitter:title')) {
      title = content.trim() || undefined;
    } else if (!width && key === 'og:image:width') {
      width = positiveInt(content);
    } else if (!height && key === 'og:image:height') {
      height = positiveInt(content);
    }
  }
  return imageUrl ? { url: imageUrl, title, width, height } : undefined;
}
