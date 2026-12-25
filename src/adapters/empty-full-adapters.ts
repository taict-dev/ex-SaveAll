import type { MediaAdapter } from './registry';

export const fullOnlyAdapters: readonly MediaAdapter[] = [];

export const installFullPlayer = () => {};
export const pickFullPlayer: typeof import('./full/index').pickFullPlayer = () => undefined;
