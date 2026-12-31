export interface Mp4Box {
  type: string;
  start: number;
  headerSize: number;
  end: number;
}

const textDecoder = new TextDecoder('ascii');
const textEncoder = new TextEncoder();

function readU32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function readU64(bytes: Uint8Array, offset: number): number {
  return readU32(bytes, offset) * 0x100000000 + readU32(bytes, offset + 4);
}

function writeU32(bytes: Uint8Array, offset: number, value: number): void {
  const v = value >>> 0;
  bytes[offset] = (v >>> 24) & 0xff;
  bytes[offset + 1] = (v >>> 16) & 0xff;
  bytes[offset + 2] = (v >>> 8) & 0xff;
  bytes[offset + 3] = v & 0xff;
}

function writeU64(bytes: Uint8Array, offset: number, value: number): void {
  const hi = Math.floor(value / 0x100000000);
  const lo = value >>> 0;
  writeU32(bytes, offset, hi);
  writeU32(bytes, offset + 4, lo);
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out;
}

export function makeBox(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.byteLength);
  writeU32(out, 0, out.byteLength);
  out.set(textEncoder.encode(type.slice(0, 4)), 4);
  out.set(payload, 8);
  return out;
}

export function parseBoxes(bytes: Uint8Array, start = 0, end = bytes.byteLength): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = readU32(bytes, offset);
    let headerSize = 8;
    const type = textDecoder.decode(bytes.subarray(offset + 4, offset + 8));
    if (size === 1) {
      if (offset + 16 > end) break;
      size = readU64(bytes, offset + 8);
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) break;
    boxes.push({ type, start: offset, headerSize, end: offset + size });
    offset += size;
  }
  return boxes;
}

function findBox(bytes: Uint8Array, parent: Mp4Box, type: string): Mp4Box | undefined {
  return parseBoxes(bytes, parent.start + parent.headerSize, parent.end).find((b) => b.type === type);
}

function findBoxes(bytes: Uint8Array, parent: Mp4Box, type: string): Mp4Box[] {
  return parseBoxes(bytes, parent.start + parent.headerSize, parent.end).filter((b) => b.type === type);
}

export function isIsoBmff(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const boxes = parseBoxes(bytes);
  return boxes.some((b) => b.type === 'ftyp') && boxes.some((b) => b.type === 'moov');
}

function rewriteTkhdTrackId(trakBytes: Uint8Array, trackId: number): void {
  const [trak] = parseBoxes(trakBytes);
  if (!trak) return;
  const tkhd = findBox(trakBytes, trak, 'tkhd');
  if (!tkhd) return;
  const version = trakBytes[tkhd.start + tkhd.headerSize];
  const idOffset = tkhd.start + tkhd.headerSize + (version === 1 ? 20 : 12);
  if (idOffset + 4 <= tkhd.end) writeU32(trakBytes, idOffset, trackId);
}

function rewriteTrexTrackId(trexBytes: Uint8Array, trackId: number): void {
  const [trex] = parseBoxes(trexBytes);
  if (!trex) return;
  const idOffset = trex.start + trex.headerSize + 4;
  if (idOffset + 4 <= trex.end) writeU32(trexBytes, idOffset, trackId);
}

function readMvhdTimescaleAndDuration(bytes: Uint8Array, mvhd: Mp4Box): { version: number; timescale: number; duration: number } {
  const base = mvhd.start + mvhd.headerSize;
  const version = bytes[base];
  if (version === 1) {
    return {
      version,
      timescale: readU32(bytes, base + 20) || 1000,
      duration: readU64(bytes, base + 24),
    };
  }
  return {
    version,
    timescale: readU32(bytes, base + 12) || 1000,
    duration: readU32(bytes, base + 16),
  };
}

