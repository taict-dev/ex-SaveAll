export const socialSites = [
  ['taobao', 'Taobao', 'taobao.com', '.tb-gallery, #J_UlThumb', /\/([^/]+)\/?$/],
  ['tmall', 'Tmall', 'tmall.com', '.tb-gallery, #J_UlThumb', /\/([^/]+)\/?$/],
  ['1688', '1688', '1688.com', '.detail-gallery, .od-gallery', /\/([^/]+)\/?$/],
  ['aliexpress', 'AliExpress', 'aliexpress.com', '[class*="image-view"]', /\/([^/]+)\/?$/],
  ['amazon', 'Amazon', 'amazon.com', '#imageBlock, #altImages', /\/([^/]+)\/?$/],
  ['artstation', 'ArtStation', 'artstation.com', '.project-assets, .project-content', /\/([^/]+)\/?$/],
  ['deviantart', 'DeviantArt', 'deviantart.com', '[data-hook="art_stage"]', /\/([^/]+)\/?$/],
  ['pixiv', 'Pixiv', 'pixiv.net', 'figure', /\/([^/]+)\/?$/],
  ['unsplash', 'Unsplash', 'unsplash.com', 'figure', /\/([^/]+)\/?$/],
  ['pexels', 'Pexels', 'pexels.com', 'figure', /\/([^/]+)\/?$/],
  ['pixabay', 'Pixabay', 'pixabay.com', 'figure', /\/([^/]+)\/?$/],
  ['vk', 'VK', 'vk.ru', '.wall_item, .post', /\/([^/]+)\/?$/],
  ['vk', 'VK', 'vk.com', '.wall_item, .post', /\/([^/]+)\/?$/],
  ['kwai', 'Kwai', 'kwai.com', '.video-card', /\/([^/]+)\/?$/],
  ['imgur', 'Imgur', 'imgur.com', '.Post-content, .Gallery-Content', /\/([^/]+)\/?$/],
  ['giphy', 'Giphy', 'giphy.com', '[data-testid="gif-detail"]', /\/([^/]+)\/?$/],
  ['tenor', 'Tenor', 'tenor.com', '.Gif, .GifListItem', /\/([^/]+)\/?$/],
  // 0.2
  ['xiaohongshu', 'Xiaohongshu', 'rednote.com', '.note-container, .note-item', /\/(?:explore|discovery\/item)\/([^/]+)/],
  ['xiaohongshu', 'Xiaohongshu', 'xiaohongshu.com', '.note-container, .note-item', /\/(?:explore|discovery\/item)\/([^/]+)/],
  ['kuaishou', 'Kuaishou', 'kuaishou.com', '.photo-detail, .video-card', /\/short-video\/([^/]+)/],
  ['lemon8', 'Lemon8', 'lemon8-app.com', '.article-container', /\/@([^/]+)\/(\d+)/],
  ['bluesky', 'Bluesky', 'bsky.app', '[data-testid^="feedItem-by-"], [data-testid^="postThreadItem-by-"]', /\/profile\/([^/]+)\/post\/([^/]+)/],
  ['tumblr', 'Tumblr', 'tumblr.com', '[data-id][data-post-type], .post', /^\/(?:post|([^/]+))\/(\d+)/],
  // 0.3
  ['vimeo', 'Vimeo', 'vimeo.com', '.player, .clip', /\/(\d+)(?:\/|$)/],
  ['dailymotion', 'Dailymotion', 'dailymotion.com', '#player', /\/video\/([^/_]+)/],
  ['weibo', 'Weibo', 'weibo.com', '[mid]', /^\/(\d+)\/([^/]+)/],
  ['flickr', 'Flickr', 'flickr.com', '.photo-well-view', /\/photos\/([^/]+)\/(\d+)/],
  // 0.4
  ['behance', 'Behance', 'behance.net', '#project-canvas, .project-modules', /\/gallery\/(\d+)/],
  ['dribbble', 'Dribbble', 'dribbble.com', '.shot-content, .shot-media', /\/shots\/(\d+)/],
  ...['mastodon.social', 'mastodon.online'].map(domain =>
    ['mastodon', 'Mastodon', domain, '.status, .detailed-status', /\/@([^/]+)\/(\d+)/] as const),
] as const;

export function postPath(pattern: RegExp, path: string) {
  const match = pattern.exec(path);
  if (!match) return {};
  return match.length === 3 ? { author: match[1], postId: match[2] } : { postId: match[1] };
}
