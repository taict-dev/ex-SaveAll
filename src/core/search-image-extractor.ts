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

function googleScriptFallback(element: Element, base: string): SearchImageMatch | undefined {
  const container = element.closest('[data-id], [data-docid], [data-tbnid]');
  const docId = container?.getAttribute('data-id')
    ?? container?.getAttribute('data-docid')
    ?? container?.getAttribute('data-tbnid');
  if (!docId || docId.length < 4) return undefined;
  const escaped = docId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`"${escaped}"[\\s\\S]{0,600}?\\["(https?:\\/\\/[^"\\\\]+)"\\s*,\\s*(\\d{2,5})\\s*,\\s*(\\d{2,5})\\]`);
  const doc = element.ownerDocument;
  for (const script of doc.querySelectorAll('script')) {
    const text = script.textContent;
    if (!text || !text.includes(docId)) continue;
    const match = pattern.exec(text);
    if (!match) continue;
    const url = safeHttpUrl(match[1].replace(/\\u003d/gi, '=').replace(/\\u0026/gi, '&'), base);
    if (!url || /gstatic\.com|googleusercontent\.com\/proxy/i.test(url)) continue;
    return {
      url,
      height: positiveInt(match[2]),
      width: positiveInt(match[3]),
    };
  }
  return undefined;
}

export function resolveSearchImage(element: Element, pageUrl = element.ownerDocument?.location?.href ?? ''): SearchImageMatch | undefined {
  const attrMatch = highResAttrOn(element, pageUrl);
  if (attrMatch) return attrMatch;

  const anchor = element.closest('a[href], a.iusc');
  if (anchor) {
    const host = (() => {
      try { return new URL(pageUrl).hostname.toLowerCase(); } catch { return ''; }
    })();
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

  const host = (() => {
    try { return new URL(pageUrl).hostname.toLowerCase(); } catch { return ''; }
  })();
  if (/(?:^|\.)google\./.test(host)) {
    const scripted = googleScriptFallback(element, pageUrl);
    if (scripted) return scripted;
  }

  return undefined;
}
