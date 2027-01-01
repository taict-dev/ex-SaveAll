import { afterEach, describe, expect, it, vi } from 'vitest'
import background from '../entrypoints/background'
import { DownloadManager } from '../src/core/download-manager'
import { classifyMediaKind, mergeCandidatesIntoState, parseContentLength, sanitizeFilename } from '../src/core/media-resolver'
import type { RawMediaCandidate, RuntimeRequest, TabMediaState } from '../src/core/types'

const pageUrl = 'https://site.example/watch/1'
const mediaUrl = 'https://cdn.example/video/clip.mp4'
const alternativeUrl = 'https://cdn.example/video/clip-1080.mp4'

describe('classifyMediaKind', () => {
  it.each([
    ['clip.mp4', 'video/mp4', 'video'],
    ['photo.jpg', 'image/jpeg', 'image'],
    ['song.mp3', 'audio/mpeg', 'audio'],
    ['archive.zip', 'application/zip', 'file'],
    ['index.html', 'text/html', null],
    ['app.js', 'application/javascript', null],
    ['style.css', 'text/css', null],
  ] as const)('classifies %s (%s) as %s', (name, mimeType, kind) => {
    expect(classifyMediaKind('https://cdn.example/' + name, mimeType)).toBe(kind)
  })
})

describe('parseContentLength', () => {
  it('reports the exact byte count for a valid length', () => {
    expect(parseContentLength([{ name: 'Content-Length', value: '4096' }])).toEqual({ sizeBytes: 4096, sizeStatus: 'actual' })
  })

  it('uses the Content-Range total for an HTTP 206 response', () => {
    const headers = [
      { name: 'Content-Length', value: '1024' },
      { name: 'Content-Range', value: 'bytes 0-1023/8388608' },
    ]
    expect(parseContentLength(headers)).toEqual({ sizeBytes: 8388608, sizeStatus: 'actual' })
  })

  it.each([undefined, '', 'invalid', '-1'])('reports an unknown size for %s', value => {
    const headers = value === undefined ? [] : [{ name: 'content-length', value }]
    expect(parseContentLength(headers)).toEqual({ sizeStatus: 'unknown' })
  })
})

