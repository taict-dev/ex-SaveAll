export const socialSites = [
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
