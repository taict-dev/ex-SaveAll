import { expect, it } from 'vitest';
import { getRegisteredAdapters } from '../src/adapters/registry';
import { SHARED_PLATFORM_ADAPTERS } from '../src/adapters/platforms';
import { distinctFiles, postDate, postFiles } from '../src/core/post-batch';
import { getStorePageMatches } from '../src/config/build-target';

it.each([
  ['taobao.com/123', 'taobao'],
  ['tmall.com/123', 'tmall'],
  ['1688.com/123', '1688'],
  ['aliexpress.com/123', 'aliexpress'],
  ['amazon.com/123', 'amazon'],
  ['artstation.com/123', 'artstation'],
  ['deviantart.com/123', 'deviantart'],
  ['pixiv.net/123', 'pixiv'],
  ['unsplash.com/123', 'unsplash'],
  ['pexels.com/123', 'pexels'],
  ['pixabay.com/123', 'pixabay'],
  ['vk.ru/123', 'vk'],
  ['vk.com/123', 'vk'],
  ['kwai.com/123', 'kwai'],
  ['imgur.com/123', 'imgur'],
  ['giphy.com/123', 'giphy'],
  ['tenor.com/123', 'tenor'],
  ['rednote.com/explore/123', 'xiaohongshu'],
  ['xiaohongshu.com/explore/123', 'xiaohongshu'],
  ['kuaishou.com/short-video/123', 'kuaishou'],
  ['lemon8-app.com/@a/123', 'lemon8'],
  ['bsky.app/profile/a/post/123', 'bluesky'],
  ['a.tumblr.com/post/123', 'tumblr'],
  ['vimeo.com/123', 'vimeo'],
  ['dailymotion.com/video/123_name', 'dailymotion'],
  ['weibo.com/456/123', 'weibo'],
  ['flickr.com/photos/a/123', 'flickr'],
  ['behance.net/gallery/123/name', 'behance'],
  ['dribbble.com/shots/123-name', 'dribbble'],
  ['mastodon.social/@a/123', 'mastodon'],
  ['mastodon.online/@a/123', 'mastodon'],
])('matches %s and scopes permissions', (path, id) => {
  const url = 'https://' + path;
  expect(getRegisteredAdapters().find(item => item.matches(url))?.id).toBe(id);
  const adapter = SHARED_PLATFORM_ADAPTERS.find(item => item.matches(url));
  expect(adapter?.extractMeta?.(url).postId).toBe('123');
  const host = new URL(url).hostname;
  expect(getStorePageMatches().some(pattern => {
    const { protocol, hostname } = new URL(pattern);
    return protocol === 'https:' && (host === hostname || (hostname.startsWith('*.') && ('.' + host).endsWith(hostname.slice(1))));
  })).toBe(true);
  expect(adapter?.matches('https://' + host + '.example.org')).toBe(false);
});

it('keeps distinct query strings and excludes streams and duplicates', () => {
  const urls = ['https://a/b?v=1', 'https://a/b?v=1#x', 'https://a/b?v=2', 'https://a/b.mpd', 'blob:test'];
  expect(distinctFiles(urls.map(url => ({ url, filename: 'x', kind: 'image' }))).map(item => item.url))
    .toEqual([urls[0], urls[2]]);
});

it('uses the local calendar day of publication', () => {
  expect(postDate('2024-02-29T01:00:00+07:00')).toBe('2024-02-29');
  expect(postDate('2025-02-29')).toBeUndefined();
});

const photo = (filename: string) => ({ url: 'https://example.org/' + filename, filename, kind: 'image' as const });

it('does not substitute another image for a video without a direct source', () => {
  expect(postFiles([], [photo('other.jpg')])).toEqual([]);
  expect(postFiles([photo('clip.mpd')], [photo('other.jpg')])).toEqual([]);
  expect(postFiles([photo('own.jpg')], [photo('other.jpg')])).toEqual([photo('own.jpg')]);
});

it('preserves all selected files when expanding a matching post', () => {
  const large = photo('large.jpg');
  const small = photo('small.jpg');
  const extra = photo('extra.jpg');
  expect(postFiles([large, small], [large, extra])).toEqual([large, small, extra]);
});
