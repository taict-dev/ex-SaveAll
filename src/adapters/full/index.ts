import { createPlatformAdapter, type PlatformAdapter } from '../platforms';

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