function rewriteMvhd(mvhdBytes: Uint8Array, duration: number, nextTrackId: number): void {
  const [mvhd] = parseBoxes(mvhdBytes);
  if (!mvhd) return;
  const base = mvhd.start + mvhd.headerSize;
  const version = mvhdBytes[base];
  if (version === 1) {
    writeU64(mvhdBytes, base + 24, duration);
    const nextIdOffset = base + 108;
    if (nextIdOffset + 4 <= mvhd.end) writeU32(mvhdBytes, nextIdOffset, nextTrackId);
  } else {
    writeU32(mvhdBytes, base + 16, Math.min(duration, 0xffffffff));
    const nextIdOffset = base + 96;
    if (nextIdOffset + 4 <= mvhd.end) writeU32(mvhdBytes, nextIdOffset, nextTrackId);
  }
}

function readMdhdSeconds(bytes: Uint8Array, trak: Mp4Box): number {
  const mdia = findBox(bytes, trak, 'mdia');
  if (!mdia) return 0;
  const mdhd = findBox(bytes, mdia, 'mdhd');
  if (!mdhd) return 0;
  const base = mdhd.start + mdhd.headerSize;
  const version = bytes[base];
  const timescale = version === 1 ? readU32(bytes, base + 20) : readU32(bytes, base + 12);
  const duration = version === 1 ? readU64(bytes, base + 24) : readU32(bytes, base + 16);
  return timescale > 0 ? duration / timescale : 0;
}

function getStbl(bytes: Uint8Array, trak: Mp4Box): Mp4Box | undefined {
  const mdia = findBox(bytes, trak, 'mdia');
  const minf = mdia && findBox(bytes, mdia, 'minf');
  return minf && findBox(bytes, minf, 'stbl');
}

function hasChunkOffsets(bytes: Uint8Array, trak: Mp4Box): boolean {
  const stbl = getStbl(bytes, trak);
  if (!stbl) return false;
  const stco = findBox(bytes, stbl, 'stco');
  if (stco && stco.end - stco.start >= stco.headerSize + 8) {
    return readU32(bytes, stco.start + stco.headerSize + 4) > 0;
  }
  const co64 = findBox(bytes, stbl, 'co64');
  if (co64 && co64.end - co64.start >= co64.headerSize + 8) {
    return readU32(bytes, co64.start + co64.headerSize + 4) > 0;
  }
  return false;
}

function shiftChunkOffsets(trakBytes: Uint8Array, delta: number): void {
  const [trak] = parseBoxes(trakBytes);
  if (!trak) return;
  const stbl = getStbl(trakBytes, trak);
  if (!stbl) return;

  const stco = findBox(trakBytes, stbl, 'stco');
  if (stco) {
    const countOffset = stco.start + stco.headerSize + 4;
    const count = readU32(trakBytes, countOffset);
    for (let i = 0; i < count; i++) {
      const pos = countOffset + 4 + i * 4;
      if (pos + 4 <= stco.end) {
        const next = readU32(trakBytes, pos) + delta;
        if (next > 0xffffffff) throw new Error('Combined MP4 exceeds 4 GB stco limit.');
        writeU32(trakBytes, pos, next);
      }
    }
  }

  const co64 = findBox(trakBytes, stbl, 'co64');
  if (co64) {
    const countOffset = co64.start + co64.headerSize + 4;
    const count = readU32(trakBytes, countOffset);
    for (let i = 0; i < count; i++) {
      const pos = countOffset + 4 + i * 8;
      if (pos + 8 <= co64.end) writeU64(trakBytes, pos, readU64(trakBytes, pos) + delta);
    }
  }
}

function extractFragments(bytes: Uint8Array, boxes: Mp4Box[], trackId: number): Uint8Array[] {
  const fragments: Uint8Array[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (box.type !== 'moof') continue;
    // FFmpeg uses the per-segment index to account for AAC priming at fragment boundaries.
    const index = boxes[i - 1];
    if (index?.type === 'sidx' && index.start + index.headerSize + 8 <= index.end) {
      const sidx = bytes.slice(index.start, index.end);
      writeU32(sidx, index.headerSize + 4, trackId);
      fragments.push(sidx);
    }
    const moof = bytes.slice(box.start, box.end);
    const [moofBox] = parseBoxes(moof);
    if (moofBox) {
      for (const traf of findBoxes(moof, moofBox, 'traf')) {
        const tfhd = findBox(moof, traf, 'tfhd');
        if (tfhd && tfhd.start + tfhd.headerSize + 8 <= tfhd.end) {
          writeU32(moof, tfhd.start + tfhd.headerSize + 4, trackId);
        }
      }
    }
    const next = boxes[i + 1];
    if (next?.type === 'mdat') {
      fragments.push(moof, bytes.subarray(next.start, next.end));
      i++;
    } else {
      throw new Error('Cannot mux streams: missing media payload.');
    }
  }
  return fragments;
}

