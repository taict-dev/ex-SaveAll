export interface DashTrack {
  id: string;
  kind: 'video' | 'audio';
  mimeType: string;
  codecs?: string;
  bandwidth: number;
  width?: number;
  height?: number;
  language?: string;
  initUrl?: string;
  segmentUrls: string[];
  isProtected: boolean;
  label: string;
}

export interface DashManifest {
  tracks: DashTrack[];
  hasProtectedContent: boolean;
}

const MAX_SEGMENTS = 20_000;

type Attributes = Record<string, string | undefined>;

interface XmlNode {
  name: string;
  attrs: Attributes;
  children: XmlNode[];
  text: string;
  isProtected?: boolean;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos|#x[\da-fA-F]+|#\d+);/g, (raw: string, name: string) => {
    if (name[0] !== '#') return entities[name];
    const code = Number(name.slice(1).replace(/^x/, '0x'));
    return code <= 0x10ffff ? String.fromCodePoint(code) : raw;
  });
}

function child(node: XmlNode, name: string): XmlNode | undefined {
  return node.children.find(item => item.name === name);
}

function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  const tokens = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(\/?)(?:[\w.-]+:)?([\w.-]+)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>|[^<]+/g;

  for (const [raw, cdata, closing, name, body] of xml.matchAll(tokens)) {
    const parent = stack[stack.length - 1];
    if (!name) {
      if (parent.name === 'BaseURL' && (cdata !== undefined || !raw.startsWith('<'))) {
        parent.text += cdata ?? decodeXml(raw);
      }
      continue;
    }
    if (closing) {
      if (parent.name !== name) throw new Error('Tệp DASH không hợp lệ.');
      stack.pop();
      continue;
    }

    if (name === 'ContentProtection') {
      for (let i = stack.length - 1; i > 0; i--) {
        const owner = stack[i];
        if (owner.name === 'Representation' || owner.name === 'AdaptationSet') {
          owner.isProtected = true;
          break;
        }
      }
    }

    const attrs: Attributes = Object.create(null);
    for (const [, key, doubleQuoted, singleQuoted] of body.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attrs[key] = decodeXml(doubleQuoted ?? singleQuoted);
    }
    const node: XmlNode = { name, attrs, children: [], text: '' };
    parent.children.push(node);
    if (!body.endsWith('/')) stack.push(node);
  }
  const mpd = child(root, 'MPD');
  if (!mpd || stack.length !== 1) throw new Error('Tệp DASH không hợp lệ.');
  return mpd;
}

