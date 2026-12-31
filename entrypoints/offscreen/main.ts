import { parseDashManifest, type DashManifest, type DashTrack } from "../../src/core/dash-parser";
import { extractAudioTrackMp4, muxFragmentedTracks, muxVideoAndAudioMp4 } from "../../src/core/fmp4-muxer";
import { parseHlsPlaylist, type HlsAudioTrack, type HlsPlaylist, type HlsSegment, type HlsVariant } from "../../src/core/hls-parser";
import { classifyMediaKind } from "../../src/core/media-resolver";
import { formatZipEntryName } from "../../src/core/naming";
import { remuxHlsSegments } from "../../src/core/remuxer";
import { concatUint8Arrays, downloadSegments, type DownloadSegmentsOptions, UNSUPPORTED_PROTECTED_STREAM_MESSAGE } from "../../src/core/stream-downloader";
import type { ImageConvertOptions, OffscreenRequest, ZipJobEntry } from "../../src/core/types";
import { buildZip } from "../../src/core/zip-builder";
import { writeStreamFile } from "./stream-file";

const blobs = new Map<string, { url: string; remove?: () => Promise<void> }>();

async function revokeBlob(jobId: string): Promise<void> {
  const entry = blobs.get(jobId);
  if (!entry) return;
  URL.revokeObjectURL(entry.url);
  blobs.delete(jobId);
  await entry.remove?.();
}

function storeBlob(jobId: string, blob: Blob, remove?: () => Promise<void>) {
  const blobUrl = URL.createObjectURL(blob);
  void revokeBlob(jobId).catch(console.error);
  blobs.set(jobId, { url: blobUrl, remove });
  return { ok: true, blobUrl, sizeBytes: blob.size };
}

function fitDimensions(srcW: number, srcH: number, maxW?: number, maxH?: number) {
  const scale = Math.min(1, (maxW ?? srcW) / srcW, (maxH ?? srcH) / srcH);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

async function fetchResponse(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
  return response;
}

async function fetchMedia(url: string): Promise<Blob> {
  return (await fetchResponse(url)).blob();
}

async function fetchManifest<T>(url: string, parse: (text: string, baseUrl: string) => T): Promise<T> {
  const response = await fetchResponse(url);
  return parse(await response.text(), response.url || url);
}

async function convertImageToBytes(url: string, options: ImageConvertOptions, source?: Blob) {
  const bitmap = await createImageBitmap(source ?? await fetchMedia(url));
  try {
    const { width, height } = fitDimensions(bitmap.width, bitmap.height, options.maxWidth, options.maxHeight);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create a canvas for image conversion.");
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: "image/" + options.format, quality: options.quality ?? 0.92 });
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height, mimeType: blob.type };
  } finally {
    bitmap.close();
  }
}

async function readZipEntry(entry: ZipJobEntry, index: number, total: number, usedNames: Set<string>) {
  const source = await fetchMedia(entry.url);
  let filename = entry.filename;
  let bytes: Uint8Array;
  if (entry.convert && (source.type.startsWith("image/") || classifyMediaKind(entry.url, source.type) === "image")) {
    const result = await convertImageToBytes(entry.url, entry.convert, source);
    bytes = result.bytes;
    filename = filename.replace(/\.[a-z0-9]{1,10}$/i, "") + "." + entry.convert.format;
  } else {
    bytes = new Uint8Array(await source.arrayBuffer());
  }
  return { name: formatZipEntryName(index, total, filename, usedNames), bytes, data: bytes };
}

async function buildArchive(jobId: string, entries: ZipJobEntry[]) {
  const files: Awaited<ReturnType<typeof readZipEntry>>[] = [];
  const failedUrls: string[] = [];
  const usedNames = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    try {
      files.push(await readZipEntry(entry, index + 1, entries.length, usedNames));
    } catch {
      failedUrls.push(entry.url);
    }
  }
  if (!files.length) throw new Error("No files could be added to the ZIP archive.");
  const archive: Blob | Uint8Array | ArrayBuffer = await buildZip(files);
  const blob = archive instanceof Blob ? archive : new Blob([new Uint8Array(archive)], { type: "application/zip" });
  return { ...storeBlob(jobId, blob), entryCount: files.length, failedUrls };
}

const protectedStream = { ok: false, error: UNSUPPORTED_PROTECTED_STREAM_MESSAGE } as const;

function pixels(track: HlsVariant | DashTrack): number {
  return (track.width ?? 1) * (track.height ?? 0);
}

