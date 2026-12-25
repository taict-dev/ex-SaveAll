import { indexPinterestMedia, pinUrl, pinterestId, type PinterestMedia } from './pinterest-extractor'

export function selectedPin(target: Element) {
  const card = target.closest('[data-test-pin-id], [data-pin-id], [data-pin-drag-id], [data-test-id="pin"], [data-grid-item="true"]')
  const link = target.closest<HTMLAnchorElement>('a[href*="/pin/"]')
  const linkedId = link && pinterestId(link.href)
  if (linkedId) return linkedId
  for (const attr of ['data-test-pin-id', 'data-pin-id', 'data-pin-drag-id']) {
    const id = pinterestId(target.closest('[' + attr + ']')?.getAttribute(attr) ?? '')
    if (id) return id
  }
  const ids = new Set<string>()
  for (const anchor of (card ?? target).querySelectorAll<HTMLAnchorElement>('a[href*="/pin/"]')) {
    const id = pinterestId(anchor.href)
    if (id) ids.add(id)
  }
  if (ids.size || (card && !card.closest('[data-test-id="closeup-body"]'))) return ids.size === 1 ? [...ids][0] : undefined
  if (target.closest('[data-test-id="related-pins"], [role="listitem"]')) return
  return pinterestId(location.href)
}

function cachedPin(id: string) {
  return new Promise<PinterestMedia | undefined>(resolve => {
    const requestId = crypto.randomUUID()
    function finish(item?: PinterestMedia) {
      window.removeEventListener('message', receive)
      clearTimeout(timer)
      resolve(item)
    }
    function receive(event: MessageEvent) {
      const data = event.data
      if (event.source !== window || data?.source !== 'downloadall-main' || data.type !== 'RESOLVE_PIN_RESULT' || data.requestId !== requestId) return
      const item = data.media
      if (item?.id !== id || !['image', 'video'].includes(item.kind) || !pinUrl(item.url, item.kind)) return finish()
      finish({
        id, kind: item.kind, url: item.url, rank: item.rank,
        title: typeof item.title === 'string' ? item.title : undefined,
        preview: pinUrl(item.preview, 'image'), duration: item.duration,
        width: Number(item.width), height: Number(item.height),
      })
    }
    const timer = window.setTimeout(finish, 350)
    window.addEventListener('message', receive)
    window.postMessage({ source: 'downloadall-picker', type: 'RESOLVE_PIN', requestId, id }, location.origin)
  })
}

export async function resolvePin(id: string, video: boolean) {
  const pins = new Map<string, PinterestMedia>()
  const cached = await cachedPin(id)
  if (cached) pins.set(id, cached)
  for (const script of document.querySelectorAll('script#__PWS_DATA__,script#__PWS_INITIAL_PROPS__,script[data-relay-response]')) {
    indexPinterestMedia(script.textContent, pins, id)
  }
  const pin = pins.get(id) ?? cached
  if (pin && (!video || pin.kind === 'video') && pin.rank >= 0 && pin.title) return pin
  try {
    const params = new URLSearchParams({
      source_url: '/pin/' + id + '/',
      data: JSON.stringify({ options: { id, field_set_key: 'detailed' }, context: {} }),
    })
    const response = await fetch('/resource/PinResource/get/?' + params, { signal: AbortSignal.timeout(4000) })
    if (response.ok) indexPinterestMedia(await response.text(), pins, id)
  } catch {
    // The visible Pin can still be picked offline.
  }
  return pins.get(id) ?? pin
}
