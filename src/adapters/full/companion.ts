export type CompanionQuality = 'best' | '1080' | '720' | 'audio';

export type CompanionDownloadRequest = {
  type: 'QUICK_DOWNLOAD_COMPANION';
  url: string;
  quality: CompanionQuality;
};

type NativeResponse = { ok: true; outputDir?: string; message?: string; available?: boolean; version?: string } | { ok: false; error: string };

const HOST_NAME = 'com.saveall.ytdlp';

export async function requestCompanionDownload(request: CompanionDownloadRequest): Promise<NativeResponse> {
  try {
    const response = await chrome.runtime.sendNativeMessage(HOST_NAME, {
      action: 'download',
      url: request.url,
      quality: request.quality,
    }) as NativeResponse | undefined;
    if (!response) return { ok: false, error: 'Local yt-dlp companion did not respond.' };
    return response;
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    if (/not found|forbidden|specified native messaging host/i.test(raw)) {
      return {
        ok: false,
        error: 'Run companion/install-native-host.sh <extension-id> first (requires yt-dlp installed locally).',
      };
    }
    return { ok: false, error: raw };
  }
}
