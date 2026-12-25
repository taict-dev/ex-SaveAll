import type { HlsKeyInfo } from './hls-parser';

export const UNSUPPORTED_PROTECTED_STREAM_MESSAGE = 'Luồng được bảo vệ bản quyền hoặc không hỗ trợ giải mã.';
const DEFAULT_CONCURRENCY = 4;

export interface DownloadSegmentsOptions {
  urls: string[];
  initUrl?: string;
  keys?: Map<string, Uint8Array>;
  segmentKeys?: Array<HlsKeyInfo & { sequence: number }>;
  concurrency?: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  onProgress?: (completed: number, total: number) => void;
}

export function deriveHlsIv(explicitIvHex: string | undefined, mediaSequence: number): Uint8Array {
  const iv = new Uint8Array(16);
  if (explicitIvHex && /^0x[\da-f]{32}$/i.test(explicitIvHex)) {
    for (let i = 0; i < iv.length; i++) {
      iv[i] = Number.parseInt(explicitIvHex.slice(2 + i * 2, 4 + i * 2), 16);
    }
  } else {
    if (!Number.isSafeInteger(mediaSequence) || mediaSequence < 0) throw new Error('Số thứ tự phân đoạn HLS không hợp lệ.');
    new DataView(iv.buffer).setBigUint64(8, BigInt(mediaSequence), false);
  }
  return iv;
}

function importAes128Key(keyBytes: Uint8Array): Promise<CryptoKey> {
  if (keyBytes.byteLength !== 16) throw new Error('Khóa AES-128 phải có đúng 16 byte.');
  if (!globalThis.crypto?.subtle) throw new Error(UNSUPPORTED_PROTECTED_STREAM_MESSAGE);
  return globalThis.crypto.subtle.importKey('raw', new Uint8Array(keyBytes), 'AES-CBC', false, ['decrypt']);
}

async function decryptWithKey(encrypted: Uint8Array, key: CryptoKey, iv: Uint8Array): Promise<Uint8Array> {
  if (iv.byteLength !== 16) throw new Error('IV của AES-128 phải có đúng 16 byte.');
  const bytes = encrypted.buffer instanceof ArrayBuffer
    ? new Uint8Array(encrypted.buffer, encrypted.byteOffset, encrypted.byteLength)
    : new Uint8Array(encrypted);
  const clear = await globalThis.crypto.subtle.decrypt({ name: 'AES-CBC', iv: new Uint8Array(iv) }, key, bytes);
  return new Uint8Array(clear);
}

export async function decryptAes128Segment(encrypted: Uint8Array, keyBytes: Uint8Array, iv: Uint8Array): Promise<Uint8Array> {
  return decryptWithKey(encrypted, await importAes128Key(keyBytes), iv);
}

export function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

export async function downloadAndAssembleSegments(options: DownloadSegmentsOptions): Promise<Uint8Array> {
  const { urls, initUrl, segmentKeys, keys = new Map<string, Uint8Array>(), concurrency = DEFAULT_CONCURRENCY, onProgress } = options;
  if (segmentKeys?.some(key => key.method === 'UNSUPPORTED')) {
    throw new Error(UNSUPPORTED_PROTECTED_STREAM_MESSAGE);
  }
  if (segmentKeys?.some(key => key.method === 'AES-128' && !key.uri)) {
    throw new Error('Thiếu địa chỉ khóa AES-128.');
  }

  const fetcher = options.fetcher ?? globalThis.fetch;
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort(options.signal?.reason);
  const imports = new Map<string, Promise<CryptoKey>>();
  const chunks: Uint8Array[] = [];
  const firstMediaIndex = initUrl ? 1 : 0;
  const workers = Number.isFinite(concurrency) ? Math.max(1, Math.floor(concurrency)) : DEFAULT_CONCURRENCY;
  let next = 0;
  let completed = 0;

  async function fetchBytes(url: string, isKey = false): Promise<Uint8Array> {
    signal.throwIfAborted();
    const response = await fetcher(url, { signal });
    if (!response.ok) {
      const message = isKey ? 'Không tải được khóa AES-128' : 'Không tải được phân đoạn';
      throw new Error(`${message} (HTTP ${response.status}).`);
    }
    const bytes = await response.arrayBuffer();
    signal.throwIfAborted();
    return new Uint8Array(bytes);
  }

  async function loadKey(uri: string): Promise<CryptoKey> {
    const bytes = keys.get(uri) ?? await fetchBytes(uri, true);
    const key = await importAes128Key(bytes);
    keys.set(uri, bytes);
    return key;
  }

  async function downloadNext(): Promise<void> {
    while (next < urls.length) {
      const index = next++;
      const info = segmentKeys?.[index];
      let bytes = await fetchBytes(urls[index]);
      if (info?.method === 'AES-128' && info.uri) {
        const pending = imports.get(info.uri) ?? loadKey(info.uri);
        imports.set(info.uri, pending);
        const key = await pending;
        signal.throwIfAborted();
        bytes = await decryptWithKey(bytes, key, deriveHlsIv(info.ivHex, info.sequence));
      }
      signal.throwIfAborted();
      chunks[firstMediaIndex + index] = bytes;
      onProgress?.(++completed, urls.length);
    }
  }

  options.signal?.throwIfAborted();
  options.signal?.addEventListener('abort', cancel, { once: true });
  try {
    if (initUrl) chunks.push(await fetchBytes(initUrl));
    await Promise.all(Array.from({ length: Math.min(workers, urls.length) }, downloadNext));
    signal.throwIfAborted();
    return concatUint8Arrays(chunks);
  } catch (error) {
    controller.abort(error);
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', cancel);
  }
}
