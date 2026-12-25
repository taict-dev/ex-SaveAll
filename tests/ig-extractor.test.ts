import { describe, expect, it } from 'vitest';
import { instagramFromText, instagramHint, instagramMedia, matchInstagram } from '../src/core/ig-extractor';

const base = 'https://scontent.cdninstagram.com/';
const variant = (file: string, width: number) => ({ url: base + file, width, height: width * 2 });
const photo = {
  pk: '101', code: 'First',
  image_versions2: { candidates: [variant('small.jpg', 320), variant('large.jpg', 1080)] },
};
const reel = {
  id: '102_42', code: 'Next', video_duration: 7.25,
  image_versions2: { candidates: [variant('poster.jpg', 480)] },
  video_versions: [variant('sd.mp4', 480), variant('hd.mp4', 720)],
};
const video = '<AdaptationSet mimeType="video/mp4"><Representation width="1080" height="1920"><BaseURL>' + base + 'v.mp4?a=1&amp;b=2</BaseURL></Representation></AdaptationSet>';
const audio = '<AdaptationSet contentType="audio"><Representation><BaseURL>' + base + 'a.mp4</BaseURL></Representation></AdaptationSet>';

describe('Instagram Pick', () => {
  it('matches a Feed thumbnail to the largest photo and rejects ambiguous or stale identifiers', () => {
    const items = instagramMedia({ data: { edges: [{ node: photo }, { node: reel }] } });
    expect(matchInstagram(items, { source: base + 'small.jpg?token=x' })?.url).toBe(base + 'large.jpg');
    expect(matchInstagram(items, { shortcode: 'First', mediaId: '102' })).toBeUndefined();
    expect(matchInstagram(items, {})).toBeUndefined();
    expect(matchInstagram(items, instagramHint('https://www.instagram.com/reel/Next/'))).toMatchObject({
      kind: 'video', url: base + 'hd.mp4', preview: base + 'poster.jpg', duration: 7.25,
    });
  });

  it('keeps the slide order and parent caption and gives the visible slide priority over a stale index', () => {
    const items = instagramMedia({ code: 'P', caption: { text: 'Trip' }, carousel_media: [photo, reel] });
    const pick = instagramHint('https://instagram.com/u/p/P/?img_index=1');
    expect(matchInstagram(items, pick)?.title).toBe('Trip - 1');
    expect(matchInstagram(items, { ...pick, source: base + 'poster.jpg' })?.title).toBe('Trip - 2');
    expect(matchInstagram(items, { mediaId: '102' })?.url).toBe(base + 'hd.mp4');
    expect(matchInstagram(items, { shortcode: 'P' })).toBeUndefined();
  });

  it('reads GraphQL sidecars and caption edges', () => {
    const items = instagramMedia({ shortcode: 'X', edge_media_to_caption: { edges: [{ node: { text: 'Walk' } }] },
      edge_sidecar_to_children: { edges: [
        { node: { id: '12', display_url: base + 'thumb.jpg', display_resources: [{ src: base + 'original.jpg', config_width: 1080, config_height: 1350 }] } },
        { node: { id: '13', video_url: base + 'clip.mp4' } },
      ] },
    });
    expect(items.map(m => [m.title, m.url])).toEqual([['Walk - 1', base + 'original.jpg'], ['Walk - 2', base + 'clip.mp4']]);
  });

  it('preserves adjacent long story IDs in JSON and reads multiple response lines', () => {
    const items = instagramFromText('for (;;);{"reels_media":[{"items":[{"pk":3456789012345678901,"display_url":"' + base + 'a.jpg"},{"pk":3456789012345678902,"video_url":"' + base + 'b.mp4"}]}]}\n' + JSON.stringify(photo));
    expect(items).toHaveLength(3);
    expect(matchInstagram(items, instagramHint('https://instagram.com/stories/name/3456789012345678902/'))?.url).toBe(base + 'b.mp4');
    expect(matchInstagram(items, { storyId: '3456789012345678901' })?.kind).toBe('image');
    expect(matchInstagram(items, { storyId: '0', source: base + 'a.jpg' })).toBeUndefined();
  });

  it('pairs DASH tracks only within the same media and falls back to progressive when audio is missing', () => {
    const manifest = (body: string) => '<MPD><Period>' + body + '</Period></MPD>';
    const [mux] = instagramMedia({ ...reel, video_dash_manifest: manifest(video + audio) });
    expect(mux).toMatchObject({ url: base + 'v.mp4?a=1&b=2', audioUrl: base + 'a.mp4', width: 1080 });
    const split = instagramMedia([{ ...reel, video_dash_manifest: manifest(video) }, { video_dash_manifest: manifest(audio) }]);
    expect(split).toHaveLength(1);
    expect(split[0].url).toBe(base + 'hd.mp4');
    expect(split[0].audioUrl).toBeUndefined();
    expect(instagramMedia({ video_dash_manifest: manifest('<ContentProtection/>' + video + audio) })).toEqual([]);
  });
});
