import { describe, expect, it } from 'vitest';
import { extractXMedia, isXHost, matchXVideo, xStatus } from '../src/core/x-extractor';

const id = '1900000000000000001';
const other = '1900000000000000002';
const cdn = 'https://video.twimg.com/ext_tw_video/42';
const hls = { content_type: 'application/x-mpegURL', url: cdn + '/master.m3u8?tag=1' };
const low = { content_type: 'video/mp4', url: cdn + '/vid/320x180/a.mp4', bitrate: 256000 };
const high = { ...low, url: cdn + '/vid/avc1/1280x720/b.mp4?tag=4', bitrate: 2000000 };
const photo = { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/example?format=jpg&name=small' };
const video = {
  type: 'video', media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/42/pu/img/one.jpg',
  video_info: { duration_millis: 12345, variants: [hls, low, high, low] },
};
const gif = {
  type: 'animated_gif', media_url_https: 'https://pbs.twimg.com/tweet_video_thumb/two.jpg',
  video_info: { variants: [{ content_type: 'video/mp4', url: 'https://video.twimg.com/tweet_video/two.mp4' }] },
};

function tweet(rest_id: string, ...media: unknown[]) {
  return { rest_id, legacy: { id_str: rest_id, full_text: 'Test\ncaption https://t.co/abc', extended_entities: { media } } };
}

describe('X Pick', () => {
  it('keeps status IDs lossless and restricts the host to X and Twitter', () => {
    expect(xStatus('/name/status/' + id + '/video/2')).toEqual({ statusId: id, index: 2 });
    expect(xStatus('/i/web/status/' + other)?.statusId).toBe(other);
    expect(['x.com', 'mobile.twitter.com', 'notx.com', 'twitter.com.invalid'].map(isXHost)).toEqual([true, true, false, false]);
  });

  it('separates the selected tweet from quoted tweets and neighboring statuses', () => {
    const data = { tweet_results: { result: { ...tweet(id, photo, video), quoted_status_result: { result: tweet(other, gif) } } } };
    const items = extractXMedia(data);
    expect(items).toHaveLength(3);
    expect(matchXVideo(items, other)?.type).toBe('animated_gif');
    expect(matchXVideo(items, id)).toMatchObject({ index: 2, type: 'video', title: 'Test caption', duration: 12.345 });
    expect(matchXVideo(items, id, gif.media_url_https)).toBeUndefined();
    expect(matchXVideo(items, '123')).toBeUndefined();
    expect(matchXVideo(items)).toBeUndefined();
  });

  it('requires a unique poster or index for mixed clips and accepts GIF MP4 without bitrate', () => {
    const items = extractXMedia(tweet(id, video, gif));
    expect(matchXVideo(items, id)).toBeUndefined();
    expect(matchXVideo(items, id, gif.media_url_https + '?name=small')?.variants[0].url).toBe(gif.video_info.variants[0].url);
    expect(matchXVideo(items, id, undefined, 1)?.preview).toBe(video.media_url_https);
    expect(matchXVideo([...items, ...extractXMedia(tweet(other, video))], undefined, video.media_url_https)).toBeUndefined();
  });

  it('deduplicates progressive MP4 and ranks by bitrate, keeping signed query parameters', () => {
    const [item] = extractXMedia(tweet(id, video));
    expect(item.variants.map(v => v.url)).toEqual([high.url, low.url]);
    expect(item.variants[0].resolution).toBe('1280×720');
  });

  it('falls back to HLS when no usable MP4 exists', () => {
    const variants = [hls, { ...low, has_audio: false }, { ...high, content_type: 'audio/mp4' }, { ...low, url: 'https://video.twimg.com.example/a.mp4' }];
    const [item] = extractXMedia(tweet(id, { ...video, video_info: { variants } }));
    expect(item.variants.map(v => v.url)).toEqual([hls.url]);
  });

  it('uses original photo size and keeps the display thumbnail', () => {
    const [item] = extractXMedia(tweet(id, photo));
    expect(item.variants[0].url).toBe('https://pbs.twimg.com/media/example?format=jpg&name=orig');
    expect(item.preview).toBe(photo.media_url_https);
  });

  it('skips malformed media without assigning another status to it', () => {
    expect(extractXMedia([null, tweet(id, null, {}, { ...video, video_info: {} }), tweet('', gif)])).toEqual([]);
  });
});
