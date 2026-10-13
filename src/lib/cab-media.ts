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

export function youtubeEmbedUrl(id: string, origin: string): string {
  const url = new URL(`https://www.youtube-nocookie.com/embed/${id}`);
  url.searchParams.set("enablejsapi", "1");
  url.searchParams.set("playsinline", "1");
  url.searchParams.set("rel", "0");
  url.searchParams.set("modestbranding", "1");
  if (origin) url.searchParams.set("origin", origin);
  return url.toString();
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

export function readYoutubePlayerState(data: unknown): number | null {
  let msg: unknown = data;
  if (typeof msg === "string") {
    try {
      msg = JSON.parse(msg);
    } catch {
      return null;
    }
  }
  if (!msg || typeof msg !== "object") return null;
  const rec = msg as { event?: unknown; info?: unknown };
  if (rec.event === "onStateChange" && typeof rec.info === "number") return rec.info;
  if (rec.event === "infoDelivery" && rec.info && typeof rec.info === "object") {
    const playerState = (rec.info as { playerState?: unknown }).playerState;
    if (typeof playerState === "number") return playerState;
  }
  return null;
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
