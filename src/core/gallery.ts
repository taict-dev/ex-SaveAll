import type { MediaItem, MediaVariant } from "./types";

export function directVariants(item: MediaItem) {
  const score = (v: MediaVariant) => (v.width || 1) * (v.height || 1);
  return item.variants
    .filter(
      (v) =>
        /^https?:\/\//i.test(v.url) &&
        !v.isBlob &&
        !/\.(m3u8|mpd|m4s|ts)([?#]|$)/i.test(v.url) &&
        !/mpegurl|dash\+xml/i.test(v.mimeType || ""),
    )
    .sort(
      (a, b) => score(b) - score(a) || (b.sizeBytes || 0) - (a.sizeBytes || 0),
    );
}

export function matchesFilter(
  v: MediaVariant,
  minWidth: number,
  minMB: number,
  format: string,
) {
  const ext = new URL(v.url).pathname.split(".").pop()?.toLowerCase();
  const mime = v.mimeType?.split(";")[0].split("/")[1]?.toLowerCase();
  const normalize = (s?: string) => (s === "jpeg" ? "jpg" : s);
  return (
    (v.width ?? 0) >= minWidth &&
    (v.sizeBytes ?? 0) >= minMB * 1048576 &&
    (!format || [normalize(mime), normalize(ext)].includes(normalize(format)))
  );
}
