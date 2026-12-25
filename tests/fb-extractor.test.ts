import { describe, expect, it } from 'vitest'
import { extractFacebookMediaFromText, isFacebookHost } from '../src/core/fb-extractor'

describe('isFacebookHost', () => {
  it.each([
    ['https://facebook.com/watch', true],
    ['https://www.m.FACEBOOK.com:443/', true],
    ['http://fb.com/', true],
    ['https://m.fb.com/', true],
    ['https://fb.watch/abc', true],
    ['https://video.fb.watch/abc', true],
    ['https://notfacebook.com/', false],
    ['https://fb.com.example.org/', false],
    ['https://fb.watch@example.org/', false],
    ['https://example.org/?next=facebook.com', false],
    ['invalid URL', false],
  ] as const)('checks the hostname of %s', (url, expected) => {
    expect(isFacebookHost(url)).toBe(expected)
  })
})

describe('extractFacebookMediaFromText', () => {
  it.each([
    ['browser_native_hd_url', 'HD'],
    ['playable_url_quality_hd', 'HD'],
    ['hd_src_no_ratelimit', 'HD'],
    ['hd_src', 'HD'],
    ['browser_native_sd_url', 'SD'],
    ['playable_url', 'SD'],
    ['sd_src_no_ratelimit', 'SD'],
    ['sd_src', 'SD'],
  ] as const)('decodes %s without rewriting signed query parameters', (field, quality) => {
    const text = String.raw`<script>{"${field}" : "https:\/\/cdn.test\/clip.mp4?sig=a\u00252Fb\u0026n=1\&v=2"}</script>`
    expect(extractFacebookMediaFromText(text)).toEqual([
      { url: 'https://cdn.test/clip.mp4?sig=a%2Fb&n=1&v=2', kind: 'video', quality, label: `${quality} MP4`, mimeType: 'video/mp4' },
    ])
  })

  it('decodes a JSON manifest, inherits track attributes and ranks video by height', () => {
    const xml = `<MPD><Period>
      <AdaptationSet width="1280" height="720" mimeType="video/mp4">
        <Representation><BaseURL>https://cdn.test/sd?a=1&amp;b=&#x32;&#38;c=3</BaseURL></Representation>
        <Representation width='1920' height='1080'><BaseURL>https://cdn.test/hd</BaseURL></Representation>
      </AdaptationSet>
      <AdaptationSet mimeType="audio/mp4">
        <Representation><BaseURL>https://cdn.test/audio?q=&quot;&lt;x&gt;&#39;</BaseURL></Representation>
      </AdaptationSet>
    </Period></MPD>`
    const text = JSON.stringify({ dash_manifest: xml }).replaceAll('<', '\\u003C').replaceAll('>', '\\u003E')
    expect(extractFacebookMediaFromText(text)).toEqual([
      { url: 'https://cdn.test/hd', kind: 'video', quality: 'DASH', label: '1080p', mimeType: 'video/mp4', width: 1920, height: 1080 },
      { url: 'https://cdn.test/sd?a=1&b=2&c=3', kind: 'video', quality: 'DASH', label: '720p', mimeType: 'video/mp4', width: 1280, height: 720 },
      { url: `https://cdn.test/audio?q="<x>'`, kind: 'audio', quality: 'DASH', label: 'Audio', mimeType: 'audio/mp4' },
    ])
  })

  it('merges raw MPD and direct fields by kind and URL, keeping the highest priority match', () => {
    const text = `<MPD>
      <Representation height="360"><BaseURL>https://cdn.test/shared</BaseURL></Representation>
      <Representation codecs="mp4a.40.2"><BaseURL>https://cdn.test/shared</BaseURL></Representation>
      <Representation height="480"><BaseURL>https://cdn.test/dash</BaseURL></Representation>
      <Representation height="720"><BaseURL>https://cdn.test/dash</BaseURL></Representation>
    </MPD>
    {"sd_src":"http://cdn.test/sd","playable_url":"https://cdn.test/shared","hd_src":"https://cdn.test/shared"}`
    expect(extractFacebookMediaFromText(text)).toEqual([
      { url: 'https://cdn.test/shared', kind: 'video', quality: 'HD', label: 'HD MP4', mimeType: 'video/mp4' },
      { url: 'http://cdn.test/sd', kind: 'video', quality: 'SD', label: 'SD MP4', mimeType: 'video/mp4' },
      { url: 'https://cdn.test/dash', kind: 'video', quality: 'DASH', label: '720p', mimeType: 'video/mp4', height: 720 },
      { url: 'https://cdn.test/shared', kind: 'audio', quality: 'DASH', label: 'Audio', mimeType: 'audio/mp4' },
    ])
  })

  it('distinguishes audio labels from mixed codecs without a MIME type', () => {
    const dash_manifest = `<MPD>
      <Representation FBQualityLabel="Audio"><BaseURL>https://cdn.test/audio</BaseURL></Representation>
      <Representation codecs="mp4a.40.2,avc1.640028"><BaseURL>https://cdn.test/mixed</BaseURL></Representation>
    </MPD>`
    expect(extractFacebookMediaFromText(JSON.stringify({ dash_manifest }))).toEqual([
      { url: 'https://cdn.test/audio', kind: 'audio', quality: 'DASH', label: 'Audio', mimeType: 'audio/mp4' },
      { url: 'https://cdn.test/mixed', kind: 'video', quality: 'DASH', label: 'DASH', mimeType: 'video/mp4' },
    ])
  })

  it('skips malformed strings, relative URLs and non-HTTP schemes without losing valid fields', () => {
    const text = String.raw`{"hd_src":"https://cdn.test/\q","sd_src":"https://","playable_url":"javascript:void(0)","browser_native_hd_url":"https://cdn.test/ok"}
      <MPD><Representation><BaseURL>ftp://cdn.test/bad</BaseURL><BaseURL>/relative</BaseURL></Representation></MPD>`
    expect(extractFacebookMediaFromText(text)).toEqual([
      { url: 'https://cdn.test/ok', kind: 'video', quality: 'HD', label: 'HD MP4', mimeType: 'video/mp4' },
    ])
  })

  it('ignores media in text without any Facebook field marker', () => {
    const text = '<MPD><Representation><BaseURL>https://cdn.test/unrelated.mp4</BaseURL></Representation></MPD>'
    expect(extractFacebookMediaFromText(text)).toEqual([])
  })
})
