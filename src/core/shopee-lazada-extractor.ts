import { getStorePageMatches } from '../config/build-target';
import { rewriteToMaxRes } from './max-res-rewriter';

type Site = 'shopee' | 'lazada';
type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => value && typeof value === 'object' ? value as Fields : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : value ? [value] : [];
const domains = getStorePageMatches().map(pattern => new URL(pattern).hostname.replace(/^\*\./, ''));
const pageDomain = (host: string) => domains.find(d => host === d || host.endsWith('.' + d));

export function marketplace(host: string): Site | undefined {
  const domain = pageDomain(host);
  if (domain?.startsWith('shopee.')) return 'shopee';
  if (domain?.startsWith('lazada.')) return 'lazada';
}

export function productId(url: URL) {
  const site = marketplace(url.hostname);
  if (site === 'shopee') return url.pathname.match(/(?:-i\.\d+\.|^\/product\/\d+\/)(\d+)\/?$/i)?.[1];
  if (site === 'lazada') return url.pathname.match(/-i(\d+)(?:-s\d+)?(?:\.html)?\/?$/i)?.[1];
}

export interface ProductMedia {
  kind: 'image' | 'video';
  url: string;
  preview?: string;
}

export function productUrl(page: URL, raw: unknown, kind: ProductMedia['kind']) {
  const site = marketplace(page.hostname);
  if (!site || typeof raw !== 'string' || !raw.trim()) return;
  let source = raw;
  if (site === 'shopee' && kind === 'image' && /^[\w-]+$/.test(raw)) {
    source = 'https://cf.' + pageDomain(page.hostname) + '/file/' + raw;
  }
  if (!/^(?:https:)?\/\//i.test(source)) return;
  let url: URL;
  try { url = new URL(source, page); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
  const cdn = site === 'shopee'
    ? /(^|\.)(susercontent\.com|shopeemobile\.com)$/
    : /(^|\.)(slatic\.net|lazcdn\.com|lazada\.com|alicdn\.com|taobao\.com|alibaba\.com)$/;
  if (!cdn.test(url.hostname) && marketplace(url.hostname) !== site) return;
  if (kind === 'video') return /\.(mp4|webm|m3u8)$/i.test(url.pathname) || (site === 'shopee' && url.hostname.endsWith('.susercontent.com') && url.pathname.startsWith('/api/')) || (site === 'lazada' && /(^|\.)(video\.taobao\.com|videocdn\.alibaba\.com)$/i.test(url.hostname)) ? url.href : undefined;
  if (!/^\/file\/[^/]+$|\.(?:jpe?g|png|webp|avif|gif)(?:_[^/]*)?$/i.test(url.pathname)) return;
  return rewriteToMaxRes(url.href).url;
}

export function productMedia(page: URL, data: unknown): ProductMedia[] {
  const id = productId(page);
  const media: ProductMedia[] = [];
  if (!id) return media;
  if (typeof data === 'string') {
    if (data.length > 8_000_000) return media;
    try { data = JSON.parse(data); } catch { return media; }
  }

  function collect(item: Fields) {
    const images = list(item.images ?? item.image ?? item.gallery);
    for (const image of images) {
      const obj = fields(image);
      const url = productUrl(page, obj.original ?? obj.imageUrl ?? obj.contentUrl ?? obj.url ?? obj.src ?? obj.image ?? image, 'image');
      if (url) media.push({ kind: 'image', url, preview: url });
    }
    for (const video of list(item.video_info_list ?? item.videoInfoList ?? item.videos ?? item.video ?? item.videoUrl)) {
      const obj = fields(video);
      const variants = [...list(obj.formats), ...list(fields(obj.video_info).formats), video];
      const ranked = variants.map(value => {
        const v = fields(value);
        const url = productUrl(page, v.contentUrl ?? v.video_url ?? v.videoUrl ?? v.playUrl ?? v.url ?? v.play_url ?? v.hd ?? v.sd ?? value, 'video');
        return { url, width: Number(v.width) || 0 };
      }).filter(v => v.url).sort((a,b) => b.width - a.width);
      const url = ranked[0]?.url;
      if (url) media.push({ kind: 'video', url, preview: productUrl(page, obj.thumbnailUrl ?? obj.thumb_url ?? obj.cover, 'image') });
    }
  }

  function visit(value: unknown, depth: number) {
    if (depth > 10 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const child of value) visit(child, depth + 1);
      return;
    }
    const node = fields(value);
    const schema = node['@type'] === 'Product';
    const key = node.itemid ?? node.itemId ?? node.item_id ?? node.productID;
    if (key != null && String(key) !== id) return;
    const linked = schema && typeof node.url === 'string' ? node.url : undefined;
    if (linked) {
      try { if (productId(new URL(linked, page)) !== id) return; } catch { return; }
    }
    if (key != null || (schema && (depth === 0 || linked))) collect(node);
    const product = fields(node.product);
    if (String(product.itemId ?? product.itemid) === id) {
      const gallery = fields(node.gallery);
      collect({ images: gallery.images ?? node.imageList, videos: gallery.videos ?? node.videoList });
    }
    if (schema || node['@type'] === 'ItemList') return;
    for (const [name, child] of Object.entries(node)) {
      if (!/recommend|related|similar|suggest|itemlist|upsell|crosssell/i.test(name)) visit(child, depth + 1);
    }
  }
  visit(data, 0);
  return media;
}
