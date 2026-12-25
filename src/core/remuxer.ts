import muxjs from 'mux.js';
import { concatUint8Arrays } from './stream-downloader';

export type StreamContainerFormat = 'ts' | 'fmp4' | 'unknown';

export function detectStreamFormat(bytes: Uint8Array): StreamContainerFormat {
  if (bytes[0] === 0x47 && (bytes.length <= 188 || bytes[188] === 0x47) && (bytes.length <= 376 || bytes[376] === 0x47)) {
    return 'ts';
  }
  if (bytes.length >= 8) {
    const box = String.fromCharCode(...bytes.subarray(4, 8));
    if (['ftyp', 'moov', 'moof', 'styp'].includes(box)) return 'fmp4';
  }
  return 'unknown';
}

export interface RemuxResult {
  bytes: Uint8Array;
  remuxed: boolean;
  mimeType: 'video/mp4' | 'video/mp2t' | 'audio/mp4';
}

export function remuxToMp4(input: Uint8Array, options?: { audioOnly?: boolean }): RemuxResult {
  const format = detectStreamFormat(input);
  const mimeType = options?.audioOnly ? 'audio/mp4' : 'video/mp4';
  if (format === 'fmp4') return { bytes: input, remuxed: false, mimeType };

  const fallback: RemuxResult = { bytes: input, remuxed: false, mimeType: 'video/mp2t' };
  if (format !== 'ts') return fallback;

  try {
    const transmuxer = new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: false });
    const chunks: Uint8Array[] = [];
    transmuxer.on('data', ({ initSegment, data }) => {
      if (!data.byteLength) return;
      if (!chunks.length) chunks.push(initSegment);
      chunks.push(data);
    });
    transmuxer.push(input);
    transmuxer.flush();

    if (!chunks[0]?.byteLength) return fallback;
    return { bytes: concatUint8Arrays(chunks), remuxed: true, mimeType };
  } catch {
    return fallback;
  }
}
