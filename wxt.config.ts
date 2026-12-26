import { fileURLToPath } from 'node:url';
import { defineConfig } from 'wxt';
import { getContentScriptMatches, getOutputDirName, getStoreHostPermissions, isFullTarget, resolveBuildTarget } from './src/config/build-target';

const target = resolveBuildTarget(process.env.BUILD_TARGET);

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
    name: isFullTarget(target) ? 'SaveAll (Full)' : 'SaveAll',
    description: 'All-in-One Creator Media Grabber',
    permissions: isFullTarget(target)
      ? ['activeTab', 'storage', 'downloads', 'declarativeNetRequest', 'offscreen', 'sidePanel', 'webRequest', 'nativeMessaging']
      : ['activeTab', 'storage', 'downloads', 'declarativeNetRequest', 'offscreen', 'sidePanel', 'webRequest'],
    host_permissions: isFullTarget(target) ? ['http://*/*', 'https://*/*'] : getStoreHostPermissions(),
    side_panel: { default_path: 'sidepanel.html' },
  },
});
