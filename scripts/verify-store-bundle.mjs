import { readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';

const directory = process.argv[2] ?? '.output/store-mv3';
const ALLOWED_STORE_PAGE_HOSTS = new Set([
  '*://*.taobao.com/*',
  '*://*.tmall.com/*',
  '*://*.1688.com/*',
  '*://*.aliexpress.com/*',
  '*://*.amazon.com/*',
  '*://*.artstation.com/*',
  '*://*.deviantart.com/*',
  '*://*.pixiv.net/*',
  '*://*.unsplash.com/*',
  '*://*.pexels.com/*',
  '*://*.pixabay.com/*',
  '*://*.vk.ru/*',
  '*://*.vk.com/*',
  '*://*.kwai.com/*',
  '*://*.imgur.com/*',
  '*://*.giphy.com/*',
  '*://*.tenor.com/*',
  '*://*.rednote.com/*',
  '*://*.xiaohongshu.com/*',
  '*://*.kuaishou.com/*',
  '*://*.lemon8-app.com/*',
  '*://*.bsky.app/*',
  '*://*.tumblr.com/*',
  '*://*.vimeo.com/*',
  '*://*.dailymotion.com/*',
  '*://*.weibo.com/*',
  '*://*.flickr.com/*',
  '*://*.behance.net/*',
  '*://*.dribbble.com/*',
  '*://*.mastodon.social/*',
  '*://*.mastodon.online/*',
  '*://*.tiktok.com/*',
  '*://*.bilibili.com/*',
  '*://*.bilibili.tv/*',
  '*://*.b23.tv/*',
  '*://*.douyin.com/*',
  '*://*.instagram.com/*',
  '*://*.threads.net/*',
  '*://*.threads.com/*',
  '*://*.reddit.com/*',
  '*://v.redd.it/*',
  '*://i.redd.it/*',
  '*://*.facebook.com/*',
  '*://*.x.com/*',
  '*://*.twitter.com/*',
  '*://*.pinterest.com/*',
  '*://*.shopee.vn/*',
  '*://*.shopee.sg/*',
  '*://*.shopee.tw/*',
  '*://*.shopee.co.th/*',
  '*://*.shopee.co.id/*',
  '*://*.shopee.com.my/*',
  '*://*.shopee.ph/*',
  '*://*.shopee.com.br/*',
  '*://*.shopee.com.mx/*',
  '*://*.shopee.com.co/*',
  '*://*.shopee.cl/*',
  '*://*.lazada.vn/*',
  '*://*.lazada.sg/*',
  '*://*.lazada.co.th/*',
  '*://*.lazada.co.id/*',
  '*://*.lazada.com.my/*',
  '*://*.lazada.com.ph/*',
]);
const ALLOWED_STORE_HOSTS = new Set([
  ...ALLOWED_STORE_PAGE_HOSTS,
  '*://*.aliexpress-media.com/*',
  '*://*.media-amazon.com/*',
  '*://*.ssl-images-amazon.com/*',
  '*://*.wixmp.com/*',
  '*://*.pximg.net/*',
  '*://*.userapi.com/*',
  '*://*.vkuser.net/*',
  '*://*.kwai.net/*',
  '*://*.xhscdn.com/*',
  '*://*.kwimgs.com/*',
  '*://*.kscdn.com/*',
  '*://*.lemon8cdn.com/*',
  '*://*.vimeocdn.com/*',
  '*://*.dmcdn.net/*',
  '*://*.sinaimg.cn/*',
  '*://*.staticflickr.com/*',
  '*://*.fbcdn.net/*',
  '*://preview.redd.it/*',
  '*://*.cdninstagram.com/*',
  '*://*.twimg.com/*',
  '*://*.pinimg.com/*',
  '*://*.susercontent.com/*',
  '*://*.shopeemobile.com/*',
  '*://*.lazcdn.com/*',
  '*://*.slatic.net/*',
  '*://*.lazada.com/*',
  '*://*.alicdn.com/*',
  '*://*.tiktokcdn.com/*',
  '*://*.tiktokcdn-us.com/*',
  '*://*.byteoversea.com/*',
  '*://*.bilivideo.com/*',
  '*://*.bilivideo.cn/*',
  '*://*.hdslb.com/*',
  '*://*.akamaized.net/*',
  '*://*.douyinvod.com/*',
  '*://*.douyinpic.com/*',
  '*://*.byteimg.com/*',
]);
const forbidden = /youtube|youtu\.be|googlevideo|ytimg|ytInitialPlayerResponse|signatureCipher|saveall-player-(?:request|response)|nativeMessaging|com\.saveall\.ytdlp|yt-dlp|QUICK_DOWNLOAD_COMPANION/i;
const textFile = /\.(?:[cm]?[jt]sx?|json|html?|css|txt|map|svg|xml)$/i;
const apiPermission = /^(?:[a-zA-Z]\w*|downloads\.(?:open|ui)|identity\.email|system\.(?:cpu|display|memory|storage))$/;
const bundleFiles = new Set();
const errors = [];

function checkPatterns(field, patterns, allowedHosts, allowApi = false) {
  if (!Array.isArray(patterns) || (!allowApi && !patterns.length)) {
    errors.push(`manifest.json ${field}: expected ${allowApi ? 'an array' : 'a non-empty array of store hosts'}`);
    return;
  }
  for (const [index, value] of patterns.entries()) {
    if (allowedHosts.has(value)) continue;
    if (allowApi && typeof value === 'string' && apiPermission.test(value) && !forbidden.test(value)) continue;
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
  const { optional_host_permissions = [] } = manifest;
  if (!Array.isArray(optional_host_permissions) || optional_host_permissions.length) {
    errors.push('manifest.json optional_host_permissions must be absent or empty');
  }
  for (const field of ['permissions', 'optional_permissions']) {
    if (manifest[field] !== undefined) checkPatterns(field, manifest[field], ALLOWED_STORE_PAGE_HOSTS, true);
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