function renumberFragments(fragments: Uint8Array[], seq = 1): number {
  for (const part of fragments) {
    const [box] = parseBoxes(part);
    if (box?.type !== 'moof') continue;
    const mfhd = findBox(part, box, 'mfhd');
    if (mfhd && mfhd.start + mfhd.headerSize + 8 <= mfhd.end) {
      writeU32(part, mfhd.start + mfhd.headerSize + 4, seq++);
    }
  }
  return seq;
}

function buildCombinedMoov(
  videoBytes: Uint8Array,
  videoMoov: Mp4Box,
  videoTrak: Mp4Box,
  audioBytes: Uint8Array,
  audioMoov: Mp4Box,
  audioTrak: Mp4Box,
  includeMvex: boolean,
): { moovBytes: Uint8Array; videoTrakOut: Uint8Array; audioTrakOut: Uint8Array; mvhdOut: Uint8Array; mvexOut?: Uint8Array } {
  const mvhdBox = findBox(videoBytes, videoMoov, 'mvhd');
  if (!mvhdBox) throw new Error('Video MP4 is missing mvhd header.');
  const mvhdOut = videoBytes.slice(mvhdBox.start, mvhdBox.end);
  const { timescale } = readMvhdTimescaleAndDuration(videoBytes, mvhdBox);
  const maxSeconds = Math.max(readMdhdSeconds(videoBytes, videoTrak), readMdhdSeconds(audioBytes, audioTrak));
  rewriteMvhd(mvhdOut, Math.round(maxSeconds * timescale), 3);

  const videoTrakOut = videoBytes.slice(videoTrak.start, videoTrak.end);
  const audioTrakOut = audioBytes.slice(audioTrak.start, audioTrak.end);
  rewriteTkhdTrackId(videoTrakOut, 1);
  rewriteTkhdTrackId(audioTrakOut, 2);

  let mvexOut: Uint8Array | undefined;
  if (includeMvex) {
    const vMvex = findBox(videoBytes, videoMoov, 'mvex');
    const aMvex = findBox(audioBytes, audioMoov, 'mvex');
    const vTrex = vMvex && findBox(videoBytes, vMvex, 'trex');
    const aTrex = aMvex && findBox(audioBytes, aMvex, 'trex');
    const parts: Uint8Array[] = [];
    if (vTrex) {
      const trex = videoBytes.slice(vTrex.start, vTrex.end);
      rewriteTrexTrackId(trex, 1);
      parts.push(trex);
    }
    if (aTrex) {
      const trex = audioBytes.slice(aTrex.start, aTrex.end);
      rewriteTrexTrackId(trex, 2);
      parts.push(trex);
    }
    if (parts.length) mvexOut = makeBox('mvex', concatBytes(parts));
  }

  const children = mvexOut ? [mvhdOut, videoTrakOut, audioTrakOut, mvexOut] : [mvhdOut, videoTrakOut, audioTrakOut];
  const moovBytes = makeBox('moov', concatBytes(children));
  return { moovBytes, videoTrakOut, audioTrakOut, mvhdOut, mvexOut };
}

function findPrimaryMdat(bytes: Uint8Array, boxes: Mp4Box[]): Mp4Box | undefined {
  return boxes.find((b) => b.type === 'mdat');
}