function highestQuality<T extends HlsVariant | DashTrack>(tracks: readonly T[]): T | undefined {
  return [...tracks].sort((a, b) => pixels(b) - pixels(a) || b.bandwidth - a.bandwidth)[0];
}

function streamPart(data: Uint8Array): BlobPart {
  if (data.buffer instanceof ArrayBuffer && data.byteLength === data.buffer.byteLength) return data.buffer;
  return data.slice();
}

async function storeStream(jobId: string, tracks: AsyncGenerator<Uint8Array>[], mimeType: string) {
  if (!tracks.length) throw new Error("No playable stream segments were found.");
  const chunks = tracks.length === 1 ? tracks[0] : muxFragmentedTracks(tracks[0], tracks[1]);
  const file = await writeStreamFile(chunks, mimeType);
  try {
    return { ...storeBlob(jobId, file.blob, file.remove), mimeType };
  } catch (error) {
    await file.remove();
    throw error;
  }
}

function hlsSegmentOptions(segments: readonly HlsSegment[]): DownloadSegmentsOptions {
  return {
    urls: segments.map((segment) => segment.url),
    initUrl: segments[0]?.initUrl,
    segmentKeys: segments.map((segment) => ({ ...segment.key, sequence: segment.sequence })),
  };
}

async function downloadHlsStream(message: Extract<OffscreenRequest, { type: "DOWNLOAD_HLS_STREAM" }>) {
  const playlist = await fetchManifest<HlsPlaylist>(message.playlistUrl, parseHlsPlaylist);
  let variant: HlsVariant | undefined;
  let audio: HlsAudioTrack | undefined;
  if (playlist.kind === "master") {
    variant = highestQuality(playlist.variants);
    const groupId = variant?.audioGroupId;
    const renditions = playlist.audioTracks.filter((track) => groupId && track.groupId === groupId && track.url);
    audio = renditions.find((track) => track.isDefault) ?? renditions[0];
  } else if (playlist.hasUnsupportedEncryption) {
    return protectedStream;
  }

  const audioUrl = message.audioPlaylistUrl ?? audio?.url;
  const urls = new Set<string>();
  if (!message.audioOnly) urls.add(variant?.url ?? message.playlistUrl);
  if (audioUrl) urls.add(audioUrl);
  if (!urls.size) throw new Error("No separate audio playlist is available.");

  const tracks: DownloadSegmentsOptions[] = [];
  for (const url of urls) {
    const media = url === message.playlistUrl ? playlist : await fetchManifest(url, parseHlsPlaylist);
    if (media.kind === "media" && media.hasUnsupportedEncryption) return protectedStream;
    if (media.kind !== "media" || !media.segments.length) throw new Error("The playlist contains no playable segments.");
    tracks.push(hlsSegmentOptions(media.segments));
  }
  const streams = tracks.map(track => remuxHlsSegments(downloadSegments(track)));
  return storeStream(message.jobId, streams, message.audioOnly ? "audio/mp4" : "video/mp4");
}

function selectDashTrack(manifest: DashManifest, kind: DashTrack["kind"], id?: string): DashTrack | undefined {
  const playable = manifest.tracks.filter((track) => track.kind === kind && !track.isProtected && track.segmentUrls.length > 0);
  if (id === undefined) return highestQuality(playable);
  const selected = playable.find((track) => track.id === id);
  if (!selected) throw new Error(`The selected ${kind} track is unavailable.`);
  return selected;
}

async function downloadDashStream(message: Extract<OffscreenRequest, { type: "DOWNLOAD_DASH_STREAM" }>) {
  const manifest = await fetchManifest<DashManifest>(message.manifestUrl, parseDashManifest);
  if (manifest.hasProtectedContent) return protectedStream;
  const video = message.audioOnly ? undefined : selectDashTrack(manifest, "video", message.videoTrackId);
  const audio = selectDashTrack(manifest, "audio", message.audioTrackId);
  const tracks = [video, audio].filter((track): track is DashTrack => !!track)
    .map(track => ({ urls: track.segmentUrls, initUrl: track.initUrl }));
  const mimeType = video ? video.mimeType || "video/mp4" : audio?.mimeType || "audio/mp4";
  if (video && audio && tracks.every(track => !track.initUrl && track.urls.length === 1)) {
    // A BaseURL can point to a complete progressive MP4 with absolute chunk offsets.
    return muxVideoAndAudio({
      ...message, type: "MUX_VIDEO_AUDIO", videoUrl: video.segmentUrls[0], audioUrl: audio.segmentUrls[0],
    });
  }
  return storeStream(message.jobId, tracks.map(downloadSegments), mimeType);
}

