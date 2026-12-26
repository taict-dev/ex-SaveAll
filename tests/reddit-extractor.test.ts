import { describe, expect, it } from 'vitest';
import { extractRedditMedia, isRedditHost, matchReddit, redditDash, redditPostId } from '../src/core/reddit-extractor';

const base = 'https://v.redd.it/vid/';
const manifest = base + 'DASHPlaylist.mpd';
const xml = `<MPD><Period><AdaptationSet mimeType="video/mp4">
  <Representation height="360"><BaseURL>DASH_360.mp4</BaseURL></Representation>
  <Representation height="1080" width="1920"><BaseURL>DASH_1080.mp4?x=1&amp;y=2</BaseURL><SegmentBase indexRange="1-2"/></Representation>
</AdaptationSet><AdaptationSet contentType="audio">
  <Representation bandwidth="64000"><BaseURL>DASH_AUDIO_64.mp4</BaseURL></Representation>
  <Representation bandwidth="128000"><BaseURL>DASH_AUDIO_128.mp4</BaseURL></Representation>
</AdaptationSet></Period></MPD>`;

describe('Reddit Pick', () => {
  it('identifies posts and direct media only on supported hosts', () => {
    expect(['old.reddit.com', 'reddit.com', 'i.redd.it', 'v.redd.it', 'badreddit.com', 'reddit.com.example'].map(isRedditHost))
      .toEqual([true, true, true, true, false, false]);
    expect(redditPostId('/r/test/comments/a1/title/')).toBe('a1');
    expect(redditPostId('/gallery/b2')).toBe('b2');
  });

  it('uses gallery order, preserves missing slots and requires a matching image', () => {
    const items = extractRedditMedia({ data: { id: 'abc', title: 'Gallery',
      gallery_data: { items: ['b','missing','a'].map(media_id => ({ media_id })) },
      media_metadata: {
        a: { s: { u: 'https://preview.redd.it/a.png?width=800&amp;s=1', x: 800, y: 600 } },
        b: { s: { u: 'https://preview.redd.it/b.jpg' } },
      },
    } });
    expect(items.map(m => m.index)).toEqual([1, 3]);
    expect(matchReddit(items, 'image', 'abc')).toBeUndefined();
    expect(matchReddit(items, 'image', 'abc', 'https://preview.redd.it/a.png?width=80'))
      .toMatchObject({ url: 'https://i.redd.it/a.png', title: 'Gallery - 3', width: 800 });
    expect(matchReddit(items, 'image', 'other', 'https://i.redd.it/a.png')).toBeUndefined();
  });

  it('matches nested video metadata and chooses the largest MP4 with the highest bitrate audio', () => {
    const items = extractRedditMedia([{ data: { children: [{ data: { id: 'p1', secure_media: { reddit_video: {
      fallback_url: base + 'DASH_360.mp4', dash_url: manifest, duration: 8,
    } } } }] } }]);
    expect(matchReddit(items, 'video', undefined, base)).toMatchObject({ duration: 8, dashUrl: manifest });
    expect(redditDash(xml, manifest)).toEqual({ url: base + 'DASH_1080.mp4?x=1&y=2', width: 1920, height: 1080, audioUrl: base + 'DASH_AUDIO_128.mp4' });
    expect(redditDash(xml.replace('<Period>', '<Period><ContentProtection/>'), manifest)).toBeUndefined();
    expect(redditDash(xml.replaceAll('DASH_AUDIO', 'https://v.redd.it/other/DASH_AUDIO'), manifest)?.audioUrl).toBeUndefined();
  });
});
