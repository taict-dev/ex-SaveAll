export type MediaKind = 'video' | 'image' | 'audio' | 'file';
export type SizeStatus = 'actual' | 'estimated' | 'unknown';
export type DiscoverySource = 'dom' | 'webRequest' | 'hook';
export type DownloadJobStatus = 'queued' | 'downloading' | 'completed' | 'failed' | 'interrupted' | 'cancelled';

export interface RawMediaCandidate {
  url: string;
  mimeType?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  sizeStatus?: SizeStatus;
  title?: string;
  referrer?: string;
  isBlob?: boolean;
  source: DiscoverySource;
  kind?: MediaKind;
}

export interface MediaVariant {
  id: string;
  url: string;
  label: string;
  mimeType?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  sizeStatus: SizeStatus;
  referrer?: string;
  isBlob?: boolean;
}

export interface MediaItem {
  id: string;
  tabId: number;
  documentUrl: string;
  kind: MediaKind;
  title: string;
  source: DiscoverySource;
  adapterId: string;
  variants: MediaVariant[];
  detectedAt: number;
}

export interface TabMediaState {
  tabId: number;
  documentUrl: string;
  items: MediaItem[];
}

export interface DownloadJob {
  id: string;
  tabId: number;
  mediaId: string;
  variantId: string;
  url: string;
  filename: string;
  status: DownloadJobStatus;
  bytesReceived: number;
  totalBytes: number;
  downloadId?: number;
  ruleId?: number;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface MainHookMessage {
  source: 'downloadall-main';
  type: 'MEDIA_CANDIDATE';
  payload: Omit<RawMediaCandidate, 'source'>;
}

export type ImageOutputFormat = 'png' | 'jpeg' | 'webp';

export interface ImageConvertOptions {
  format: ImageOutputFormat;
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
}

export interface ZipJobEntry {
  url: string;
  filename: string;
  convert?: ImageConvertOptions;
}

export type OffscreenRequest =
  | { target: 'offscreen'; type: 'CONVERT_IMAGE'; jobId: string; url: string; options: ImageConvertOptions }
  | { target: 'offscreen'; type: 'BUILD_ZIP'; jobId: string; entries: ZipJobEntry[] }
  | { target: 'offscreen'; type: 'DOWNLOAD_HLS_STREAM'; jobId: string; playlistUrl: string; audioPlaylistUrl?: string; filename: string; audioOnly?: boolean }
  | { target: 'offscreen'; type: 'DOWNLOAD_DASH_STREAM'; jobId: string; manifestUrl: string; videoTrackId?: string; audioTrackId?: string; filename: string; audioOnly?: boolean }
  | { target: 'offscreen'; type: 'MUX_VIDEO_AUDIO'; jobId: string; videoUrl: string; audioUrl: string; filename: string }
  | { target: 'offscreen'; type: 'EXTRACT_AUDIO'; jobId: string; videoUrl: string; filename: string }
  | { target: 'offscreen'; type: 'REVOKE_BLOB'; jobId: string }
  | { target: 'offscreen'; type: 'LIST_BLOBS' };

export interface PostEntry {
  url: string;
  filename: string;
  kind: MediaKind;
}

export interface PostInfo {
  author?: string;
  date?: string;
  platform?: string;
}

export type RuntimeRequest =
  | { type: 'QUEUE_POST'; entries: PostEntry[]; info: PostInfo }
  | { type: 'SAVE_QUEUE' | 'CLEAR_QUEUE' }
  | { type: 'MEDIA_DISCOVERED'; documentUrl: string; candidates: RawMediaCandidate[] }
  | { type: 'RESCAN_TAB' }
  | { type: 'START_PICKER' }
  | { type: 'STOP_PICKER' }
  | { type: 'GET_TAB_STATE'; tabId: number }
  | { type: 'PROBE_MEDIA_SIZE'; url: string }
  | { type: 'PROBE_OG_IMAGE'; pageUrl: string }
  | { type: 'CLEAR_TAB_MEDIA'; tabId: number }
  | { type: 'QUICK_DOWNLOAD'; exact?: boolean; url: string; kind: MediaKind; title?: string; referrer?: string; info?: PostInfo }
  | { type: 'QUICK_DOWNLOAD_MUX'; videoUrl: string; audioUrl: string; title?: string; referrer?: string; info?: PostInfo }
  | { type: 'QUICK_DOWNLOAD_AUDIO'; videoUrl: string; title?: string; referrer?: string; info?: PostInfo }
  | { type: 'QUICK_CONVERT_IMAGE'; url: string; format: 'png' | 'jpeg'; title?: string; referrer?: string; info?: PostInfo }
  | { type: 'DOWNLOAD_PROGRESS'; jobId: string; stage: 'downloading' | 'muxing' | 'extracting' | 'done'; percent?: number }
  | { type: 'OFFSCREEN_PROGRESS'; jobId: string; stage: 'downloading' | 'muxing' | 'extracting' | 'done'; percent?: number }
  | { type: 'QUICK_DOWNLOAD_ZIP'; exact?: boolean; entries: PostEntry[]; convert?: ImageConvertOptions; info?: PostInfo }
  | { type: 'START_DOWNLOAD'; tabId: number; mediaId: string; variantId: string; filename?: string; referrer?: string }
  | { type: 'CONVERT_AND_DOWNLOAD_IMAGE'; tabId: number; mediaId: string; variantId: string; options: ImageConvertOptions; filename?: string }
  | { type: 'DOWNLOAD_BATCH_ZIP'; tabId: number; mediaIds: string[]; template?: string; convert?: ImageConvertOptions }
  | { type: 'DOWNLOAD_STREAM'; tabId: number; url: string; streamKind: 'hls' | 'dash'; filename: string; audioOnly?: boolean }
  | { type: 'CANCEL_DOWNLOAD'; jobId: string }
  | { type: 'RETRY_DOWNLOAD'; jobId: string }
  | { type: 'STATE_UPDATED'; tabId: number };

export interface TabStateResponse {
  tabId: number;
  documentUrl: string;
  items: MediaItem[];
  jobs: DownloadJob[];
}
