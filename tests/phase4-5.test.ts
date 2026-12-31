import { describe, expect, it, vi } from 'vitest'
import { fullOnlyAdapters } from '../src/adapters/full/index'
import { SHARED_PLATFORM_ADAPTERS } from '../src/adapters/platforms'
import { getRegisteredAdapters } from '../src/adapters/registry'
import { parseDashManifest } from '../src/core/dash-parser'
import { parseHlsPlaylist } from '../src/core/hls-parser'
import {
  decryptAes128Segment,
  deriveHlsIv,
  downloadAndAssembleSegments,
  downloadSegments,
  UNSUPPORTED_PROTECTED_STREAM_MESSAGE,
} from '../src/core/stream-downloader'

describe('parseHlsPlaylist', () => {
  const playlistUrl = 'https://media.example/hls/main.m3u8'

  it('sorts variants by descending height then bandwidth and resolves variant and audio URLs', () => {
    const playlist = parseHlsPlaylist(`#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="main",NAME="English",LANGUAGE="en",DEFAULT=YES,URI="../audio/en.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="main",NAME="French",LANGUAGE="fr",DEFAULT=NO,URI="../audio/fr.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1280x720,AUDIO="main"
video/720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080,AUDIO="main"
video/1080-low.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080,AUDIO="main"
video/1080-high.m3u8`, playlistUrl)

    expect(playlist).toMatchObject({
      kind: 'master',
      variants: [
        { height: 1080, bandwidth: 4000000, audioGroupId: 'main', url: 'https://media.example/hls/video/1080-high.m3u8' },
        { height: 1080, bandwidth: 3000000, url: 'https://media.example/hls/video/1080-low.m3u8' },
        { height: 720, bandwidth: 5000000, url: 'https://media.example/hls/video/720.m3u8' },
      ],
      audioTracks: [
        { groupId: 'main', name: 'English', language: 'en', isDefault: true, url: 'https://media.example/audio/en.m3u8' },
        { groupId: 'main', name: 'French', language: 'fr', isDefault: false, url: 'https://media.example/audio/fr.m3u8' },
      ],
    })
  })

  it('applies the init map and AES-128 key across segments and scopes a byte range to one segment', () => {
    const playlist = parseHlsPlaylist(`#EXTM3U
#EXT-X-VERSION:6
#EXT-X-TARGETDURATION:6
#EXT-X-MEDIA-SEQUENCE:42
#EXT-X-MAP:URI="init.mp4"
#EXT-X-KEY:METHOD=AES-128,URI="../keys/media.key",IV=0x00112233445566778899aabbccddeeff
#EXTINF:5.5,
#EXT-X-BYTERANGE:1024@32
part.m4s
#EXTINF:4,
next.m4s
#EXT-X-ENDLIST`, playlistUrl)
    const key = { method: 'AES-128', uri: 'https://media.example/keys/media.key', ivHex: '0x00112233445566778899aabbccddeeff' }
    const initUrl = 'https://media.example/hls/init.mp4'

    expect(playlist).toMatchObject({
      kind: 'media',
      mediaSequence: 42,
      hasUnsupportedEncryption: false,
      segments: [
        { url: 'https://media.example/hls/part.m4s', duration: 5.5, sequence: 42, initUrl, key, byteRange: { length: 1024, offset: 32 } },
        { url: 'https://media.example/hls/next.m4s', duration: 4, sequence: 43, initUrl, key, byteRange: undefined },
      ],
    })
  })

  it('flags SAMPLE-AES on both the playlist and segment key', () => {
    const playlist = parseHlsPlaylist(`#EXTM3U
#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key.bin"
#EXTINF:6,
part.ts`, playlistUrl)

    expect(playlist).toMatchObject({
      kind: 'media',
      hasUnsupportedEncryption: true,
      segments: [{ key: { method: 'UNSUPPORTED' } }],
    })
  })
})

