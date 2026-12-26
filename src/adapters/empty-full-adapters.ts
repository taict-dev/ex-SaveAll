import type { MediaAdapter } from './registry';

export const fullOnlyAdapters: readonly MediaAdapter[] = [];

export const installFullPlayer = () => {};
export const pickFullPlayer: typeof import('./full/index').pickFullPlayer = () => undefined;
export const handleFullRuntimeMessage: typeof import('./full/index').handleFullRuntimeMessage = () => false;
export const companionDownloadRequest: typeof import('./full/index').companionDownloadRequest = () => {
  throw new Error('Unavailable in this build.');
};
export const companionCheckRequest: typeof import('./full/index').companionCheckRequest = () => {
  throw new Error('Unavailable in this build.');
};