function readMuxInputs(videoBytes: Uint8Array, audioBytes: Uint8Array) {
  const videoBoxes = parseBoxes(videoBytes);
  const audioBoxes = parseBoxes(audioBytes);
  const videoFtyp = videoBoxes.find((b) => b.type === 'ftyp');
  const videoMoov = videoBoxes.find((b) => b.type === 'moov');
  const audioMoov = audioBoxes.find((b) => b.type === 'moov');
  if (!videoFtyp || !videoMoov || !audioMoov) {
    throw new Error('Cannot mux streams: invalid MP4/fMP4 input.');
  }

  const videoTrak = findBox(videoBytes, videoMoov, 'trak');
  const audioTrak = findBox(audioBytes, audioMoov, 'trak');
  if (!videoTrak || !audioTrak) {
    throw new Error('Cannot mux streams: missing video or audio track header.');
  }

  const ftypOut = videoBytes.subarray(videoFtyp.start, videoFtyp.end);
  return { videoBoxes, audioBoxes, videoMoov, audioMoov, videoTrak, audioTrak, ftypOut };
}

async function* mediaFragments(init: Uint8Array, stream: AsyncGenerator<Uint8Array>, trackId: number) {
  let parts = extractFragments(init, parseBoxes(init), trackId);
  let written = parts.length > 0;
  if (written) yield parts;
  for await (const bytes of stream) {
    parts = extractFragments(bytes, parseBoxes(bytes), trackId);
    if (!parts.length) throw new Error('Cannot mux streams: missing MP4 fragments.');
    yield parts;
    written = true;
  }
  if (!written) throw new Error('Cannot mux streams: empty MP4 track.');
}

// Each input starts with an initialization segment and then self-contained moof/mdat pairs.
export async function* muxFragmentedTracks(
  video: AsyncGenerator<Uint8Array>,
  audio: AsyncGenerator<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  const tracks = [video, audio];
  try {
    const v = await video.next();
    const a = await audio.next();
    if (v.done || a.done) throw new Error('Cannot mux streams: missing initialization segment.');
    const { videoMoov, audioMoov, videoTrak, audioTrak, ftypOut } = readMuxInputs(v.value, a.value);
    if (hasChunkOffsets(v.value, videoTrak) || hasChunkOffsets(a.value, audioTrak)) {
      throw new Error('Cannot mux streams: expected fragmented MP4 tracks.');
    }
    const { moovBytes } = buildCombinedMoov(v.value, videoMoov, videoTrak, a.value, audioMoov, audioTrak, true);
    yield ftypOut;
    yield moovBytes;
    let sequence = 1;
    const pending = new Set([mediaFragments(v.value, video, 1), mediaFragments(a.value, audio, 2)]);
    while (pending.size) {
      for (const track of pending) {
        const next = await track.next();
        if (next.done) pending.delete(track);
        else {
          sequence = renumberFragments(next.value, sequence);
          yield* next.value;
        }
      }
    }
  } finally {
    await Promise.all(tracks.map(track => track.return(undefined)));
  }
}

