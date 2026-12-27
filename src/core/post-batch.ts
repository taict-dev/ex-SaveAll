import type { PostEntry } from './types';

export const batchKey = 'saveall_post_queue';

export function distinctFiles(entries: PostEntry[]) {
  const seen = new Set<string>();
  return entries.filter(({ url }) => {
    let source: URL;
    try { source = new URL(url); } catch { return false; }
    if (!/^https?:$/.test(source.protocol) || /\.(m3u8|mpd)$/i.test(source.pathname)) return false;
    source.hash = '';
    if (seen.has(source.href)) return false;
    seen.add(source.href);
    return true;
  });
}

export function postDate(value?: string | null) {
  const date = value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (date && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)) return date;
}

export function postFiles(picked: PostEntry[], siblings: PostEntry[]) {
  const selected = distinctFiles(picked);
  const urls = new Set(selected.map(item => item.url));
  if (!siblings.some(item => urls.has(item.url))) return selected;
  return distinctFiles([...selected, ...siblings]);
}
