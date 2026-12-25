import { crc32 } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DownloadManager } from '../src/core/download-manager'
import { rewriteToMaxRes, selectImageFallback } from '../src/core/max-res-rewriter'
import { formatMediaFilename, formatZipEntryName } from '../src/core/naming'
import type { DownloadJob } from '../src/core/types'
import { buildZip } from '../src/core/zip-builder'

describe('rewriteToMaxRes', () => {
  it.each([
    ['x', 'https://pbs.twimg.com/media/abc.jpg?name=small', 'https://pbs.twimg.com/media/abc.jpg?name=orig'],
    ['pinterest', 'https://i.pinimg.com/236x/ab/cd/ef.jpg', 'https://i.pinimg.com/originals/ab/cd/ef.jpg'],
    ['reddit', 'https://preview.redd.it/xyz.png?width=640&crop=smart', 'https://i.redd.it/xyz.png'],
    ['instagram', 'https://scontent.cdninstagram.com/v/s640x640/a.jpg?ig_cache_key=abc&x=1', 'https://scontent.cdninstagram.com/v/a.jpg?ig_cache_key=abc&x=1'],
    ['instagram', 'https://scontent.cdninstagram.com/v/p640x640/b.jpg?x=2', 'https://scontent.cdninstagram.com/v/b.jpg?x=2'],
    ['instagram', 'https://scontent.cdninstagram.com/v/a.jpg?stp=s640x640_dst-jpg_tt6', 'https://scontent.cdninstagram.com/v/a.jpg?stp=dst-jpg_tt6'],
    ['facebook', 'https://scontent.xx.fbcdn.net/v/a.jpg?stp=dst-jpg_p343x590_tt6&oh=abc&oe=123', 'https://scontent.xx.fbcdn.net/v/a.jpg?stp=dst-jpg_tt6&oh=abc&oe=123'],
    ['facebook', 'https://scontent.xx.fbcdn.net/v/a.jpg?stp=s526x296&ccb=1', 'https://scontent.xx.fbcdn.net/v/a.jpg?ccb=1'],
    ['facebook', 'https://scontent.xx.fbcdn.net/v/p206x206/a.jpg?oh=abc&oe=123', 'https://scontent.xx.fbcdn.net/v/a.jpg?oh=abc&oe=123'],
    ['facebook', 'https://scontent.xx.fbcdn.net/v/s2048x2048/b.jpg?oh=def', 'https://scontent.xx.fbcdn.net/v/b.jpg?oh=def'],
    ['shopee', 'https://cf.shopee.vn/file/abc_tn', 'https://cf.shopee.vn/file/abc'],
  ] as const)('applies the %s rule to %s', (rule, input, url) => {
    expect(rewriteToMaxRes(input)).toEqual({ url, rewritten: true, rule })
  })

  it('leaves an unrelated host unchanged even with a matching size segment', () => {
    const url = 'https://images.example.org/s640x640/a.jpg?name=small'
    expect(rewriteToMaxRes(url)).toEqual({ url, rewritten: false })
  })
})

describe('selectImageFallback', () => {
  const original = { url: 'https://example.org/photo.jpg', width: 640, height: 480 }
  const candidate = 'https://example.org/full.jpg'

  it.each([
    ['failed request', false, 1280, 960, original.url],
    ['smaller area despite greater width', true, 800, 300, original.url],
    ['equal area with different dimensions', true, 960, 320, candidate],
    ['larger area despite smaller width', true, 600, 600, candidate],
  ] as const)('chooses the expected URL given %s', (_, ok, width, height, expected) => {
    expect(selectImageFallback(original, { url: candidate, ok, width, height })).toBe(expected)
  })
})

describe('formatMediaFilename', () => {
  const template = '{platform}/{author}/{date}_{title}'

  it('puts the dated filename under the platform and author', () => {
    const context = { platform: 'X', author: 'Ari', date: '2025-04-03', title: 'Sunset', ext: 'jpg' }
    expect(formatMediaFilename(template, context)).toBe('X/Ari/2025-04-03_Sunset.jpg')
  })

  it('drops empty folders and separators without losing the existing extension', () => {
    expect(formatMediaFilename(template, { platform: 'X', author: '', title: 'photo.png' })).toBe('X/photo.png')
  })

  it('removes traversal and forbidden characters without duplicating the extension', () => {
    const context = { platform: '../X', author: 'A../..\\:ri', title: '../ph<o>to|?*".jpg', ext: 'jpg' }
    expect(formatMediaFilename(template, context)).toBe('X/Ari/photo.jpg')
  })
})

describe('formatZipEntryName', () => {
  it.each([
    [9, '01_photo.jpg'],
    [100, '001_photo.jpg'],
  ] as const)('pads the first index for %i entries', (total, expected) => {
    expect(formatZipEntryName(1, total, 'photo.jpg')).toBe(expected)
  })

  it('numbers collisions after sanitization and before the extension', () => {
    const used = new Set<string>()
    expect(formatZipEntryName(1, 3, 'photo.jpg', used)).toBe('01_photo.jpg')
    expect(formatZipEntryName(1, 3, 'photo?.jpg', used)).toBe('01_photo_2.jpg')
    expect(formatZipEntryName(1, 3, 'photo.jpg', used)).toBe('01_photo_3.jpg')
  })
})