function emitProgress(jobId: string, stage: "downloading" | "muxing" | "extracting" | "done", percent?: number): void {
  void chrome.runtime.sendMessage({ type: "OFFSCREEN_PROGRESS", jobId, stage, percent }).catch(() => {});
}

async function readBytesWithProgress(response: Response, onChunk: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const total = Number(response.headers.get("content-length")) || 0;
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(await response.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  let lastEmit = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const now = Date.now();
    if (now - lastEmit >= 180) {
      lastEmit = now;
      onChunk(loaded, total);
    }
  }
  onChunk(loaded, total || loaded);
  return concatUint8Arrays(chunks);
}

async function muxVideoAndAudio(message: Extract<OffscreenRequest, { type: "MUX_VIDEO_AUDIO" }>) {
  const [videoResponse, audioResponse] = await Promise.all([
    fetchResponse(message.videoUrl),
    fetchResponse(message.audioUrl),
  ]);
  const videoTotal = Number(videoResponse.headers.get("content-length")) || 0;
  const audioTotal = Number(audioResponse.headers.get("content-length")) || 0;
  const expected = videoTotal + audioTotal;
  let videoLoaded = 0;
  let audioLoaded = 0;
  const report = () => {
    const percent = expected > 0 ? Math.min(99, Math.round(((videoLoaded + audioLoaded) / expected) * 100)) : undefined;
    emitProgress(message.jobId, "downloading", percent);
  };
  emitProgress(message.jobId, "downloading", 0);
  const [videoBytes, audioBytes] = await Promise.all([
    readBytesWithProgress(videoResponse, (n) => { videoLoaded = n; report(); }),
    readBytesWithProgress(audioResponse, (n) => { audioLoaded = n; report(); }),
  ]);
  emitProgress(message.jobId, "muxing");
  const muxed = muxVideoAndAudioMp4(videoBytes, audioBytes);
  const mimeType = "video/mp4";
  const blob = new Blob([streamPart(muxed)], { type: mimeType });
  emitProgress(message.jobId, "done", 100);
  return { ...storeBlob(message.jobId, blob), mimeType };
}

async function extractAudio(message: Extract<OffscreenRequest, { type: "EXTRACT_AUDIO" }>) {
  emitProgress(message.jobId, "downloading", 0);
  const response = await fetchResponse(message.videoUrl);
  const videoBytes = await readBytesWithProgress(response, (loaded, total) => {
    const percent = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : undefined;
    emitProgress(message.jobId, "downloading", percent);
  });
  emitProgress(message.jobId, "extracting");
  const extracted = extractAudioTrackMp4(videoBytes);
  const mimeType = "audio/mp4";
  const blob = new Blob([streamPart(extracted)], { type: mimeType });
  emitProgress(message.jobId, "done", 100);
  return { ...storeBlob(message.jobId, blob), mimeType };
}

async function handleRequest(message: OffscreenRequest) {
  switch (message.type) {
    case "CONVERT_IMAGE": {
      const { bytes, width, height, mimeType } = await convertImageToBytes(message.url, message.options);
      const blob = new Blob([bytes], { type: mimeType });
      return { ...storeBlob(message.jobId, blob), width, height, mimeType };
    }
    case "BUILD_ZIP":
      return buildArchive(message.jobId, message.entries);
    case "DOWNLOAD_HLS_STREAM":
      return downloadHlsStream(message);
    case "DOWNLOAD_DASH_STREAM":
      return downloadDashStream(message);
    case "MUX_VIDEO_AUDIO":
      return muxVideoAndAudio(message);
    case "EXTRACT_AUDIO":
      return extractAudio(message);
    case "REVOKE_BLOB":
      await revokeBlob(message.jobId);
      return { ok: true };
    case "LIST_BLOBS":
      return { ok: true, jobIds: [...blobs.keys()] };
    default:
      throw new Error("Unknown offscreen request.");
  }
}

chrome.runtime.onMessage.addListener((message: OffscreenRequest, _sender, sendResponse) => {
  if (message?.target !== "offscreen") return false;
  void handleRequest(message).then(sendResponse, (error: unknown) => {
    sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
  });
  return true;
});
