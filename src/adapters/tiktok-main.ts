import { extractTikTokMedia, tikTokItems, type TikTokMedia } from '../core/tiktok-extractor';

const recent = new Map<string, TikTokMedia[]>();

export function cacheTikTokResponse(payload: unknown) {
  if (typeof payload === 'string') {
    if (payload.length > 5_000_000 || !/itemList|itemStruct|ItemModule/.test(payload)) return;
    try {
      payload = JSON.parse(payload);
    } catch {
      return;
    }
  }
  for (const item of tikTokItems(payload)) {
    const id = String(item.id);
    const media = extractTikTokMedia(item, id);
    if (!media.length) continue;
    recent.delete(id);
    recent.set(id, media);
    if (recent.size > 100) recent.delete(recent.keys().next().value!);
  }
}

type Fiber = { memoizedProps?: Record<string, unknown>; return?: Fiber };

function pickedItem(target: Element) {
  const players = target.querySelectorAll('[data-player-item-id]');
  if (players.length > 1) return [];
  const player = target.closest('[data-player-item-id]') ?? players[0];
  const link = target.closest('a[href]') as HTMLAnchorElement | null;
  const path = link?.pathname ?? '';
  let id = player?.getAttribute('data-player-item-id') || path.match(/\/(?:video|photo)\/(\d+)/)?.[1];
  const card = target.closest('article, [data-e2e="recommend-list-item-container"]');
  for (let node: Element | null = target; node && node !== document.body; node = node.parentElement) {
    const key = Object.keys(node).find(k => k.startsWith('__reactFiber'));
    if (key) {
      let fiber = Reflect.get(node, key) as Fiber | undefined;
      for (let depth = 0; fiber && depth < 24; depth++, fiber = fiber.return) {
        const props = fiber.memoizedProps;
        if (!props) continue;
        for (const value of [props.item, props.itemStruct, props.awemeInfo, props.itemInfo]) {
          for (const item of tikTokItems(value)) {
            if (id && item.id !== id) continue;
            id = String(item.id);
            const rows = extractTikTokMedia(item, id);
            if (rows.some(row => row.kind !== 'audio')) return rows;
            if (rows.length) cacheTikTokResponse(item);
          }
        }
        if (props.itemList) break;
      }
      if (node === player && id) break;
    }
    if (node === card) break;
  }
  if (!id && !card && !document.querySelector('[data-e2e="recommend-list-item-container"]') && document.querySelectorAll('video').length <= 1) {
    id = location.pathname.match(/\/(?:video|photo)\/(\d+)\/?$/)?.[1];
  }
  if (!id) return [];
  if (!recent.has(id)) {
    for (const script of document.querySelectorAll('script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#SIGI_STATE, script#sigi-persisted-data')) {
      cacheTikTokResponse(script.textContent);
      if (recent.has(id)) break;
    }
  }
  return recent.get(id) ?? [];
}

export function resolveTikTokPick(event: Event) {
  if (!(event.target instanceof Element)) return;
  const media = pickedItem(event.target);
  if (media.length) event.target.setAttribute('data-saveall-result', JSON.stringify(media));
}
