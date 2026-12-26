import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { marketplace, productId, productMedia, productUrl } from '../src/core/shopee-lazada-extractor';
import { pickProduct } from '../src/core/shopee-lazada-picker';
import { rewriteToMaxRes } from '../src/core/max-res-rewriter';

const shopee = new URL('https://shopee.vn/product/25/123');
const lazada = new URL('https://www.lazada.vn/products/phone-i123-s456.html');
const image = 'https://img.lazcdn.com/g/p/abc.jpg';
const video = 'https://video.lazada.com/play.mp4?sig=x';
const target = (html: string) => parseHTML(html).document.querySelector('#pick')!;

describe('product gallery', () => {
  it('identifies product pages across regional domains and rejects lookalikes', () => {
    expect(productId(new URL('https://www.shopee.co.th/book-i.99.123?x=1'))).toBe('123');
    expect(productId(new URL('https://m.lazada.com.my/products/name-i123.html'))).toBe('123');
    expect(marketplace('shopee.vn.example.com')).toBeUndefined();
    expect(marketplace('notlazada.vn')).toBeUndefined();
    expect(pickProduct(target('<div id="pick"></div>'), new URL('https://shopee.vn/search'))).toBeUndefined();
  });

  it('uses only the matching item and its largest direct video format', () => {
    const cdn = 'https://down-vn.img.susercontent.com/file/';
    const clip = 'https://down-vn.vod.susercontent.com/clip.mp4';
    const data = { data: { item: {
      itemid: 123, images: ['abc_tn', cdn + 'def_tn@resize_w320?token=x'],
      video_info_list: [{ formats: [{ width: 200, url: clip + '?low' }, { width: 900, url: clip }] }],
    }, recommendations: [{ itemid: 123, images: ['ad'] }], other: { itemid: 555, images: ['wrong'] } } };
    expect(productMedia(shopee, JSON.stringify(data)).map(m => m.url)).toEqual([
      'https://cf.shopee.vn/file/abc', cdn + 'def?token=x', clip,
    ]);
  });

  it('combines only gallery descendants with Product JSON and deduplicates originals', () => {
    const element = target(`<main id="pick">
      <div id="module_item_gallery">
        <img data-src="${image}_80x80q80.jpg_.webp">
        <video src="blob:preview"><source src="${video}"></video>
        <a href="/products/other-i999.html"><img src="${image}?wrong"></a>
      </div>
      <div class="recommendations"><img src="${image}?ad"></div>
      <script type="application/ld+json">${JSON.stringify({
        '@type': 'Product', image: [image, { contentUrl: image + '?second' }], video: { contentUrl: video },
      })}</script>
    </main>`);
    expect(pickProduct(element, lazada)?.map(item => item.url)).toEqual([image, video, image + '?second']);
    expect(pickProduct(element.querySelector('.recommendations img')!, lazada)).toEqual([]);
  });

  it('allows Lazada/Alibaba video CDN URLs and user review media on product pages', () => {
    const tbVideo = 'https://cloud.video.taobao.com/play/u/123456/p/1/e/6/t/1/7890.mp4';
    expect(productUrl(lazada, tbVideo, 'video')).toBe(tbVideo);
    const page = target(`<main id="pick">
      <div class="mod-reviews"><img id="rev-img" src="${image}_720x720q80.jpg_.webp"></div>
      <script type="application/ld+json">${JSON.stringify({ '@type': 'Product', image: [image + '?gallery'] })}</script>
    </main>`);
    expect(pickProduct(page.querySelector('#rev-img')!, lazada)?.map(item => item.url)).toEqual([image]);
  });

  it('keeps query signatures and rejects malformed or unrelated sources', () => {
    expect(rewriteToMaxRes(image + '_720x720q80.jpg?sig=a%2Bb').url).toBe(image + '?sig=a%2Bb');
    expect(productUrl(lazada, 'https://img.lazcdn.com.evil.org/a.jpg', 'image')).toBeUndefined();
    expect(productUrl(shopee, 'blob:video', 'video')).toBeUndefined();
    expect(productMedia(lazada, '{')).toEqual([]);
    expect(productMedia(lazada, { '@type': 'Product', url: '/item-i999.html', image })).toEqual([]);
    expect(productMedia(lazada, { '@type': 'ItemList', itemListElement: [{ itemId: 123, image }] })).toEqual([]);
  });
});
