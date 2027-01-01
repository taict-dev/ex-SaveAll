import { expect, it } from "vitest";
import { directVariants, matchesFilter } from "../src/core/gallery";
import type { MediaItem } from "../src/core/types";

const variants = [
  "thumb.jpg",
  "original.jpg",
  "playlist.m3u8",
  "fragment.m4s",
  "video.mp4",
].map((name, i) => ({
  id: name,
  label: name,
  url: "https://example.org/" + name + "?v=1",
  width: i === 1 ? 2400 : 320,
  height: 240,
  sizeBytes: 1048576 * (i + 1),
  sizeStatus: "actual" as const,
}));
const item: MediaItem = {
  id: "id",
  tabId: 1,
  documentUrl: "https://example.org",
  kind: "image",
  title: "test",
  adapterId: "generic",
  source: "dom",
  detectedAt: 0,
  variants,
};

it("prioritizes pixels then bytes without picking playlists and fragments", () => {
  expect(directVariants(item).map((v) => v.id)).toEqual([
    "original.jpg",
    "video.mp4",
    "thumb.jpg",
  ]);
  expect(item.variants[0].id).toBe("thumb.jpg");
});
it("matches resolution, size and normalized format together", () => {
  expect(variants.filter((v) => matchesFilter(v, 600, 2, "jpeg"))).toEqual([
    variants[1],
  ]);
  expect(
    matchesFilter({ ...variants[0], sizeBytes: undefined }, 0, 1, ""),
  ).toBe(false);
});

it("offers original quality alongside the exact thumbnail", () => {
  const thumb = { ...variants[0], url: "https://i.pinimg.com/236x/test.jpg" };
  const options = directVariants({ ...item, variants: [thumb] });
  expect(options.map((v) => v.url)).toEqual([
    "https://i.pinimg.com/originals/test.jpg",
    thumb.url,
  ]);
  expect(directVariants({ ...item, variants: options })).toHaveLength(2);
});

it("excludes one-pixel images before generating originals without hiding unknown sizes", () => {
  const pixel = { ...variants[0], url: "https://i.pinimg.com/236x/a.jpg", width: 1, height: 1 };
  const unknown = { ...variants[1], width: undefined, height: undefined };
  expect(directVariants({ ...item, variants: [pixel, unknown] })).toEqual([unknown]);
});
