import { xStatus, xTitle, xVideoUrl, type XMedia } from './x-extractor';

function tweetRoot(element: Element) {
  return element.closest('[data-testid="tweet"], article, [role="link"]');
}

export function tweetTitle(element: Element) {
  const root = tweetRoot(element);
  return xTitle(root?.querySelector('[data-testid="tweetText"]')?.textContent);
}

function videoHint(video: HTMLVideoElement) {
  const root = tweetRoot(video);
  const link = video.closest<HTMLAnchorElement>('a[href*="/status/"]')
    ?? root?.querySelector('time')?.closest<HTMLAnchorElement>('a[href*="/status/"]');
  const status = link ? xStatus(link.pathname) : !root || video.closest('[role="dialog"]') ? xStatus(location.pathname) : undefined;
  const poster = video.poster.startsWith('https://pbs.twimg.com/') ? video.poster : undefined;
  return { ...status, poster };
}

function lookupVideo(video: HTMLVideoElement) {
  const hint = videoHint(video);
  return new Promise<XMedia | undefined>(resolve => {
    const requestId = crypto.randomUUID();
    function finish(media?: XMedia) {
      window.clearTimeout(timer);
      window.removeEventListener('message', receive);
      resolve(media);
    }
    function receive({ data, source }: MessageEvent) {
      if (source !== window || data?.source !== 'downloadall-main' || data.type !== 'RESOLVE_X_VIDEO_RESULT' || data.requestId !== requestId) return;
      const media = data.media;
      if (hint.statusId && media?.statusId !== hint.statusId) return finish();
      if (!Array.isArray(media?.variants) || typeof media.title !== 'string' || !/^https:\/\/pbs\.twimg\.com\//.test(media.preview)) return finish();
      finish(media);
    }
    const timer = window.setTimeout(finish, 800);
    window.addEventListener('message', receive);
    window.postMessage({ source: 'downloadall-picker', type: 'RESOLVE_X_VIDEO', requestId, ...hint }, location.origin);
  });
}

export async function xStreams(target: Element, findVideoPreview: (video: HTMLVideoElement) => string | undefined) {
  const videos = target instanceof HTMLVideoElement ? [target] : [...target.querySelectorAll('video')];
  if (videos.length !== 1) return [];
  const video = videos[0];
  const media = await lookupVideo(video);
  const preview = media?.preview || findVideoPreview(video);
  const duration = media?.duration || video.duration;
  const title = media?.title || tweetTitle(video) || 'X';
  const direct = video.currentSrc || video.src;
  const variants = media?.variants ?? (xVideoUrl(direct) ? [{ url: direct, resolution: 'Video' }] : []);
  return variants.filter(item => xVideoUrl(item?.url)).map(({ url, resolution }, qualityRank) => ({
    kind: 'video' as const, url, resolution, title, preview, duration, qualityRank, orderByBitrate: true,
  }));
}
