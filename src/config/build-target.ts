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
    '*://*.tiktok.com/*',
    '*://*.bilibili.com/*',
    '*://*.b23.tv/*',
    '*://*.douyin.com/*',
    '*://*.instagram.com/*',
    '*://*.facebook.com/*',
    '*://*.x.com/*',
    '*://*.twitter.com/*',
    '*://*.pinterest.com/*',
  ];
}

export function getStoreHostPermissions(): string[] {
  return [
    ...getStorePageMatches(),
    '*://*.fbcdn.net/*',
    '*://*.cdninstagram.com/*',
    '*://*.twimg.com/*',
    '*://*.pinimg.com/*',
    '*://*.tiktokcdn.com/*',
    '*://*.tiktokcdn-us.com/*',
    '*://*.byteoversea.com/*',
    '*://*.bilivideo.com/*',
    '*://*.bilivideo.cn/*',
    '*://*.hdslb.com/*',
    '*://*.douyinvod.com/*',
    '*://*.douyinpic.com/*',
    '*://*.byteimg.com/*',
  ];
}

export function getContentScriptMatches(target: BuildTarget): string[] {
  return isFullTarget(target) ? ['http://*/*', 'https://*/*'] : getStorePageMatches();
}
