import { expect, it } from 'vitest';
import { matchInstagram } from '../src/core/ig-extractor';
import { isThreadsHost, threadsHint, threadsMedia } from '../src/core/threads-extractor';

const base = 'https://scontent.fbcdn.net/';
const version = (name: string, width: number) => ({ url: base + name, width, height: width });
const post = { code: 'ABC_1', caption: { text: 'Post' }, carousel_media: [
  { pk: '11', image_versions2: { candidates: [version('thumb.jpg', 100), version('original.jpg', 1600)] } },
  { pk: '22', video_versions: [version('low.mp4', 320), version('high.mp4', 1080)] },
] };

it.each(['www.threads.net', 'threads.com'])('matches carousel media on %s by source and shortcode', host => {
  const hint = threadsHint('https://' + host + '/@user/post/ABC_1?x=1');
  expect(hint.shortcode).toBe('ABC_1');
  const entries = threadsMedia('for (;;);' + JSON.stringify({ thread_items: [{ post }] }));
  expect(matchInstagram(entries, hint)).toBeUndefined();
  expect(matchInstagram(entries, { ...hint, source: base + 'thumb.jpg?size=1' })?.url).toBe(base + 'original.jpg');
  expect(matchInstagram(entries, { ...hint, source: base + 'low.mp4' })).toMatchObject({ title: 'Post - 2', url: base + 'high.mp4' });
});

it('rejects lookalikes and ignores malformed responses', () => {
  expect(isThreadsHost('evilthreads.net')).toBe(false);
  expect(threadsHint('https://threads.com.example/@user/post/ABC')).toEqual({});
  expect(threadsMedia('{"video_versions":')).toEqual([]);
});
