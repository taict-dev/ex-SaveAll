export function httpUrl(value: string | null | undefined, base = document.baseURI): string | undefined {
  if (!value?.trim()) return;
  try {
    const url = new URL(value.trim(), base);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    return;
  }
}

export function dataImageUrl(value: string | null | undefined): string | undefined {
  if (!value?.trim()) return;
  const trimmed = value.trim();
  if (/^data:image\/(?:jpe?g|png|webp|gif|avif|bmp);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) return trimmed;
}

type Attributes = Pick<Element, 'getAttribute'>;

export function bestSrcset(sets: Iterable<string | null>, base: string, displayWidth: number) {
  let best: string | undefined;
  let max = 0;
  for (const set of sets) {
    if (!set) continue;
    // Commas inside a URL (including data URLs) belong to the URL token.
    const tokens = /[^\s,]\S*/g;
    let token;
    while ((token = tokens.exec(set))) {
      const raw = token[0];
      let descriptor = '';
      if (!raw.endsWith(',')) {
        const comma = set.indexOf(',', tokens.lastIndex);
        descriptor = set.slice(tokens.lastIndex, comma < 0 ? undefined : comma).trim();
        tokens.lastIndex = comma < 0 ? set.length : comma + 1;
      }
      if (descriptor && !/^(?:\d+w|\d*\.?\d+x)$/.test(descriptor)) continue;
      const width = descriptor.endsWith('w') ? parseFloat(descriptor) : (descriptor ? parseFloat(descriptor) : 1) * Math.max(displayWidth, 1);
      if (width <= max || !Number.isFinite(width)) continue;
      const url = httpUrl(raw.replace(/,+$/, ''), base);
      if (url) {
        best = url;
        max = width;
      }
    }
  }
  return best;
}

export function selectImage(img: Attributes & { currentSrc: string }, sources: Attributes[], base: string, displayWidth: number) {
  const elements = [...sources, img];
  const sets = elements.flatMap(el => [el.getAttribute('data-srcset'), el.getAttribute('srcset')]);
  const responsive = bestSrcset(sets, base, displayWidth);
  if (responsive) return responsive;
  for (const name of ['data-original', 'data-src']) {
    for (const el of elements) {
      const url = httpUrl(el.getAttribute(name), base);
      if (url) return url;
    }
  }
  return httpUrl(img.currentSrc, base) ?? httpUrl(img.getAttribute('src'), base)
    ?? dataImageUrl(img.currentSrc) ?? dataImageUrl(img.getAttribute('src'));
}

export function bestImage(img: HTMLImageElement) {
  const sources = img.closest('picture')?.querySelectorAll(':scope > source') ?? [];
  return selectImage(img, Array.from(sources), img.baseURI, img.width || img.naturalWidth);
}

export function* backgroundUrls(css: string, base: string) {
  for (const [, double, single, raw] of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) {
    const url = httpUrl(double ?? single ?? raw, base);
    if (url) yield url;
  }
}

export function nativeSources(media: Attributes & { currentSrc: string }, children: Iterable<Attributes>, base: string) {
  const sources = new Map<string, string>();
  function add(raw: string | null, type = '') {
    const url = httpUrl(raw, base);
    if (url && (!sources.has(url) || type)) sources.set(url, type);
  }
  add(media.currentSrc);
  for (const el of [media, ...children]) {
    const type = el.getAttribute('type') ?? '';
    add(el.getAttribute('src'), type);
    add(el.getAttribute('data-src'), type);
  }
  return sources;
}

export function isProgressiveMp4(raw: string, type: string) {
  if (!/^https?:\/\//i.test(raw) || !URL.canParse(raw)) return false;
  const url = new URL(raw);
  if (/\.(?:m3u8|mpd|m4s|ts|webm)$/i.test(url.pathname) || /(?:^|[?&])(?:range|bytestart|byteend|segment|part)=/i.test(url.search)) return false;
  const mime = type.split(';')[0].trim().toLowerCase();
  return mime ? mime === 'video/mp4' : /\.mp4$/i.test(url.pathname);
}
