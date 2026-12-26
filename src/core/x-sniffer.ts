import { extractXMedia, isXHost, matchXVideo, type XMedia } from './x-extractor';

const recent = new Map<string, XMedia>();

export function isXGraphql(url: string) {
  return isXHost(location.hostname) && url.includes('/graphql/') && isXHost(new URL(url, location.href).hostname);
}

export function rememberXResponse(body: unknown) {
  if (typeof body === 'string') {
    if (!body.includes('extended_entities')) return;
    try {
      body = JSON.parse(body);
    } catch {
      return;
    }
  }
  for (const item of extractXMedia(body)) {
    if (item.type === 'photo') continue;
    const key = item.statusId + ':' + item.index;
    recent.delete(key);
    recent.set(key, item);
    if (recent.size > 256) recent.delete(recent.keys().next().value!);
  }
}

export function resolveXVideo(event: MessageEvent) {
  const { data } = event;
  if (event.source !== window || data?.source !== 'downloadall-picker' || data.type !== 'RESOLVE_X_VIDEO') return;
  const { requestId, statusId, poster, index } = data;
  if (typeof requestId !== 'string' || (poster && typeof poster !== 'string')) return;
  const media = matchXVideo(recent.values(), statusId, poster, index);
  window.postMessage({ source: 'downloadall-main', type: 'RESOLVE_X_VIDEO_RESULT', requestId, media }, location.origin);
}
