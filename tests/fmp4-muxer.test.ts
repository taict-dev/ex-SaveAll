import { describe, expect, it } from 'vitest';
import { extractAudioTrackMp4, isIsoBmff, makeBox, muxFragmentedTracks, muxVideoAndAudioMp4, parseBoxes } from '../src/core/fmp4-muxer';
import { downloadSegments } from '../src/core/stream-downloader';

function u32(value: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, value, false);
  return b;
}

function readU32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, false);
}

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.byteLength, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function fullBox(type: string, version: number, flags: number, body: Uint8Array): Uint8Array {
  const head = new Uint8Array(4);
  head[0] = version;
  head[1] = (flags >>> 16) & 0xff;
  head[2] = (flags >>> 8) & 0xff;
  head[3] = flags & 0xff;
  return makeBox(type, join(head, body));
}

function makeFtyp(): Uint8Array {
  return makeBox('ftyp', join(new TextEncoder().encode('isom'), u32(0x200), new TextEncoder().encode('isomiso2mp41')));
}

function makeMvhd(timescale: number, duration: number, nextTrackId: number): Uint8Array {
  const body = new Uint8Array(96);
  new DataView(body.buffer).setUint32(8, timescale, false);
  new DataView(body.buffer).setUint32(12, duration, false);
  new DataView(body.buffer).setUint32(92, nextTrackId, false);
  return fullBox('mvhd', 0, 0, body);
}

function makeTkhd(trackId: number, duration: number): Uint8Array {
  const body = new Uint8Array(80);
  new DataView(body.buffer).setUint32(8, trackId, false);
  new DataView(body.buffer).setUint32(16, duration, false);
  return fullBox('tkhd', 0, 3, body);
}

function makeMdhd(timescale: number, duration: number): Uint8Array {
  const body = new Uint8Array(20);
  new DataView(body.buffer).setUint32(8, timescale, false);
  new DataView(body.buffer).setUint32(12, duration, false);
  return fullBox('mdhd', 0, 0, body);
}

function makeTrex(trackId: number): Uint8Array {
  return fullBox('trex', 0, 0, join(u32(trackId), u32(1), u32(0), u32(0), u32(0)));
}

function makeProgressiveMp4(trackId: number, timescale: number, duration: number, payload: Uint8Array): Uint8Array {
  const ftyp = makeFtyp();
  const buildMoov = (chunkOffset: number) => {
    const stco = fullBox('stco', 0, 0, join(u32(1), u32(chunkOffset)));
    const stbl = makeBox('stbl', stco);
    const minf = makeBox('minf', stbl);
    const mdia = makeBox('mdia', join(makeMdhd(timescale, duration), minf));
    const trak = makeBox('trak', join(makeTkhd(trackId, duration), mdia));
    return makeBox('moov', join(makeMvhd(timescale, duration, trackId + 1), trak));
  };
  const dummyMoov = buildMoov(0);
  const mdatOffset = ftyp.byteLength + dummyMoov.byteLength + 8;
  return join(ftyp, buildMoov(mdatOffset), makeBox('mdat', payload));
}

function makeFragmentedMp4(trackId: number, timescale: number, duration: number, payload: Uint8Array): Uint8Array {
  const ftyp = makeFtyp();
  const mdia = makeBox('mdia', makeMdhd(timescale, duration));
  const trak = makeBox('trak', join(makeTkhd(trackId, duration), mdia));
  const mvex = makeBox('mvex', makeTrex(trackId));
  const moov = makeBox('moov', join(makeMvhd(timescale, duration, trackId + 1), trak, mvex));
  const mfhd = fullBox('mfhd', 0, 0, u32(1));
  const tfhd = fullBox('tfhd', 0, 0, u32(trackId));
  const traf = makeBox('traf', tfhd);
  const moof = makeBox('moof', join(mfhd, traf));
  return join(ftyp, moov, moof, makeBox('mdat', payload));
}

