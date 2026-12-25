import { classifyMediaKind } from "../../src/core/media-resolver";
import { formatZipEntryName } from "../../src/core/naming";
import type { ImageConvertOptions, OffscreenRequest, ZipJobEntry } from "../../src/core/types";
import { buildZip } from "../../src/core/zip-builder";

const blobs = new Map<string, string>();

function revokeBlob(jobId: string): void {
  const blobUrl = blobs.get(jobId);
  if (!blobUrl) return;
  URL.revokeObjectURL(blobUrl);
  blobs.delete(jobId);
}

function storeBlob(jobId: string, blob: Blob) {
  const blobUrl = URL.createObjectURL(blob);
  revokeBlob(jobId);
  blobs.set(jobId, blobUrl);
  return { ok: true, blobUrl, sizeBytes: blob.size };
}

function fitDimensions(srcW: number, srcH: number, maxW?: number, maxH?: number) {
  const scale = Math.min(1, (maxW ?? srcW) / srcW, (maxH ?? srcH) / srcH);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

async function fetchMedia(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
  return response.blob();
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

async function handleRequest(message: OffscreenRequest) {
  switch (message.type) {
    case "CONVERT_IMAGE": {
      const { bytes, width, height, mimeType } = await convertImageToBytes(message.url, message.options);
      const blob = new Blob([bytes], { type: mimeType });
      return { ...storeBlob(message.jobId, blob), width, height, mimeType };
    }
    case "BUILD_ZIP":
      return buildArchive(message.jobId, message.entries);
    case "REVOKE_BLOB":
      revokeBlob(message.jobId);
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
