import { instagramFromText, instagramMedia, matchInstagram, type InstagramMedia, type InstagramPick } from './ig-extractor';

const recent: InstagramMedia[] = [];

export function rememberInstagram(data: unknown) {
  const entries = typeof data === 'string' ? data.length <= 8_000_000 ? instagramFromText(data) : [] : instagramMedia(data);
  if (!entries.length) return;
  recent.unshift(...entries.slice(0, 300));
  recent.length = Math.min(recent.length, 300);
}

type Fiber = { return?: Fiber; memoizedProps?: Record<string, unknown> };

function localMedia(element: Element, hint: InstagramPick) {
  const key = Object.keys(element).find(name => name.startsWith('__reactFiber$'));
  let fiber: Fiber | undefined = key && Reflect.get(element, key);
  for (let depth = 0; fiber && depth < 30; depth++, fiber = fiber.return) {
    const props: Record<string, unknown> = fiber.memoizedProps ?? {};
    for (const field of ['media', 'item', 'post', 'reelMedia', 'story', 'mediaData']) {
      const value = props[field];
      if (!value || typeof value !== 'object' || !('image_versions2' in value || 'video_versions' in value || 'carousel_media' in value || 'display_url' in value)) continue;
      const entries = instagramMedia(value);
      const entry = matchInstagram(entries, hint);
      if (entry) return entry;
      if (!hint.storyId && !hint.shortcode && !hint.mediaId && entries.length === 1 && entries[0].count === 1 && hint.kind === 'video' && entries[0].kind === 'video') return entries[0];
    }
  }
}

export function resolveInstagram(event: MessageEvent) {
  if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'SAVEALL_IG_PICK') return;
  const { token, hint } = event.data;
  if (typeof token !== 'string' || !/^[\da-f-]{36}$/.test(token) || !hint) return;
  const element = document.querySelector('[data-saveall-ig="' + token + '"]');
  if (!element) return;
  if (hint.source !== undefined && typeof hint.source !== 'string') return;
  const local = localMedia(element, hint);
  const known = matchInstagram(recent, hint);
  const candidates = [known, local].filter((v): v is InstagramMedia => !!v);
  if (!known && !local) {
    for (const script of document.querySelectorAll('script[type="application/json"]')) {
      const raw = script.textContent;
      if (raw && raw.length < 8_000_000) candidates.push(...instagramFromText(raw));
    }
  }
  const media = matchInstagram(candidates, hint) ?? local;
  window.postMessage({ type: 'SAVEALL_IG_RESULT', token, media }, location.origin);
}