describe('parseDashManifest', () => {
  const manifestUrl = 'https://media.example/dash/main.mpd'

  it.each([
    ['$Number$', [7, 8, 9]],
    ['$Time$', [12, 16, 20]],
  ] as const)('expands %s and the representation ID across a repeated timeline', (token, values) => {
    const manifest = parseDashManifest(`<MPD>
      <Period>
        <AdaptationSet mimeType="video/mp4">
          <SegmentTemplate startNumber="7" initialization="$RepresentationID$/init.mp4" media="$RepresentationID$/${token}.m4s">
            <SegmentTimeline>
              <S t="12" d="4" r="1"/>
              <S d="2"/>
            </SegmentTimeline>
          </SegmentTemplate>
          <Representation id="hd" bandwidth="3000000"/>
        </AdaptationSet>
      </Period>
    </MPD>`, manifestUrl)

    expect(manifest).toMatchObject({
      hasProtectedContent: false,
      tracks: [{
        id: 'hd',
        initUrl: 'https://media.example/dash/hd/init.mp4',
        segmentUrls: values.map(value => `https://media.example/dash/hd/${value}.m4s`),
      }],
    })
  })

  it('resolves SegmentList initialization and SegmentURL entries in document order', () => {
    const manifest = parseDashManifest(`<MPD>
      <Period>
        <AdaptationSet mimeType="audio/mp4">
          <Representation id="en" bandwidth="128000">
            <BaseURL>audio/</BaseURL>
            <SegmentList duration="4">
              <Initialization sourceURL="init.mp4"/>
              <SegmentURL media="z.m4s"/>
              <SegmentURL media="a.m4s"/>
            </SegmentList>
          </Representation>
        </AdaptationSet>
      </Period>
    </MPD>`, manifestUrl)

    expect(manifest.tracks).toMatchObject([{
      kind: 'audio',
      initUrl: 'https://media.example/dash/audio/init.mp4',
      segmentUrls: ['https://media.example/dash/audio/z.m4s', 'https://media.example/dash/audio/a.m4s'],
    }])
  })

  it('flags ContentProtection on the manifest and only the affected track', () => {
    const manifest = parseDashManifest(`<MPD>
      <Period>
        <AdaptationSet mimeType="video/mp4">
          <ContentProtection schemeIdUri="urn:mpeg:dash:mp4protection:2011" value="cenc"/>
          <Representation id="video" bandwidth="3000000"><BaseURL>video.mp4</BaseURL></Representation>
        </AdaptationSet>
        <AdaptationSet mimeType="audio/mp4">
          <Representation id="audio" bandwidth="128000"><BaseURL>audio.mp4</BaseURL></Representation>
        </AdaptationSet>
      </Period>
    </MPD>`, manifestUrl)

    expect(manifest.hasProtectedContent).toBe(true)
    expect(manifest.tracks.find(track => track.id === 'video')?.isProtected).toBe(true)
    expect(manifest.tracks.find(track => track.id === 'audio')?.isProtected).toBe(false)
  })
})

describe('deriveHlsIv', () => {
  it('uses all 16 bytes of an explicit hex IV in preference to the sequence number', () => {
    expect(deriveHlsIv('0x00112233445566778899aabbccddeeff', 42)).toEqual(
      Uint8Array.of(0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff),
    )
  })

  it('left-pads the big-endian media sequence to 16 bytes when the IV is omitted', () => {
    expect(deriveHlsIv(undefined, 0x0102030405)).toEqual(Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5))
  })
})

