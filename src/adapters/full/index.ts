import { createPlatformAdapter, type PlatformAdapter } from '../platforms';

const shortHost = 'youtu.be';
const hosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', shortHost];

export const fullOnlyAdapters: readonly PlatformAdapter[] = [
  createPlatformAdapter('youtube', 'YouTube', host => hosts.includes(host), ({ hostname, pathname, searchParams }) => {
    const videoId = hostname === shortHost
      ? pathname.split('/')[1]
      : pathname.match(/^\/(?:shorts|live)\/([^/]+)/)?.[1] ?? searchParams.get('v');
    return videoId ? { postId: videoId } : {};
  }),
];
