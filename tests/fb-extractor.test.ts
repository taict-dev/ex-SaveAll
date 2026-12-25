import { describe, expect, it } from 'vitest'
import {
  extractFacebookMediaForVideo,
  extractFacebookMediaFromText,
  extractFacebookVideoId,
  extractPosterToken,
  hasFacebookMediaMarker,
  isFacebookHost,
} from '../src/core/fb-extractor'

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

describe('extractFacebookVideoId', () => {
  it.each([
    ['https://www.facebook.com/reel/1234567890123456789/', '1234567890123456789'],
    ['https://facebook.com/reels/123?ref=home', '123'],
    ['https://m.facebook.com/page/videos/456/', '456'],
    ['https://facebook.com/watch?v=789', '789'],
    ['https://facebook.com/watch/?ref=feed&v=321&t=5', '321'],
    ['https://fb.com/video.php?ref=share&video_id=654', '654'],
    ['https://facebook.com/stories/alice/987/', '987'],
    ['https://facebook.com/posts/123?v=456', undefined],
    ['https://facebook.com/reel/123abc', undefined],
    ['https://example.org/videos/123', undefined],
  ] as const)('reads the video ID from %s', (url, expected) => {
    expect(extractFacebookVideoId(url)).toBe(expected)
  })
})

describe('extractPosterToken', () => {
  it.each([
    ['https://cdn.test/p/471234567_1234567890_n.jpg?sig=1#frame', '471234567_1234567890_n'],
    ['http://cdn.test/1234567890.webp', '1234567890'],
    ['https://cdn.test/123456789.jpg', undefined],
    ['https://cdn.test/poster.jpg?sig=1234567890', undefined],
    ['https://cdn.test/thumbnail.png', undefined],
    ['ftp://cdn.test/471234567_1234567890_n.jpg', undefined],
    ['/471234567_1234567890_n.jpg', undefined],
  ] as const)('reads the filename stem from %s', (url, expected) => {
    expect(extractPosterToken(url)).toBe(expected)
  })
})

