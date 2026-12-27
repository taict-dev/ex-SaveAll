import { socialSites } from '../src/adapters/social';
import { SHARED_PLATFORM_ADAPTERS } from '../src/adapters/platforms';
import { postFiles, postDate } from '../src/core/post-batch';
import { isThreadsHost } from '../src/core/threads-extractor';
import { isRedditHost } from '../src/core/reddit-extractor';
import { requestReddit } from '../src/core/reddit-picker';
import { isBilibiliHost, isDouyinHost, type PickMedia } from '../src/core/bilibili-douyin-extractor';
import { getRegisteredAdapters } from '../src/adapters/registry';
import { backgroundUrls, bestImage, httpUrl, isProgressiveMp4, nativeSources } from '../src/core/generic-media';
import { findGoogleLandingPage, resolveSearchImage } from '../src/core/search-image-extractor';
import { companionCheckRequest, companionDownloadRequest, pickFullPlayer } from '#full-adapters';
import { isTikTokHost, type TikTokMedia } from '../src/core/tiktok-extractor';
import { instagramTarget, requestInstagram } from '../src/core/ig-picker';
import { isInstagramHost } from '../src/core/ig-extractor';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { extractFacebookVideoId, extractPosterToken, isFacebookHost, type FacebookExtractedMedia } from '../src/core/fb-extractor';
import { isXHost } from '../src/core/x-extractor';
import { tweetTitle, xStreams } from '../src/core/x-picker';
import { isPinterestHost } from '../src/core/pinterest-extractor';
import { pickProduct } from '../src/core/shopee-lazada-picker';
import { resolvePin, selectedPin } from '../src/core/pinterest-picker';
import { rewriteToMaxRes } from '../src/core/max-res-rewriter';
import { buildCanonicalMediaKey, classifyMediaKind, deriveVariantLabel, sanitizeFilename, stripByteRangeParams } from '../src/core/media-resolver';
import type { MediaKind, RuntimeRequest } from '../src/core/types';
import type { TabStateResponse } from '../src/core/types';

type PickedMedia = {
  kind: Extract<MediaKind, 'image' | 'video' | 'audio'>;
  title: string;
  url?: string;
  audioUrl?: string;
  extractAudio?: boolean;
  isThumbnail?: boolean;
  companionQuality?: 'best' | 'audio' | `${number}`;
  preview?: string;
  resolution: string;
  duration?: number;
  sizeBytes?: number;
  qualityRank?: number;
  orderByBitrate?: boolean;
};

type ZipRequest = Extract<RuntimeRequest, { type: 'QUICK_DOWNLOAD_ZIP' }>;
type MuxRequest = Extract<RuntimeRequest, { type: 'QUICK_DOWNLOAD_MUX' }>;
type DownloadRequest =
  | Extract<RuntimeRequest, { type: 'QUEUE_POST' }>
  | ZipRequest
  | MuxRequest
  | Extract<RuntimeRequest, { type: 'QUICK_DOWNLOAD_AUDIO' }>
  | Extract<RuntimeRequest, { type: 'QUICK_CONVERT_IMAGE' }>
  | Extract<RuntimeRequest, { type: 'QUICK_DOWNLOAD' }>
  | ReturnType<typeof companionDownloadRequest>;

const minPickSize = 80;
const onReddit = isRedditHost(location.hostname);
const onThreads = isThreadsHost(location.hostname);
const playbackSite = isBilibiliHost(location.hostname) || isDouyinHost(location.hostname);
const adapter = getRegisteredAdapters().find(adapter => adapter.matches(location.href));
const site = socialSites.find(([, , domain]) => location.hostname === domain || location.hostname.endsWith('.' + domain));
const genericSite = Boolean(site) || adapter?.id === 'generic';

const postSelector = [site?.[3], 'article', '[role="article"]', 'shreddit-post', '[data-testid="tweet"]'].filter(Boolean).join(',');

function postContext(element: Element) {
  const root = element.closest(postSelector);
  const meta = SHARED_PLATFORM_ADAPTERS.find(item => item.matches(location.href))?.extractMeta?.(location.href);
  const pagePost = !root && meta?.postId;
  const scope = root ?? (pagePost ? document : element);
  const own = (selector: string) => Array.from(scope.querySelectorAll(selector))
    .find(node => node.closest(postSelector) === root);
  const author = own('[rel="author"], [itemprop="author"], [data-testid="User-Name"], .author-name, .display-name')?.textContent?.trim()
    || (pagePost ? meta.author || document.querySelector<HTMLMetaElement>('meta[name="author"]')?.content : undefined);
  const date = postDate(own('time[datetime]')?.getAttribute('datetime')
    ?? (pagePost ? document.querySelector<HTMLMetaElement>('meta[property="article:published_time"]')?.content : undefined));
  return { root, info: { author: author?.slice(0, 80), date, platform: meta?.platform ?? location.hostname.replace(/^www\./, '').split('.')[0] } };
}
const onX = isXHost(location.hostname);

function formatSize(bytes?: number): string {
  if (bytes === undefined || !Number.isSafeInteger(bytes) || bytes < 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 ** 2) return Math.round(bytes / 1024) + ' KB';
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  return (bytes / 1024 ** 3).toFixed(1) + ' GB';
}