describe('sanitizeFilename', () => {
  it('removes forbidden characters while keeping the extension', () => {
    const filename = sanitizeFilename('clip<>:"/\\|?*movie.mp4')
    expect(filename).not.toMatch(/[<>:"/\\|?*\x00-\x1f]/)
    expect(filename).toMatch(/\.mp4$/)
  })

  it('caps the filename length without truncating the extension', () => {
    const filename = sanitizeFilename('a'.repeat(512) + '.webm')
    expect(filename).toHaveLength(120)
    expect(filename).toMatch(/^a+\.webm$/)
    expect(sanitizeFilename('a'.repeat(1024) + '.webm')).toBe(filename)
  })
})

const tab: TabMediaState = { tabId: 7, documentUrl: pageUrl, items: [] }
const clip: RawMediaCandidate = {
  url: mediaUrl,
  kind: 'video',
  source: 'dom',
  sizeStatus: 'unknown',
}

describe('mergeCandidatesIntoState', () => {
  it('keeps photos while excluding tracking endpoints regardless of discovery source', () => {
    const photo = 'https://cdn.example/photos/pixel-art.png'
    const state = mergeCandidatesIntoState(tab, [
      { url: 'https://t.co/i/adsct', kind: 'image', source: 'dom' },
      { url: 'https://analytics.twitter.com/i/adsct', mimeType: 'image/gif', source: 'webRequest' },
      { url: 'https://ubta.tracking.shopee.vn/event.png', source: 'hook' },
      { url: 'https://cdn.example/pixel.gif?id=1', kind: 'image', source: 'dom' },
      { url: photo, kind: 'image', source: 'dom' },
    ], [])
    expect(state.items.flatMap(item => item.variants.map(v => v.url))).toEqual([photo])
  })

  it('deduplicates repeated observations within one tab and document', () => {
    const first = mergeCandidatesIntoState(tab, [clip, { ...clip }], [])
    expect(first.items).toHaveLength(1)
    const originalId = first.items[0]?.id
    expect(originalId).toBeDefined()
    const next = mergeCandidatesIntoState(first, [{ ...clip }], [])
    expect(next.items).toHaveLength(1)
    expect(next.items[0]?.id).toBe(originalId)
  })

  it('replaces the previous document on navigation in the same tab', () => {
    const first = mergeCandidatesIntoState(tab, [clip], [])
    const documentUrl = 'https://site.example/watch/2'
    const next = mergeCandidatesIntoState({ ...first, documentUrl }, [{ ...clip, url: alternativeUrl }], [])
    expect(next).toMatchObject({
      tabId: tab.tabId,
      documentUrl,
      items: [{ tabId: tab.tabId, documentUrl, variants: [{ url: alternativeUrl }] }],
    })
  })

  it('keeps distinct variants under one canonical URL without repeating them', () => {
    const hd = { ...clip, url: mediaUrl + '?quality=1080', width: 1920, height: 1080 }
    const first = mergeCandidatesIntoState(tab, [clip, hd], [])
    const next = mergeCandidatesIntoState(first, [hd], [])
    expect(next.items).toMatchObject([{ variants: [{ url: mediaUrl }, { url: hd.url, width: 1920, height: 1080 }] }])
  })

  it('fills missing metadata and only replaces a size with a more reliable measurement', () => {
    const first = mergeCandidatesIntoState(tab, [clip], [])
    expect(first.items[0]?.variants[0]?.sizeStatus).toBe('unknown')
    const estimate: RawMediaCandidate = { ...clip, sizeBytes: 4096, sizeStatus: 'estimated', width: 1280, height: 720 }
    const second = mergeCandidatesIntoState(first, [estimate, clip], [])
    expect(second.items[0]?.variants[0]).toMatchObject({ width: 1280, height: 720, sizeBytes: 4096, sizeStatus: 'estimated' })
    const third = mergeCandidatesIntoState(second, [{ url: mediaUrl, source: 'webRequest', mimeType: 'video/mp4', sizeBytes: 3072, sizeStatus: 'actual' }], [])
    const measured = { width: 1280, height: 720, mimeType: 'video/mp4', sizeBytes: 3072, sizeStatus: 'actual' }
    expect(third.items[0]?.variants[0]).toMatchObject(measured)
    const last = mergeCandidatesIntoState(third, [{ ...clip, sizeStatus: 'estimated', sizeBytes: 8192 }, clip], [])
    expect(last.items).toMatchObject([{ variants: [measured] }])
  })

  it('keeps the actual webRequest size when a hook reports a different actual size for the same URL', () => {
    const first = mergeCandidatesIntoState(tab, [{ ...clip, source: 'webRequest', sizeStatus: 'actual', sizeBytes: 8388608 }], [])
    const next = mergeCandidatesIntoState(first, [{ ...clip, source: 'hook', sizeStatus: 'actual', sizeBytes: 1024 }], [])
    expect(next.items).toMatchObject([{ variants: [{ url: mediaUrl, sizeStatus: 'actual', sizeBytes: 8388608 }] }])
  })

  it.each(['data:video/mp4;base64,AAAA', 'javascript:alert(1)'])('rejects %s even when classified as video', url => {
    const state = mergeCandidatesIntoState(tab, [{ ...clip, url }], [])
    expect(state.items).toHaveLength(0)
  })

  it('keeps different observations of the same URL independent across tabs', () => {
    const first = mergeCandidatesIntoState(tab, [clip], [])
    const otherTab = { ...tab, tabId: 8 }
    const second = mergeCandidatesIntoState(otherTab, [clip], [])
    const updated = mergeCandidatesIntoState(second, [
      { ...clip, sizeStatus: 'actual', sizeBytes: 512 },
      { ...clip, url: alternativeUrl },
    ], [])
    expect(updated.items).toMatchObject([
      { tabId: otherTab.tabId, variants: [{ url: mediaUrl, sizeStatus: 'actual', sizeBytes: 512 }] },
      { tabId: otherTab.tabId, variants: [{ url: alternativeUrl }] },
    ])
    expect(first.items).toMatchObject([{ tabId: tab.tabId, variants: [{ url: mediaUrl, sizeStatus: 'unknown' }] }])
  })
})

type Rule = chrome.declarativeNetRequest.Rule
type Download = Pick<chrome.downloads.DownloadItem, 'id' | 'url' | 'state' | 'bytesReceived' | 'totalBytes'>

function mockChrome() {
  const session: Record<string, unknown> = {}
  const rules = new Map<number, Rule>()
  const items = new Map<number, Download>()
  let nextId = 41

  const downloads = {
    download: vi.fn(async ({ url }: chrome.downloads.DownloadOptions) => {
      const id = nextId++
      items.set(id, { id, url, state: 'in_progress', bytesReceived: 0, totalBytes: 1024 })
      return id
    }),
    cancel: vi.fn(async (id: number) => {
      const item = items.get(id)
      if (item) item.state = 'interrupted'
    }),
    search: vi.fn(async ({ id, state }: chrome.downloads.DownloadQuery) => {
      return structuredClone([...items.values()].filter(item => (id === undefined || item.id === id) && (!state || item.state === state)))
    }),
  }

  const declarativeNetRequest = {
    RuleActionType: { MODIFY_HEADERS: 'modifyHeaders' },
    HeaderOperation: { SET: 'set' },
    ResourceType: { OTHER: 'other', MEDIA: 'media', IMAGE: 'image', XMLHTTPREQUEST: 'xmlhttprequest' },
    getSessionRules: vi.fn(async () => structuredClone([...rules.values()])),
    updateSessionRules: vi.fn(async ({ addRules = [], removeRuleIds = [] }: chrome.declarativeNetRequest.UpdateRuleOptions) => {
      for (const id of removeRuleIds) rules.delete(id)
      for (const rule of addRules) {
        if (rules.has(rule.id)) throw new Error('Duplicate session rule ID')
        rules.set(rule.id, structuredClone(rule))
      }
    }),
  }

  const storage = {
    session: {
      get: vi.fn(async (key?: string | string[] | Record<string, unknown> | null) => {
        if (key == null) return structuredClone(session)
        const keys = typeof key === 'string' ? [key] : Array.isArray(key) ? key : Object.keys(key)
        const values = Object.fromEntries(keys.filter(k => k in session).map(k => [k, session[k]]))
        return structuredClone(Array.isArray(key) || typeof key === 'string' ? values : { ...key, ...values })
      }),
      set: vi.fn(async (values: Record<string, unknown>) => {
        Object.assign(session, structuredClone(values))
      }),
    },
  }

  vi.stubGlobal('chrome', { downloads, declarativeNetRequest, storage, runtime: { id: 'a'.repeat(32) } })
  return { downloads, declarativeNetRequest, storage, rules, items }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function startBackground() {
  mockChrome()
  vi.useFakeTimers()
  const unused = { addListener() {} }
  const onMessage = { addListener: vi.fn() }
  const onUpdated = { addListener: vi.fn() }
  const onHeadersReceived = { addListener: vi.fn() }
  const sendMessage = vi.fn(async () => ({ ok: true }))
  vi.stubGlobal('chrome', {
    ...chrome,
    downloads: { ...chrome.downloads, onChanged: unused },
    contextMenus: { onClicked: unused },
    runtime: {
      ...chrome.runtime, onMessage, onInstalled: unused, onStartup: unused,
      getContexts: async () => [], getURL: (path: string) => path, sendMessage: async () => {},
    },
    tabs: { onUpdated, onRemoved: unused, sendMessage },
    webRequest: { onHeadersReceived },
  })
  background.main()
  const message = onMessage.addListener.mock.calls[0][0]
  const update = onUpdated.addListener.mock.calls[0][0]
  const headers = onHeadersReceived.addListener.mock.calls[0][0]
  function call(request: RuntimeRequest, sender = {}) {
    return new Promise(resolve => message(request, sender, resolve))
  }
  function discover(documentId: string, documentUrl: string, url = mediaUrl, tabId = tab.tabId, frameId = 0) {
    return call({ type: 'MEDIA_DISCOVERED', documentUrl, candidates: [{ ...clip, url }] },
      { tab: { id: tabId, url: documentUrl }, frameId, documentId, documentLifecycle: 'active', url: pageUrl })
  }
  function state(tabId = tab.tabId) {
    return call({ type: 'GET_TAB_STATE', tabId })
  }
  return { call, discover, state, headers, update, sendMessage }
}

describe('Gallery navigation', () => {
  it('keeps network playback across a fragment change and clears it on a new route', async () => {
    const { discover, state, update, headers } = startBackground()
    const playlist = 'https://cdn.example/master.m3u8'
    await discover('first', pageUrl)
    headers({ tabId: tab.tabId, documentId: 'first', type: 'xmlhttprequest', statusCode: 200, url: playlist })
    const anchor = pageUrl + '#photos'
    update(tab.tabId, { url: anchor }, { url: anchor })
    expect(await state()).toMatchObject({ documentUrl: anchor, items: [{ documentUrl: anchor, variants: [{ url: playlist }] }] })
    const next = pageUrl + '?page=2'
    update(tab.tabId, { url: next }, { url: next })
    expect(await state()).toMatchObject({ documentUrl: next, items: [] })
  })

  it('clears only the affected tab when the new page URL is inaccessible', async () => {
    const { discover, state, update, sendMessage } = startBackground()
    await discover('old', pageUrl)
    await discover('other', pageUrl, mediaUrl, 8)
    update(tab.tabId, { status: 'loading' }, {})
    update(tab.tabId, { status: 'complete' }, {})
    expect(await state()).toMatchObject({ documentUrl: '', items: [] })
    expect(await state(8)).toMatchObject({ documentUrl: pageUrl, items: [{ variants: [{ url: mediaUrl }] }] })
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it.each(['?page=2', '#photos'])('rescans only the current route after a same-document load of %s', async suffix => {
    const { discover, state, update, sendMessage } = startBackground()
    const url = pageUrl + suffix
    await discover('first', pageUrl)
    await discover('other', pageUrl, mediaUrl, 8)
    update(tab.tabId, { status: 'loading', url }, { url })
    update(tab.tabId, { status: 'complete' }, { url })
    expect(await state()).toMatchObject({ documentUrl: url, items: [] })
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(tab.tabId, { type: 'RESCAN_TAB' }, { frameId: 0 })
    expect(await discover('first', url, alternativeUrl)).toEqual({ ok: true })
    expect(await discover('first', pageUrl)).toEqual({ ok: false })
    expect(await state()).toMatchObject({ documentUrl: url, items: [{ documentUrl: url, variants: [{ url: alternativeUrl }] }] })
    expect(await state(8)).toMatchObject({ documentUrl: pageUrl, items: [{ variants: [{ url: mediaUrl }] }] })
  })

  it.each([pageUrl, 'https://site.example/next'])('rejects stale messages before and after the new document loads at %s', async url => {
    const { discover, state, update, headers } = startBackground()
    await discover('old', pageUrl)
    headers({ tabId: tab.tabId, type: 'main_frame', statusCode: 200, url })
    update(tab.tabId, { status: 'loading', url: url === pageUrl ? undefined : url }, { url })
    expect(await state()).toMatchObject({ documentUrl: url, items: [] })
    expect(await discover('old', pageUrl)).toEqual({ ok: false })
    expect(await discover('new', url, alternativeUrl)).toEqual({ ok: true })
    expect(await discover('old', pageUrl)).toEqual({ ok: false })
    headers({ tabId: tab.tabId, documentId: 'old', type: 'media', statusCode: 200, url: mediaUrl })
    expect(await state()).toMatchObject({ documentUrl: url, items: [{ variants: [{ url: alternativeUrl }] }] })
  })

  it('keeps discoveries received between main-frame headers and the matching reload event', async () => {
    const { discover, state, update, headers } = startBackground()
    await discover('old', pageUrl)
    headers({ tabId: tab.tabId, type: 'main_frame', statusCode: 200, url: pageUrl })
    expect(await discover('new', pageUrl, alternativeUrl)).toEqual({ ok: true })
    update(tab.tabId, { status: 'loading' }, { url: pageUrl })
    expect(await state()).toMatchObject({ items: [{ variants: [{ url: alternativeUrl }] }] })
  })

  it('replaces the previous document on a same-URL reload without successful main-frame headers', async () => {
    const { call, discover, state, update, headers } = startBackground()
    await discover('old', pageUrl)
    update(tab.tabId, { status: 'loading' }, { url: pageUrl })
    headers({ tabId: tab.tabId, type: 'main_frame', statusCode: 404, url: pageUrl })
    expect(await discover('subframe', pageUrl, alternativeUrl, tab.tabId, 1)).toEqual({ ok: false })
    const request: RuntimeRequest = { type: 'MEDIA_DISCOVERED', documentUrl: pageUrl, candidates: [] }
    const sender = { tab: { id: tab.tabId, url: pageUrl }, frameId: 0, documentId: 'empty' }
    expect(await call(request, { ...sender, documentLifecycle: 'prerender' })).toEqual({ ok: false })
    expect(await discover('new', pageUrl, alternativeUrl)).toEqual({ ok: true })
    expect(await discover('old', pageUrl)).toEqual({ ok: false })
    expect(await state()).toMatchObject({ items: [{ variants: [{ url: alternativeUrl }] }] })
    update(tab.tabId, { status: 'loading' }, { url: pageUrl })
    expect(await call(request, { ...sender, documentLifecycle: 'active' })).toEqual({ ok: true })
    expect(await state()).toMatchObject({ documentUrl: pageUrl, items: [] })
  })

  it('retains the active document on a second loading event with no URL or main-frame response', async () => {
    const { discover, state, update, headers } = startBackground()
    headers({ tabId: tab.tabId, type: 'main_frame', statusCode: 200, url: pageUrl })
    update(tab.tabId, { status: 'loading', url: pageUrl }, { url: pageUrl })
    await discover('first', pageUrl)
    update(tab.tabId, { status: 'loading' }, { url: pageUrl })
    expect(await discover('first', pageUrl, alternativeUrl)).toEqual({ ok: true })
    expect(await state()).toMatchObject({ documentUrl: pageUrl, items: expect.arrayContaining([
      expect.objectContaining({ variants: [expect.objectContaining({ url: mediaUrl })] }),
    ]) })
  })

  it('accepts the restored top frame when back navigation has no main-frame response', async () => {
    const { discover, state, update, headers } = startBackground()
    const url = 'https://site.example/next'
    await discover('first', pageUrl)
    headers({ tabId: tab.tabId, type: 'main_frame', statusCode: 200, url, documentId: 'second' })
    update(tab.tabId, { status: 'loading', url }, { url })
    await discover('second', url, alternativeUrl)
    update(tab.tabId, { status: 'loading', url: pageUrl }, { url: pageUrl })
    update(tab.tabId, { status: 'complete' }, { url: pageUrl })
    expect(await discover('subframe', pageUrl, alternativeUrl, tab.tabId, 1)).toEqual({ ok: false })
    expect(await discover('first', pageUrl)).toEqual({ ok: true })
    expect(await discover('second', url, alternativeUrl)).toEqual({ ok: false })
    expect(await state()).toMatchObject({ documentUrl: pageUrl, items: [{ variants: [{ url: mediaUrl }] }] })
  })
})

function getById<T>(entries: ReadonlyMap<number, T>, id: number | undefined): T {
  const entry = id === undefined ? undefined : entries.get(id)
  if (entry === undefined) throw new Error(`Missing Chrome entry for ID ${id}`)
  return entry
}

function expectScopedReferrer(rule: Rule) {
  expect(rule.action.type).toBe('modifyHeaders')
  expect(rule.condition.initiatorDomains).toEqual(['a'.repeat(32)])
  expect(rule.condition.resourceTypes).toEqual(['other'])
  expect(rule.action.requestHeaders).toContainEqual(expect.objectContaining({
    header: expect.stringMatching(/^referer$/i),
    operation: 'set',
    value: 'https://site.example/',
  }))
  if (rule.condition.regexFilter) {
    const target = new RegExp(rule.condition.regexFilter)
    expect(mediaUrl).toMatch(target)
    expect(mediaUrl + '.other').not.toMatch(target)
    expect(mediaUrl.replace('cdn.example', 'other.example')).not.toMatch(target)
  } else {
    expect(rule.condition.urlFilter).toBe('|' + mediaUrl + '|')
  }
}

const request = { tabId: tab.tabId, mediaId: 'clip', variantId: 'original', url: mediaUrl, filename: 'clip.mp4', referrer: pageUrl + '?query=private#fragment', totalBytes: 1024 }

describe('DownloadManager', () => {
  it.each(['complete', 'interrupted'] as const)('removes the scoped Referer rule when a download becomes %s', async state => {
    const { downloads, declarativeNetRequest, items, rules } = mockChrome()
    const manager = new DownloadManager()
    const job = await manager.startDownload(request)

    expect(rules.size).toBe(1)
    const rule = getById(rules, job.ruleId)
    const item = getById(items, job.downloadId)
    expect(job).toMatchObject({
      status: 'downloading', mediaId: request.mediaId, variantId: request.variantId,
      downloadId: item.id, ruleId: rule.id, bytesReceived: 0, totalBytes: request.totalBytes,
    })
    expectScopedReferrer(rule)
    expect(job).toMatchObject({ referrer: 'https://site.example/' })
    expect(downloads.download).toHaveBeenCalledWith(expect.objectContaining({ url: mediaUrl }))
    const [downloadOrder] = downloads.download.mock.invocationCallOrder
    if (downloadOrder === undefined) throw new Error('Missing download call')
    expect(declarativeNetRequest.updateSessionRules.mock.invocationCallOrder[0]).toBeLessThan(downloadOrder)

    item.state = state
    const updated = await manager.handleDownloadDelta({ id: item.id, state: { current: state, previous: 'in_progress' } })
    expect(updated).toMatchObject({
      id: job.id, downloadId: item.id, status: state === 'complete' ? 'completed' : 'interrupted',
      bytesReceived: state === 'complete' ? request.totalBytes : 0, totalBytes: request.totalBytes,
    })
    expect(updated).not.toHaveProperty('ruleId')
    expect(rules.size).toBe(0)
  })

  it('ignores non-web referrers without blocking the download', async () => {
    const { rules } = mockChrome()
    const job = await new DownloadManager().startDownload({ ...request, referrer: 'data:text/plain,private' })
    expect(job.status).toBe('downloading')
    expect(job).not.toHaveProperty('referrer')
    expect(rules.size).toBe(0)
  })

  it('cancels the Chrome download and removes its rule without waiting for a change event', async () => {
    const { downloads, rules, items } = mockChrome()
    const manager = new DownloadManager()
    const job = await manager.startDownload(request)
    expect(rules.size).toBe(1)
    const { id } = getById(items, job.downloadId)
    const cancelled = await manager.cancelDownload(job.id)
    expect(cancelled).toMatchObject({ id: job.id, downloadId: id, status: 'cancelled' })
    expect(cancelled).not.toHaveProperty('ruleId')
    expect(downloads.cancel).toHaveBeenCalledWith(id)
    expect(rules.size).toBe(0)
  })

  it('removes the rule before reporting that Chrome rejected the download', async () => {
    const { downloads, rules } = mockChrome()
    const manager = new DownloadManager()
    downloads.download.mockImplementationOnce(async () => {
      expect(rules.size).toBe(1)
      throw new Error('Chrome refused download')
    })
    const failed = await manager.startDownload(request)
    expect(failed).toMatchObject({ status: 'failed', error: 'Chrome refused download', bytesReceived: 0, totalBytes: request.totalBytes })
    expect(failed).not.toHaveProperty('ruleId')
    expect(failed).not.toHaveProperty('downloadId')
    expect(rules.size).toBe(0)
  })

  it('retries a cancelled job with a new download and rule', async () => {
    const { items, rules } = mockChrome()
    const manager = new DownloadManager()
    const original = await manager.startDownload(request)
    await manager.cancelDownload(original.id)
    const retry = await manager.retryDownload(original.id)
    expect(retry).toMatchObject({ status: 'downloading', mediaId: request.mediaId, variantId: request.variantId })
    expect(retry?.id).not.toBe(original.id)
    expect(getById(items, retry?.downloadId).id).not.toBe(original.downloadId)
    expectScopedReferrer(getById(rules, retry?.ruleId))
    expect(await manager.loadJobs()).toMatchObject([{ id: original.id, status: 'cancelled' }, retry])
  })

  it('refreshes bytesReceived from Chrome when listing active jobs for a tab', async () => {
    const { downloads, items } = mockChrome()
    const manager = new DownloadManager()
    const job = await manager.startDownload(request)
    downloads.search.mockClear()
    getById(items, job.downloadId).bytesReceived = 512

    const jobs = await manager.getJobsForTab(tab.tabId)
    expect(downloads.search).toHaveBeenCalled()
    expect(jobs).toMatchObject([{ id: job.id, status: 'downloading', bytesReceived: 512 }])
  })

  it('recovers session jobs and keeps only rules owned by active Chrome downloads', async () => {
    const { downloads, storage, rules, items } = mockChrome()
    const manager = new DownloadManager()
    const activeJob = await manager.startDownload(request)
    const completedJob = await manager.startDownload({ ...request, mediaId: 'done', url: alternativeUrl })
    const missingJob = await manager.startDownload({ ...request, mediaId: 'missing', url: 'https://cdn.example/video/gone.mp4' })
    expect(storage.session.set).toHaveBeenCalled()
    expect(items.size).toBe(3)
    expect(rules.size).toBe(3)

    const activeRule = getById(rules, activeJob.ruleId)
    const active = getById(items, activeJob.downloadId)
    const completed = getById(items, completedJob.downloadId)
    const missing = getById(items, missingJob.downloadId)
    active.bytesReceived = 256
    completed.state = 'complete'
    completed.bytesReceived = completed.totalBytes
    items.delete(missing.id)
    const orphanId = Math.max(...rules.keys()) + 1
    rules.set(orphanId, { ...activeRule, id: orphanId })
    const unrelatedId = missing.id + 1
    items.set(unrelatedId, { ...active, id: unrelatedId, url: 'https://other.example/unrelated.mp4' })
    storage.session.get.mockClear()
    downloads.search.mockClear()

    const restarted = new DownloadManager()
    const recovered = await restarted.recoverJobsOnStartup()
    expect(storage.session.get).toHaveBeenCalled()
    expect(downloads.search.mock.calls).toEqual([[{ id: active.id }], [{ id: completed.id }], [{ id: missing.id }]])
    expect(downloads.download).toHaveBeenCalledTimes(3)
    expect([...rules.values()]).toEqual([activeRule])

    expect(recovered.removedRuleIds).toEqual(expect.arrayContaining([completedJob.ruleId, missingJob.ruleId, orphanId]))
    const jobs = await restarted.getJobsForTab(tab.tabId)
    expect(jobs).toEqual(recovered.jobs)
    expect(jobs).toMatchObject([
      { downloadId: active.id, status: 'downloading', bytesReceived: 256, totalBytes: active.totalBytes, ruleId: activeRule.id },
      { downloadId: completed.id, status: 'completed', bytesReceived: completed.totalBytes, totalBytes: completed.totalBytes },
      { downloadId: missing.id, status: 'interrupted', bytesReceived: 0, totalBytes: request.totalBytes },
    ])
    expect(jobs[1]).not.toHaveProperty('ruleId')
    expect(jobs[2]).not.toHaveProperty('ruleId')
    expect(jobs).not.toContainEqual(expect.objectContaining({ downloadId: unrelatedId }))
  })

  it('skips browser history when there are no active downloads with IDs', async () => {
    const { downloads, storage } = mockChrome()
    const manager = new DownloadManager()
    await manager.recoverJobsOnStartup()
    expect(downloads.search).not.toHaveBeenCalled()
    const job = await manager.startDownload(request)
    await manager.cancelDownload(job.id)
    const [cancelled] = await manager.loadJobs()
    await storage.session.set({ downloadall_jobs_v1: [cancelled, { ...job, id: 'queued', status: 'queued', downloadId: undefined }] })
    downloads.search.mockClear()
    const recovered = await manager.recoverJobsOnStartup()
    expect(downloads.search).not.toHaveBeenCalled()
    expect(recovered.jobs).toMatchObject([{ status: 'cancelled' }, { status: 'interrupted' }])
  })
})