describe('hasFacebookMediaMarker', () => {
  it.each(['playable_url_dash', 'browser_native_hd_url', 'hd_src', 'sd_src', 'dash_manifest_xml_string', 'progressive_url'])('recognizes %s in a payload', field => {
    expect(hasFacebookMediaMarker(`{"${field}":null}`)).toBe(true)
  })

  it('ignores unrelated URLs and raw manifests', () => {
    expect(hasFacebookMediaMarker('{"url":"https://cdn.test/clip.mp4"}<MPD></MPD>')).toBe(false)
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

  it('keeps progressive quality local to each video and defaults to SD', () => {
    const text = JSON.stringify([
      { quality: 'SD', progressive_url: 'https://cdn.test/sd.mp4' },
      { progressive_url: 'https://cdn.test/hd.mp4', quality: 'HD' },
      { progressive_url: 'https://cdn.test/default.mp4' },
    ])
    expect(extractFacebookMediaFromText(text)).toEqual([
      { url: 'https://cdn.test/hd.mp4', kind: 'video', quality: 'HD', label: 'MP4', mimeType: 'video/mp4' },
      { url: 'https://cdn.test/sd.mp4', kind: 'video', quality: 'SD', label: 'MP4', mimeType: 'video/mp4' },
      { url: 'https://cdn.test/default.mp4', kind: 'video', quality: 'SD', label: 'MP4', mimeType: 'video/mp4' },
    ])
  })

  it.each(['1080', '720'])('recognizes a %s resolution before a progressive URL', resolution => {
    const text = JSON.stringify({ resolution, progressive_url: 'https://cdn.test/clip.mp4' })
    expect(extractFacebookMediaFromText(text)).toMatchObject([{ quality: 'HD', label: 'MP4' }])
  })

  it('extracts direct HTTP and HTTPS DASH URLs and rejects other schemes', () => {
    const text = String.raw`[{"playable_url_dash":"https:\/\/cdn.test\/clip.mpd?a=1\u0026b=2"},{"playable_url_dash":"http://cdn.test/live.mpd"},{"playable_url_dash":"ftp://cdn.test/bad.mpd"}]`
    expect(extractFacebookMediaFromText(text)).toEqual([
      { url: 'https://cdn.test/clip.mpd?a=1&b=2', kind: 'video', quality: 'DASH', label: 'DASH', mimeType: 'application/dash+xml' },
      { url: 'http://cdn.test/live.mpd', kind: 'video', quality: 'DASH', label: 'DASH', mimeType: 'application/dash+xml' },
    ])
  })

  it.each(['dash_manifest', 'dash_manifest_xml_string', 'playable_url_dash'])('decodes escaped %s, inherits track attributes and ranks video by height', field => {
    const xml = `<MPD><Period>
      <AdaptationSet width="1280" height="720" mimeType="video/mp4">
        <Representation><BaseURL>\r\n\thttps://cdn.test/sd?a=1&amp;b=&#x32;&#38;c=3</BaseURL></Representation>
        <Representation width='1920' height='1080'><BaseURL>https://cdn.test/hd</BaseURL></Representation>
      </AdaptationSet>
      <AdaptationSet mimeType="audio/mp4">
        <Representation><BaseURL>https://cdn.test/audio?q=&quot;&lt;x&gt;&#39;</BaseURL></Representation>
      </AdaptationSet>
    </Period></MPD>`
    const text = JSON.stringify({ [field]: xml }).replaceAll('<', '\\u003C').replaceAll('>', '\\u003E')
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

describe('extractFacebookMediaForVideo', () => {
  const first = 'https://cdn.test/first.mp4'
  const second = 'https://cdn.test/second.mp4'
  const text = JSON.stringify({
    videos: [
      { id: '1234567890123', caption: 'A literal "{"', image: { uri: 'https://cdn.test/471234567_1234567890_n.jpg' }, hd_src: first },
      { sd_src: second, video_id: 9876543210123, image: { id: '512', uri: 'https://cdn.test/471234567_9876543210_n.jpg' } },
    ],
  })

  it.each([
    [{ videoId: '1234567890123' }, first],
    [{ videoId: '9876543210123' }, second],
    [{ posterToken: '471234567_1234567890_n' }, first],
    [{ posterToken: '471234567_9876543210_n' }, second],
    [{ videoId: '0', posterToken: '471234567_9876543210_n' }, second],
  ] as const)('isolates adjacent videos using %o', (hint, expected) => {
    expect(extractFacebookMediaForVideo(text, hint).map(item => item.url)).toEqual([expected])
  })

  it.each([{}, { videoId: ' ', posterToken: '' }, { videoId: '9876543210' }, { posterToken: '471234567_.*' }])('rejects empty or unmatched hints %o', hint => {
    expect(extractFacebookMediaForVideo(text, hint)).toEqual([])
  })

  it('requires a media marker even with a matching ID', () => {
    const raw = `{"id":"42","xml":"<MPD><Representation><BaseURL>${first}</BaseURL></Representation></MPD>"}`
    expect(extractFacebookMediaForVideo(raw, { videoId: '42' })).toEqual([])
  })

  it('returns no media when only a sibling has a playable URL', () => {
    const empty = { id: '42', poster: 'matching_poster' }
    const playable = { id: '43', hd_src: second }
    for (const videos of [[empty, playable], [playable, empty]]) {
      const raw = JSON.stringify({ videos })
      expect(extractFacebookMediaForVideo(raw, { videoId: '42' })).toEqual([])
      expect(extractFacebookMediaForVideo(raw, { posterToken: 'matching_poster' })).toEqual([])
    }
  })

  it('excludes fields outside the lookback and forward window', () => {
    const raw = JSON.stringify({ hd_src: first, before: 'x'.repeat(1500), id: '42', sd_src: second, after: 'x'.repeat(30000), playable_url: first })
    expect(extractFacebookMediaForVideo(raw, { videoId: '42' }).map(item => item.url)).toEqual([second])
  })

  it.each(['"video_id" : 456', '"id": "9876543210123"'])('stops at a later %s in a partial payload', boundary => {
    const raw = `"videoId": "123", "hd_src":"${first}", "padding":"${'x'.repeat(220)}", ${boundary}, "hd_src":"${second}"`
    expect(extractFacebookMediaForVideo(raw, { videoId: '123' }).map(item => item.url)).toEqual([first])
  })

  it('merges repeated matches by kind and URL and ranks quality before height', () => {
    const dash_manifest = `<MPD>
      <Representation height="360"><BaseURL>https://cdn.test/low</BaseURL></Representation>
      <Representation mimeType="audio/mp4"><BaseURL>${first}</BaseURL></Representation>
    </MPD>`
    const raw = JSON.stringify([
      { video_fbid: 42, sd_src: first, dash_manifest },
      { videoId: '42', hd_src: first, sd_src: second, dash_manifest: '<MPD><Representation height="720"><BaseURL>https://cdn.test/high</BaseURL></Representation></MPD>' },
    ])
    expect(extractFacebookMediaForVideo(raw, { videoId: '42' }).map(({ kind, quality, url }) => [kind, quality, url])).toEqual([
      ['video', 'HD', first],
      ['video', 'SD', second],
      ['video', 'DASH', 'https://cdn.test/high'],
      ['video', 'DASH', 'https://cdn.test/low'],
      ['audio', 'DASH', first],
    ])
  })

  it('limits extraction to eight matches across both hints', () => {
    const videos = Array.from({ length: 9 }, (_, i) => ({ id: '42', poster: 'matching_poster', hd_src: `https://cdn.test/${i}` }))
    const matches = extractFacebookMediaForVideo(JSON.stringify(videos), { videoId: '42', posterToken: 'matching_poster' })
    expect(matches.map(item => item.url)).toEqual(videos.slice(0, 8).map(video => video.hd_src))
  })
})