describe('stream downloader', () => {
  const keyBytes = new TextEncoder().encode('0123456789abcdef')
  const urls = ['https://media.example/first.ts', 'https://media.example/second.ts']

  it('bounds downloads to one ordered window and stops when the writer closes', async () => {
    const progress: number[] = []
    const chunks = downloadSegments({
      initUrl: 'data:,init',
      urls: ['data:,A', 'data:,B', 'data:,C', 'data:,D', 'data:,E'],
      concurrency: 2,
      onProgress: n => progress.push(n),
    })
    const read = async () => new TextDecoder().decode((await chunks.next()).value)
    expect(await read()).toBe('init')
    expect(progress).toEqual([])
    expect(await read()).toBe('A')
    expect(await read()).toBe('B')
    expect(progress).toEqual([1, 2])
    expect(await read()).toBe('C')
    await chunks.return(undefined)
    expect(progress).toEqual([1, 2, 3, 4])
  })

  it('does not yield buffered segments after cancellation', async () => {
    const controller = new AbortController()
    const chunks = downloadSegments({ urls: ['data:,A', 'data:,B'], signal: controller.signal })
    expect((await chunks.next()).done).toBe(false)
    controller.abort()
    await expect(chunks.next()).rejects.toMatchObject({ name: 'AbortError' })
  })

  async function encrypt(plaintext: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer>) {
    const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-CBC', false, ['encrypt'])
    return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, plaintext))
  }

  it('round-trips a WebCrypto AES-CBC payload through decryptAes128Segment', async () => {
    const plaintext = new TextEncoder().encode('A segment spanning more than one block.')
    const iv = new Uint8Array(16).fill(0x5a)
    const encrypted = await encrypt(plaintext, iv)

    await expect(decryptAes128Segment(encrypted, keyBytes, iv)).resolves.toEqual(plaintext)
  })

  it('rejects an unsupported key anywhere in the playlist before fetching even the init segment', async () => {
    const fetcher = vi.fn<typeof fetch>()

    await expect(downloadAndAssembleSegments({
      urls,
      initUrl: 'https://media.example/init.mp4',
      segmentKeys: [{ method: 'NONE', sequence: 42 }, { method: 'UNSUPPORTED', sequence: 43 }],
      fetcher,
    })).rejects.toThrow(new Error(UNSUPPORTED_PROTECTED_STREAM_MESSAGE))
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('assembles decrypted AES-128 segments in playlist order when the second finishes first', async () => {
    const uri = 'https://media.example/media.key'
    const first = await encrypt(Uint8Array.of(0, 1, 2), new Uint8Array(16).fill(0x11))
    const secondIv = new Uint8Array(16)
    secondIv[15] = 43
    const second = await encrypt(Uint8Array.of(3, 4, 255), secondIv)

    let releaseFirst: (response: Response) => void
    const pendingFirst = new Promise<Response>(resolve => { releaseFirst = resolve })
    const fetcher: typeof fetch = async url => {
      if (url === uri) return new Response(keyBytes)
      if (url === urls[0]) return pendingFirst
      if (url === urls[1]) return new Response(second)
      throw new Error(`Unexpected segment request: ${url}`)
    }

    const bytes = await downloadAndAssembleSegments({
      urls,
      segmentKeys: [
        { method: 'AES-128', uri, sequence: 42, ivHex: '0x11111111111111111111111111111111' },
        { method: 'AES-128', uri, sequence: 43 },
      ],
      concurrency: 2,
      fetcher,
      onProgress(completed) {
        if (completed === 1) releaseFirst(new Response(first))
      },
    })

    expect(bytes).toEqual(Uint8Array.of(0, 1, 2, 3, 4, 255))
  })
})

describe('platform adapters', () => {
  it.each([
    ['tiktok', 'https://www.tiktok.com/@creator/photo/12345', { author: 'creator', postId: '12345', isCarousel: true }],
    ['instagram', 'https://www.instagram.com/p/AbC_9/?img_index=2', { postId: 'AbC_9' }],
    ['facebook', 'https://www.facebook.com/studio/videos/67890/', { author: 'studio', postId: '67890' }],
    ['x', 'https://x.com/artist/status/23456/photo/1', { author: 'artist', postId: '23456' }],
    ['pinterest', 'https://www.pinterest.com/pin/34567/', { postId: '34567' }],
  ] as const)('matches %s and extracts post metadata', (platform, url, metadata) => {
    const matches = SHARED_PLATFORM_ADAPTERS.filter(adapter => adapter.matches(url))
    expect(matches.map(adapter => adapter.id)).toEqual([platform])
    expect(matches[0].extractMeta?.(url, 'Example post')).toMatchObject({ platform, title: 'Example post', ...metadata })
    expect(getRegisteredAdapters().find(adapter => adapter.matches(url))?.id).toBe(platform)
  })

  it('excludes the YouTube adapter from the default store registry', () => {
    expect(getRegisteredAdapters().map(adapter => adapter.id)).not.toContain('youtube')
  })

  it.each([
    ['https://youtube.com/watch?v=AbC123_xyZ0&t=20', 'AbC123_xyZ0'],
    ['https://youtu.be/QrS456-uvw7?si=abc', 'QrS456-uvw7'],
  ])('extracts the video ID from %s with the full-only adapter', (url, videoId) => {
    const adapter = fullOnlyAdapters.find(candidate => candidate.matches(url))
    expect(adapter?.id).toBe('youtube')
    expect(adapter?.extractMeta?.(url)).toMatchObject({ platform: 'youtube', postId: videoId })
  })
})
