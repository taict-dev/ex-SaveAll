import { describe, expect, it } from 'vitest';
import { extractBilibiliMedia, extractDouyinMedia, isBilibiliHost, isDouyinHost } from '../src/core/bilibili-douyin-extractor';
import { rewriteToMaxRes } from '../src/core/max-res-rewriter';

describe('Bilibili Pick', () => {
  it('recognizes player and short-link domains at label boundaries', () => {
    expect(['bilibili.com', 'www.bilibili.com', 'bilibili.tv', 'www.bilibili.tv', 'b23.tv', 'notb23.tv', 'bilibili.com.invalid'].map(isBilibiliHost))
      .toEqual([true, true, true, true, true, false, false]);
  });

  const video = [
    { height: 720, width: 1280, bandwidth: 5000, base_url: 'https://a.bilivideo.com/low' },
    { height: 1080, width: 1920, bandwidth: 2000, baseUrl: 'https://a.bilivideo.com/mid' },
    { height: 1080, width: 1920, bandwidth: 3000, baseUrl: '//a.bilivideo.com/high.m4s?token=abc' },
    { height: 2160, width: 3840, baseUrl: 'javascript:void(0)' },
  ];

  it('pairs the highest resolution then bitrate with the best MP4 audio for local muxing', () => {
    const audio = [
      { bandwidth: 64000, base_url: 'https://a.bilivideo.com/low-audio' },
      { bandwidth: 192000, backup_url: ['https://a.bilivideo.cn/audio.m4s'] },
      { bandwidth: 320000, mimeType: 'audio/webm', baseUrl: 'https://a.bilivideo.com/webm' },
    ];
    expect(extractBilibiliMedia({ data: { dash: { video, audio, duration: 60 } } }, 'Clip')).toEqual([{
      kind: 'video', title: 'Clip', width: 1920, height: 1080, duration: 60,
      url: 'https://a.bilivideo.com/high.m4s?token=abc', audioUrl: 'https://a.bilivideo.cn/audio.m4s',
    }]);
  });

  it('avoids silent, protected and partial downloads and accepts single progressive files', () => {
    const file = { url: 'https://a.bilivideo.com/video.mp4' };
    expect(extractBilibiliMedia({ dash: { video } })).toEqual([]);
    expect(extractBilibiliMedia({ is_drm: true, durl: [file] })).toEqual([]);
    expect(extractBilibiliMedia({ durl: [file, file] })).toEqual([]);
    expect(extractBilibiliMedia({ result: { durl: [file] } })).toMatchObject([{ url: file.url }]);
  });

  it('normalizes MIME parameters and falls back to FLAC audio tracks', () => {
    const flacAudio = { mimeType: 'audio/mp4; codecs="fLaC"', bandwidth: 900000, baseUrl: 'https://a.bilivideo.com/flac.m4s' };
    expect(extractBilibiliMedia({ data: { dash: { video, flac: { audio: flacAudio }, duration: 30 } } }, 'HQ')).toEqual([{
      kind: 'video', title: 'HQ', width: 1920, height: 1080, duration: 30,
      url: 'https://a.bilivideo.com/high.m4s?token=abc', audioUrl: flacAudio.baseUrl,
    }]);
  });

  it('removes Bilibili image resizing while retaining the query', () => {
    expect(rewriteToMaxRes('https://i0.hdslb.com/bfs/archive/a.jpg@640w_360h.webp?x=1').url)
      .toBe('https://i0.hdslb.com/bfs/archive/a.jpg?x=1');
  });
});

describe('Douyin Pick', () => {
  it('matches a feed entry by string ID and prefers resolution over bitrate', () => {
    expect(['douyin.com', 'v.douyin.com', 'notdouyin.com'].map(isDouyinHost)).toEqual([true, true, false]);
    const id = '7499999999999999999';
    const video = { duration: 12500, bit_rate: [
      { bit_rate: 3000, play_addr: { width: 720, height: 1280, url_list: ['https://v.douyinvod.com/low'] } },
      { bit_rate: 2000, play_addr: { width: 1080, height: 1920, url_list: ['blob:x', 'https://v.douyinvod.com/best'] } },
    ] };
    const feed = { aweme_list: [{ aweme_id: '1', video }, { aweme_id: id, desc: 'Clip', video }] };
    expect(extractDouyinMedia(feed, id)).toMatchObject([{ title: 'Clip', url: 'https://v.douyinvod.com/best', duration: 12.5 }]);
    expect(extractDouyinMedia(feed, '2')).toEqual([]);
  });

  it('handles hydrated video and ordered original carousel images', () => {
    const item = { awemeId: '123', video: { playAddr: [{ src: 'https://v.douyinvod.com/play' }] } };
    expect(extractDouyinMedia({ detail: item }, '123')).toMatchObject([{ url: 'https://v.douyinvod.com/play' }]);
    const photos = ['https://p.douyinpic.com/1', 'https://p.douyinpic.com/2'];
    const images = photos.map(url => ({ download_url_list: [url], url_list: ['https://p.douyinpic.com/thumb'] }));
    expect(extractDouyinMedia({ aweme_detail: { ...item, images } }, '123').map(entry => entry.url)).toEqual(photos);
  });
});