function formatDuration(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

function backgrounds(element: Element) {
  return backgroundUrls(getComputedStyle(element).backgroundImage, element.baseURI);
}

function dimensions(element: Element) {
  if (element instanceof HTMLImageElement && element.naturalWidth) {
    return { width: element.naturalWidth, height: element.naturalHeight };
  }
  if (element instanceof HTMLVideoElement && element.videoWidth) {
    return { width: element.videoWidth, height: element.videoHeight };
  }
  const rect = element.getBoundingClientRect();
  return { width: Math.round(rect.width), height: Math.round(rect.height) };
}

function photo(url: string, title: string, resolution: string): PickedMedia {
  const { url: downloadUrl, rewritten } = rewriteToMaxRes(url);
  return {
    kind: 'image', url: downloadUrl, preview: url, title: title || 'image',
    resolution: rewritten ? resolution + ' → max' : resolution,
  };
}

function* mediaOn(element: Element, minSize = 0): Generator<PickedMedia, void> {
  if (element instanceof HTMLImageElement) {
    const rect = element.getBoundingClientRect();
    if (rect.width >= minSize && rect.height >= minSize) {
      const url = bestImage(element);
      const upgraded = resolveSearchImage(element, location.href);
      if (upgraded && upgraded.url !== url) {
        const title = upgraded.title || (onX && tweetTitle(element)) || element.alt || 'image';
        const resolution = upgraded.width && upgraded.height ? `${upgraded.width}×${upgraded.height}` : deriveVariantLabel(dimensions(element));
        yield { kind: 'image', title, url: upgraded.url, preview: upgraded.preview ?? url, resolution };
      }
      if (url) yield photo(url, (onX && tweetTitle(element)) || element.alt, deriveVariantLabel(dimensions(element)));
    }
  } else if (element instanceof HTMLVideoElement) {
    if (element.mediaKeys) return;
    const poster = httpUrl(element.getAttribute('poster'));
    const preview = findVideoPreview(element);
    const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : undefined;
    const video = {
      kind: 'video' as const,
      title: element.title || element.getAttribute('aria-label') || 'video',
      preview,
      duration,
      resolution: deriveVariantLabel(dimensions(element)),
    };
    if (onX) {
      yield video;
      return;
    }
    const sources = nativeSources(element, element.querySelectorAll(':scope > source'), element.baseURI);
    if (!sources.size || (!genericSite && element.currentSrc.startsWith('blob:'))) yield video;
    for (const [url, type] of sources) {
      yield { ...video, url };
      if (genericSite && !element.mediaKeys && isProgressiveMp4(url, type)) {
        yield { ...video, kind: 'audio', url, extractAudio: true, resolution: 'Video Audio (M4A)' };
      }
    }
    if (poster) yield photo(poster, 'poster', video.resolution);
  } else if (element instanceof HTMLAudioElement) {
    const sources = nativeSources(element, element.querySelectorAll(':scope > source'), element.baseURI);
    const title = element.title || element.getAttribute('aria-label') || 'audio';
    const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : undefined;
    for (const [url, mimeType] of sources) {
      yield { kind: 'audio', title, url, duration, resolution: deriveVariantLabel({ mimeType }) };
    }
  }
  for (const url of backgrounds(element)) {
    const rect = element.getBoundingClientRect();
    if (rect.width < minSize || rect.height < minSize) break;
    yield photo(url, (onX && tweetTitle(element)) || 'image', deriveVariantLabel(dimensions(element)));
  }
}

function pageRoot(element: Element) {
  return element === document.body || element === document.documentElement;
}

function* scanSelection(element: Element): Generator<PickedMedia, void> {
  yield* mediaOn(element, genericSite ? 0 : minPickSize);
  for (const child of element.querySelectorAll('*')) yield* mediaOn(child, minPickSize);
}

function describe(element: Element) {
  const name = element.localName;
  if (pageRoot(element)) return 'Pick a smaller element';
  const item = mediaOn(element, genericSite ? 0 : minPickSize).next().value;
  if (item) return name + ' · ' + item.resolution;
  const photos = element.getElementsByTagName('img').length;
  const videos = element.getElementsByTagName('video').length;
  const audio = element.getElementsByTagName('audio').length;
  const counts = [audio && audio + ' audio', photos && photos + (photos === 1 ? ' photo' : ' photos'), videos && videos + (videos === 1 ? ' video' : ' videos')];
  return [name, counts.filter(Boolean).join(', ')].filter(Boolean).join(' · ');
}

function quickRequest({ kind, title }: PickedMedia, url: string): Extract<RuntimeRequest, { type: 'QUICK_DOWNLOAD' }> {
  return { type: 'QUICK_DOWNLOAD', url, kind, title, referrer: location.href };
}

function zipFilename(item: PickedMedia, url: string, index: number) {
  const suffix = new URL(url).pathname.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? (item.kind === 'image' ? '.jpg' : item.kind === 'audio' ? '.mp3' : '.mp4');
  const title = item.title.toLowerCase().endsWith(suffix.toLowerCase()) ? item.title : item.title + suffix;
  return sanitizeFilename(index + '-' + title);
}

const styles = `
  :host {
    all: initial !important;
    position: fixed !important;
    inset: 0 !important;
    z-index: 2147483647 !important;
    pointer-events: none !important;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  .overlay {
    --primary: #087568;
    --focus: #0865df;
    --muted: #526273;
    --line: #dfe5ea;
    --surface: #fff;
    --subtle: #f3f6f8;
    --shadow: 0 4px 22px #132e4933, 0 1px 4px #132e4926;
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    color: #192733;
    font: 13px/1.4 system-ui, sans-serif;
    direction: ltr;
    text-align: left;
  }
  button, .card { pointer-events: auto; }
  button {
    border: 1px solid var(--line);
    background: var(--surface);
    color: inherit;
    font: inherit;
    font-weight: 600;
    padding: 6px 10px;
    border-radius: 8px;
    cursor: pointer;
  }
  button:hover { background: var(--subtle); }
  button:disabled { opacity: .65; cursor: progress; }
  button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .quick, .zip { color: white; background: var(--primary); border-color: transparent; }
  .quick:hover, .zip:hover { background: #075c52; }
  .quick {
    position: absolute;
    border-radius: 99px;
    box-shadow: var(--shadow);
    white-space: nowrap;
    transform: translateX(-100%);
  }
  .highlight {
    position: absolute;
    border: 2px solid var(--focus);
    background: #0865df12;
    box-shadow: inset 0 0 0 1px #ffffffb3;
  }
  .badge, .notice {
    position: absolute;
    padding: 4px 8px;
    border-radius: 6px;
    color: white;
    box-shadow: var(--shadow);
  }
  .badge {
    background: var(--focus);
    font-size: 12px;
    font-weight: 600;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .notice { bottom: 20px; left: 50%; transform: translateX(-50%); background: #192733; }
  .card {
    position: absolute;
    top: 16px;
    right: 16px;
    width: min(356px, 100% - 32px);
    max-height: min(540px, 100% - 32px);
    display: flex;
    flex-direction: column;
    background: var(--surface);
    box-shadow: var(--shadow);
    border: 1px solid var(--line);
    border-radius: 14px;
    overflow: hidden;
  }
  header, .item, .info { display: flex; align-items: center; gap: 8px; }
  header { justify-content: space-between; padding: 8px 12px; border-bottom: 1px solid var(--line); }
  .close { padding: 0; width: 28px; height: 28px; font-size: 19px; border: 0; }
  .list { overflow: auto; overscroll-behavior: contain; padding: 4px 12px; }
  .item { padding: 8px 0; }
  .item-actions { flex: none; display: inline-flex; flex-direction: column; align-items: stretch; gap: 4px; }
  .item-sub { display: inline-flex; gap: 4px; }
  .item-sub button { flex: 1; padding: 3px 6px; font-size: 10.5px; }
  .item + .item { border-top: 1px solid var(--line); }
  .preview { width: 52px; height: 46px; border-radius: 6px; object-fit: cover; background: var(--subtle); display: grid; place-items: center; }
  .details { flex: 1; min-width: 0; }
  .title { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; margin-bottom: 3px; }
  .info, .hint { color: var(--muted); font-size: 12px; }
  .info { flex-wrap: wrap; row-gap: 2px; }
  .size { white-space: nowrap; }
  .size:empty { display: none; }
  .kind { padding: 1px 4px; background: var(--subtle); color: #235fa7; border-radius: 4px; font-size: 10px; }
  .video { color: #5348ad; }
  .hint { margin: 8px 0; }
  .zip { margin: 8px 12px 12px; }
`;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function button(label: string, className = '') {
  const control = node('button', className, label);
  control.type = 'button';
  return control;
}

type Download = (control: HTMLButtonElement, request: DownloadRequest) => void;

const mediaLabels = {
  image: { badge: 'Image', placeholder: 'Image' },
  video: { badge: 'Video', placeholder: '▶' },
  audio: { badge: 'Audio', placeholder: '♪' },
};

function sortStreams(list: HTMLElement) {
  const rows = Array.from(list.querySelectorAll<HTMLElement>(':scope > .item'));
  rows.sort(({ dataset: a }, { dataset: b }) => {
    if (a.kind !== b.kind) return a.kind === 'video' ? -1 : 1;
    if (a.orderByBitrate && b.orderByBitrate) return Number(a.qualityRank) - Number(b.qualityRank);
    // Keep muxed Download (Video + Audio) (-1) and progressive MP4 (0,1) above DASH-only tracks (2).
    const aTier = Number(a.qualityRank) < 0 ? 0 : Number(a.qualityRank) <= 1 ? 1 : 2;
    const bTier = Number(b.qualityRank) < 0 ? 0 : Number(b.qualityRank) <= 1 ? 1 : 2;
    if (aTier !== bTier) return aTier - bTier;
    return Number(b.sizeBytes) - Number(a.sizeBytes) || Number(a.qualityRank) - Number(b.qualityRank);
  });
  rows.forEach((row, index) => {
    if (row !== list.children[index]) list.insertBefore(row, list.children.item(index));
  });
}

function captureVideoThumbnail(video: HTMLVideoElement): string | undefined {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return undefined;
  try {
    const scale = Math.min(1, 96 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    return dataUrl.startsWith('data:image/') ? dataUrl : undefined;
  } catch {
    return undefined;
  }
}

function findVideoPreview(video: HTMLVideoElement): string | undefined {
  const poster = httpUrl(video.getAttribute('poster'));
  if (poster) return poster;
  const videoRect = video.getBoundingClientRect();
  const maxArea = videoRect.width > 0 && videoRect.height > 0 ? videoRect.width * videoRect.height * 3 : Infinity;
  let container = video.parentElement;
  for (let depth = 0; container && !pageRoot(container) && depth < 3; depth++) {
    const rect = container.getBoundingClientRect();
    if (rect.width * rect.height > maxArea) break;
    const image = largestVisible(container.querySelectorAll('img'), minPickSize);
    if (image) {
      const url = bestImage(image);
      if (url) return url;
    }
    for (const bg of backgrounds(container)) return bg;
    container = container.parentElement;
  }
  return captureVideoThumbnail(video);
}

function mediaRow(item: PickedMedia, download: Download) {
  const row = node('div', 'item');
  row.dataset.kind = item.kind;
  if (item.orderByBitrate) row.dataset.orderByBitrate = 'true';
  row.dataset.qualityRank = String(item.qualityRank ?? 2);
  row.dataset.sizeBytes = String(item.sizeBytes ?? -1);
  const label = mediaLabels[item.kind];
  const placeholder = node('span', 'preview', label.placeholder);
  if (item.preview) {
    const thumbnail = node('img', 'preview');
    thumbnail.alt = '';
    thumbnail.onerror = () => thumbnail.replaceWith(placeholder);
    thumbnail.src = item.preview;
    row.append(thumbnail);
  } else if (item.kind === 'video' && item.url && /^https?:\/\//i.test(item.url)) {
    const thumbnail = node('video', 'preview');
    thumbnail.muted = true;
    thumbnail.playsInline = true;
    thumbnail.preload = 'metadata';
    thumbnail.onerror = () => thumbnail.replaceWith(placeholder);
    const hash = item.url.includes('#') ? '' : '#t=0.1';
    thumbnail.src = item.url + hash;
    row.append(thumbnail);
  } else {
    row.append(placeholder);
  }
  const info = node('div', 'info');
  const durationText = formatDuration(item.duration);
  const sizeNode = node('span', 'size', formatSize(item.sizeBytes));
  const badgeText = item.kind === 'image' && (item.isThumbnail || item.title === 'poster') ? 'Thumbnail' : label.badge;
  info.append(node('strong', 'kind ' + item.kind, badgeText), node('span', '', item.resolution));
  if (durationText) info.append(node('span', 'size', durationText));
  info.append(sizeNode);
  if (!item.companionQuality && item.sizeBytes === undefined && item.url && /^https?:\/\//i.test(item.url)) {
    const request: RuntimeRequest = { type: 'PROBE_MEDIA_SIZE', url: item.url };
    void chrome.runtime.sendMessage<RuntimeRequest, { sizeBytes?: number } | undefined>(request).then(response => {
      if (!sizeNode.isConnected || response?.sizeBytes === undefined) return;
      sizeNode.textContent = formatSize(response.sizeBytes);
      row.dataset.sizeBytes = String(response.sizeBytes);
      const parent = row.parentElement;
      if (parent?.classList.contains('stream-list')) sortStreams(parent);
    }).catch(() => undefined);
  }
  const details = node('div', 'details');
  details.append(node('div', 'title', item.title), info);
  row.append(details);
  const { url, audioUrl, companionQuality } = item;
  if (__BUILD_TARGET__ === 'full' && url && companionQuality) {
    const save = button('Download');
    save.onclick = () => download(save, companionDownloadRequest(url, companionQuality));
    row.append(save);
  } else if (url && item.extractAudio) {
    const save = button('Download');
    save.onclick = () => download(save, {
      type: 'QUICK_DOWNLOAD_AUDIO',
      videoUrl: url,
      title: item.title,
      referrer: location.href,
    });
    row.append(save);
  } else if (url && audioUrl) {
    const save = button('Download');
    save.onclick = () => download(save, {
      type: 'QUICK_DOWNLOAD_MUX',
      videoUrl: url,
      audioUrl,
      title: item.title,
      referrer: location.href,
    });
    row.append(save);
  } else if (url) {
    const actions = node('div', 'item-actions');
    const save = button('Download');
    save.onclick = () => download(save, quickRequest(item, url));
    actions.append(save);
    if (item.kind === 'image' && !item.companionQuality && /^(?:https?:|data:image\/)/i.test(url)) {
      const sub = node('div', 'item-sub');
      const png = button('PNG');
      png.onclick = () => download(png, { type: 'QUICK_CONVERT_IMAGE', url, format: 'png', title: item.title, referrer: location.href });
      const jpg = button('JPG');
      jpg.onclick = () => download(jpg, { type: 'QUICK_CONVERT_IMAGE', url, format: 'jpeg', title: item.title, referrer: location.href });
      sub.append(png, jpg);
      actions.append(sub);
    } else if (item.kind === 'video' && !item.audioUrl && !item.companionQuality && /^https?:\/\//i.test(url) && !/\.(?:m3u8|mpd)(?:$|[?#])/i.test(url)) {
      const sub = node('div', 'item-sub');
      const m4a = button('M4A');
      m4a.title = 'Extract audio track (M4A)';
      m4a.onclick = () => download(m4a, { type: 'QUICK_DOWNLOAD_AUDIO', videoUrl: url, title: item.title, referrer: location.href });
      sub.append(m4a);
      actions.append(sub);
    }
    row.append(actions);
  } else {
    row.append(node('span', 'hint', 'Stream'));
  }
  return row;
}

function pickerMediaKey(kind: PickedMedia['kind'], url: string) {
  return `${kind}:${genericSite ? url : buildCanonicalMediaKey(url)}`;
}

function isVisible(element: Element) {
  return element.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
}

function largestVisible<T extends Element>(elements: Iterable<T>, minSize = 0) {
  let best: T | undefined;
  let largestArea = 0;
  for (const element of elements) {
    if (!isVisible(element)) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < minSize || rect.height < minSize) continue;
    const width = Math.min(rect.right, innerWidth) - Math.max(rect.left, 0);
    const height = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
    if (width <= 0 || height <= 0 || width * height <= largestArea) continue;
    largestArea = width * height;
    best = element;
  }
  return best;
}

function extractFacebookPostTitle(video: HTMLVideoElement): string | undefined {
  function clean(value?: string | null) {
    const text = value?.replace(/\s+/g, ' ').trim();
    if (!text || /^(?:Facebook|Follow|Like|Comment|Share|Reels|Stories|Original audio|See more)$/i.test(text)) return;
    return text.slice(0, 80).trimEnd();
  }

  const post = video.closest('[role="article"], [role="dialog"]');
  const timestamp = /^(?:[\d\s:.,/-]+(?:am|pm)?|\d+\s*(?:s|m|h|d|w|secs?|mins?|hrs?|seconds?|minutes?|hours?|days?|weeks?|months?|years?) ago|yesterday|just now)$/i;
  let container = post ?? video.parentElement;
  let caption: string | undefined;
  for (let depth = 0; container && !pageRoot(container) && depth < 10; depth++) {
    const message = clean(container.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"]')?.textContent);
    const title = message ?? clean(container.querySelector('h1, h2')?.textContent);
    if (title) return title;
    if (!caption) {
      for (const element of container.querySelectorAll('[dir="auto"]')) {
        const text = element.textContent?.trim();
        if (!text || text.length < 8 || text.length > 160 || timestamp.test(text)) continue;
        caption = clean(text);
        if (caption) break;
      }
    }
    if (post) break;
    container = container.parentElement;
  }
  return caption ?? clean(video.getAttribute('aria-label')) ?? clean(video.title)
    ?? clean(document.title.replace(/^\s*\(\d+\)\s*/, '').replace(/\s+[|-]\s*Facebook\s*$/i, ''));
}

async function facebookStreams(target: Element): Promise<PickedMedia[]> {
  const videos = target instanceof HTMLVideoElement ? [target] : target.querySelectorAll('video');
  const video = videos.length > 1 ? largestVisible(videos) ?? videos[0] : videos[0];
  if (!video) return [];
  const href = video.closest<HTMLAnchorElement>('a[href]')?.href;
  const hintVideoId = (href && extractFacebookVideoId(href)) || extractFacebookVideoId(location.href);
  const poster = video.getAttribute('poster');
  const hintPoster = extractPosterToken(poster ?? '');
  const preview = findVideoPreview(video);
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
  const postTitle = extractFacebookPostTitle(video);
  const requestId = crypto.randomUUID();
  const media = await new Promise<FacebookExtractedMedia[]>(resolve => {
    function finish(entries: FacebookExtractedMedia[]) {
      window.clearTimeout(timer);
      window.removeEventListener('message', onResult);
      if (video?.getAttribute('data-downloadall-pick') === requestId) video.removeAttribute('data-downloadall-pick');
      resolve(entries);
    }
    function onResult({ source, data }: MessageEvent) {
      if (source !== window || data?.source !== 'downloadall-main' || data?.type !== 'RESOLVE_FB_VIDEO_RESULT' || data.requestId !== requestId) return;
      finish(Array.isArray(data.media) ? data.media : []);
    }
    const timer = window.setTimeout(() => finish([]), 900);
    try {
      video.setAttribute('data-downloadall-pick', requestId);
      window.addEventListener('message', onResult);
      window.postMessage({ source: 'downloadall-picker', type: 'RESOLVE_FB_VIDEO', requestId, videoId: hintVideoId, posterToken: hintPoster }, '*');
    } catch {
      finish([]);
    }
  });

  const dashAudio = media.find(entry => entry?.kind === 'audio' && typeof entry.url === 'string' && /^https?:\/\//i.test(entry.url));
  const dashAudioUrl = dashAudio ? httpUrl(dashAudio.url) : undefined;
  const streams: PickedMedia[] = [];
  for (const entry of media) {
    if ((entry?.kind !== 'video' && entry?.kind !== 'audio') || typeof entry.url !== 'string' || !/^https?:\/\//i.test(entry.url)) continue;
    const url = httpUrl(entry.url);
    if (!url) continue;
    const label = typeof entry.label === 'string' ? entry.label : '';
    const tier = label.match(/\b(HD|SD)\b/i)?.[1]?.toUpperCase();
    const height = entry.height || Number(label.match(/\b(\d{3,4})p\b/i)?.[1] ?? 0);
    const fallbackLabel = entry.kind === 'audio' ? 'Audio' : tier ? tier + ' MP4' : height ? height + 'p' : 'MP4';
    const baseResolution = entry.width && entry.height ? `${entry.width}×${entry.height}` : label;
    const shouldMux = entry.kind === 'video' && entry.quality === 'DASH' && Boolean(dashAudioUrl);
    streams.push({
      url,
      ...(shouldMux && dashAudioUrl && { audioUrl: dashAudioUrl }),
      kind: entry.kind,
      preview,
      duration,
      title: postTitle ?? 'Facebook ' + fallbackLabel,
      resolution: shouldMux ? `${baseResolution} · Video + Audio` : baseResolution,
      qualityRank: shouldMux ? -1 : tier === 'HD' ? 0 : tier === 'SD' ? 1 : 2,
    });
  }
  return streams;
}

async function capturedVideos(tabId: number | undefined, target?: Element): Promise<PickedMedia[]> {
  try {
    const request: RuntimeRequest = { type: 'GET_TAB_STATE', tabId: tabId ?? -1 };
    const state = await chrome.runtime.sendMessage<RuntimeRequest, TabStateResponse | undefined>(request);
    if (!state?.items || (tabId !== undefined && state.tabId !== tabId)) return [];
    const videos = target instanceof HTMLVideoElement ? [target] : target?.querySelectorAll('video') ?? [];
    const activeVideo = videos.length > 1 ? largestVisible(videos) ?? videos[0] : videos[0];
    const preview = activeVideo ? findVideoPreview(activeVideo) : undefined;
    const duration = activeVideo && Number.isFinite(activeVideo.duration) && activeVideo.duration > 0
      ? activeVideo.duration
      : undefined;
    const streams = new Map<string, PickedMedia>();
    for (const item of state.items) {
      for (const variant of item.variants) {
        const source = httpUrl(variant.url);
        if (!source || variant.isBlob) continue;
        const url = stripByteRangeParams(source);
        let kind = item.kind === 'video' || item.kind === 'audio' ? item.kind : classifyMediaKind(url, variant.mimeType);
        if (/^audio\/mp4\b/i.test(variant.mimeType ?? '')) kind = 'audio';
        if (kind !== 'video' && kind !== 'audio') continue;
        const key = pickerMediaKey(kind, url);
        const previous = streams.get(key);
        if (previous && (previous.sizeBytes ?? -1) >= (variant.sizeBytes ?? -1)) continue;
        streams.set(key, {
          url, kind, preview, duration, title: item.title || kind,
          resolution: deriveVariantLabel(variant), sizeBytes: variant.sizeBytes,
        });
      }
    }
    return [...streams.values()];
  } catch {
    return [];
  }
}

function playbackSelection(target: Element): PickedMedia[] {
  const video = target instanceof HTMLVideoElement ? target : largestVisible(target.querySelectorAll('video'));
  const element = video ?? target;
  element.removeAttribute('data-saveall-result');
  element.dispatchEvent(new Event(playbackSite ? 'saveall-playback-pick' : 'saveall-tiktok-pick', { bubbles: true }));
  const result = element.getAttribute('data-saveall-result');
  if (!result) return [];
  element.removeAttribute('data-saveall-result');
  try {
    const items: (TikTokMedia & Pick<PickMedia, 'audioUrl'>)[] = JSON.parse(result);
    return items.filter(item => ['video', 'image', 'audio'].includes(item.kind) && typeof item.title === 'string' && typeof item.url === 'string' && /^https?:\/\//i.test(item.url) && httpUrl(item.url))
      .map(item => ({
        kind: item.kind, title: item.title, url: item.url,
        audioUrl: isBilibiliHost(location.hostname) && item.kind === 'video' && /^https?:\/\//i.test(item.audioUrl ?? '') ? httpUrl(item.audioUrl) : undefined,
        preview: httpUrl(item.preview) ?? (video ? findVideoPreview(video) : undefined),
        duration: item.duration ?? (item.kind === 'video' ? video?.duration : undefined),
        resolution: deriveVariantLabel(item) + (item.audioUrl ? ' · Video + Audio' : ''),
      }));
  } catch {
    return [];
  }
}

async function populatePinterest(list: HTMLElement, target: Element, download: Download, id?: string) {
  const video = target instanceof HTMLVideoElement ? target : target.querySelector('video');
  const image = target instanceof HTMLImageElement ? target : target.querySelector('img');
  const preview = video ? findVideoPreview(video) : image ? bestImage(image) : undefined;
  const loading = node('p', 'hint', 'Looking for this Pin…');
  list.append(loading);
  const pin = id ? await resolvePin(id, !!video) : undefined;
  if (!list.isConnected) return;
  const title = pin?.title || video?.title || image?.alt || (id ? 'Pin ' + id : document.title);
  if (pin && (!video || pin.kind === 'video')) {
    list.replaceChildren(mediaRow({
      kind: pin.kind, url: pin.url, title, resolution: deriveVariantLabel(pin),
      preview: pin.preview ?? preview, duration: pin.duration ?? video?.duration,
    }, download));
    return;
  }
  const candidates = [...mediaOn(video ?? image ?? target)];
  const direct = candidates.find(item => item.url && (!video || item.kind === 'video')) ?? candidates[0];
  if (direct) list.replaceChildren(mediaRow({ ...direct, title }, download));
  else loading.textContent = 'Could not find media for this Pin.';
}

function populateCard(list: HTMLElement, target: Element, download: Download, tabId?: number) {
  const entries: ZipRequest['entries'] = [];
  const seen = new Set<string>();
  if (isPinterestHost(location.href)) {
    const id = selectedPin(target);
    if (id || target.matches('video, img')) {
      void populatePinterest(list, target, download, id);
      return entries;
    }
  }
  const placeholders: HTMLElement[] = [];
  function add(item: PickedMedia, container = list) {
    if (item.url) {
      const key = item.companionQuality
        ? `companion:${item.kind}:${item.companionQuality}:${pickerMediaKey(item.kind, item.url)}`
        : item.extractAudio
          ? `extract-audio:${pickerMediaKey('video', item.url)}`
          : item.audioUrl
            ? `mux:${pickerMediaKey(item.kind, item.url)}:${pickerMediaKey('audio', item.audioUrl)}`
            : pickerMediaKey(item.kind, item.url);
      if (seen.has(key)) return false;
      seen.add(key);
    }
    const row = mediaRow(item, download);
    if (!item.url) placeholders.push(row);
    container.append(row);
    return true;
  }
  if (__BUILD_TARGET__ === 'full') {
    const result = pickFullPlayer(target);
    if (result) {
      for (const item of result.items) add(item);
      if (result.hint) {
        const hintEl = node('p', 'hint', result.hint);
        const check = button('Check helper');
        check.style.marginLeft = '6px';
        check.onclick = async () => {
          check.disabled = true;
          check.textContent = 'Checking…';
          try {
            const res = await chrome.runtime.sendMessage<ReturnType<typeof companionCheckRequest>, { ok?: boolean; available?: boolean; version?: string; ffmpegAvailable?: boolean; error?: string }>(companionCheckRequest());
            if (!check.isConnected) return;
            if (res?.ok && res.available) {
              check.textContent = res.ffmpegAvailable ? `Ready (${res.version || 'OK'})` : 'Missing ffmpeg';
            } else {
              check.textContent = 'Not installed';
            }
          } catch {
            if (check.isConnected) check.textContent = 'Error';
          } finally {
            if (check.isConnected) check.disabled = false;
          }
        };
        hintEl.append(check);
        list.append(hintEl);
      }
      return entries;
    }
  }
  if ((onReddit || instagramTarget(target)) && (target instanceof HTMLVideoElement || target instanceof HTMLImageElement)) {
    const fallback = mediaOn(target).next().value;
    const preview = target instanceof HTMLVideoElement ? fallback?.preview : undefined;
    const pending = node('p', 'hint', 'Looking for this media…');
    list.append(pending);
    const request = onReddit ? requestReddit(target) : requestInstagram(target, preview);
    void request.then(media => {
      if (!list.isConnected) return;
      pending.remove();
      if (media) {
        add({
          ...media,
          resolution: media.width && media.height ? media.width + '×' + media.height : fallback?.resolution ?? '',
          preview: media.preview ?? preview,
          duration: media.duration ?? fallback?.duration,
        });
      } else if (fallback?.url) add(fallback);
      else list.append(node('p', 'hint', 'Could not isolate this exact media.'));
    });
    return entries;
  }
  const tiktok = isTikTokHost(location.hostname);
  const matched = tiktok || playbackSite ? playbackSelection(target) : [];
  const product = pickProduct(target, new URL(location.href));
  const selection: Iterable<PickedMedia> = product?.map(item => ({ ...item, title: document.title, resolution: '' })) ?? (matched.length ? matched : tiktok && target.querySelectorAll('[data-player-item-id], article').length > 1 ? [] : scanSelection(target));
  for (const item of selection) {
    if (matched.length) {
      list.append(mediaRow(item, download));
      if (!item.audioUrl && item.kind === 'video' && item.url && /^https?:\/\//i.test(item.url)) {
        list.append(mediaRow({
          kind: 'audio',
          title: item.title,
          url: item.url,
          extractAudio: true,
          preview: item.preview,
          duration: item.duration,
          resolution: 'Video Audio (M4A)',
        }, download));
      }
      if (item.kind === 'image' && item.url) entries.push({ url: item.url, kind: item.kind, filename: zipFilename(item, item.url, entries.length + 1) });
      continue;
    }
    if (!add(item) || !item.url || item.extractAudio) continue;
    entries.push({ url: item.url, kind: item.kind, filename: zipFilename(item, item.url, entries.length + 1) });
  }
  if (!list.childElementCount) list.append(node('p', 'hint', 'No media here. Pick a different element.'));
  if (tiktok || playbackSite) {
    if (entries.some(entry => entry.kind === 'video')) for (const row of placeholders) row.remove();
    return entries;
  }
  if (__BUILD_TARGET__ === 'full' && /(?:^|\.)google\./i.test(location.hostname)) {
    const imgEl = target instanceof HTMLImageElement ? target : target.querySelector('img');
    if (imgEl && !resolveSearchImage(imgEl, location.href)) {
      const lpage = findGoogleLandingPage(imgEl, location.href);
      if (lpage) {
        const pending = node('p', 'hint', 'Looking for full-res image…');
        list.append(pending);
        void chrome.runtime.sendMessage<RuntimeRequest, { ok: boolean; url?: string; title?: string; width?: number; height?: number } | undefined>({
          type: 'PROBE_OG_IMAGE',
          pageUrl: lpage,
        }).then(result => {
          if (!list.isConnected) return;
          pending.remove();
          if (!result?.ok || !result.url) return;
          const key = pickerMediaKey('image', result.url);
          if (seen.has(key)) return;
          seen.add(key);
          const resolution = result.width && result.height ? `${result.width}×${result.height}` : 'HD (source)';
          const row = mediaRow({
            kind: 'image',
            title: result.title || imgEl.alt || 'image',
            url: result.url,
            preview: result.url,
            resolution,
          }, download);
          list.prepend(row);
        }).catch(() => {
          if (list.isConnected) pending.remove();
        });
      }
    }
  }
  if (placeholders.length) {
    if (isPinterestHost(location.href)) return entries;
    const facebook = isFacebookHost(location.href);
    const hint = node('p', 'hint', facebook || onX ? 'Looking for this video…' : 'Looking for video/audio streams in this tab…');
    const streamList = node('div', 'stream-list');
    hint.setAttribute('role', 'status');
    list.append(hint, streamList);
    async function loadStreams(canRetry: boolean) {
      if (!list.isConnected) return;
      const streams = facebook ? await facebookStreams(target) : onX ? await xStreams(target, findVideoPreview) : await capturedVideos(tabId, target);
      if (!list.isConnected) return;
      if (canRetry && !facebook && !streams.length) {
        window.setTimeout(() => void loadStreams(false), 1500);
        return;
      }
      if (streams.length) {
        for (const row of placeholders) row.remove();
        list.querySelector(':scope > p.hint:not([role="status"])')?.remove();
        for (const stream of streams) add(stream, streamList);
      }
      sortStreams(streamList);
      if (facebook || onX) {
        hint.textContent = streams.length
          ? 'Matched this video (sorted largest / highest quality first)'
          : 'Could not isolate this exact video — check Popup or Side Panel.';
        return;
      }
      hint.textContent = streams.length
        ? 'Captured video/audio streams from this tab'
        : 'Detected blob/stream video — check detected streams in the Popup or Side Panel.';
    }
    void loadStreams(true);
  }
  return entries;
}

export default defineContentScript({
  matches: [],
  world: 'ISOLATED',
  runAt: 'document_idle',
  main(ctx) {
    const host = document.createElement('div');
    host.id = 'downloadall-picker-host';
    if (document.getElementById(host.id)) return;
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = styles;
    const overlay = node('div', 'overlay');
    const quick = button('↓ Save', 'quick');
    const highlight = node('div', 'highlight');
    const badge = node('div', 'badge');
    const card = node('section', 'card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Picked media');
    const notice = node('div', 'notice');
    notice.setAttribute('role', 'status');
    overlay.append(quick, highlight, badge, card, notice);
    overlay.onclick = event => event.stopPropagation();
    shadow.append(style, overlay);

    let picking = false;
    let target: Element | undefined;
    let point: PointerEvent | undefined;
    let frame = 0;
    let hideTimer = 0;
    let noticeTimer = 0;
    let tabId: number | undefined;

    function cancelHide() {
      window.clearTimeout(hideTimer);
      hideTimer = 0;
    }

    function hideHover() {
      cancelHide();
      target = undefined;
      quick.hidden = highlight.hidden = badge.hidden = true;
    }

    function hideSoon() {
      if (!hideTimer && !quick.hidden) hideTimer = window.setTimeout(hideHover, 250);
    }

    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      point = undefined;
      picking = false;
      hideHover();
      window.clearTimeout(noticeTimer);
      notice.hidden = card.hidden = true;
      card.replaceChildren();
    }

    function notify(message: string) {
      window.clearTimeout(noticeTimer);
      notice.textContent = message;
      notice.hidden = false;
      noticeTimer = window.setTimeout(() => { notice.hidden = true; }, 2200);
    }

    let activeProgressControl: { button: HTMLButtonElement; label: string } | undefined;

    async function download(control: HTMLButtonElement, request: DownloadRequest) {
      const originalLabel = control.textContent ?? 'Download';
      const tracksProgress = request.type === 'QUICK_DOWNLOAD_MUX' || request.type === 'QUICK_DOWNLOAD_AUDIO';
      if (tracksProgress) {
        activeProgressControl = { button: control, label: originalLabel };
        control.textContent = '0%';
      }
      control.disabled = true;
      try {
        const response = await chrome.runtime.sendMessage<DownloadRequest, { ok?: boolean; error?: string; message?: string; job?: { tabId: number } }>(request);
        const id = response?.job?.tabId;
        if (id !== undefined && id >= 0) tabId = id;
        if (control.isConnected && !control.hidden) {
          notify(response?.ok && !response.error ? (response.message || 'Download requested') : (response?.error || 'Could not start the download. Try again.'));
        }
      } catch {
        if (control.isConnected && !control.hidden) notify('Could not reach the extension. Reload this page and try again.');
      } finally {
        if (activeProgressControl?.button === control) activeProgressControl = undefined;
        control.textContent = originalLabel;
        control.disabled = false;
      }
    }

    function openCard(element: Element) {
      reset();
      const header = node('header');
      const close = button('×', 'close');
      close.setAttribute('aria-label', 'Close');
      close.onclick = reset;
      header.append(node('strong', '', 'Picked media'), close);
      const list = node('div', 'list');
      card.append(header, list);
      const { root, info } = postContext(element);
      const picked = populateCard(list, element, (control, request) => {
        download(control, 'referrer' in request ? { ...request, info } : request);
      }, tabId);
      const files: ZipRequest['entries'] = [];
      if (root && !pickFullPlayer(element)) {
        for (const child of root.querySelectorAll('img, video, audio')) {
          if (child.closest(postSelector) !== root) continue;
          if (child.closest('header, nav, [class*="avatar" i]')) continue;
          const item = mediaOn(child, child === element ? 0 : minPickSize).next().value;
          if (!item?.url || item.audioUrl || item.extractAudio || item.companionQuality) continue;
          files.push({ url: item.url, kind: item.kind, filename: zipFilename(item, item.url, files.length + 1) });
        }
      }
      const entries = postFiles(picked, files);
      if (entries.length >= 2) {
        const zip = button('Download All (ZIP) · ' + entries.length, 'zip');
        zip.onclick = () => void download(zip, { type: 'QUICK_DOWNLOAD_ZIP', entries, info });
        card.append(zip);
      }
      if (entries.length) {
        const queue = button('Queue post (' + entries.length + ')', 'zip');
        queue.onclick = () => void download(queue, { type: 'QUEUE_POST', entries, info });
        card.append(queue);
      }
      card.hidden = false;
      close.focus({ preventScroll: true });
    }

    function mark(element: Element, rect: DOMRect) {
      if (target !== element) badge.textContent = describe(element);
      target = element;
      highlight.hidden = badge.hidden = false;
      Object.assign(highlight.style, {
        left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px',
      });
      badge.style.left = Math.max(0, Math.min(rect.left, innerWidth - badge.offsetWidth)) + 'px';
      badge.style.top = Math.max(0, rect.top >= 28 ? rect.top - 28 : rect.top + 4) + 'px';
    }

    function layersAt(x: number, y: number, fallback?: Element) {
      const selectable = (element: Element) => !host.contains(element) && !pageRoot(element);
      const layers = document.elementsFromPoint(x, y).filter(selectable);
      if (onReddit) {
        for (const layer of layers) {
          const video = layer.shadowRoot?.querySelector('video');
          if (video && storyAreaAt(video, x, y) > 0) return [video, ...layers];
        }
      }
      if (!layers.length && fallback && selectable(fallback)) layers.push(fallback);
      return layers;
    }

    function withinPickArea(element: Element) {
      const { width, height } = element.getBoundingClientRect();
      return width * height <= innerWidth * innerHeight * 1.8;
    }

    function* nearbyMedia(layers: Element[]) {
      const seen = new Set(layers);
      const top = layers[0];
      if (!top) return;
      const selector = 'img, video, audio, [style*="background"]';
      for (const container of layers) {
        if (!withinPickArea(container)) continue;
        for (const media of container.children) {
          if (seen.has(media) || !media.matches(selector)) continue;
          seen.add(media);
          yield { container, media };
        }
      }
      let container: Element | null = top;
      for (let depth = 0; container && depth <= 3 && !pageRoot(container); depth++) {
        if (withinPickArea(container)) {
          if (!seen.has(container)) {
            seen.add(container);
            yield { container, media: container };
          }
          for (const media of container.querySelectorAll(selector)) {
            if (seen.has(media)) continue;
            seen.add(media);
            yield { container, media };
          }
        }
        container = container.parentElement;
      }
    }

    function storyAreaAt(element: Element, x: number, y: number) {
      if (!isVisible(element)) return 0;
      const rect = element.getBoundingClientRect();
      if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return 0;
      if (element instanceof HTMLVideoElement) return rect.width * rect.height;
      if (element instanceof HTMLImageElement) {
        return rect.width >= minPickSize && rect.height >= minPickSize && bestImage(element) ? rect.width * rect.height : 0;
      }
      if (rect.width >= 160 && rect.height >= 160 && !backgrounds(element).next().done) return rect.width * rect.height;
      return 0;
    }

    function resolvePickTarget(x: number, y: number, fallback?: Element): Element | undefined {
      const layers = layersAt(x, y, fallback);
      // Floating Messenger chat tabs over /stories/ wrap messages in role="article" (or role="dialog").
      const inChatOverlay = layers.some(el => el.closest('[role="dialog"], [role="article"], [data-pagelet*="ChatTab"]'));
      if ((onThreads || isInstagramHost(location.hostname)) && !location.pathname.startsWith('/direct/')) {
        const chat = layers[0]?.closest('[role="log"], [role="article"], [data-pagelet*="ChatTab"], [aria-label="Chats"], [aria-label="Messages"]');
        const root = chat ?? layers[0]?.closest('article, [role="dialog"]') ?? document;
        if (chat && !layers.some(el => chat.contains(el) && el.matches('img, video'))) return layers[0];
        const underPointer = (el: Element) => {
          if (!el.matches('img,video') || !root.contains(el)) return false;
          if (storyAreaAt(el, x, y) > 0) return true;
          if (onThreads && el instanceof HTMLImageElement && layers.includes(el) && el.naturalWidth >= minPickSize && el.naturalHeight >= minPickSize) {
            const rect = el.getBoundingClientRect();
            return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom && Boolean(bestImage(el));
          }
          return false;
        };
        const direct = layers.find(underPointer);
        if (direct) return direct;
        const covered = Array.from(root.querySelectorAll('video,img')).filter(underPointer);
        if (covered.length) return covered.find(el => el instanceof HTMLVideoElement && !el.paused) ?? covered[0];
        if (chat) return layers[0];
      }
      const story = !inChatOverlay && isFacebookHost(location.href) && location.pathname.startsWith('/stories/');
      const hasMediaInside = (element: Element) => {
        if (story) return storyAreaAt(element, x, y) > 0;
        if (element instanceof HTMLMediaElement) return true;
        if (element instanceof HTMLImageElement) return !mediaOn(element, minPickSize).next().done;
        return withinPickArea(element) && !mediaOn(element, minPickSize).next().done;
      };
      if (onX || playbackSite) {
        const video = layers.find(layer => layer instanceof HTMLVideoElement);
        if (video) return video;
      }
      const direct = layers.find(layer => {
        if (genericSite && layer === layers[0] && withinPickArea(layer)) return !mediaOn(layer).next().done;
        return hasMediaInside(layer);
      });
      if (direct) return direct;
      for (const { container, media } of nearbyMedia(layers)) {
        if (hasMediaInside(media)) return story || playbackSite || isTikTokHost(location.hostname) || onX || onReddit || onThreads ? media : container;
      }
      if (story) {
        let closest: Element | undefined;
        let smallestArea = Infinity;
        for (const media of document.querySelectorAll('video, img, [style*="background"]')) {
          const area = storyAreaAt(media, x, y);
          if (area && area < smallestArea) {
            closest = media;
            smallestArea = area;
          }
        }
        if (closest) return closest;
        const active = largestVisible(document.querySelectorAll('video, img'), 160);
        if (active) return active;
      }
      const top = layers[0];
      return top && withinPickArea(top) ? top : undefined;
    }

    function* hoverTargets(x: number, y: number) {
      const layers = layersAt(x, y);
      yield* layers;
      for (const { media } of nearbyMedia(layers)) {
        const rect = media.getBoundingClientRect();
        if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) yield media;
      }
    }

    function track() {
      frame = 0;
      const event = point;
      if (!event || !card.hidden) return;
      if (picking) {
        const clicked = event.target instanceof Element ? event.target : undefined;
        const element = resolvePickTarget(event.clientX, event.clientY, clicked);
        if (!element) return hideHover();
        return mark(element, element.getBoundingClientRect());
      }
      for (const element of hoverTargets(event.clientX, event.clientY)) {
        const rect = element.getBoundingClientRect();
        if (rect.width < 160 || rect.height < 120) continue;
        if (!isVisible(element)) continue;
        if (target !== element) {
          const item = mediaOn(element).next().value;
          if (!item) continue;
          quick.textContent = item.kind === 'video' ? '↓ Video' : item.kind === 'audio' ? '↓ Audio' : '↓ Image';
          target = element;
        }
        cancelHide();
        quick.hidden = false;
        quick.style.left = Math.max(quick.offsetWidth + 8, Math.min(innerWidth, rect.right) - 8) + 'px';
        quick.style.top = Math.max(8, Math.min(rect.top + 8, innerHeight - quick.offsetHeight - 8)) + 'px';
        return;
      }
      hideSoon();
    }

    function schedule() {
      if (point && !frame) frame = requestAnimationFrame(track);
    }

    function onViewportChange(event: Event) {
      if (event.target === host || !card.hidden) return;
      if (point) schedule();
      else hideHover();
    }

    quick.onpointerenter = () => {
      cancelHide();
      point = undefined;
    };
    quick.onpointerleave = hideSoon;
    quick.onclick = event => {
      event.preventDefault();
      if (!target) return;
      const item = mediaOn(target).next().value;
      if (!item) return hideHover();
      if (!item.url || onReddit || instagramTarget(target)) return openCard(target);
      void download(quick, { ...quickRequest(item, item.url), info: postContext(target).info });
    };

    function onMessage(message: RuntimeRequest, sender: chrome.runtime.MessageSender, reply: (response: { ok: boolean }) => void) {
      if (message?.type === 'DOWNLOAD_PROGRESS') {
        const active = activeProgressControl;
        if (active && active.button.isConnected) {
          if (message.stage === 'muxing') active.button.textContent = 'Muxing…';
          else if (message.stage === 'extracting') active.button.textContent = 'Extracting…';
          else if (message.stage === 'downloading' && typeof message.percent === 'number') active.button.textContent = `${message.percent}%`;
          else if (message.stage === 'done') active.button.textContent = 'Saving…';
        }
        return false;
      }
      if (message?.type !== 'START_PICKER' && message?.type !== 'STOP_PICKER') return false;
      reset();
      if (message.type === 'START_PICKER') {
        const id = 'tabId' in message ? message.tabId : sender.tab?.id;
        if (typeof id === 'number' && id >= 0) tabId = id;
        picking = true;
        notify('Click an element to pick media. Press Esc to cancel.');
      }
      reply({ ok: true });
      return false;
    }

    reset();
    document.documentElement.append(host);
    chrome.runtime.onMessage.addListener(onMessage);
    ctx.addEventListener(window, 'pointermove', event => {
      if (!card.hidden || event.target === host) return;
      point = event;
      schedule();
    }, { capture: true, passive: true });
    ctx.addEventListener(window, 'pointerout', event => {
      if (event.relatedTarget) return;
      point = undefined;
      if (picking) hideHover();
      else hideSoon();
    }, { capture: true, passive: true });
    ctx.addEventListener(window, 'scroll', onViewportChange, { capture: true, passive: true });
    ctx.addEventListener(window, 'resize', onViewportChange);
    ctx.addEventListener(window, 'click', event => {
      if (!picking || event.target === host) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      const clicked = event.target instanceof Element ? event.target : undefined;
      const element = resolvePickTarget(event.clientX, event.clientY, clicked);
      if (!element) {
        notify('Pick a smaller element. Press Esc to cancel.');
        return;
      }
      openCard(element);
    }, { capture: true });
    let lastCtrlTap = 0;
    let ctrlDirty = false;
    ctx.addEventListener(window, 'keydown', event => {
      if (event.key === 'Control') {
        if (event.repeat || event.altKey || event.metaKey || event.shiftKey) ctrlDirty = true;
        return;
      }
      ctrlDirty = true;
      if (event.key !== 'Escape' || (!picking && card.hidden)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      reset();
    }, { capture: true });
    ctx.addEventListener(window, 'keyup', event => {
      if (event.key !== 'Control') return;
      if (ctrlDirty || event.altKey || event.metaKey || event.shiftKey) {
        lastCtrlTap = 0;
        ctrlDirty = false;
        return;
      }
      const now = Date.now();
      if (lastCtrlTap > 0 && now - lastCtrlTap <= 380) {
        lastCtrlTap = 0;
        if (picking) {
          reset();
        } else {
          reset();
          picking = true;
          notify('Click an element to pick media. Press Esc to cancel.');
        }
      } else {
        lastCtrlTap = now;
      }
    }, { capture: true });
    ctx.addEventListener(window, 'blur', () => {
      lastCtrlTap = 0;
      ctrlDirty = false;
    });
    ctx.onInvalidated(() => {
      chrome.runtime.onMessage.removeListener(onMessage);
      reset();
      host.remove();
    });
  },
});
