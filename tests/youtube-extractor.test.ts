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
    { kind: 'image', title: 'Test clip', resolution: '480 × 360', url: preview, preview },
  ]);
});

it('keeps progressive sound when adaptive audio is missing', () => {
  const result = extractYouTube({ videoDetails, streamingData: { formats, adaptiveFormats: [video] } }, id);
  expect(result?.items[0]).toMatchObject({ url: progressive.url, resolution: '360p', audioUrl: undefined });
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
  expect(result?.items.some(item => item.companionQuality === 'best')).toBe(true);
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

it('blocks licensed responses even when a direct format exists', () => {
  const result = extractYouTube({ videoDetails, streamingData: { formats, licenseInfos: [{}] } }, id);
  expect(result?.items.map(item => item.kind)).toEqual(['image']);
});
