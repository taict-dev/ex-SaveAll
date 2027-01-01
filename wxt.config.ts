import { fileURLToPath } from 'node:url';
import { defineConfig } from 'wxt';
import { getContentScriptMatches, getOutputDirName, getStoreHostPermissions, isFullTarget, resolveBuildTarget } from './src/config/build-target';

const target = resolveBuildTarget(process.env.BUILD_TARGET);
// Fixed public SPKI key so SaveAll (Full) keeps the same Chrome Extension ID (pdgjpakapfkglkbmcagigepcdjhpoifi) on every machine.
const FULL_MANIFEST_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA1Fhr34YIB8jJ/qQWyxwWhllOPj/vZKI7c+sM5lHHbdZIEXg/f+7LLWY9WTNedqfKGSeWFDD+Uw+v8CvBN6G5Z0WyLJOe05fQnFSfvyM/rF2UdwWS7D2KpjNZGxgl2amL9yIkFFIpjgKMwk4ZKJVppQsWf8hEFHJ/wJvvE3BveCZOLJBFuDxymBRrUSbwpJWRRV6CwRUSWkFwe+KzdDiqgXZNX9cTAFJaY3dXyBEOMhATYdeIl1soOLLWNBGskOjWB4jP+E2bUz6iEgGPpkRGnZ0jIwbOwz/W+fdeXAPfhjcFLqthnIvKLup3vKNrYIg7TocO4r8VG1gko0bVTxcWgQIDAQAB';

const icons = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' };

export default defineConfig({
  manifestVersion: 3,
  outDir: '.output',
  outDirTemplate: `${getOutputDirName(target)}{{modeSuffix}}`,
  vite: () => ({
    define: { __BUILD_TARGET__: JSON.stringify(target) },
    resolve: {
      alias: {
        '#full-adapters': fileURLToPath(
          new URL(isFullTarget(target) ? './src/adapters/full/index.ts' : './src/adapters/empty-full-adapters.ts', import.meta.url),
        ),
      },
    },
  }),
  hooks: {
    'build:manifestGenerated': (_wxt, manifest) => {
      for (const script of manifest.content_scripts ?? []) {
        script.matches = getContentScriptMatches(target);
      }
    },
    'entrypoints:resolved': (wxt, entrypoints) => {
      // WXT registers MV3 dev scripts directly from entrypoint options.
      if (wxt.config.command !== 'serve') return;
      for (const entry of entrypoints) {
        if (entry.type === 'content-script') entry.options.matches = getContentScriptMatches(target);
      }
    },
  },
  manifest: {
    icons,
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    action: { default_icon: icons },
    name: isFullTarget(target) ? 'SaveAll (Full)' : 'SaveAll',
    description: isFullTarget(target)
      ? 'All-in-One Creator Media Grabber'
      : 'Pick photos, videos and audio on supported sites. Save individual files or a ZIP and convert media locally in your browser.',
    ...(isFullTarget(target) ? { key: FULL_MANIFEST_KEY } : {}),
    permissions: isFullTarget(target)
      ? ['activeTab', 'contextMenus', 'storage', 'downloads', 'declarativeNetRequest', 'offscreen', 'sidePanel', 'webRequest', 'nativeMessaging']
      : ['contextMenus', 'storage', 'downloads', 'declarativeNetRequestWithHostAccess', 'offscreen', 'sidePanel', 'webRequest'],
    host_permissions: isFullTarget(target) ? ['http://*/*', 'https://*/*'] : getStoreHostPermissions(),
    side_panel: { default_path: 'sidepanel.html' },
  },
});