describe('fmp4-muxer', () => {
  it('detects valid ISO BMFF containers', () => {
    const valid = makeProgressiveMp4(1, 1000, 2000, new Uint8Array([1, 2, 3, 4]));
    expect(isIsoBmff(valid)).toBe(true);
    expect(isIsoBmff(new Uint8Array([0, 1, 2, 3]))).toBe(false);
  });

  it('muxes progressive video and audio MP4 with reassigned track IDs and shifted stco offsets', () => {
    const videoData = new Uint8Array([10, 11, 12, 13, 14]);
    const audioData = new Uint8Array([20, 21, 22]);
    const video = makeProgressiveMp4(1, 1000, 3000, videoData);
    const audio = makeProgressiveMp4(1, 48000, 240000, audioData);

    const muxed = muxVideoAndAudioMp4(video, audio);
    const boxes = parseBoxes(muxed);
    expect(boxes.map((b) => b.type)).toEqual(['ftyp', 'moov', 'mdat']);

    const moov = boxes[1];
    const moovChildren = parseBoxes(muxed, moov.start + moov.headerSize, moov.end);
    const mvhd = moovChildren.find((b) => b.type === 'mvhd')!;
    // Longest duration is audio (5s at timescale 1000 => 5000), nextTrackId = 3.
    expect(readU32(muxed, mvhd.start + mvhd.headerSize + 16)).toBe(5000);
    expect(readU32(muxed, mvhd.start + mvhd.headerSize + 96)).toBe(3);

    const traks = moovChildren.filter((b) => b.type === 'trak');
    expect(traks).toHaveLength(2);
    const tkhd0 = parseBoxes(muxed, traks[0].start + 8, traks[0].end).find((b) => b.type === 'tkhd')!;
    const tkhd1 = parseBoxes(muxed, traks[1].start + 8, traks[1].end).find((b) => b.type === 'tkhd')!;
    expect(readU32(muxed, tkhd0.start + 8 + 12)).toBe(1);
    expect(readU32(muxed, tkhd1.start + 8 + 12)).toBe(2);

    const stcoOffset = (trak: typeof traks[number]) => {
      const mdia = parseBoxes(muxed, trak.start + 8, trak.end).find((b) => b.type === 'mdia')!;
      const minf = parseBoxes(muxed, mdia.start + 8, mdia.end).find((b) => b.type === 'minf')!;
      const stbl = parseBoxes(muxed, minf.start + 8, minf.end).find((b) => b.type === 'stbl')!;
      const stco = parseBoxes(muxed, stbl.start + 8, stbl.end).find((b) => b.type === 'stco')!;
      return readU32(muxed, stco.start + 8 + 8);
    };

    const vOff = stcoOffset(traks[0]);
    const aOff = stcoOffset(traks[1]);
    expect(Array.from(muxed.subarray(vOff, vOff + videoData.byteLength))).toEqual([10, 11, 12, 13, 14]);
    expect(Array.from(muxed.subarray(aOff, aOff + audioData.byteLength))).toEqual([20, 21, 22]);
  });

  it('muxes fragmented fMP4 tracks with distinct track IDs and sequential mfhd numbers', () => {
    const video = makeFragmentedMp4(1, 1000, 4000, new Uint8Array([1, 2, 3, 4]));
    const audio = makeFragmentedMp4(1, 48000, 192000, new Uint8Array([5, 6, 7]));

    const muxed = muxVideoAndAudioMp4(video, audio);
    const boxes = parseBoxes(muxed);
    expect(boxes.map((b) => b.type)).toEqual(['ftyp', 'moov', 'moof', 'mdat', 'moof', 'mdat']);

    const moofs = boxes.filter((b) => b.type === 'moof');
    const info = moofs.map((moof) => {
      const children = parseBoxes(muxed, moof.start + 8, moof.end);
      const mfhd = children.find((b) => b.type === 'mfhd')!;
      const traf = children.find((b) => b.type === 'traf')!;
      const tfhd = parseBoxes(muxed, traf.start + 8, traf.end).find((b) => b.type === 'tfhd')!;
      return {
        seq: readU32(muxed, mfhd.start + 8 + 4),
        trackId: readU32(muxed, tfhd.start + 8 + 4),
      };
    });
    expect(info).toEqual([
      { seq: 1, trackId: 1 },
      { seq: 2, trackId: 2 },
    ]);
  });

  it('interleaves separate DASH tracks, retaining segment timing and the extra audio fragment', async () => {
    function stream(timescale: number, payload: number, count: number) {
      const bytes = makeFragmentedMp4(1, timescale, 4 * timescale, Uint8Array.of(payload));
      const start = parseBoxes(bytes).find(box => box.type === 'moof')!.start;
      const url = (data: Uint8Array) => 'data:video/mp4;base64,' + Buffer.from(data).toString('base64');
      const urls = Array.from({ length: count }, (_, i) => {
        const sidx = fullBox('sidx', 0, 0, join(u32(1), u32(timescale), u32(i * timescale),
          u32(0), u32(1), u32(bytes.length - start), u32(timescale), u32(0)));
        return url(join(sidx, bytes.subarray(start)));
      });
      return downloadSegments({ initUrl: url(bytes.subarray(0, start)), urls });
    }

    const parts: Uint8Array[] = [];
    for await (const part of muxFragmentedTracks(stream(90000, 11, 2), stream(48000, 22, 3))) parts.push(part);
    const output = join(...parts);
    const boxes = parseBoxes(output);
    expect(boxes.filter(box => box.type === 'ftyp')).toHaveLength(1);
    const moovs = boxes.filter(box => box.type === 'moov');
    expect(moovs).toHaveLength(1);
    expect(parseBoxes(output, moovs[0].start + 8, moovs[0].end).filter(b => b.type === 'trak')).toHaveLength(2);
    expect(boxes.filter(b => b.type === 'mdat').map(b => output[b.start + 8])).toEqual([11, 22, 11, 22, 22]);
    const indexes = boxes.filter(b => b.type === 'sidx');
    expect(indexes.map(b => readU32(output, b.start + 12))).toEqual([1, 2, 1, 2, 2]);
    expect(indexes.map(b => readU32(output, b.start + 20))).toEqual([0, 0, 90000, 48000, 96000]);
    const fragments = boxes.filter(b => b.type === 'moof');
    expect(fragments.map(b => readU32(output, b.start + 20))).toEqual([1, 2, 3, 4, 5]);
    expect(fragments.map(b => readU32(output, b.start + 44))).toEqual([1, 2, 1, 2, 2]);
  });

  it('rejects an audio track with no media instead of saving a silent video', async () => {
    const bytes = makeFragmentedMp4(1, 1000, 4000, Uint8Array.of(42));
    const start = parseBoxes(bytes).find(box => box.type === 'moof')!.start;
    async function* track(withMedia: boolean) {
      yield bytes.subarray(0, start);
      if (withMedia) yield bytes.subarray(start);
    }
    const mux = async () => {
      const output: Uint8Array[] = [];
      for await (const part of muxFragmentedTracks(track(true), track(false))) output.push(part);
      return output;
    };
    await expect(mux()).rejects.toThrow(/empty MP4 track/);
  });

  it('throws on invalid non-MP4 input', () => {
    expect(() => muxVideoAndAudioMp4(new Uint8Array([1, 2]), new Uint8Array([3, 4]))).toThrow();
  });

  it('extracts only the audio track from a progressive MP4 with compact mdat and M4A ftyp', () => {
    const makeHdlr = (handler: string) => {
      const body = new Uint8Array(20);
      body.set(new TextEncoder().encode(handler), 4);
      return fullBox('hdlr', 0, 0, body);
    };
    const makeAudioStbl = (offset: number, sampleSizes: number[]) => {
      const stsc = fullBox('stsc', 0, 0, join(u32(1), u32(1), u32(sampleSizes.length), u32(1)));
      const stsz = fullBox('stsz', 0, 0, join(u32(0), u32(sampleSizes.length), ...sampleSizes.map(u32)));
      const stco = fullBox('stco', 0, 0, join(u32(1), u32(offset)));
      return makeBox('stbl', join(stsc, stsz, stco));
    };
    const videoData = new Uint8Array(50).fill(9);
    const audioData = new Uint8Array([42, 43, 44, 45]);
    const ftyp = makeFtyp();
    const buildMoov = (audioOffset: number) => {
      const vTrak = makeBox('trak', join(makeTkhd(1, 3000), makeBox('mdia', join(makeMdhd(1000, 3000), makeHdlr('vide'), makeBox('minf', makeBox('stbl', fullBox('stco', 0, 0, join(u32(1), u32(audioOffset - videoData.byteLength)))))))));
      const aTrak = makeBox('trak', join(makeTkhd(2, 3000), makeBox('mdia', join(makeMdhd(48000, 144000), makeHdlr('soun'), makeBox('minf', makeAudioStbl(audioOffset, [2, 2]))))));
      return makeBox('moov', join(makeMvhd(1000, 3000, 3), vTrak, aTrak));
    };
    const dummy = buildMoov(0);
    const mdatStart = ftyp.byteLength + dummy.byteLength + 8;
    const mp4 = join(ftyp, buildMoov(mdatStart + videoData.byteLength), makeBox('mdat', join(videoData, audioData)));

    const m4a = extractAudioTrackMp4(mp4);
    const boxes = parseBoxes(m4a);
    expect(boxes.map((b) => b.type)).toEqual(['ftyp', 'moov', 'mdat']);
    expect(new TextDecoder().decode(m4a.subarray(boxes[0].start + 8, boxes[0].start + 12))).toBe('M4A ');
    const mdat = boxes[2];
    expect(Array.from(m4a.subarray(mdat.start + mdat.headerSize, mdat.end))).toEqual([42, 43, 44, 45]);
    const moov = boxes[1];
    const moovChildren = parseBoxes(m4a, moov.start + moov.headerSize, moov.end);
    const traks = moovChildren.filter((b) => b.type === 'trak');
    expect(traks).toHaveLength(1);
    const mdia = parseBoxes(m4a, traks[0].start + 8, traks[0].end).find((b) => b.type === 'mdia')!;
    const minf = parseBoxes(m4a, mdia.start + 8, mdia.end).find((b) => b.type === 'minf')!;
    const stbl = parseBoxes(m4a, minf.start + 8, minf.end).find((b) => b.type === 'stbl')!;
    const stco = parseBoxes(m4a, stbl.start + 8, stbl.end).find((b) => b.type === 'stco')!;
    const offset = readU32(m4a, stco.start + 8 + 8);
    expect(Array.from(m4a.subarray(offset, offset + audioData.byteLength))).toEqual([42, 43, 44, 45]);
  });

  it('throws when extracting audio from a video-only MP4', () => {
    const videoOnly = makeProgressiveMp4(1, 1000, 2000, new Uint8Array([1, 2, 3, 4]));
    expect(() => extractAudioTrackMp4(videoOnly)).toThrow('No audio track found in this video.');
  });
});
