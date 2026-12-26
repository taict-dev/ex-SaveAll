import { createPlatformAdapter, type PlatformAdapter } from '../platforms';
import { requestCompanionCheck, requestCompanionDownload, type CompanionCheckRequest, type CompanionDownloadRequest } from './companion';
import { installPlayerBridge, pickPlayer } from './youtube-picker';

const shortHost = 'youtu.be';
const hosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', shortHost];

export const fullOnlyAdapters: readonly PlatformAdapter[] = [
  createPlatformAdapter('youtube', 'YouTube', host => hosts.includes(host), ({ hostname, pathname, searchParams }) => {
    const videoId = hostname === shortHost
      ? pathname.split('/')[1]
      : pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] ?? searchParams.get('v');
    return videoId ? { postId: videoId } : {};
  }),
];

export function installFullPlayer() {
  if (hosts.includes(location.hostname)) installPlayerBridge();
}

export function pickFullPlayer(target: Element) {
  if (!hosts.includes(location.hostname)) return;
  return pickPlayer(target, fullOnlyAdapters[0].extractMeta?.(location.href)?.postId);
}

export function companionDownloadRequest(url: string, quality: CompanionDownloadRequest['quality']): CompanionDownloadRequest {
  return { type: 'QUICK_DOWNLOAD_COMPANION', url, quality };
}

export function companionCheckRequest(): CompanionCheckRequest {
  return { type: 'CHECK_COMPANION' };
}

export function handleFullRuntimeMessage(
  request: { type?: string; url?: string; quality?: string },
  sendResponse: (response: unknown) => void,
): boolean {
  if (request?.type === 'CHECK_COMPANION') {
    void requestCompanionCheck().then(
      sendResponse,
      (error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    );
    return true;
  }
  if (request?.type !== 'QUICK_DOWNLOAD_COMPANION' || typeof request.url !== 'string') return false;
  const rawQuality = request.quality;
  const quality = rawQuality === 'best' || rawQuality === 'audio' || (typeof rawQuality === 'string' && /^\d{3,4}$/.test(rawQuality))
    ? (rawQuality as CompanionDownloadRequest['quality'])
    : 'best';
  void requestCompanionDownload({ type: 'QUICK_DOWNLOAD_COMPANION', url: request.url, quality }).then(
    sendResponse,
    (error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
  );
  return true;
}
