import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const executable = process.env.CHROME_BIN || '/home/taict/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const extension = resolve(import.meta.dirname, '../.output/store-mv3');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQ7PgPAAJGAZkRiVqJAAAAAElFTkSuQmCC', 'base64');
const site = 'https://e2e.tiktok.com';
const pages = [1, 2].map(id => ({ url: site + '/tab' + id + '.html', image: site + '/sample.png?id=' + id }));

function serve(request, response) {
  const { pathname } = new URL(request.url, site);
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (pathname === '/sample.png') {
    response.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
    return;
  }
  const page = pages.find(entry => new URL(entry.url).pathname === pathname);
  if (page) {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>' + pathname + '</title><link rel="icon" href="data:,"><img src="' + page.image + '" alt="' + pathname + '">');
    return;
  }
  response.writeHead(404).end();
}

async function until(label, probe) {
  const deadline = Date.now() + 10000;
  do {
    const value = await probe();
    if (value) return value;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + label);
}

function fail(label, error) {
  process.exitCode = 1;
  console.error('FAIL ' + label + ' - ' + String(error.message ?? error).split('\n')[0].slice(0, 200));
}

async function check(label, run) {
  try {
    const result = await run();
    console.log('PASS ' + label);
    return result;
  } catch (error) {
    fail(label, error);
  }
}

// Only the store's allowed hosts get content scripts. Fulfill this origin entirely from loopback.
async function fulfillFixture(send, { requestId, request }, local) {
  const url = new URL(request.url);
  assert.equal(url.origin, site);
  const response = await fetch(local + url.pathname + url.search, { signal: AbortSignal.timeout(5000) });
  await send('Fetch.fulfillRequest', {
    requestId,
    responseCode: response.status,
    responseHeaders: [{ name: 'Content-Type', value: response.headers.get('content-type') ?? 'text/plain' }],
    body: Buffer.from(await response.arrayBuffer()).toString('base64'),
  });
}

function connect(socket, local) {
  const pending = new Map();
  const sessions = new Map();
  let sequence = 0;

  async function call(method, params, sessionId) {
    const id = ++sequence;
    const { promise, resolve, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error(method + ' timed out')), 10000);
    pending.set(id, { resolve, reject });
    try {
      socket.send(JSON.stringify({ id, method, params, sessionId }));
      return await promise;
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }

  socket.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(new Error('Chrome disconnected'));
  });
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error, sessionId, method, params } = JSON.parse(data);
    if (id) {
      if (error) pending.get(id)?.reject(new Error(error.message));
      else pending.get(id)?.resolve(result);
      return;
    }
    const session = sessions.get(sessionId);
    if (!session) return;
    const { errors, send } = session;
    if (method === 'Page.lifecycleEvent' && params.name === 'load') {
      session.loaded.add(params.loaderId);
    } else if (method === 'Runtime.exceptionThrown') {
      errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    } else if (method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(params.type)) {
      errors.push(params.args.map(arg => arg.value ?? arg.description).join(' '));
    } else if (method === 'Log.entryAdded' && params.entry.level === 'error') {
      errors.push(params.entry.text);
    } else if (method === 'Fetch.requestPaused') {
      fulfillFixture(send, params, local).catch(error => errors.push(error.message));
    }
  });

  async function attach(targetId) {
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => call(method, params, sessionId);
    async function evaluate(fn, input) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression: '(' + fn.toString() + ')(' + (JSON.stringify(input) ?? '') + ')',
        awaitPromise: true,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    }
    const session = { targetId, send, evaluate, errors: [], loaded: new Set() };
    sessions.set(sessionId, session);
    await send('Runtime.enable');
    return session;
  }

  async function open(url) {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    const page = await attach(targetId);
    await page.send('Log.enable');
    await page.send('Page.enable');
    await page.send('Page.setLifecycleEventsEnabled', { enabled: true });
    if (url.startsWith(site + '/')) {
      await page.send('Fetch.enable', { patterns: [{ urlPattern: site + '/*' }] });
    }
    const { loaderId, errorText } = await page.send('Page.navigate', { url });
    if (errorText) throw new Error(errorText);
    await until(url, () => page.loaded.has(loaderId));
    assert.equal(await page.evaluate(() => location.href), url, 'Unexpected navigation');
    return page;
  }

  async function close(page) {
    await call('Target.closeTarget', { targetId: page.targetId });
    await until('popup to close', async () => {
      const { targetInfos } = await call('Target.getTargets');
      return !targetInfos.some(target => target.targetId === page.targetId);
    });
  }

  return { open, close, attach };
}

