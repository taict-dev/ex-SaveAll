import type { BuildTarget } from "../config/build-target";

export interface MediaAdapter {
  readonly id: string;
  readonly label: string;
  matches(url: string): boolean;
}

const genericAdapter: MediaAdapter = {
  id: "generic",
  label: "Generic",
  matches: (url) => /^https?:\/\//i.test(url),
};

export function getRegisteredAdapters(target: BuildTarget = __BUILD_TARGET__): MediaAdapter[] {
  return [genericAdapter];
}