export function muxVideoAndAudioMp4(videoBytes: Uint8Array, audioBytes: Uint8Array): Uint8Array {
  const { videoBoxes, audioBoxes, videoMoov, audioMoov, videoTrak, audioTrak, ftypOut } = readMuxInputs(videoBytes, audioBytes);
  const isFragmented = videoBoxes.some((b) => b.type === 'moof') || audioBoxes.some((b) => b.type === 'moof');

  if (isFragmented && !hasChunkOffsets(videoBytes, videoTrak) && !hasChunkOffsets(audioBytes, audioTrak)) {
    const { moovBytes } = buildCombinedMoov(videoBytes, videoMoov, videoTrak, audioBytes, audioMoov, audioTrak, true);
    const fragments = [
      ...extractFragments(videoBytes, videoBoxes, 1),
      ...extractFragments(audioBytes, audioBoxes, 2),
    ];
    renumberFragments(fragments);
    return concatBytes([ftypOut, moovBytes, ...fragments]);
  }

  const videoMdat = findPrimaryMdat(videoBytes, videoBoxes);
  const audioMdat = findPrimaryMdat(audioBytes, audioBoxes);
  if (!videoMdat || !audioMdat) {
    throw new Error('Cannot mux streams: missing mdat media payload.');
  }

  const videoPayloadStart = videoMdat.start + videoMdat.headerSize;
  const audioPayloadStart = audioMdat.start + audioMdat.headerSize;
  const videoPayload = videoBytes.subarray(videoPayloadStart, videoMdat.end);
  const audioPayload = audioBytes.subarray(audioPayloadStart, audioMdat.end);

  const combined = buildCombinedMoov(videoBytes, videoMoov, videoTrak, audioBytes, audioMoov, audioTrak, false);
  const mdatDataOffset = ftypOut.byteLength + combined.moovBytes.byteLength + 8;

  shiftChunkOffsets(combined.videoTrakOut, mdatDataOffset - videoPayloadStart);
  shiftChunkOffsets(combined.audioTrakOut, mdatDataOffset + videoPayload.byteLength - audioPayloadStart);

  const finalMoov = makeBox('moov', concatBytes([combined.mvhdOut, combined.videoTrakOut, combined.audioTrakOut]));
  const finalMdat = makeBox('mdat', concatBytes([videoPayload, audioPayload]));
  return concatBytes([ftypOut, finalMoov, finalMdat]);
}

function readTrakHandlerType(bytes: Uint8Array, trak: Mp4Box): string | undefined {
  const mdia = findBox(bytes, trak, 'mdia');
  const hdlr = mdia && findBox(bytes, mdia, 'hdlr');
  if (!hdlr || hdlr.start + hdlr.headerSize + 12 > hdlr.end) return undefined;
  const offset = hdlr.start + hdlr.headerSize + 8;
  return textDecoder.decode(bytes.subarray(offset, offset + 4));
}

function readTkhdTrackId(bytes: Uint8Array, trak: Mp4Box): number | undefined {
  const tkhd = findBox(bytes, trak, 'tkhd');
  if (!tkhd) return undefined;
  const version = bytes[tkhd.start + tkhd.headerSize];
  const idOffset = tkhd.start + tkhd.headerSize + (version === 1 ? 20 : 12);
  return idOffset + 4 <= tkhd.end ? readU32(bytes, idOffset) : undefined;
}

function readChunkOffsets(bytes: Uint8Array, stbl: Mp4Box): { box: Mp4Box; is64: boolean; offsets: number[] } | undefined {
  const stco = findBox(bytes, stbl, 'stco');
  if (stco) {
    const base = stco.start + stco.headerSize;
    const count = base + 8 <= stco.end ? readU32(bytes, base + 4) : 0;
    const offsets: number[] = [];
    for (let i = 0; i < count; i++) {
      const pos = base + 8 + i * 4;
      if (pos + 4 <= stco.end) offsets.push(readU32(bytes, pos));
    }
    return { box: stco, is64: false, offsets };
  }
  const co64 = findBox(bytes, stbl, 'co64');
  if (co64) {
    const base = co64.start + co64.headerSize;
    const count = base + 8 <= co64.end ? readU32(bytes, base + 4) : 0;
    const offsets: number[] = [];
    for (let i = 0; i < count; i++) {
      const pos = base + 8 + i * 8;
      if (pos + 8 <= co64.end) offsets.push(readU64(bytes, pos));
    }
    return { box: co64, is64: true, offsets };
  }
  return undefined;
}

