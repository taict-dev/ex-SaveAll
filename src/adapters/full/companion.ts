export type CompanionQuality = 'best' | 'audio' | `${number}`;

export type CompanionDownloadRequest = {
  type: 'QUICK_DOWNLOAD_COMPANION';
  url: string;
  quality: CompanionQuality;
};

export type CompanionCheckRequest = {
  type: 'CHECK_COMPANION';
};

type NativeResponse = {
  ok: true;
  outputDir?: string;
  message?: string;
  available?: boolean;
  version?: string;
  ffmpegAvailable?: boolean;
  error?: string;
} | { ok: false; error: string };

const HOST_NAME = 'com.saveall.ytdlp';

async function sendNative(payload: Record<string, unknown>): Promise<NativeResponse> {
  try {
    const response = await chrome.runtime.sendNativeMessage(HOST_NAME, payload) as NativeResponse | undefined;
    if (!response) return { ok: false, error: 'Local yt-dlp companion did not respond.' };
    return response;
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    if (/not found|forbidden|specified native messaging host/i.test(raw)) {
      return {
        ok: false,
        error: 'Run companion/install-native-host.sh (or .ps1) first.',
      };
    }
    return { ok: false, error: raw };
  }
}

export function requestCompanionDownload(request: CompanionDownloadRequest): Promise<NativeResponse> {
  return sendNative({
    action: 'download',
    url: request.url,
    quality: request.quality,
  });
}

export function requestCompanionCheck(): Promise<NativeResponse> {
  return sendNative({ action: 'ping' });
}
