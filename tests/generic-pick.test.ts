import { describe, expect, it } from 'vitest';
import { backgroundUrls, bestSrcset, httpUrl, isProgressiveMp4, nativeSources, selectImage } from '../src/core/generic-media';
import { rewriteToMaxRes } from '../src/core/max-res-rewriter';

const base = 'https://shop.example/products/';
const attrs = (values: Record<string, string>, currentSrc = '') => ({
  currentSrc,
  getAttribute: (name: string) => values[name] ?? null,
});

describe('generic Pick images', () => {
  it('resolves relative and protocol-relative URLs without treating a blank source as the page', () => {
    expect(httpUrl(' ../hero.jpg ', base)).toBe('https://shop.example/hero.jpg');
    expect(httpUrl('//cdn.example/a', base)).toBe('https://cdn.example/a');
    for (const value of [' ', null, 'blob:https://shop.example/id', 'javascript:void(0)', 'data:,x', 'http://[']) {
      expect(httpUrl(value, base)).toBeUndefined();
    }
  });

  it('compares densities at the displayed width across picture and lazy image sets', () => {
    const img = attrs({ srcset: 'small.jpg 320w', 'data-srcset': 'large.jpg 1200w' }, 'small.jpg');
    const picture = [attrs({ srcset: 'normal.jpg 1x, retina.jpg 2.5x' })];
    expect(selectImage(img, picture, base, 600)).toBe(base + 'retina.jpg');
    expect(selectImage(img, picture, base, 400)).toBe(base + 'large.jpg');
  });

  it('ignores malformed candidates and preserves commas in CDN URLs', () => {
    const set = 'data:image/png;base64,AAA 4x, bad.jpg 5z, a.jpg, crop,w_900/b.jpg 2x, c.jpg 1x';
    expect(bestSrcset([set], base, 200)).toBe(base + 'crop,w_900/b.jpg');
  });

  it('prefers lazy originals to placeholders and falls back to currentSrc then src', () => {
    const values = { src: 'fallback', 'data-original': 'full', 'data-src': 'lazy' };
    expect(selectImage(attrs(values, 'placeholder'), [], base, 0)).toBe(base + 'full');
    expect(selectImage(attrs({ 'data-src': 'lazy' }, 'placeholder'), [], base, 0)).toBe(base + 'lazy');
    expect(selectImage(attrs({ src: 'fallback' }, 'active'), [], base, 0)).toBe(base + 'active');
    expect(selectImage(attrs({ src: 'fallback' }, 'data:,x'), [], base, 0)).toBe(base + 'fallback');
  });

  it('picks multiple CSS layers without treating gradients or inline data as files', () => {
    const css = 'url("hero (1).jpg"), linear-gradient(red, blue), url(data:,x), url(/bg.png)';
    expect([...backgroundUrls(css, base)]).toEqual([base + 'hero%20(1).jpg', 'https://shop.example/bg.png']);
  });

  it('removes known CDN resize parameters while preserving version and signed URLs', () => {
    const product = 'https://cdn.shopify.com/s/files/1/item.jpg?v=12';
    expect(rewriteToMaxRes(product + '&width=360').url).toBe(product);
    const blog = 'https://i0.wp.com/blog.example/img.png';
    expect(rewriteToMaxRes(blog + '?resize=100%2C200&ssl=1').url).toBe(blog + '?ssl=1');
    for (const url of [product + '&width=100&sig=abc', blog + '?w=50&token=abc', base + 'img.jpg?w=100']) {
      expect(rewriteToMaxRes(url).url).toBe(url);
    }
  });
});

describe('native media', () => {
  it('deduplicates active and child sources while retaining MIME hints and alternate URLs', () => {
    const audio = attrs({ src: 'song.mp3' }, base + 'song.mp3');
    const children = [attrs({ src: 'song.mp3', type: 'audio/mpeg' }), attrs({ 'data-src': 'song.ogg' })];
    expect([...nativeSources(audio, children, base)]).toEqual([[base + 'song.mp3', 'audio/mpeg'], [base + 'song.ogg', '']]);
  });

  it('offers extraction for direct MP4 or typed endpoints, excluding manifests, ranges and audio', () => {
    expect(isProgressiveMp4(base + 'movie.MP4?token=abc', '')).toBe(true);
    expect(isProgressiveMp4(base + 'watch', 'video/mp4; codecs="avc1"')).toBe(true);
    for (const path of ['stream.m3u8', 'stream.mpd', 'part.m4s', 'clip.mp4?range=0-50']) {
      expect(isProgressiveMp4(base + path, 'video/mp4')).toBe(false);
    }
    expect(isProgressiveMp4(base + 'song.mp4', 'audio/mp4')).toBe(false);
    expect(isProgressiveMp4('blob:' + base + 'movie.mp4', '')).toBe(false);
    expect(isProgressiveMp4(base + 'movie.webm', '')).toBe(false);
  });

  it('upgrades avatars across common platforms to highest resolution', () => {
    expect(rewriteToMaxRes('https://pbs.twimg.com/profile_images/123/abc_normal.jpg').url)
      .toBe('https://pbs.twimg.com/profile_images/123/abc.jpg');
    expect(rewriteToMaxRes('https://avatars.githubusercontent.com/u/12345?s=64&v=4').url)
      .toBe('https://avatars.githubusercontent.com/u/12345?v=4');
    expect(rewriteToMaxRes('https://www.gravatar.com/avatar/abc123?s=80&d=mp').url)
      .toBe('https://www.gravatar.com/avatar/abc123?s=1024&d=mp');
    expect(rewriteToMaxRes('https://cdn.discordapp.com/avatars/123/hash.png?size=64').url)
      .toBe('https://cdn.discordapp.com/avatars/123/hash.png?size=4096');
    expect(rewriteToMaxRes('https://static-cdn.jtvnw.net/jtv_user_pictures/abc-profile_image-70x70.png').url)
      .toBe('https://static-cdn.jtvnw.net/jtv_user_pictures/abc-profile_image-600x600.png');
    expect(rewriteToMaxRes('https://lh3.googleusercontent.com/a/token=s96-c').url)
      .toBe('https://lh3.googleusercontent.com/a/token=s0');
  });

  it('falls back to raster base64 data images when no http source exists', () => {
    const jpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const svg = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
    expect(selectImage({ currentSrc: jpg, getAttribute: () => jpg }, [], base, 100)).toBe(jpg);
    expect(selectImage({ currentSrc: svg, getAttribute: () => svg }, [], base, 100)).toBeUndefined();
  });
});
