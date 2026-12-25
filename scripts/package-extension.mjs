import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { buildZip } from '../src/core/zip-builder.ts';

function verifyStore(inputDir) {
  const verifier = join(import.meta.dirname, 'verify-store-bundle.mjs');
  const { status, error } = spawnSync(process.execPath, [verifier, inputDir], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (error) throw error;
  if (status !== 0) throw new Error('Store bundle verification failed');
}

function packageExtension(target, inputDir = `.output/${target}-mv3`, outputPath) {
  if (target !== 'store' && target !== 'full') {
    throw new Error('Usage: node scripts/package-extension.mjs <store|full> [inputDir] [outputPath]');
  }
  if (target === 'store') verifyStore(inputDir);

  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'));
  outputPath ??= `dist/downloadall-${target}-v${version}.zip`;

  const names = readdirSync(inputDir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(inputDir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
  if (!names.includes('manifest.json')) throw new Error(`Missing manifest.json at the root of ${inputDir}`);

  const archive = buildZip(names.map(name => ({ name, data: readFileSync(join(inputDir, name)) })));
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, archive);
  console.log(`PASS: ${outputPath} (${names.length} entries, ${archive.byteLength} bytes)`);
}

try {
  packageExtension(...process.argv.slice(2));
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
}
