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
      fragments.push(moof);
    }
  }
  return fragments;
}

function renumberFragments(fragments: Uint8Array[]): void {
  let seq = 1;
  for (const part of fragments) {
    const [box] = parseBoxes(part);
    if (box?.type !== 'moof') continue;
    const mfhd = findBox(part, box, 'mfhd');
    if (mfhd && mfhd.start + mfhd.headerSize + 8 <= mfhd.end) {
      writeU32(part, mfhd.start + mfhd.headerSize + 4, seq++);
    }
  }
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

export function muxVideoAndAudioMp4(videoBytes: Uint8Array, audioBytes: Uint8Array): Uint8Array {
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
