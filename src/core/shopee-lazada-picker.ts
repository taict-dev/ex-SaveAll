import { marketplace, productId, productMedia, productUrl, type ProductMedia } from './shopee-lazada-extractor';

const gallerySelector = '#module_item_gallery, .pdp-block__gallery, .pdp-mod-gallery, .product-briefing-left, .product-gallery, [data-testid="product-gallery"], [data-sqe="product_images"], [data-sqe="product_image"]';
const reviewSelector = '#module_product_review, .mod-reviews, .pdp-mod-review, .review-list, .item-review, [class*="review" i]';
const excluded = '[data-sqe="item"], .shopee-search-item-result__item, .product-card, [data-qa-locator="product-item"], [class*="recommend" i], [id*="recommend" i], [class*="related-product" i]';

function foreignCard(element: Element, page: URL) {
  if (element.closest(excluded)) return true;
  const link = element.closest('a[href]')?.getAttribute('href');
  if (!link) return false;
  try {
    const id = productId(new URL(link, page));
    return !!id && id !== productId(page);
  } catch { return true; }
}

function domMedia(root: Element, page: URL) {
  const result: ProductMedia[] = [];
  const selector = 'img, video, [style*="background"], [data-zoom-image]';
  const elements = root.matches('img,video') ? [root] : [root, ...root.querySelectorAll(selector)];
  for (const el of elements) {
    if (foreignCard(el, page)) continue;
    const video = el.matches('video');
    const kind = video ? 'video' : 'image';
    const background = el.getAttribute('style')?.match(/url\(\s*["']?([^"')]+)/i)?.[1];
    const sources = video
      ? [(el as HTMLVideoElement).currentSrc, el.getAttribute('src'), ...Array.from(el.querySelectorAll('source'), s => s.getAttribute('src'))]
      : [el.getAttribute('data-zoom-image'), el.getAttribute('data-original'), el.getAttribute('data-src'), (el as HTMLImageElement).currentSrc, el.getAttribute('src'), background];
    for (const raw of sources) {
      const url = productUrl(page, raw, kind);
      if (!url) continue;
      const preview = video ? productUrl(page, el.getAttribute('poster'), 'image') : url;
      result.push({ kind, url, preview });
      break;
    }
  }
  return result;
}

export function pickProduct(target: Element, page: URL) {
  if (!marketplace(page.hostname)) return;
  if (!productId(page)) return;
  if (foreignCard(target, page)) return [];
  const review = target.closest(reviewSelector);
  const direct = target.matches('img,video,[style*="background"]');
  if (review && !target.closest(gallerySelector)) {
    const dom = domMedia(direct ? target : review, page);
    return dom.length ? dom : undefined;
  }
  const gallery = target.closest(gallerySelector) ?? target.querySelector(gallerySelector);
  const dom = gallery || direct ? domMedia(gallery ?? target, page) : [];
  const json: ProductMedia[] = [];
  for (const script of target.ownerDocument.querySelectorAll('script[type="application/ld+json"], script[type="application/json"], script#__NEXT_DATA__, script[type="application/json+shopee"], script[type="application/json+shopee-state"]')) {
    if (!script.closest(excluded)) json.push(...productMedia(page, script.textContent));
  }
  const key = (item: ProductMedia) => item.url.replace(/^https:\/\/[^/]+\/file\//, '/file/');
  const jsonKeys = new Set(json.map(key));
  const matched = dom.some(item => jsonKeys.has(key(item)));
  if (!gallery && direct && !matched && dom.length) return dom;
  const unique = new Map<string, ProductMedia>();
  for (const item of [...dom, ...json]) {
    if (!unique.has(key(item))) unique.set(key(item), item);
  }
  return Array.from(unique.values());
}
