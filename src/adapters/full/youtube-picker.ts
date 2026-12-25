import { extractYouTube, type PlayerResponse } from './youtube-extractor';

const request = 'saveall-player-request';
const reply = 'saveall-player-response';
const selector = '.html5-video-player, #movie_player';

type Player = Element & {
  getPlayerResponse?(): PlayerResponse;
  getVideoData?(): { video_id?: string };
};

export function installPlayerBridge() {
  document.addEventListener(request, event => {
    if (!(event.target instanceof HTMLVideoElement) || event.target.mediaKeys) return;
    const player = event.target.closest<Player>(selector);
    if (!player || player.classList.contains('ad-showing')) return;
    const current = player.getPlayerResponse?.();
    const id = player.getVideoData?.()?.video_id;
    const response = current ?? (window as Window & { ytInitialPlayerResponse?: PlayerResponse }).ytInitialPlayerResponse;
    if (!response || (id && id !== response.videoDetails?.videoId)) return;
    const { videoDetails, streamingData, playabilityStatus } = response;
    const detail = JSON.stringify({ videoDetails, streamingData, playabilityStatus: { status: playabilityStatus?.status } });
    event.target.dispatchEvent(new CustomEvent(reply, { detail }));
  }, true);
}

export function pickPlayer(target: Element, pageId?: string) {
  const player = target.closest(selector) ?? target.closest('ytd-reel-video-renderer, ytm-reel-item-renderer, ytd-player');
  const video = target instanceof HTMLVideoElement ? target : (player ?? target).querySelector('video');
  if (!video) return;
  const unavailable = { items: [], hint: 'Could not match this video. Wait for playback and pick again.' };
  if (video.mediaKeys) return { items: [], hint: 'Protected streams are unsupported.' };
  const reel = video.closest('ytd-reel-video-renderer, ytm-reel-item-renderer');
  const id = reel?.querySelector('a[href^="/shorts/"]')?.getAttribute('href')?.split(/[/?#]/)[2] ?? pageId;
  if (!id || (pageId && id !== pageId)) return unavailable;
  let result: ReturnType<typeof extractYouTube>;
  function receive(event: Event) {
    if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return;
    try {
      result = extractYouTube(JSON.parse(event.detail), id!);
    } catch {
      result = undefined;
    }
  }
  video.addEventListener(reply, receive);
  video.dispatchEvent(new Event(request));
  video.removeEventListener(reply, receive);
  return result ?? unavailable;
}
