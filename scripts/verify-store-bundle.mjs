import { readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { getStoreHostPermissions, getStorePageMatches } from '../src/config/build-target.ts';

const directory = process.argv[2] ?? '.output/store-mv3';
const ALLOWED_STORE_PAGE_HOSTS = new Set(getStorePageMatches());
const ALLOWED_STORE_HOSTS = new Set(getStoreHostPermissions());
const ALLOWED_STORE_APIS = new Set(['contextMenus', 'storage', 'downloads', 'declarativeNetRequestWithHostAccess', 'offscreen', 'sidePanel', 'webRequest']);
const forbidden = /youtube|youtu\.be|googlevideo|ytimg|ytInitialPlayerResponse|signatureCipher|saveall-player-(?:request|response)|nativeMessaging|com\.saveall\.ytdlp|yt-dlp|QUICK_DOWNLOAD_COMPANION/i;
const textFile = /\.(?:[cm]?[jt]sx?|json|html?|css|txt|map|svg|xml)$/i;
const bundleFiles = new Set();
const errors = [];

function checkPatterns(field, patterns, allowed) {
  if (!Array.isArray(patterns) || !patterns.length) {
    errors.push(`manifest.json ${field}: expected a non-empty array`);
    return;
  }
  for (const [index, value] of patterns.entries()) {
    if (allowed.has(value)) continue;
    errors.push(`manifest.json ${field}[${index}]: ${value}`);
  }
}

function checkFile(field, file, resource = false) {
  if (typeof file === 'string' && file.trim()) {
    const path = posix.normalize(file.replace(/^\/+/, ''));
    if (bundleFiles.has(path)) return;
    if (resource && path.includes('*')) {
      const parts = path.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const pattern = new RegExp(`^${parts.join('.*')}$`);
      for (const name of bundleFiles) {
        if (pattern.test(name)) return;
      }
    }
  }
  errors.push(`manifest.json ${field}: missing bundle file ${file}`);
}

function checkFiles(field, files = [], resource = false) {
  if (!Array.isArray(files)) {
    errors.push(`manifest.json ${field}: expected an array of file paths`);
    return;
  }
  files.forEach((file, index) => checkFile(`${field}[${index}]`, file, resource));
}

function checkManifest() {
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  if (typeof manifest.name !== 'string' || !manifest.name.trim()) errors.push('manifest.json name must be non-empty');
  if (manifest.manifest_version !== 3) errors.push('manifest.json manifest_version must be 3');
  checkPatterns('host_permissions', manifest.host_permissions, ALLOWED_STORE_HOSTS);
  checkPatterns('permissions', manifest.permissions, ALLOWED_STORE_APIS);
  for (const field of ['optional_host_permissions', 'optional_permissions']) {
    const values = manifest[field];
    if (values !== undefined && (!Array.isArray(values) || values.length)) {
      errors.push(`manifest.json ${field} must be absent or empty`);
    }
  }

  checkFile('side_panel.default_path', manifest.side_panel?.default_path);
  for (const page of ['offscreen.html', 'popup.html']) checkFile(page, page);
  const worlds = new Set();
  for (const [index, script] of (manifest.content_scripts ?? []).entries()) {
    const field = `content_scripts[${index}]`;
    checkPatterns(`${field}.matches`, script.matches, ALLOWED_STORE_PAGE_HOSTS);
    for (const value of script.exclude_matches ?? []) {
      if (value.includes('<all_urls>') || forbidden.test(value)) errors.push(`${field}.exclude_matches: ${value}`);
    }
    for (const key of ['js', 'css', 'exclude', 'resources']) {
      checkFiles(`${field}.${key}`, script[key], key === 'resources');
    }
    if (Array.isArray(script.js) && script.js.length) worlds.add(script.world === undefined ? 'ISOLATED' : script.world);
  }
  for (const world of ['ISOLATED', 'MAIN']) {
    if (!worlds.has(world)) errors.push(`manifest.json content_scripts: missing ${world} script`);
  }
  checkFiles('exclude', manifest.exclude);
  checkFiles('resources', manifest.resources, true);
  for (const [index, entry] of (manifest.web_accessible_resources ?? []).entries()) {
    const field = `web_accessible_resources[${index}]`;
    if (entry.matches !== undefined) checkPatterns(`${field}.matches`, entry.matches, ALLOWED_STORE_PAGE_HOSTS);
    checkFiles(`${field}.resources`, entry.resources, true);
    checkFiles(`${field}.exclude`, entry.exclude);
  }
}

function scanDirectory(dir, prefix = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const relative = prefix + entry.name;
    if (forbidden.test(entry.name)) errors.push(`${path}: forbidden name`);
    if (entry.isDirectory()) {
      scanDirectory(path, relative + '/');
      continue;
    }
    if (!entry.isFile()) continue;

    bundleFiles.add(relative);
    const data = readFileSync(path);
    const utf8 = data.toString('utf8');
    const latin1 = data.toString('latin1');
    const match = utf8.match(forbidden) ?? latin1.match(forbidden);
    if (match) {
      const line = match.input.slice(0, match.index).split(/\r\n?|\n/).length;
      errors.push(`${path}:${line}: ${match[0]}`);
    }
    if (textFile.test(entry.name) && utf8.includes('process.env.BUILD_TARGET')) {
      errors.push(`${path}: unresolved process.env.BUILD_TARGET`);
    }
  }
}

try {
  scanDirectory(directory);
  checkManifest();
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(`PASS: ${directory}`);
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
}
