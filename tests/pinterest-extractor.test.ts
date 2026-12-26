import { describe, expect, it } from 'vitest'
import { indexPinterestMedia, isPinterestHost, pinterestId, type PinterestMedia } from '../src/core/pinterest-extractor'

const id = '912345678912345678'
const original = 'https://i.pinimg.com/originals/aa/bb/cc/photo.png'
const preview = 'https://i.pinimg.com/736x/aa/bb/cc/photo.jpg'
const images = { '736x': { url: preview }, orig: { url: original, width: 1500, height: 2000 } }
const mp4 = 'https://v1.pinimg.com/videos/720p/test.mp4?key=1'
const hls = 'https://v.pinimg.com/videos/hls/list.m3u8'
const formats = {
  V_HLSV3_WEB: { url: hls + '?v=3' },
  V_HLSV4: { url: hls },
  V_EXP7: { url: 'https://v.pinimg.com/expMp4/test.mp4' },
  V_720P: { url: mp4, duration: 12500, width: 720, height: 1280 },
}

function extract(data: unknown) {
  const pins = new Map<string, PinterestMedia>()
  indexPinterestMedia(JSON.stringify(data), pins)
  return pins.get(id)
}

describe('Pinterest Pin selection', () => {
  it('accepts Pinterest and short links without treating short codes as IDs', () => {
    expect(isPinterestHost('https://pin.it/aB')).toBe(true)
    expect(pinterestId('https://pin.it/aB')).toBeUndefined()
    expect(pinterestId('https://www.pinterest.com/pin/cat--' + id + '/?x=1')).toBe(id)
    expect(pinterestId('/pin/' + id)).toBe(id)
    expect(pinterestId('https://fakepinterest.com/pin/123/')).toBeUndefined()
    expect(isPinterestHost('https://pinterest.com.example.org')).toBe(false)
  })

  it('selects only the exact Pin and keeps the original file extension', () => {
    const pin = { id, images, title: '  Hoa sen  ' }
    const other = { id: id + '1', videos: { video_list: formats } }
    expect(extract({ initialReduxState: { pins: [other, pin] } })).toMatchObject({
      kind: 'image', url: original, title: 'Hoa sen', width: 1500, height: 2000,
    })
    expect(extract([other])).toBeUndefined()
    expect(extract({ id: Number(id), images })).toBeUndefined()
  })

  it('rewrites resized images only when the original is absent', () => {
    expect(extract({ id, images: { '736x': { url: preview } } })?.url).toBe(preview.replace('/736x/', '/originals/'))
  })

  it('keeps video, duration in seconds, title and thumbnail together across responses', () => {
    const pins = new Map<string, PinterestMedia>()
    indexPinterestMedia({ resource_response: { data: { id, videos: { video_list: formats } } } }, pins)
    indexPinterestMedia({ props: { pin: { entityId: id, images, grid_title: 'Lotus' } } }, pins)
    expect(pins.get(id)).toMatchObject({
      kind: 'video', url: mp4, duration: 12.5, title: 'Lotus', preview: original, width: 720, height: 1280,
    })
  })

  it.each([
    [['V_HLSV4', 'V_EXP7'], formats.V_EXP7.url],
    [['V_HLSV3_WEB', 'V_HLSV4'], hls],
    [['V_HLSV3_WEB'], formats.V_HLSV3_WEB.url],
  ] as const)('ranks story renditions %j', (keys, expected) => {
    const video_list = Object.fromEntries(keys.map(key => [key, formats[key]]))
    const story_pin_data = { pages: [{ blocks: [{ video: { video_list } }] }] }
    expect(extract({ id, images, story_pin_data })?.url).toBe(expected)
  })

  it('ignores malformed JSON, foreign hosts and explicitly silent MP4s', () => {
    const pins = new Map<string, PinterestMedia>()
    indexPinterestMedia('{"images":', pins)
    expect(pins.size).toBe(0)
    const video_list = {
      V_720P: { url: 'https://v.pinimg.com.example.org/clip.mp4' },
      V_EXP7: { url: mp4, has_audio: false },
      V_HLSV4: { url: hls },
    }
    expect(extract({ id, videos: { video_list } })?.url).toBe(hls)
  })
})
