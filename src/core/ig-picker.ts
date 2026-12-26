import { isThreadsHost, threadsHint } from './threads-extractor';
import { instagramHint, isInstagramHost, type InstagramMedia, type InstagramPick } from './ig-extractor';

export function instagramTarget(element: Element) {
  return (isInstagramHost(location.hostname) || isThreadsHost(location.hostname)) && !location.pathname.startsWith('/direct/')
    && !element.closest('[role="log"], [data-pagelet*="ChatTab"], [aria-label="Chats"], [aria-label="Messages"]')
    && (element instanceof HTMLVideoElement || element instanceof HTMLImageElement);
}

function pickHint(element: HTMLVideoElement | HTMLImageElement, preview?: string): InstagramPick {
  const threads = isThreadsHost(location.hostname);
  const article = element.closest(threads ? 'article, [role="article"], [data-pressable-container]' : 'article');
  const selector = threads ? 'a[href*="/post/"],a[href*="/t/"]' : 'a[href*="/p/"],a[href*="/reel/"]';
  const link = element.closest(selector) ?? article?.querySelector(selector);
  const parse = threads ? threadsHint : instagramHint;
  const current = parse(location.href);
  const linked = link instanceof HTMLAnchorElement ? parse(link.href) : {};
  const hint = current.storyId || linked.shortcode === current.shortcode ? current : linked.shortcode ? linked : article ? {} : current;
  const video = element instanceof HTMLVideoElement;
  const source = video ? element.poster || (/^https?:/.test(element.currentSrc) ? element.currentSrc : preview) : element.currentSrc || element.src;
  return { ...hint, kind: video ? 'video' : 'image', source: source && /^https?:/.test(source) ? source : undefined };
}

export function requestInstagram(element: HTMLVideoElement | HTMLImageElement, preview?: string): Promise<InstagramMedia | undefined> {
  const hint = pickHint(element, preview);
  const token = crypto.randomUUID();
  return new Promise(resolve => {
    function finish(media?: InstagramMedia) {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      if (element.dataset.saveallIg === token) delete element.dataset.saveallIg;
      resolve(media);
    }
    function receive(event: MessageEvent) {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'SAVEALL_IG_RESULT' || event.data.token !== token) return;
      const item = event.data.media;
      const valid = (url: unknown) => typeof url === 'string' && /^https:\/\/([\w-]+\.)*(cdninstagram\.com|fbcdn\.net|instagram\.com)\//i.test(url);
      if (item && item.kind === hint.kind && valid(item.url) && (!item.audioUrl || valid(item.audioUrl)) && typeof item.title === 'string') {
        if (!valid(item.preview)) delete item.preview;
        finish(item);
      } else finish();
    }
    const timer = window.setTimeout(finish, 1800);
    element.dataset.saveallIg = token;
    window.addEventListener('message', receive);
    window.postMessage({ type: 'SAVEALL_IG_PICK', token, hint }, location.origin);
  });
}
