import { rewriteToMaxRes } from "./max-res-rewriter";
import type { MediaItem, MediaVariant } from "./types";

export function directVariants(item: MediaItem) {
  const score = (v: MediaVariant) => (v.width || 1) * (v.height || 1);
  const variants = item.variants
    .filter(
      (v) =>
        /^https?:\/\//i.test(v.url) &&
        !v.isBlob &&
        !(item.kind === "image" && v.width === 1 && v.height === 1) &&
        !/\.(m3u8|mpd|m4s|ts)([?#]|$)/i.test(v.url) &&
        !/mpegurl|dash\+xml/i.test(v.mimeType || ""),
    )
    .sort(
      (a, b) => score(b) - score(a) || (b.sizeBytes || 0) - (a.sizeBytes || 0),
    );
  if (item.kind === "image" && variants.length) {
    const original = rewriteToMaxRes(variants[0].url);
    if (original.rewritten && !variants.some((v) => v.url === original.url))
      variants.unshift({
        id: "original-" + variants[0].id,
        url: original.url,
        label: "Original",
        sizeStatus: "unknown",
      });
  }
  return variants;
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