describe('buildZip', () => {
  const endRecordSize = 22

  it('links the end record and directory to the exact stored files in order', () => {
    const files = [
      { name: '01_photo.bin', data: Buffer.from([0, 255, 128, 1]) },
      { name: '02_ảnh.txt', data: Buffer.from('Hà Nội\n') },
    ]
    const zip = Buffer.from(buildZip(files))
    const signature = (offset: number) => zip.toString('latin1', offset, offset + 4)
    const end = zip.length - endRecordSize
    expect(signature(end)).toBe('PK\x05\x06')
    expect(zip.readUInt16LE(end + 8)).toBe(files.length)
    expect(zip.readUInt16LE(end + 10)).toBe(files.length)
    const directory = zip.readUInt32LE(end + 16)
    expect(directory + zip.readUInt32LE(end + 12)).toBe(end)

    let central = directory
    let local = 0
    for (const { name, data } of files) {
      expect(signature(central)).toBe('PK\x01\x02')
      expect(zip.readUInt32LE(central + 42)).toBe(local)
      expect(signature(local)).toBe('PK\x03\x04')
      expect(zip.readUInt16LE(local + 8)).toBe(0)
      expect(zip.readUInt16LE(central + 10)).toBe(0)
      const checksum = crc32(data)
      expect(zip.readUInt32LE(local + 14)).toBe(checksum)
      expect(zip.readUInt32LE(central + 16)).toBe(checksum)
      expect(zip.readUInt32LE(local + 18)).toBe(data.length)
      expect(zip.readUInt32LE(local + 22)).toBe(data.length)
      expect(zip.readUInt32LE(central + 20)).toBe(data.length)
      expect(zip.readUInt32LE(central + 24)).toBe(data.length)

      const localNameEnd = local + 30 + zip.readUInt16LE(local + 26)
      const centralNameEnd = central + 46 + zip.readUInt16LE(central + 28)
      expect(zip.toString('utf8', local + 30, localNameEnd)).toBe(name)
      expect(zip.toString('utf8', central + 46, centralNameEnd)).toBe(name)
      const start = localNameEnd + zip.readUInt16LE(local + 28)
      expect(zip.subarray(start, start + data.length)).toEqual(data)
      local = start + data.length
      central = centralNameEnd + zip.readUInt16LE(central + 30) + zip.readUInt16LE(central + 32)
    }
    expect(local).toBe(directory)
    expect(central).toBe(end)
  })

  it('marks non-ASCII filenames as UTF-8 in both headers', () => {
    const zip = Buffer.from(buildZip([{ name: 'ảnh.jpg', data: Buffer.from([1]) }]))
    const central = zip.readUInt32LE(zip.length - endRecordSize + 16)
    const utf8 = 1 << 11
    expect(zip.readUInt16LE(6) & utf8).toBe(utf8)
    expect(zip.readUInt16LE(central + 8) & utf8).toBe(utf8)
  })
})

describe('DownloadManager', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function job(id: number, status: DownloadJob['status']): DownloadJob {
    return {
      id: 'job-' + id,
      tabId: 7,
      mediaId: 'photo-' + id,
      variantId: 'original',
      url: 'https://example.org/' + id + '.jpg',
      filename: id + '.jpg',
      status,
      downloadId: status === 'queued' ? undefined : id,
      bytesReceived: status === 'completed' ? 1024 : 0,
      totalBytes: 1024,
      createdAt: id,
      updatedAt: id,
    }
  }

  function mockChrome(jobs: DownloadJob[]) {
    const stored = { downloadall_jobs_v1: jobs }
    const session = {
      get: async () => structuredClone(stored),
      set: async (values: Record<string, DownloadJob[]>) => {
        Object.assign(stored, structuredClone(values))
      },
    }
    const downloads = {
      cancel: vi.fn<(id: number) => Promise<void>>().mockResolvedValue(undefined),
      search: vi.fn(async ({ id }: chrome.downloads.DownloadQuery) => [
        { id, state: 'complete', bytesReceived: 1024, totalBytes: 1024 },
      ]),
    }
    vi.stubGlobal('chrome', { storage: { session }, downloads })
    return downloads
  }

  it.each(['resolves', 'rejects'])('persists completion when Chrome finishes before cancellation %s', async outcome => {
    const pending = job(42, 'downloading')
    const downloads = mockChrome([pending])
    if (outcome === 'rejects') downloads.cancel.mockRejectedValueOnce(new Error('Download already finished'))
    const manager = new DownloadManager()

    const result = await manager.cancelDownload(pending.id)

    expect(downloads.cancel).toHaveBeenCalledWith(42)
    expect(downloads.search).toHaveBeenCalledWith({ id: 42 })
    const completed = { id: pending.id, status: 'completed', bytesReceived: 1024 }
    expect(result).toMatchObject(completed)
    expect(await manager.loadJobs()).toMatchObject([completed])
  })

  it('keeps every active job and the 100 most recently updated terminal jobs when saving', async () => {
    const active = [job(1, 'queued'), job(2, 'downloading'), job(3, 'queued'), job(4, 'downloading')]
    const statuses = ['completed', 'failed', 'cancelled', 'interrupted'] as const
    const recent = Array.from({ length: 99 }, (_, i) => job(i + 10, statuses[i % statuses.length]))
    const oldest = job(9, 'completed')
    const finishing = job(5, 'downloading')
    mockChrome([...active, ...recent, oldest, finishing])
    const manager = new DownloadManager()

    await manager.handleDownloadDelta({ id: 5, state: { previous: 'in_progress', current: 'complete' } })

    const saved = await manager.loadJobs()
    expect(saved).toHaveLength(active.length + 100)
    expect(saved).toEqual(expect.arrayContaining(active))
    expect(saved).toContainEqual(expect.objectContaining({ id: finishing.id, status: 'completed' }))
    expect(saved.map(entry => entry.id)).not.toContain(oldest.id)
  })
})