function computeChunkSizes(bytes: Uint8Array, stbl: Mp4Box, chunkCount: number): number[] {
  const stsc = findBox(bytes, stbl, 'stsc');
  const stsz = findBox(bytes, stbl, 'stsz');
  if (!stsc || !stsz) throw new Error('Audio track is missing sample table metadata.');

  const stscBase = stsc.start + stsc.headerSize;
  const entryCount = readU32(bytes, stscBase + 4);
  const runs: { firstChunk: number; samplesPerChunk: number }[] = [];
  for (let i = 0; i < entryCount; i++) {
    const pos = stscBase + 8 + i * 12;
    if (pos + 8 > stsc.end) break;
    runs.push({ firstChunk: readU32(bytes, pos), samplesPerChunk: readU32(bytes, pos + 4) });
  }
  if (!runs.length) throw new Error('Audio track sample-to-chunk table is empty.');

  const stszBase = stsz.start + stsz.headerSize;
  const uniformSize = readU32(bytes, stszBase + 4);
  const sampleCount = readU32(bytes, stszBase + 8);
  const sampleSizes: number[] = [];
  if (uniformSize === 0) {
    for (let i = 0; i < sampleCount; i++) {
      const pos = stszBase + 12 + i * 4;
      if (pos + 4 > stsz.end) break;
      sampleSizes.push(readU32(bytes, pos));
    }
  }

  const chunkSizes: number[] = [];
  let sampleIndex = 0;
  let runIndex = 0;
  for (let chunk = 1; chunk <= chunkCount; chunk++) {
    while (runIndex + 1 < runs.length && runs[runIndex + 1].firstChunk <= chunk) runIndex++;
    const perChunk = runs[runIndex].samplesPerChunk;
    if (uniformSize > 0) {
      chunkSizes.push(perChunk * uniformSize);
    } else {
      let total = 0;
      for (let s = 0; s < perChunk && sampleIndex + s < sampleSizes.length; s++) {
        total += sampleSizes[sampleIndex + s];
      }
      chunkSizes.push(total);
    }
    sampleIndex += perChunk;
  }
  return chunkSizes;
}

function makeM4aFtyp(): Uint8Array {
  const payload = new Uint8Array(20);
  payload.set(textEncoder.encode('M4A '), 0);
  writeU32(payload, 4, 0);
  payload.set(textEncoder.encode('M4A '), 8);
  payload.set(textEncoder.encode('mp42'), 12);
  payload.set(textEncoder.encode('isom'), 16);
  return makeBox('ftyp', payload);
}

function extractMatchingFragments(bytes: Uint8Array, boxes: Mp4Box[], sourceTrackId: number, targetTrackId: number): Uint8Array[] {
  const fragments: Uint8Array[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (box.type !== 'moof') continue;
    const [moofBox] = parseBoxes(bytes, box.start, box.end);
    if (!moofBox) continue;
    const trafs = findBoxes(bytes, moofBox, 'traf');
    const matches = trafs.some((traf) => {
      const tfhd = findBox(bytes, traf, 'tfhd');
      return tfhd && tfhd.start + tfhd.headerSize + 8 <= tfhd.end && readU32(bytes, tfhd.start + tfhd.headerSize + 4) === sourceTrackId;
    });
    if (!matches) continue;
    const moof = bytes.slice(box.start, box.end);
    const [clonedMoof] = parseBoxes(moof);
    if (clonedMoof) {
      for (const traf of findBoxes(moof, clonedMoof, 'traf')) {
        const tfhd = findBox(moof, traf, 'tfhd');
        if (tfhd && tfhd.start + tfhd.headerSize + 8 <= tfhd.end) {
          writeU32(moof, tfhd.start + tfhd.headerSize + 4, targetTrackId);
        }
      }
    }
    const next = boxes[i + 1];
    if (next?.type === 'mdat') {
      fragments.push(moof, bytes.subarray(next.start, next.end));
      i++;
    } else {
      fragments.push(moof);
    }
  }
  return fragments;
}

