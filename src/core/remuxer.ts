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

function createTransmuxer() {
  // One timeline and one MP4 initialization segment for the entire playlist.
  const mux = new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: false });
  let initialized = false;
  const output: Uint8Array[] = [];
  mux.on('data', ({ initSegment, data }) => {
    if (!data.byteLength) return;
    if (!initialized) output.push(initSegment);
    initialized = true;
    output.push(data);
  });
  return (bytes: Uint8Array) => {
    mux.push(bytes);
    mux.flush();
    return output.splice(0);
  };
}

export async function* remuxHlsSegments(input: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  let format: StreamContainerFormat | undefined;
  let transmux: ReturnType<typeof createTransmuxer> | undefined;
  for await (const bytes of input) {
    format ??= detectStreamFormat(bytes);
    if (format !== 'ts') {
      yield bytes;
      continue;
    }
    if (detectStreamFormat(bytes) !== 'ts') throw new Error('Invalid MPEG-TS segment.');
    transmux ??= createTransmuxer();
    // A segment containing only transport tables emits no MP4 samples.
    yield* transmux(bytes);
  }
}

export function remuxToMp4(input: Uint8Array, options?: { audioOnly?: boolean }): RemuxResult {
  const format = detectStreamFormat(input);
  const mimeType = options?.audioOnly ? 'audio/mp4' : 'video/mp4';
  if (format === 'fmp4') return { bytes: input, remuxed: false, mimeType };

  const fallback: RemuxResult = { bytes: input, remuxed: false, mimeType: 'video/mp2t' };
  if (format !== 'ts') return fallback;

  try {
    const chunks = createTransmuxer()(input);
    if (!chunks[0]?.byteLength) return fallback;
    return { bytes: concatUint8Arrays(chunks), remuxed: true, mimeType };
  } catch {
    return fallback;
  }
}
