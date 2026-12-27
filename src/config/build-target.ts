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
    '*://*.taobao.com/*',
    '*://*.tmall.com/*',
    '*://*.1688.com/*',
    '*://*.aliexpress.com/*',
    '*://*.amazon.com/*',
    '*://*.artstation.com/*',
    '*://*.deviantart.com/*',
    '*://*.pixiv.net/*',
    '*://*.unsplash.com/*',
    '*://*.pexels.com/*',
    '*://*.pixabay.com/*',
    '*://*.vk.ru/*',
    '*://*.vk.com/*',
    '*://*.kwai.com/*',
    '*://*.imgur.com/*',
    '*://*.giphy.com/*',
    '*://*.tenor.com/*',
    '*://*.rednote.com/*',
    '*://*.xiaohongshu.com/*',
    '*://*.kuaishou.com/*',
    '*://*.lemon8-app.com/*',
    '*://*.bsky.app/*',
    '*://*.tumblr.com/*',
    '*://*.vimeo.com/*',
    '*://*.dailymotion.com/*',
    '*://*.weibo.com/*',
    '*://*.flickr.com/*',
    '*://*.behance.net/*',
    '*://*.dribbble.com/*',
    '*://*.mastodon.social/*',
    '*://*.mastodon.online/*',
    '*://*.tiktok.com/*',
    '*://*.bilibili.com/*',
    '*://*.bilibili.tv/*',
    '*://*.b23.tv/*',
    '*://*.douyin.com/*',
    '*://*.instagram.com/*',
    '*://*.threads.net/*',
    '*://*.threads.com/*',
    '*://*.reddit.com/*',
    '*://v.redd.it/*',
    '*://i.redd.it/*',
    '*://*.facebook.com/*',
    '*://*.x.com/*',
    '*://*.twitter.com/*',
    '*://*.pinterest.com/*',
    '*://*.shopee.vn/*',
    '*://*.shopee.sg/*',
    '*://*.shopee.tw/*',
    '*://*.shopee.co.th/*',
    '*://*.shopee.co.id/*',
    '*://*.shopee.com.my/*',
    '*://*.shopee.ph/*',
    '*://*.shopee.com.br/*',
    '*://*.shopee.com.mx/*',
    '*://*.shopee.com.co/*',
    '*://*.shopee.cl/*',
    '*://*.lazada.vn/*',
    '*://*.lazada.sg/*',
    '*://*.lazada.co.th/*',
    '*://*.lazada.co.id/*',
    '*://*.lazada.com.my/*',
    '*://*.lazada.com.ph/*',
  ];
}

export function getStoreHostPermissions(): string[] {
  return [
    ...getStorePageMatches(),
    '*://*.aliexpress-media.com/*',
    '*://*.media-amazon.com/*',
    '*://*.ssl-images-amazon.com/*',
    '*://*.wixmp.com/*',
    '*://*.pximg.net/*',
    '*://*.userapi.com/*',
    '*://*.vkuser.net/*',
    '*://*.kwai.net/*',
    '*://*.xhscdn.com/*',
    '*://*.kwimgs.com/*',
    '*://*.kscdn.com/*',
    '*://*.lemon8cdn.com/*',
    '*://*.vimeocdn.com/*',
    '*://*.dmcdn.net/*',
    '*://*.sinaimg.cn/*',
    '*://*.staticflickr.com/*',
    '*://*.fbcdn.net/*',
    '*://preview.redd.it/*',
    '*://*.cdninstagram.com/*',
    '*://*.twimg.com/*',
    '*://*.pinimg.com/*',
    '*://*.susercontent.com/*',
    '*://*.shopeemobile.com/*',
    '*://*.lazcdn.com/*',
    '*://*.slatic.net/*',
    '*://*.lazada.com/*',
    '*://*.alicdn.com/*',
    '*://*.tiktokcdn.com/*',
    '*://*.tiktokcdn-us.com/*',
    '*://*.byteoversea.com/*',
    '*://*.bilivideo.com/*',
    '*://*.bilivideo.cn/*',
    '*://*.hdslb.com/*',
    '*://*.akamaized.net/*',
    '*://*.douyinvod.com/*',
    '*://*.douyinpic.com/*',
    '*://*.byteimg.com/*',
  ];
}

export function getContentScriptMatches(target: BuildTarget): string[] {
  return isFullTarget(target) ? ['http://*/*', 'https://*/*'] : getStorePageMatches();
}