function durationSeconds(value?: string): number | undefined {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(value ?? '');
  if (!match) return undefined;
  const [, days = '0', hours = '0', minutes = '0', seconds = '0'] = match;
  return Number(days) * 86400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

interface Scope {
  baseUrl: string;
  hasBase?: boolean;
  source?: XmlNode;
}

function resolveScope(node: XmlNode, parent: Scope): Scope {
  const base = child(node, 'BaseURL')?.text.trim();
  const baseUrl = base ? new URL(base, parent.baseUrl).href : parent.baseUrl;
  const hasBase = Boolean(base || parent.hasBase);
  const source = node.children.find(item => item.name === 'SegmentTemplate' || item.name === 'SegmentList');
  const inherited = parent.source;
  if (!source) return { baseUrl, hasBase, source: inherited };
  if (!inherited || inherited.name !== source.name) return { baseUrl, hasBase, source };

  const overrides = new Set(source.children.map(item => item.name));
  return {
    baseUrl,
    hasBase,
    source: {
      ...source,
      attrs: { ...inherited.attrs, ...source.attrs },
      children: [...source.children, ...inherited.children.filter(item => !overrides.has(item.name))]
    }
  };
}

interface TemplateValues {
  RepresentationID: string;
  Bandwidth: number;
  Number: number;
  Time: number;
}

function templateUrl(template: string, values: TemplateValues, baseUrl: string): string {
  const uri = template.replace(/\$\$|\$(RepresentationID|Bandwidth|Number|Time)(?:%0(\d+)d)?\$/g, (token: string, key: keyof TemplateValues, width?: string) => {
    if (token === '$$') return '$';
    return String(values[key]).padStart(Math.min(Number(width ?? 0), 64), '0');
  });
  return new URL(uri, baseUrl).href;
}

function expandTemplate(track: DashTrack, template: XmlNode, baseUrl: string, seconds: number | undefined, limit: number): void {
  const { initialization, media, startNumber, endNumber, timescale, presentationTimeOffset, duration } = template.attrs;
  const offset = Number(presentationTimeOffset ?? 0);
  const timeline = child(template, 'SegmentTimeline');
  const values: TemplateValues = {
    RepresentationID: track.id,
    Bandwidth: track.bandwidth,
    Number: Number(startNumber ?? 1),
    Time: timeline ? Number(child(timeline, 'S')?.attrs.t ?? 0) : offset
  };
  if (initialization) track.initUrl = templateUrl(initialization, values, baseUrl);
  if (!media || limit === 0) return;

  const ticks = seconds === undefined ? undefined : seconds * Number(timescale ?? 1);
  const count = endNumber === undefined ? limit : Math.min(limit, Number(endNumber) - values.Number + 1);
  const entries = timeline?.children.filter(item => item.name === 'S');
  const urls = track.segmentUrls;

  const append = (repetitions: number, step: number) => {
    const remaining = Math.min(repetitions, count - urls.length);
    for (let i = 0; i < remaining; i++) {
      urls.push(templateUrl(media, values, baseUrl));
      values.Number++;
      values.Time += step;
    }
  };

  if (!entries) {
    const step = Number(duration ?? 0);
    const total = ticks !== undefined && step > 0 ? Math.ceil(ticks / step) : 1;
    append(endNumber === undefined ? total : count, step);
    return;
  }

  const periodEnd = ticks === undefined ? undefined : offset + ticks;
  for (let index = 0; index < entries.length && urls.length < count; index++) {
    const { t, d, r } = entries[index].attrs;
    const step = Number(d);
    if (!Number.isSafeInteger(step) || step <= 0) continue;
    if (t !== undefined) values.Time = Number(t);
    const repeat = Number(r ?? 0);
    if (repeat < 0) {
      const nextStart = entries[index + 1]?.attrs.t;
      const end = nextStart === undefined ? periodEnd : Number(nextStart);
      const total = end === undefined ? (endNumber === undefined ? 1 : count) : Math.ceil((end - values.Time) / step);
      append(total, step);
    } else {
      append(repeat + 1, step);
    }
  }
}

function resolveSegments(track: DashTrack, scope: Scope, seconds: number | undefined, limit: number): void {
  const { source, baseUrl } = scope;
  if (!source) {
    if (limit > 0 && scope.hasBase) track.segmentUrls.push(baseUrl);
    return;
  }
  if (source.name === 'SegmentTemplate') {
    expandTemplate(track, source, baseUrl, seconds, limit);
    return;
  }

  const init = child(source, 'Initialization')?.attrs.sourceURL;
  if (init) track.initUrl = new URL(init, baseUrl).href;
  for (const item of source.children) {
    if (track.segmentUrls.length >= limit) break;
    if (item.name === 'SegmentURL' && item.attrs.media) {
      track.segmentUrls.push(new URL(item.attrs.media, baseUrl).href);
    }
  }
}

function parseTrack(set: XmlNode, representation: XmlNode, fallbackId: string): DashTrack | undefined {
  const attrs = { ...set.attrs, ...representation.attrs };
  const type = attrs.contentType ?? child(set, 'ContentComponent')?.attrs.contentType ?? attrs.mimeType?.split('/')[0];
  if (type && type !== 'video' && type !== 'audio' && type !== 'application') return;
  const kind = type === 'audio' || (type !== 'video' && !attrs.height && /^(mp4a|opus|ac-3|ec-3|vorbis|flac)/i.test(attrs.codecs ?? '')) ? 'audio' : 'video';
  const bandwidth = Number(attrs.bandwidth) || 0;
  const height = attrs.height ? Number(attrs.height) : undefined;
  const language = attrs.lang ?? attrs['xml:lang'];
  const rate = `${Math.round(bandwidth / 1000)} kbps`;
  return {
    id: representation.attrs.id ?? fallbackId,
    kind,
    mimeType: attrs.mimeType ?? `${kind}/mp4`,
    codecs: attrs.codecs,
    bandwidth,
    width: attrs.width ? Number(attrs.width) : undefined,
    height,
    language,
    segmentUrls: [],
    isProtected: Boolean(set.isProtected || representation.isProtected),
    label: kind === 'video' && height ? `${height}p` : language ? `${language} · ${rate}` : rate
  };
}

export function parseDashManifest(xml: string, baseUrl: string): DashManifest {
  const mpd = parseXml(xml);
  const root = resolveScope(mpd, { baseUrl });
  const duration = durationSeconds(mpd.attrs.mediaPresentationDuration);
  const periods = mpd.children.filter(node => node.name === 'Period');
  if (!periods.length) periods.push(mpd);
  const tracks: DashTrack[] = [];
  let hasProtectedContent = false;
  let remaining = MAX_SEGMENTS;
  let start = 0;

  for (const [index, period] of periods.entries()) {
    const periodScope = period === mpd ? root : resolveScope(period, root);
    start = durationSeconds(period.attrs.start) ?? start;
    const end = durationSeconds(periods[index + 1]?.attrs.start) ?? duration;
    const seconds = durationSeconds(period.attrs.duration) ?? (end === undefined ? undefined : end - start);
    start += seconds ?? 0;

    for (const set of period.children) {
      if (set.name !== 'AdaptationSet') continue;
      const setScope = resolveScope(set, periodScope);
      hasProtectedContent ||= Boolean(set.isProtected);
      for (const representation of set.children) {
        if (representation.name !== 'Representation') continue;
        hasProtectedContent ||= Boolean(representation.isProtected);
        const track = parseTrack(set, representation, String(tracks.length + 1));
        if (!track) continue;
        resolveSegments(track, resolveScope(representation, setScope), seconds, remaining);
        remaining -= track.segmentUrls.length;
        tracks.push(track);
      }
    }
  }

  tracks.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'video' ? -1 : 1;
    if (a.kind === 'audio') return 0;
    return (b.height ?? 0) - (a.height ?? 0) || b.bandwidth - a.bandwidth;
  });
  return { tracks, hasProtectedContent };
}
