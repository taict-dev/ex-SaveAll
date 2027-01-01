export type BuildTarget = 'store' | 'full';

declare global {
  const __BUILD_TARGET__: BuildTarget;
}

export function resolveBuildTarget(raw: string | undefined): BuildTarget {
  if (raw === 'store' || raw === 'full') return raw;
  throw new Error(`Invalid BUILD_TARGET: ${JSON.stringify(raw)}. Expected "store" or "full".`);
}

export function isFullTarget(target: BuildTarget): boolean {
  return target === 'full';
}

export function getOutputDirName(target: BuildTarget): string {
  return `${target}-mv3`;
}

export function getStorePageMatches(): string[] {
  return [
    'https://*.taobao.com/*',
    'https://*.tmall.com/*',
    'https://*.1688.com/*',
    'https://*.aliexpress.com/*',
    'https://amazon.com/*',
    'https://www.amazon.com/*',
    'https://*.artstation.com/*',
    'https://*.deviantart.com/*',
    'https://*.pixiv.net/*',
    'https://*.unsplash.com/*',
    'https://*.pexels.com/*',
    'https://*.pixabay.com/*',
    'https://*.vk.ru/*',
    'https://*.vk.com/*',
    'https://*.kwai.com/*',
    'https://*.imgur.com/*',
    'https://*.giphy.com/*',
    'https://*.tenor.com/*',
    'https://*.rednote.com/*',
    'https://*.xiaohongshu.com/*',
    'https://*.kuaishou.com/*',
    'https://*.lemon8-app.com/*',
    'https://*.bsky.app/*',
    'https://*.tumblr.com/*',
    'https://*.vimeo.com/*',
    'https://*.dailymotion.com/*',
    'https://*.weibo.com/*',
    'https://*.flickr.com/*',
    'https://*.behance.net/*',
    'https://*.dribbble.com/*',
    'https://mastodon.social/*',
    'https://mastodon.online/*',
    'https://*.tiktok.com/*',
    'https://*.bilibili.com/*',
    'https://*.bilibili.tv/*',
    'https://b23.tv/*',
    'https://*.douyin.com/*',
    'https://*.instagram.com/*',
    'https://*.threads.net/*',
    'https://*.threads.com/*',
    'https://*.reddit.com/*',
    'https://v.redd.it/*',
    'https://i.redd.it/*',
    'https://*.facebook.com/*',
    'https://*.x.com/*',
    'https://*.twitter.com/*',
    'https://*.pinterest.com/*',
    'https://*.shopee.vn/*',
    'https://*.shopee.sg/*',
    'https://*.shopee.tw/*',
    'https://*.shopee.co.th/*',
    'https://*.shopee.co.id/*',
    'https://*.shopee.com.my/*',
    'https://*.shopee.ph/*',
    'https://*.shopee.com.br/*',
    'https://*.shopee.com.mx/*',
    'https://*.shopee.com.co/*',
    'https://*.shopee.cl/*',
    'https://*.lazada.vn/*',
    'https://*.lazada.sg/*',
    'https://*.lazada.co.th/*',
    'https://*.lazada.co.id/*',
    'https://*.lazada.com.my/*',
    'https://*.lazada.com.ph/*',
  ];
}

export function getStoreHostPermissions(): string[] {
  return [
    ...getStorePageMatches(),
    'https://*.aliexpress-media.com/*',
    'https://*.media-amazon.com/*',
    'https://*.ssl-images-amazon.com/*',
    'https://*.wixmp.com/*',
    'https://*.pximg.net/*',
    'https://*.userapi.com/*',
    'https://*.vkuser.net/*',
    'https://*.kwai.net/*',
    'https://*.xhscdn.com/*',
    'https://*.kwimgs.com/*',
    'https://*.kscdn.com/*',
    'https://*.lemon8cdn.com/*',
    'https://*.vimeocdn.com/*',
    'https://*.dmcdn.net/*',
    'https://*.sinaimg.cn/*',
    'https://*.staticflickr.com/*',
    'https://*.fbcdn.net/*',
    'https://preview.redd.it/*',
    'https://*.cdninstagram.com/*',
    'https://*.twimg.com/*',
    'https://*.pinimg.com/*',
    'https://*.susercontent.com/*',
    'https://*.shopeemobile.com/*',
    'https://*.lazcdn.com/*',
    'https://*.slatic.net/*',
    'https://*.lazada.com/*',
    'https://*.alicdn.com/*',
    'https://*.tiktokcdn.com/*',
    'https://*.tiktokcdn-us.com/*',
    'https://*.byteoversea.com/*',
    'https://*.bilivideo.com/*',
    'https://*.bilivideo.cn/*',
    'https://*.hdslb.com/*',
    'https://upos-bstar1-mirrorakam.akamaized.net/*',
    'https://upos-hz-mirrorakam.akamaized.net/*',
    'https://*.douyinvod.com/*',
    'https://*.douyinpic.com/*',
    'https://*.byteimg.com/*',
  ];
}

export function getContentScriptMatches(target: BuildTarget): string[] {
  return isFullTarget(target) ? ['http://*/*', 'https://*/*'] : getStorePageMatches();
}
