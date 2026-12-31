// Only the offscreen document owns this directory. A new document has no live
// object URLs from a previous session, so it can discard interrupted writes.
let directory: Promise<FileSystemDirectoryHandle> | undefined;

async function openDirectory() {
  const root = await navigator.storage.getDirectory();
  const name = 'saveall-streams';
  await root.removeEntry(name, { recursive: true }).catch((error: unknown) => {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
  });
  return root.getDirectoryHandle(name, { create: true });
}

export async function writeStreamFile(chunks: AsyncIterable<Uint8Array>, mimeType: string) {
  directory ??= openDirectory().catch(error => {
    directory = undefined;
    throw error;
  });
  const folder = await directory;
  const name = crypto.randomUUID();
  const handle = await folder.getFileHandle(name, { create: true });
  const remove = () => folder.removeEntry(name);
  let writer: FileSystemWritableFileStream | undefined;
  try {
    writer = await handle.createWritable();
    for await (const bytes of chunks) {
      const data = bytes.buffer instanceof ArrayBuffer
        ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : bytes.slice();
      await writer.write(data);
    }
    await writer.close();
    const file = await handle.getFile();
    if (!file.size) throw new Error('No playable stream segments were found.');
    return { blob: file.slice(0, file.size, mimeType), remove };
  } catch (error) {
    await writer?.abort().catch(() => {});
    await remove().catch(() => {});
    throw error;
  }
}