export function extractAudioTrackMp4(mp4Bytes: Uint8Array): Uint8Array {
  const boxes = parseBoxes(mp4Bytes);
  const moov = boxes.find((b) => b.type === 'moov');
  if (!moov) throw new Error('Invalid MP4 file: missing moov header.');

  const audioTrak = findBoxes(mp4Bytes, moov, 'trak').find((trak) => readTrakHandlerType(mp4Bytes, trak) === 'soun');
  if (!audioTrak) throw new Error('No audio track found in this video.');

  const sourceTrackId = readTkhdTrackId(mp4Bytes, audioTrak);
  const mvhdBox = findBox(mp4Bytes, moov, 'mvhd');
  if (!mvhdBox) throw new Error('Invalid MP4 file: missing mvhd header.');

  const mvhdOut = mp4Bytes.slice(mvhdBox.start, mvhdBox.end);
  const { timescale } = readMvhdTimescaleAndDuration(mp4Bytes, mvhdBox);
  rewriteMvhd(mvhdOut, Math.round(readMdhdSeconds(mp4Bytes, audioTrak) * timescale), 2);

  const audioTrakOut = mp4Bytes.slice(audioTrak.start, audioTrak.end);
  rewriteTkhdTrackId(audioTrakOut, 1);

  const ftypOut = makeM4aFtyp();
  const isFragmented = boxes.some((b) => b.type === 'moof');
  if (isFragmented && !hasChunkOffsets(mp4Bytes, audioTrak)) {
    const mvex = findBox(mp4Bytes, moov, 'mvex');
    const audioTrex = mvex && findBoxes(mp4Bytes, mvex, 'trex').find((trex) => {
      const idOffset = trex.start + trex.headerSize + 4;
      return idOffset + 4 <= trex.end && readU32(mp4Bytes, idOffset) === sourceTrackId;
    });
    const children: Uint8Array[] = [mvhdOut, audioTrakOut];
    if (audioTrex) {
      const trexOut = mp4Bytes.slice(audioTrex.start, audioTrex.end);
      rewriteTrexTrackId(trexOut, 1);
      children.push(makeBox('mvex', trexOut));
    }
    const moovOut = makeBox('moov', concatBytes(children));
    const fragments = extractMatchingFragments(mp4Bytes, boxes, sourceTrackId ?? 0, 1);
    if (!fragments.length) throw new Error('No audio fragments found in this video.');
    renumberFragments(fragments);
    return concatBytes([ftypOut, moovOut, ...fragments]);
  }

  const [clonedTrak] = parseBoxes(audioTrakOut);
  const stbl = clonedTrak && getStbl(audioTrakOut, clonedTrak);
  const chunkInfo = stbl && readChunkOffsets(audioTrakOut, stbl);
  if (!stbl || !chunkInfo || !chunkInfo.offsets.length) {
    throw new Error('Audio track has no readable media chunks.');
  }

  const chunkSizes = computeChunkSizes(audioTrakOut, stbl, chunkInfo.offsets.length);
  const audioChunks: Uint8Array[] = [];
  const newRelativeOffsets: number[] = [];
  let cursor = 0;
  for (let i = 0; i < chunkInfo.offsets.length; i++) {
    const offset = chunkInfo.offsets[i];
    const size = chunkSizes[i];
    if (offset + size > mp4Bytes.byteLength) throw new Error('Audio chunk exceeds MP4 bounds.');
    newRelativeOffsets.push(cursor);
    audioChunks.push(mp4Bytes.subarray(offset, offset + size));
    cursor += size;
  }

  const moovOut = makeBox('moov', concatBytes([mvhdOut, audioTrakOut]));
  const mdatDataOffset = ftypOut.byteLength + moovOut.byteLength + 8;
  const { box: offsetBox, is64 } = chunkInfo;
  const countOffset = offsetBox.start + offsetBox.headerSize + 4;
  for (let i = 0; i < newRelativeOffsets.length; i++) {
    const absolute = mdatDataOffset + newRelativeOffsets[i];
    if (is64) {
      writeU64(audioTrakOut, countOffset + 4 + i * 8, absolute);
    } else {
      if (absolute > 0xffffffff) throw new Error('Extracted M4A exceeds 4 GB stco limit.');
      writeU32(audioTrakOut, countOffset + 4 + i * 4, absolute);
    }
  }

  const finalMoov = makeBox('moov', concatBytes([mvhdOut, audioTrakOut]));
  const finalMdat = makeBox('mdat', concatBytes(audioChunks));
  return concatBytes([ftypOut, finalMoov, finalMdat]);
}