async function json(endpoint) {
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('CDP HTTP ' + response.status);
  return response.json();
}

async function findExtension(cdp, endpoint) {
  const workers = new Map();
  return until('activated DownloadAll background.js', async () => {
    const targets = await json(endpoint + '/json/list');
    for (const { type, id, url } of targets) {
      if (type !== 'service_worker' || !/^chrome-extension:\/\/[a-p]{32}\/background\.js$/.test(url)) continue;
      if (!workers.has(id)) workers.set(id, await cdp.attach(id));
      const worker = workers.get(id);
      const info = await worker.evaluate(() => {
        const active = self.registration.active;
        if (active?.state !== 'activated' || chrome.runtime.getManifest().name !== 'DownloadAll') return null;
        return { id: chrome.runtime.id, url: active.scriptURL };
      });
      if (!info) continue;
      assert.equal(info.id, new URL(url).hostname, 'Unexpected extension ID');
      assert.equal(info.url, url, 'Unexpected active service worker');
      assert.deepEqual(worker.errors, [], worker.errors[0]);
      return 'chrome-extension://' + info.id + '/popup.html';
    }
  });
}

async function verifyPopup(page) {
  const view = await until('popup render', () => page.evaluate(() => {
    const alert = document.querySelector('[role="alert"]:not([hidden])');
    if (alert) return { error: alert.innerText };
    const media = document.querySelector('.media');
    if (!media?.firstElementChild || media.innerText.includes('Loading media')) return null;
    const heading = document.querySelector('h1');
    return { heading: heading?.checkVisibility() ? heading.innerText.trim() : '' };
  }));
  assert.equal(view.error, undefined, view.error);
  assert.equal(view.heading, 'DownloadAll', 'Missing visible DownloadAll heading');
  assert.deepEqual(page.errors, [], page.errors[0]);
}

async function verifyTabs(popup) {
  const states = await until('discovery in both tabs', () => popup.evaluate(async pages => {
    const tabs = await chrome.tabs.query({});
    const states = [];
    for (const page of pages) {
      const tabId = tabs.find(tab => tab.url === page.url)?.id;
      if (tabId === undefined) return null;
      const state = await chrome.runtime.sendMessage({ type: 'GET_TAB_STATE', tabId });
      if (state.error) throw new Error(state.error);
      if (!state.items.length) return null;
      states.push({ tabId, state });
    }
    return states;
  }, pages));
  assert.notEqual(states[0].tabId, states[1].tabId, 'Expected two distinct tab IDs');
  for (const [index, { tabId, state }] of states.entries()) {
    const { url, image } = pages[index];
    assert.equal(state.tabId, tabId, 'Mismatched tab ID for ' + url);
    assert.equal(state.documentUrl, url, 'Mismatched document for ' + url);
    const urls = state.items.flatMap(item => item.variants.map(variant => variant.url));
    assert.deepEqual(urls, [image], 'Expected only ' + image + ' in tab ' + tabId);
  }
}

async function prepareOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (!contexts.length) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['BLOBS'],
      justification: 'Verify image conversion and ZIP creation with local fixtures.',
    });
  }
}

async function readBlob(request) {
  async function send(message) {
    const reply = await chrome.runtime.sendMessage({ target: 'offscreen', ...message });
    if (!reply?.ok) throw new Error(reply?.error ?? 'Missing ' + message.type + ' response');
    return reply;
  }
  const jobId = crypto.randomUUID();
  try {
    const result = await send({ ...request, jobId });
    if (!result.blobUrl?.startsWith('blob:')) throw new Error('Expected a blob URL');
    const response = await fetch(result.blobUrl);
    if (!response.ok) throw new Error('Blob fetch failed with HTTP ' + response.status);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      type: response.headers.get('content-type'),
      magic: Array.from(bytes.slice(0, 4)),
      entryCount: result.entryCount,
    };
  } finally {
    await send({ type: 'REVOKE_BLOB', jobId });
    const { jobIds } = await send({ type: 'LIST_BLOBS' });
    if (jobIds.includes(jobId)) throw new Error('Blob was not revoked');
  }
}

