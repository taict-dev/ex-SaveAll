import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detectStreamFormat, remuxToMp4 } from '../src/core/remuxer';

const fmp4 = Uint8Array.of(0, 0, 0, 16, ...Buffer.from('ftypisom'), 0, 0, 0, 0);
const unknown = Uint8Array.of(0xde, 0xad, 0xbe, 0xef, 1, 2, 3, 4);

describe('detectStreamFormat', () => {
  it('recognizes MPEG-TS sync bytes at 188-byte intervals', () => {
    const packets = new Uint8Array(3 * 188);
    packets[0] = packets[188] = packets[376] = 0x47;
    expect(detectStreamFormat(packets)).toBe('ts');
    packets[376] = 0;
    expect(detectStreamFormat(packets)).toBe('unknown');
  });

  it('recognizes an fMP4 ftyp box at offset four', () => {
    expect(detectStreamFormat(fmp4)).toBe('fmp4');
  });

  it('returns unknown for unrecognized bytes', () => {
    expect(detectStreamFormat(unknown)).toBe('unknown');
  });
});

describe('remuxToMp4', () => {
  it.each([
    { input: fmp4, options: undefined, mimeType: 'video/mp4' },
    { input: fmp4, options: { audioOnly: true }, mimeType: 'audio/mp4' },
    { input: unknown, options: undefined, mimeType: 'video/mp2t' },
  ])('passes the original bytes through as $mimeType', ({ input, options, mimeType }) => {
    const bytes = input.slice();
    const result = remuxToMp4(bytes, options);
    expect(result.bytes).toBe(bytes);
    expect(result.bytes).toEqual(input);
    expect(result.mimeType).toBe(mimeType);
    expect(result.remuxed).toBe(false);
  });
});

describe('package-extension store', () => {
  const script = join(import.meta.dirname, '../scripts/package-extension.mjs');
  const matches = ['https://*.tiktok.com/*'];
  let directory: string;
  let output: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'downloadall-package-'));
    output = join(directory, 'store.zip');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function packageStore(hostPermissions: string[]) {
    const input = join(directory, 'bundle');
    mkdirSync(input);
    const manifest = {
      manifest_version: 3,
      name: 'Store',
      version: '1.0',
      permissions: ['sidePanel', 'offscreen'],
      host_permissions: hostPermissions,
      action: { default_popup: 'popup.html' },
      side_panel: { default_path: 'panel.html' },
      content_scripts: [
        { matches, world: 'ISOLATED', js: ['isolated.js'] },
        { matches, world: 'MAIN', js: ['main.js'] },
      ],
    };
    writeFileSync(join(input, 'manifest.json'), JSON.stringify(manifest));
    for (const file of ['panel.html', 'popup.html', 'offscreen.html', 'isolated.js', 'main.js']) {
      writeFileSync(join(input, file), '');
    }
    const result = spawnSync(process.execPath, [script, 'store', input, output], {
      cwd: directory,
      encoding: 'utf8',
      env: { ...process.env, HOME: directory, USERPROFILE: directory, TMPDIR: directory, TEMP: directory, TMP: directory },
      timeout: 5000,
    });
    if (result.error) throw result.error;
    return result;
  }

  it('writes manifest.json at the ZIP root', () => {
    const { status, stderr } = packageStore(matches);
    expect(status, stderr).toBe(0);
    const zip = readFileSync(output);
    const names: string[] = [];
    let offset = 0;
    while (zip.readUInt32LE(offset) === 0x04034b50) {
      const nameStart = offset + 30;
      const nameEnd = nameStart + zip.readUInt16LE(offset + 26);
      names.push(zip.toString('utf8', nameStart, nameEnd));
      offset = nameEnd + zip.readUInt16LE(offset + 28) + zip.readUInt32LE(offset + 18);
    }
    expect(names).toContain('manifest.json');
  });

  it('rejects a full-build host permission before writing a store ZIP', () => {
    const { status, stderr } = packageStore([...matches, 'http://*/*']);
    expect(status).not.toBeNull();
    expect(status).not.toBe(0);
    expect(stderr).toContain('http://*/*');
    expect(existsSync(output)).toBe(false);
  });
});
