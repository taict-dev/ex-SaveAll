import { describe, expect, it } from 'vitest'
import { extractTikTokMedia, isTikTokHost } from '../src/core/tiktok-extractor'

const id = '7654321098765432100'
const other = { id: '7654321098765432101', video: { playAddr: 'https://example.org/unrelated' } }
const playAddr = 'https://example.org/player'
const downloadAddr = 'https://example.org/watermark'
const music = { playUrl: 'https://example.org/song.mp3', duration: 30 }

describe('TikTok Pick', () => {
  it('isolates exact feed IDs and chooses the highest resolution then bitrate', () => {
    const variant = (height: number, rate: number) => ({
      Bitrate: rate, PlayAddr: { Width: 720, Height: height, UrlList: ['blob:bad', 'https://example.org/' + rate] },
    })
    const video = {
      width: 360, height: 640, playAddr, downloadAddr, duration: 15, cover: 'https://example.org/cover',
      bitrateInfo: [variant(720, 4000), variant(1280, 2000), variant(1280, 3000), { ...variant(1920, 5000), HasAudio: false }],
    }
    const feed = { itemList: [other, { id, video, music, desc: ' My clip ' }] }
    expect(extractTikTokMedia(feed, id)).toEqual([
      { kind: 'video', title: 'My clip', url: 'https://example.org/3000', width: 720, height: 1280, duration: 15, preview: video.cover },
      { kind: 'audio', title: 'My clip', url: music.playUrl, duration: 30, preview: video.cover },
    ])
    expect(extractTikTokMedia(feed, '765')).toEqual([])
    expect(extractTikTokMedia(feed, '')).toEqual([])
  })

  it('keeps slide order and excludes the slideshow video and invalid schemes', () => {
    const images = ['https://example.org/b.jpg', 'data:fake', 'http://example.org/a.jpg'].map(src => ({ imageURL: { urlList: [src] } }))
    const itemStruct = { id, video: { playAddr }, imagePost: { title: 'Trip', images }, music }
    const payload = { __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct } } }, itemList: [other] }
    expect(extractTikTokMedia(payload, id).map(m => [m.kind, m.title, m.url])).toEqual([
      ['image', 'Trip', 'https://example.org/b.jpg'], ['image', 'Trip', 'http://example.org/a.jpg'], ['audio', 'Trip', music.playUrl],
    ])
  })

  it('uses download only if playback is unavailable in SIGI_STATE', () => {
    const extract = (src: unknown) => extractTikTokMedia({ ItemModule: { [id]: { id, video: { playAddr: src, downloadAddr } } } }, id)[0]?.url
    expect(extract([{ src: playAddr }])).toBe(playAddr)
    expect(extract('javascript:alert(1)')).toBe(downloadAddr)
    expect(extractTikTokMedia({ id, video: { playAddr: '//example.org', downloadAddr: 'https://' }, music: { playUrl: 'file:///bad' } }, id)).toEqual([])
  })

  it('uses music.title for the attached TikTok sound row when present', () => {
    const feed = { itemList: [{ id, video: { playAddr, duration: 41 }, music: { ...music, title: 'Original sound - Artist' }, desc: 'Video caption' }] }
    const result = extractTikTokMedia(feed, id)
    expect(result[0]).toMatchObject({ kind: 'video', title: 'Video caption', duration: 41 })
    expect(result[1]).toMatchObject({ kind: 'audio', title: 'Original sound - Artist', duration: 30 })
  })

  it('accepts only TikTok hosts', () => {
    expect(['tiktok.com', 'www.tiktok.com', 'nottiktok.com', 'tiktok.com.example.org'].map(isTikTokHost)).toEqual([true, true, false, false])
  })
})