async function exercise(cdp, endpoint, local) {
  const popupUrl = await check('DownloadAll background.js activated', () => findExtension(cdp, endpoint));
  if (!popupUrl) return;
  await check('Two local media tabs', async () => {
    for (const page of pages) {
      const tab = await cdp.open(page.url);
      assert.deepEqual(tab.errors, [], tab.errors[0]);
      assert.equal(await tab.evaluate(() => document.images[0]?.naturalWidth), 1, 'Missing sample image');
    }
  });
  const popup = await check('Open popup.html', () => cdp.open(popupUrl));
  if (!popup) return;
  await check('DownloadAll heading without errors', () => verifyPopup(popup));
  await check('Independent GET_TAB_STATE results', () => verifyTabs(popup));
  const sample = local + '/sample.png';
  await check('Offscreen document', () => popup.evaluate(prepareOffscreen));
  await check('Offscreen CONVERT_IMAGE PNG and REVOKE_BLOB', async () => {
    const blob = await popup.evaluate(readBlob, { type: 'CONVERT_IMAGE', url: sample, options: { format: 'png' } });
    assert.equal(blob.type, 'image/png', 'Expected image/png');
    assert.deepEqual(blob.magic, [0x89, 0x50, 0x4e, 0x47], 'Invalid PNG signature');
  });
  await check('Offscreen BUILD_ZIP with two entries and REVOKE_BLOB', async () => {
    const entries = [1, 2].map(id => ({ url: sample + '?id=' + id, filename: id + '.png' }));
    const blob = await popup.evaluate(readBlob, { type: 'BUILD_ZIP', entries });
    assert.equal(blob.entryCount, 2, 'Expected two archived files');
    assert.equal(blob.type, 'application/zip', 'Expected application/zip');
    assert.deepEqual(blob.magic, [0x50, 0x4b, 0x03, 0x04], 'Invalid ZIP signature');
  });
  await check('Popup closed without errors', async () => {
    await cdp.close(popup);
    assert.deepEqual(popup.errors, [], popup.errors[0]);
  });
  await check('Reopened DownloadAll popup without errors', async () => {
    const reopened = await cdp.open(popupUrl);
    await verifyPopup(reopened);
    await cdp.close(reopened);
    assert.deepEqual(reopened.errors, [], reopened.errors[0]);
  });
}

async function run() {
  const server = createServer(serve);
  const profile = mkdtempSync(join(tmpdir(), 'downloadall-chrome-'));
  let chrome, closed, socket;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const local = 'http://127.0.0.1:' + server.address().port;
    assert.ok(existsSync(join(extension, 'manifest.json')), 'Missing .output/store-mv3/manifest.json');
    chrome = spawn(executable, [
      '--user-data-dir=' + profile,
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
      '--enable-extensions', '--load-extension=' + extension, '--disable-extensions-except=' + extension,
      '--remote-debugging-port=0', '--disable-background-networking', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      'about:blank',
    ], {
      stdio: 'ignore',
      env: {
        ...process.env, HOME: profile, USERPROFILE: profile, TMPDIR: profile, TEMP: profile, TMP: profile,
        XDG_CACHE_HOME: profile, XDG_CONFIG_HOME: profile, XDG_DATA_HOME: profile,
      },
    });
    closed = new Promise(resolve => chrome.once('close', resolve));
    await once(chrome, 'spawn');
    const portFile = join(profile, 'DevToolsActivePort');
    const port = await until('Chrome debugging port', () => {
      if (chrome.exitCode !== null || chrome.signalCode) throw new Error('Chrome exited during startup');
      return existsSync(portFile) && Number(readFileSync(portFile, 'utf8').split('\n')[0]);
    });
    const endpoint = 'http://127.0.0.1:' + port;
    const { webSocketDebuggerUrl } = await json(endpoint + '/json/version');
    socket = new globalThis.WebSocket(webSocketDebuggerUrl);
    await once(socket, 'open', { signal: AbortSignal.timeout(5000) });
    await exercise(connect(socket, local), endpoint, local);
  } finally {
    try {
      if (chrome?.pid && chrome.exitCode === null && !chrome.signalCode) {
        chrome.kill('SIGTERM');
        const forceStop = setTimeout(() => chrome.kill('SIGKILL'), 2000);
        await closed;
        clearTimeout(forceStop);
      }
      socket?.close();
    } finally {
      try {
        if (server.listening) {
          const stopped = once(server, 'close');
          server.close();
          server.closeAllConnections();
          await stopped;
        }
      } finally {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  }
}

try {
  await run();
} catch (error) {
  fail('Chrome E2E', error);
}
