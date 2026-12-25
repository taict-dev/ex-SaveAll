export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const localHeaderSize = 30;
const centralHeaderSize = 46;
const endRecordSize = 22;
const zipVersion = 20;
const utf8Flag = 0x0800;
const dosEpochDate = 0x0021;

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++) {
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return crc;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZip(entries: ZipEntry[]): Uint8Array {
  if (entries.length > 0xffff) throw new RangeError('Too many entries for classic ZIP');

  const encoder = new TextEncoder();
  let directoryOffset = 0;
  let directorySize = 0;
  const files = entries.map(({ name, data }) => {
    const nameBytes = encoder.encode(name);
    if (nameBytes.length > 0xffff) throw new RangeError('ZIP entry name exceeds 65535 bytes');
    const offset = directoryOffset;
    directoryOffset += localHeaderSize + nameBytes.length + data.length;
    directorySize += centralHeaderSize + nameBytes.length;
    return { nameBytes, data, offset };
  });
  if (directoryOffset > 0xffffffff || directorySize > 0xffffffff) throw new RangeError('Archive requires ZIP64');

  const end = directoryOffset + directorySize;
  const archive = new Uint8Array(end + endRecordSize);
  const view = new DataView(archive.buffer);
  let central = directoryOffset;
  for (const { nameBytes, data, offset } of files) {
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, zipVersion, true);
    view.setUint16(offset + 6, utf8Flag, true);
    view.setUint16(offset + 8, 0, true);
    view.setUint16(offset + 12, dosEpochDate, true);
    view.setUint32(offset + 14, crc32(data), true);
    view.setUint32(offset + 18, data.length, true);
    view.setUint32(offset + 22, data.length, true);
    view.setUint16(offset + 26, nameBytes.length, true);
    archive.set(nameBytes, offset + localHeaderSize);
    archive.set(data, offset + localHeaderSize + nameBytes.length);

    view.setUint32(central, 0x02014b50, true);
    view.setUint16(central + 4, zipVersion, true);
    // Both headers share the fields from version needed through extra field length.
    archive.copyWithin(central + 6, offset + 4, offset + localHeaderSize);
    view.setUint32(central + 42, offset, true);
    archive.set(nameBytes, central + centralHeaderSize);
    central += centralHeaderSize + nameBytes.length;
  }

  view.setUint32(end, 0x06054b50, true);
  view.setUint16(end + 8, entries.length, true);
  view.setUint16(end + 10, entries.length, true);
  view.setUint32(end + 12, directorySize, true);
  view.setUint32(end + 16, directoryOffset, true);
  return archive;
}
