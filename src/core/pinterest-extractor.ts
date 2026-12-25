import { rewriteToMaxRes } from './max-res-rewriter'

export interface PinterestMedia {
  id: string
  kind: 'image' | 'video'
  url: string
  preview?: string
  title?: string
  duration?: number
  width?: number
  height?: number
  rank: number
}

type Fields = Record<string, unknown>

function fields(value: unknown): Fields {
  return value && typeof value === 'object' ? value as Fields : {}
}

function positive(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

export function isPinterestHost(raw: string) {
  try {
    const url = new URL(raw)
    return /^https?:$/.test(url.protocol) && /(^|\.)(pinterest\.com|pin\.it)$/.test(url.hostname)
  } catch {
    return false
  }
}

export function pinterestId(raw: string) {
  if (/^\d+$/.test(raw)) return raw
  const path = raw.startsWith('/') ? raw : isPinterestHost(raw) ? new URL(raw).pathname : ''
  return path.match(/^\/pin\/(?:[^/?#]+--)?(\d+)(?:[/?#]|$)/)?.[1]
}

export function pinUrl(value: unknown, kind: PinterestMedia['kind']) {
  if (typeof value !== 'string' || !/^https:\/\/[\w.-]+\.pinimg\.com\//i.test(value)) return
  const path = value.split(/[?#]/, 1)[0]
  if (kind === 'video' ? /\.(mp4|m3u8)$/i.test(path) : /\.(jpe?g|png|gif|webp|avif)$/i.test(path)) return value
}

function pinImage(images: Fields) {
  let best: Fields | undefined
  for (const value of [images.orig, ...Object.values(images)]) {
    const image = fields(value)
    const url = pinUrl(image.url, 'image')
    if (!url) continue
    if (url.includes('/originals/')) return image
    if (!best || (positive(image.width) ?? 0) > (positive(best.width) ?? 0)) best = image
  }
  return best
}

function* videoLists(pin: Fields) {
  const videos = fields(pin.videos)
  yield fields(videos.video_list ?? videos.videoList)
  for (const page of Object.values(fields(fields(pin.story_pin_data ?? pin.storyPinData).pages))) {
    for (const block of Object.values(fields(fields(page).blocks))) {
      const video = fields(fields(block).video)
      yield fields(video.video_list ?? video.videoList)
    }
  }
}

function readPin(pin: Fields, id: string): PinterestMedia | undefined {
  const title = [pin.title, pin.grid_title, pin.gridTitle, pin.closeup_unified_title, pin.description]
    .find((text): text is string => typeof text === 'string' && !!text.trim())?.trim()
  const image = pinImage(fields(pin.images))
  const preview = pinUrl(image?.url, 'image')
  let best: PinterestMedia | undefined
  for (const list of videoLists(pin)) {
    for (const [key, value] of Object.entries(list)) {
      const video = fields(value)
      const url = pinUrl(video.url, 'video')
      if (!url || video.has_audio === false || video.hasAudio === false) continue
      const rank = /\.mp4(?:[?#]|$)/i.test(url)
        ? key === 'V_720P' ? 6 : key === 'V_EXP7' ? 5 : 4
        : key === 'V_HLSV4' ? 3 : key === 'V_HLSV3_WEB' ? 2 : 1
      if (best && best.rank >= rank) continue
      const ms = positive(video.duration) ?? positive(fields(pin.videos).duration)
      best = {
        id, kind: 'video', url, rank, title, preview: preview ?? pinUrl(video.thumbnail, 'image'),
        duration: ms ? ms / 1000 : undefined, width: positive(video.width), height: positive(video.height),
      }
    }
  }
  if (best) return best
  if (preview && !pin.is_video && !pin.isVideo && !pin.videos) {
    return {
      id, kind: 'image', url: rewriteToMaxRes(preview).url, preview, title,
      rank: preview.includes('/originals/') ? 0 : -1, width: positive(image?.width), height: positive(image?.height),
    }
  }
}

export function indexPinterestMedia(data: unknown, pins: Map<string, PinterestMedia>, onlyId?: string) {
  if (typeof data === 'string') {
    if (data.length > 8_000_000 || !/images|video_list|videoList/.test(data)) return
    try {
      data = JSON.parse(data)
    } catch {
      return
    }
  }
  const stack = [data]
  while (stack.length) {
    const pin = fields(stack.pop())
    const raw = pin.entityId ?? pin.pin_id ?? pin.id
    const id = Number.isSafeInteger(raw) ? String(raw) : raw
    if ((!onlyId || id === onlyId) && typeof id === 'string' && /^\d+$/.test(id) && (pin.images || pin.videos || pin.story_pin_data || pin.storyPinData)) {
      const item = readPin(pin, id)
      if (item) {
        const old = pins.get(id)
        const best = old && old.rank >= item.rank ? old : item
        pins.delete(id)
        pins.set(id, {
          ...best, title: best.title ?? old?.title ?? item.title, preview: best.preview ?? old?.preview ?? item.preview,
          duration: best.duration ?? old?.duration ?? item.duration,
        })
        if (pins.size > 512) pins.delete(pins.keys().next().value!)
      }
    }
    for (const child of Object.values(pin)) {
      if (child && typeof child === 'object') stack.push(child)
    }
  }
}
