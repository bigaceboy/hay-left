/** Pull a YouTube video id out of a link the farmer pasted. Other sites stay rejected. */
export function parseYoutubeId(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  const allowed =
    host === "youtube.com" ||
    host === "youtube-nocookie.com" ||
    host === "youtu.be" ||
    host === "music.youtube.com";
  if (!allowed) return null;
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }
  const fromQuery = url.searchParams.get("v");
  if (fromQuery && /^[A-Za-z0-9_-]{11}$/.test(fromQuery)) return fromQuery;
  const parts = url.pathname.split("/").filter(Boolean);
  const marker = parts.findIndex((part) => part === "embed" || part === "shorts" || part === "live" || part === "v");
  const next = marker >= 0 ? parts[marker + 1] : "";
  return /^[A-Za-z0-9_-]{11}$/.test(next) ? next : null;
}

export function clipboardYoutubeUrl(text: string): string | null {
  const trimmed = text.trim();
  return parseYoutubeId(trimmed) ? trimmed : null;
}

/** Centered play control on the mini viewer. Shared with the overlap check. */
export const YOUTUBE_VIEWER_PLAY_PX = 48;
/** Seek strip touch height. Half of it hangs below the picture so the track sits on the bottom edge. */
export const YOUTUBE_SEEK_TOUCH_PX = 44;

export function youtubeEmbedUrl(id: string, origin: string, startSeconds = 0): string {
  const url = new URL(`https://www.youtube-nocookie.com/embed/${id}`);
  url.searchParams.set("enablejsapi", "1");
  url.searchParams.set("playsinline", "1");
  url.searchParams.set("rel", "0");
  url.searchParams.set("modestbranding", "1");
  // Native controls put the seek bar through the middle and leave the pause button up.
  url.searchParams.set("controls", "0");
  if (origin) url.searchParams.set("origin", origin);
  const start = Math.floor(startSeconds);
  if (start >= 1 && start < 12 * 60 * 60) url.searchParams.set("start", String(start));
  return url.toString();
}

/** The seek strip is centered on the viewer's bottom edge. True when it misses the centered play control. */
export function seekTouchClearsCenteredPlay(
  viewerHeight: number,
  playPx = YOUTUBE_VIEWER_PLAY_PX,
  touchPx = YOUTUBE_SEEK_TOUCH_PX,
): boolean {
  if (!(viewerHeight > 0) || !(playPx > 0) || touchPx < 44) return false;
  const playBottom = (viewerHeight + playPx) / 2;
  const touchTop = viewerHeight - touchPx / 2;
  return touchTop >= playBottom;
}

export function formatMediaClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`;
  return `${minutes}:${pad(secs)}`;
}

const YOUTUBE_SPOT_KEY = "hayline.youtube.spot";

function browserStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** Last place in the current video. Survives a reload after the phone has slept. */
export function readYoutubeSpot(): { id: string; seconds: number } | null {
  const store = browserStorage();
  if (!store) return null;
  try {
    const parsed = JSON.parse(store.getItem(YOUTUBE_SPOT_KEY) || "null") as { id?: unknown; seconds?: unknown } | null;
    if (!parsed || typeof parsed.id !== "string" || !parsed.id) return null;
    const seconds = typeof parsed.seconds === "number" && parsed.seconds >= 0 ? Math.floor(parsed.seconds) : 0;
    return { id: parsed.id, seconds };
  } catch {
    return null;
  }
}

export function writeYoutubeSpot(id: string, seconds: number): void {
  const store = browserStorage();
  if (!store) return;
  if (!id) {
    store.removeItem(YOUTUBE_SPOT_KEY);
    return;
  }
  const safe = Math.max(0, Math.min(12 * 60 * 60, Math.floor(seconds)));
  store.setItem(YOUTUBE_SPOT_KEY, JSON.stringify({ id, seconds: safe }));
}

/** The player jumped back to the start. A short pause that kept its place reports a later time. */
export function shouldResumeYoutube(reportedSeconds: number | null, savedSeconds: number): boolean {
  if (!(savedSeconds >= 8)) return false;
  if (reportedSeconds == null) return false;
  return reportedSeconds < 1.5;
}

/** Playing or buffering. Paused, ended, and cued do not hold the screen. */
export function youtubeHoldsWake(playerState: number): boolean {
  return playerState === 1 || playerState === 3;
}

export function youtubeMessageOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase().replace(/^www\./, "");
    return host === "youtube.com" || host === "youtube-nocookie.com" || host === "youtu.be";
  } catch {
    return false;
  }
}

function youtubeMessage(data: unknown): { event?: unknown; info?: unknown } | null {
  let msg: unknown = data;
  if (typeof msg === "string") {
    try {
      msg = JSON.parse(msg);
    } catch {
      return null;
    }
  }
  if (!msg || typeof msg !== "object") return null;
  return msg as { event?: unknown; info?: unknown };
}

export function readYoutubePlayerState(data: unknown): number | null {
  const rec = youtubeMessage(data);
  if (!rec) return null;
  if (rec.event === "onStateChange" && typeof rec.info === "number") return rec.info;
  if (rec.event === "infoDelivery" && rec.info && typeof rec.info === "object") {
    const playerState = (rec.info as { playerState?: unknown }).playerState;
    if (typeof playerState === "number") return playerState;
  }
  return null;
}

export function readYoutubeSeconds(data: unknown): number | null {
  const rec = youtubeMessage(data);
  if (!rec || rec.event !== "infoDelivery" || !rec.info || typeof rec.info !== "object") return null;
  const currentTime = (rec.info as { currentTime?: unknown }).currentTime;
  if (typeof currentTime !== "number" || !Number.isFinite(currentTime) || currentTime < 0) return null;
  return currentTime;
}

export function readYoutubeDuration(data: unknown): number | null {
  const rec = youtubeMessage(data);
  if (!rec || (rec.event !== "infoDelivery" && rec.event !== "initialDelivery")) return null;
  if (!rec.info || typeof rec.info !== "object") return null;
  const duration = (rec.info as { duration?: unknown }).duration;
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) return null;
  if (duration > 48 * 60 * 60) return null;
  return duration;
}

/** http(s) only. The audio element tries the link; a page that is not an audio file fails in the player. */
export function httpMediaUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  return url.toString();
}
