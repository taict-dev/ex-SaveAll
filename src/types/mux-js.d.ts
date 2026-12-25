declare module 'mux.js' {
  namespace muxjs.mp4 {
    class Transmuxer {
      constructor(options?: { keepOriginalTimestamps?: boolean });
      on(type: 'data', listener: (segment: { initSegment: Uint8Array; data: Uint8Array }) => void): void;
      on(type: 'done', listener: () => void): void;
      push(bytes: Uint8Array): void;
      flush(): void;
    }
  }

  export = muxjs;
}
