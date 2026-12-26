export type MaxResRuleId = 'bilibili' | 'x' | 'pinterest' | 'reddit' | 'instagram' | 'facebook' | 'shopee' | 'lazada' | 'shopify' | 'wordpress' | 'wikimedia' | 'github' | 'gravatar' | 'discord' | 'twitch' | 'google';

export function rewriteToMaxRes(rawUrl: string): { url: string; rewritten: boolean; rule?: MaxResRuleId } {
  const unchanged = { url: rawUrl, rewritten: false };
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return unchanged;
  }

  const { protocol, hostname, pathname, href } = url;
  if ((protocol !== 'https:' && protocol !== 'http:') || pathname.endsWith('/')) return unchanged;

  let rule: MaxResRuleId;
  if (hostname === 'pbs.twimg.com' && /^\/profile_images\//.test(pathname)) {
    const next = pathname.replace(/_(?:normal|bigger|mini|\d+x\d+)(?=\.[a-z0-9]+$)/i, '');
    if (next === pathname) return unchanged;
    url.pathname = next;
    rule = 'x';
  } else if (hostname === 'pbs.twimg.com' && /^\/media\/[^/]+$/.test(pathname)) {
    const suffix = /(?:[:+]|%3a|%2b)(orig|thumb|tiny|small|medium|large|\d+x\d+)$/i.exec(pathname);
    const name = url.searchParams.get('name');
    if (suffix?.[1].toLowerCase() === 'orig' && (name === null || name === 'orig')) return unchanged;
    if (suffix) url.pathname = pathname.slice(0, suffix.index);
    if (name !== 'orig') url.searchParams.set('name', 'orig');
    rule = 'x';
  } else if (hostname.endsWith('.hdslb.com') && pathname.startsWith('/bfs/')) {
    url.pathname = pathname.replace(/(\.(?:jpe?g|png|webp|gif))@[^/]+$/i, '$1');
    rule = 'bilibili';
  } else if (hostname === 'i.pinimg.com') {
    url.pathname = pathname.replace(/^\/\d+x\d*(?:_RS)?\//i, '/originals/');
    rule = 'pinterest';
  } else if (hostname === 'preview.redd.it') {
    url.hostname = 'i.redd.it';
    url.search = '';
    rule = 'reddit';
  } else if (hostname.endsWith('.cdninstagram.com') || hostname.endsWith('.fbcdn.net')) {
    url.pathname = pathname.replace(/\/[sp]\d+x\d+(?=\/)/g, '');
    const stp = url.searchParams.get('stp');
    if (stp) {
      const withoutResize = stp.split('_').filter(token => !/^[sp]\d+x\d+$/.test(token)).join('_');
      if (!withoutResize) url.searchParams.delete('stp');
      else if (withoutResize !== stp) url.searchParams.set('stp', withoutResize);
    }
    const facebookHost = hostname.startsWith('scontent') && hostname.endsWith('.fbcdn.net');
    const instagramPath = /\/(?:t51\.|instagram\/)/i.test(pathname) || url.searchParams.has('ig_cache_key');
    rule = facebookHost && !instagramPath ? 'facebook' : 'instagram';
  } else if (pathname.startsWith('/file/') && (/^cf\.shopee\.(?:(?:co|com)\.)?[a-z]{2,3}$/.test(hostname) || /^down-[a-z0-9-]+\.img\.susercontent\.com$/.test(hostname))) {
    url.pathname = pathname.replace(/@resize_[^/]+$/i, '').replace(/_tn(?:\.webp)?$/i, '');
    rule = 'shopee';
  } else if (/(^|\.)(lazcdn\.com|slatic\.net|lazada\.com|alicdn\.com)$/.test(hostname)) {
    url.pathname = pathname.replace(/(\.(?:jpe?g|png|webp|avif))_(?:\d+x\d+|tn)(?:q\d+)?(?:\.(?:jpe?g|png|webp|avif))*(?:_\.webp)?$/i, '$1');
    rule = 'lazada';
  } else if (hostname === 'cdn.shopify.com' && pathname.startsWith('/s/files/') && Array.from(url.searchParams).every(([key, value]) => ['width', 'height', 'v'].includes(key) && /^\d+$/.test(value))) {
    url.searchParams.delete('width');
    url.searchParams.delete('height');
    rule = 'shopify';
  } else if (/^i[0-2]\.wp\.com$/.test(hostname) && /^\/(?:[^/]+)\/.+/.test(pathname) && Array.from(url.searchParams.keys()).every(key => ['w', 'h', 'resize', 'fit', 'crop', 'ssl', 'quality', 'strip'].includes(key))) {
    for (const key of ['w', 'h', 'resize', 'fit', 'crop']) url.searchParams.delete(key);
    rule = 'wordpress';
  } else if (hostname === 'avatars.githubusercontent.com' && url.searchParams.has('s')) {
    url.searchParams.delete('s');
    rule = 'github';
  } else if (/(^|\.)gravatar\.com$/.test(hostname) && pathname.startsWith('/avatar/')) {
    url.searchParams.set('s', '1024');
    rule = 'gravatar';
  } else if (hostname === 'cdn.discordapp.com' && /^\/avatars\/\d+\/[^/]+$/.test(pathname)) {
    url.searchParams.set('size', '4096');
    rule = 'discord';
  } else if (hostname === 'static-cdn.jtvnw.net' && pathname.includes('/jtv_user_pictures/')) {
    url.pathname = pathname.replace(/-profile_image-\d+x\d+(?=\.[a-z0-9]+$)/i, '-profile_image-600x600');
    rule = 'twitch';
  } else if (hostname === 'upload.wikimedia.org' && /^\/wikipedia\/[^/]+\/thumb\/.+\/\d+px-[^/]+$/.test(pathname)) {
    url.pathname = pathname.replace(/\/thumb\//, '/').replace(/\/\d+px-[^/]+$/, '');
    rule = 'wikimedia';
  } else if (/^lh\d\.googleusercontent\.com$/.test(hostname) && /=s\d+(?:-[a-z]+)?$/.test(pathname)) {
    url.pathname = pathname.replace(/=s\d+(?:-[a-z]+)?$/, '=s0');
    rule = 'google';
  } else {
    return unchanged;
  }

  if (url.href === href || url.pathname.endsWith('/')) return unchanged;
  return { url: url.href, rewritten: true, rule };
}

export function selectImageFallback(
  original: { url: string; width?: number; height?: number },
  candidate: { url: string; ok: boolean; width?: number; height?: number },
): string {
  if (!candidate.ok) return original.url;
  if (
    original.width !== undefined && original.height !== undefined &&
    candidate.width !== undefined && candidate.height !== undefined &&
    candidate.width * candidate.height < original.width * original.height
  ) return original.url;
  return candidate.url;
}
