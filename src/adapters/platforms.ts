import { socialSites, postPath } from './social';
import { isBilibiliHost, isDouyinHost } from '../core/bilibili-douyin-extractor';
import type { MediaAdapter } from './registry';

export interface ExtractedPlatformMeta {
  platform: string;
  author?: string;
  title?: string;
  postId?: string;
  isCarousel?: boolean;
}

export interface PlatformAdapter extends MediaAdapter {
  extractMeta?(url: string, titleHint?: string): ExtractedPlatformMeta;
}

export function createPlatformAdapter(
  id: string,
  label: string,
  matchesHost: (hostname: string) => boolean,
  extractPost: (url: URL) => Pick<ExtractedPlatformMeta, 'author' | 'postId' | 'isCarousel'>,
): PlatformAdapter {
  function matchUrl(input: string): URL | undefined {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      return undefined;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    return matchesHost(url.hostname) ? url : undefined;
  }

  return {
    id,
    label,
    matches: input => matchUrl(input) !== undefined,
    extractMeta(input, titleHint) {
      const url = matchUrl(input);
      const meta: ExtractedPlatformMeta = { platform: id };
      if (titleHint) meta.title = titleHint;
      return url ? { ...meta, ...extractPost(url) } : meta;
    },
  };
}

function onDomains(...domains: string[]) {
  return (host: string) => domains.some(domain => host === domain || host.endsWith('.' + domain));
}

export const SHARED_PLATFORM_ADAPTERS: readonly PlatformAdapter[] = [
  ...socialSites.map(([id, label, domain, , path]) =>
    createPlatformAdapter(id, label, onDomains(domain), url => postPath(path, url.pathname))),
  createPlatformAdapter('bilibili', 'Bilibili', isBilibiliHost, ({ pathname }) => ({
    postId: pathname.match(/^\/video\/([^/]+)/)?.[1],
  })),
  createPlatformAdapter('douyin', 'Douyin', isDouyinHost, ({ pathname, searchParams }) => ({
    postId: searchParams.get('modal_id') ?? pathname.match(/^\/(?:video|note)\/(\d+)/)?.[1],
  })),
  createPlatformAdapter('tiktok', 'TikTok', onDomains('tiktok.com'), ({ pathname }) => {
    const author = pathname.match(/^\/@([^/]+)/)?.[1];
    const post = pathname.match(/^\/(?:@[^/]+\/)?(video|photo)\/([^/]+)/);
    return post ? { author, postId: post[2], isCarousel: post[1] === 'photo' } : { author };
  }),
  createPlatformAdapter('instagram', 'Instagram', onDomains('instagram.com'), ({ pathname }) => {
    const story = pathname.match(/^\/stories\/([^/]+)\/([^/]+)/);
    if (story) return { author: story[1], postId: story[2] };
    return { postId: pathname.match(/^\/(?:p|reel)\/([^/]+)/)?.[1] };
  }),
  createPlatformAdapter('facebook', 'Facebook', onDomains('facebook.com', 'fb.watch'), ({ pathname }) => {
    const post = pathname.match(/^\/(?:([^/]+)\/videos|reel)\/([^/]+)/);
    return { author: post?.[1], postId: post?.[2] };
  }),
  createPlatformAdapter('x', 'X', onDomains('x.com', 'twitter.com'), ({ pathname }) => {
    const post = pathname.match(/^\/([^/]+)\/status\/([^/]+)/);
    return { author: post?.[1], postId: post?.[2] };
  }),
  createPlatformAdapter('pinterest', 'Pinterest', onDomains('pinterest.com', 'pin.it'), ({ pathname }) => ({
    postId: pathname.match(/^\/pin\/([^/]+)/)?.[1],
  })),
];
