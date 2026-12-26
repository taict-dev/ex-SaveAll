import { instagramFromText, instagramMedia, type InstagramPick } from './ig-extractor';

export function isThreadsHost(host: string) {
  return /(^|\.)threads\.(net|com)$/i.test(host);
}

export function threadsHint(href: string): InstagramPick {
  const url = new URL(href);
  if (!isThreadsHost(url.hostname)) return {};
  const shortcode = url.pathname.match(/^\/(?:@[^/]+\/)?(?:post|t)\/([\w-]+)(?:\/|$)/)?.[1];
  return shortcode ? { shortcode } : {};
}

export function threadsMedia(data: unknown) {
  return typeof data === 'string' ? instagramFromText(data, 'Threads') : instagramMedia(data, 'Threads');
}
