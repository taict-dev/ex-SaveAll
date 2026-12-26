import { expect, it } from 'vitest';
import { extractYouTube } from '../src/adapters/full/youtube-extractor';

const id = 'AbC123_xyZ0';
const preview = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
const videoDetails = {
  videoId: id, title: 'Test clip', lengthSeconds: '23',
  thumbnail: { thumbnails: [
    { url: preview, width: 480, height: 360 },
    { url: 'https://i.ytimg.com/default.jpg', width: 120, height: 90 },
  ] },
};
const base = 'https://r1.googlevideo.com/videoplayback?itag=';
const progressive = { url: base + 18, mimeType: 'video/mp4; codecs="avc1, mp4a"', qualityLabel: '360p' };
const video = { url: base + 137, mimeType: 'video/mp4', width: 1080, height: 1920, contentLength: '500' };
const audio = { url: base + 140, mimeType: 'audio/mp4; codecs="mp4a.40.2"', contentLength: '100', bitrate: 128000 };
const formats = [progressive];

it('pairs the highest resolution Short with the best MP4 audio and its actual poster', () => {
  const adaptiveFormats = [
    { ...video, width: 2160, height: 3840, mimeType: 'video/webm' },
    { ...audio, url: base + 139, bitrate: 64000 }, audio, video,
    { ...video, width: 720, height: 1280, url: base + 136 },
  ];
  expect(extractYouTube({ videoDetails, streamingData: { formats, adaptiveFormats } }, id)?.items).toEqual([
    { kind: 'video', title: 'Test clip', duration: 23, resolution: '1080 × 1920', sizeBytes: 600, url: video.url, audioUrl: audio.url, preview },
    { kind: 'image', title: 'Test clip', resolution: '480 × 360', url: preview, preview, isThumbnail: true },
  ]);
});

it('keeps progressive sound when adaptive audio is missing', () => {
  const result = extractYouTube({ videoDetails, streamingData: { formats, adaptiveFormats: [video] } }, id);
  expect(result?.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ url: progressive.url, resolution: '360p', audioUrl: undefined }),
    expect.objectContaining({ companionQuality: '1920' }),
  ]));
});

it('ignores a stale initial response after navigation', () => {
  expect(extractYouTube({ videoDetails, streamingData: { formats } }, 'another')).toBeUndefined();
});

it.each([
  { ...video, signatureCipher: 'unsupported' },
  { ...video, cipher: 'unsupported' },
  { ...video, drmFamilies: ['protected'] },
  { ...video, url: 'https://googlevideo.com.example.org/videoplayback' },
])('falls back to local companion items plus thumbnail for an unsupported stream %#', stream => {
  const result = extractYouTube({ videoDetails, streamingData: { adaptiveFormats: [stream, audio] } }, id);
  expect(result?.items.some(item => Boolean(item.companionQuality) && item.kind === 'video')).toBe(true);
  expect(result?.items.some(item => item.kind === 'image' && item.url === preview)).toBe(true);
  expect(result?.hint).toContain('companion');
});

it('keeps direct progressive MP4 with n query param and offers companion HD for SABR', () => {
  const nProgressive = { ...progressive, url: progressive.url + '&n=abc123' };
  const result = extractYouTube({
    videoDetails,
    streamingData: { formats: [nProgressive], serverAbrStreamingUrl: 'https://r1.googlevideo.com/videoplayback' },
  }, id);
  expect(result?.items.some(item => item.url === nProgressive.url && item.resolution === '360p')).toBe(true);
  expect(result?.items.some(item => item.companionQuality === '1080')).toBe(true);
  expect(result?.hint).toContain('companion');
});

it('lists dynamic 8K/4K/2K/1080p/720p/480p tiers from adaptiveFormats with estimated sizes', () => {
  const result = extractYouTube({
    videoDetails,
    streamingData: {
      formats: [{ ...progressive, url: progressive.url + '&n=abc123' }],
      serverAbrStreamingUrl: 'https://r1.googlevideo.com/videoplayback',
      adaptiveFormats: [
        { mimeType: 'video/mp4', width: 7680, height: 4320, qualityLabel: '4320p', contentLength: '9000' },
        { mimeType: 'video/webm', width: 3840, height: 2160, qualityLabel: '2160p', contentLength: '4000' },
        { mimeType: 'video/mp4', width: 3840, height: 2160, qualityLabel: '2160p', contentLength: '3500' },
        { mimeType: 'video/mp4', width: 2560, height: 1440, qualityLabel: '1440p', contentLength: '2000' },
        { mimeType: 'video/mp4', width: 1920, height: 1080, qualityLabel: '1080p', contentLength: '1000' },
        { mimeType: 'video/mp4', width: 1280, height: 720, qualityLabel: '720p', contentLength: '500' },
        { mimeType: 'video/mp4', width: 854, height: 480, qualityLabel: '480p', contentLength: '250' },
        { mimeType: 'audio/mp4', contentLength: '100', bitrate: 128000 },
      ],
    },
  }, id);
  expect(result?.items.filter(i => i.companionQuality).map(i => ({
    q: i.companionQuality,
    r: i.resolution,
    s: i.sizeBytes,
  }))).toEqual([
    { q: '4320', r: '8K (4320p) MP4', s: 9100 },
    { q: '2160', r: '4K (2160p) MP4', s: 3600 },
    { q: '1440', r: '2K (1440p) MP4', s: 2100 },
    { q: '1080', r: '1080p MP4', s: 1100 },
    { q: '720', r: '720p MP4', s: 600 },
    { q: '480', r: '480p MP4', s: 350 },
    { q: 'audio', r: 'Audio M4A', s: 100 },
  ]);
  expect(result?.items.some(i => i.resolution === '360p' && !i.companionQuality)).toBe(true);
});

it('deduplicates Shorts variants sharing the same qualityLabel while keeping the best bitrate and actual height', () => {
  const result = extractYouTube({
    videoDetails,
    streamingData: {
      serverAbrStreamingUrl: 'https://r1.googlevideo.com/videoplayback',
      adaptiveFormats: [
        { mimeType: 'video/mp4', width: 480, height: 854, qualityLabel: '480p', bitrate: 500000, contentLength: '4400' },
        { mimeType: 'video/mp4', width: 480, height: 848, qualityLabel: '480p', bitrate: 700000, contentLength: '4900' },
        { mimeType: 'audio/mp4', contentLength: '100', bitrate: 128000 },
      ],
    },
  }, id);
  expect(result?.items.filter(i => i.kind === 'video')).toEqual([
    expect.objectContaining({ companionQuality: '848', resolution: '480p MP4', sizeBytes: 5000 }),
  ]);
});

it('blocks licensed responses even when a direct format exists', () => {
  const result = extractYouTube({ videoDetails, streamingData: { formats, licenseInfos: [{}] } }, id);
  expect(result?.items.map(item => item.kind)).toEqual(['image']);
});
