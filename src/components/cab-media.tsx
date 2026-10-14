import { createContext, useContext, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import {
  httpMediaUrl,
  parseYoutubeId,
  readYoutubePlayerState,
  youtubeEmbedUrl,
  youtubeHoldsWake,
  youtubeMessageOrigin,
} from "@/lib/cab-media";
import { engine } from "@/lib/engine";

const MEDIA_KEY = "hayline.media.v1";

let activeMode: "off" | "youtube" | "podcast" = "off";

type Mode = "off" | "youtube" | "podcast";

type SavedMedia = {
  mode: Mode;
  youtube: string;
  podcast: string;
};

type CabMediaApi = SavedMedia & {
  playing: boolean;
  sheet: boolean;
  setMode: (mode: Mode) => void;
  setYoutube: (value: string) => void;
  setPodcast: (value: string) => void;
  setPlaying: (playing: boolean) => void;
  setSheet: (open: boolean) => void;
};

const CabMediaContext = createContext<CabMediaApi | null>(null);

function emptyMedia(): SavedMedia {
  return { mode: "off", youtube: "", podcast: "" };
}

function readMedia(): SavedMedia {
  try {
    const raw = localStorage.getItem(MEDIA_KEY);
    if (!raw) return emptyMedia();
    const parsed = JSON.parse(raw) as Partial<SavedMedia>;
    const mode = parsed.mode === "youtube" || parsed.mode === "podcast" ? parsed.mode : "off";
    return {
      mode,
      youtube: typeof parsed.youtube === "string" ? parsed.youtube : "",
      podcast: typeof parsed.podcast === "string" ? parsed.podcast : "",
    };
  } catch {
    return emptyMedia();
  }
}

function writeMedia(saved: SavedMedia): void {
  try {
    localStorage.setItem(MEDIA_KEY, JSON.stringify(saved));
  } catch {
    /* private mode */
  }
}

function modeLabel(mode: Mode): string {
  if (mode === "youtube") return "YouTube";
  if (mode === "podcast") return "Podcast";
  return "Off";
}

export function CabMediaProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<SavedMedia>(emptyMedia);
  const [playing, setPlayingState] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const next = readMedia();
    activeMode = next.mode;
    setSaved(next);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    writeMedia(saved);
  }, [saved, ready]);

  const setPlaying = (next: boolean) => {
    setPlayingState(next);
    engine.yieldWakeToCab(next);
  };

  const api: CabMediaApi = {
    ...saved,
    playing,
    sheet,
    setMode: (mode) => {
      activeMode = mode;
      setSaved((prev) => ({ ...prev, mode }));
      if (mode !== "youtube" && mode !== "podcast") setPlaying(false);
    },
    setYoutube: (youtube) => {
      setSaved((prev) => ({ ...prev, youtube }));
      setPlaying(false);
    },
    setPodcast: (podcast) => {
      setSaved((prev) => ({ ...prev, podcast }));
      setPlaying(false);
    },
    setPlaying,
    setSheet,
  };

  return <CabMediaContext.Provider value={api}>{children}</CabMediaContext.Provider>;
}

function useCabMedia(): CabMediaApi {
  const api = useContext(CabMediaContext);
  if (!api) throw new Error("Listen controls are outside CabMediaProvider");
  return api;
}

export function ListenButton({ compact = false }: { compact?: boolean }) {
  const media = useCabMedia();
  const label = modeLabel(media.mode) + (media.playing ? " · playing" : "");
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => media.setSheet(true)}
        className="flex h-12 items-center justify-center rounded-xl border border-line bg-surface px-3 text-base font-semibold"
      >
        Listen · {label}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => media.setSheet(true)}
      className="mt-3 flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left"
    >
      <span>
        <span className="block text-sm text-muted">Listen</span>
        <span className="block text-2xl font-semibold">{label}</span>
      </span>
      <ChevronRight className="size-5 shrink-0" />
    </button>
  );
}

export function CabMediaLayer() {
  const media = useCabMedia();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const setPlayingRef = useRef(media.setPlaying);
  setPlayingRef.current = media.setPlaying;
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [spot, setSpot] = useState({ left: 12, top: 168 });
  const [note, setNote] = useState("");
  const youtubeId = media.mode === "youtube" ? parseYoutubeId(media.youtube) : null;
  const podcastUrl = media.mode === "podcast" ? httpMediaUrl(media.podcast) : null;
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (activeMode !== "youtube") return;
      if (!youtubeMessageOrigin(event.origin)) return;
      if (frameRef.current && event.source !== frameRef.current.contentWindow) return;
      const playerState = readYoutubePlayerState(event.data);
      if (playerState == null) return;
      setPlayingRef.current(youtubeHoldsWake(playerState));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const choose = (mode: Mode) => {
    media.setPlaying(false);
    media.setMode(mode);
    setNote("");
  };

  const onDragDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    drag.current = { x: event.clientX, y: event.clientY, left: spot.left, top: spot.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    const width = 232;
    const height = 180;
    const left = Math.min(Math.max(8, start.left + event.clientX - start.x), window.innerWidth - width - 8);
    const top = Math.min(Math.max(8, start.top + event.clientY - start.y), window.innerHeight - height - 8);
    setSpot({ left, top });
  };

  return (
    <>
      {media.mode === "youtube" && youtubeId && (
        <div
          className="fixed z-[24] w-56 overflow-hidden rounded-xl border border-line bg-surface shadow-lg"
          style={{ left: spot.left, top: spot.top }}
        >
          <div
            onPointerDown={onDragDown}
            onPointerMove={onDragMove}
            onPointerUp={() => {
              drag.current = null;
            }}
            className="flex cursor-grab touch-none items-center justify-between gap-2 px-2 py-1 text-xs font-semibold"
          >
            <span>YouTube</span>
            <button type="button" onClick={() => choose("off")} className="rounded-md px-2 py-1 text-muted">
              Stop
            </button>
          </div>
          <iframe
            ref={frameRef}
            title="YouTube"
            src={youtubeEmbedUrl(youtubeId, origin)}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            onLoad={() => {
              frameRef.current?.contentWindow?.postMessage('{"event":"listening","id":1,"channel":"widget"}', "*");
            }}
            className="aspect-video w-full bg-black"
          />
          <p className="px-2 py-1 text-[0.65rem] text-muted">Drag the bar. GPS keeps running.</p>
        </div>
      )}

      {media.mode === "podcast" && podcastUrl && (
        <div
          className="fixed z-[24] w-64 overflow-hidden rounded-xl border border-line bg-surface p-2 shadow-lg"
          style={{ left: spot.left, top: spot.top }}
        >
          <div
            onPointerDown={onDragDown}
            onPointerMove={onDragMove}
            onPointerUp={() => {
              drag.current = null;
            }}
            className="mb-1 flex cursor-grab touch-none items-center justify-between gap-2 text-xs font-semibold"
          >
            <span>Podcast</span>
            <button type="button" onClick={() => choose("off")} className="rounded-md px-2 py-1 text-muted">
              Stop
            </button>
          </div>
          <audio
            key={podcastUrl}
            src={podcastUrl}
            controls
            preload="none"
            className="w-full"
            onPlay={() => {
              setNote("");
              media.setPlaying(true);
            }}
            onPause={() => media.setPlaying(false)}
            onEnded={() => media.setPlaying(false)}
            onError={() => {
              media.setPlaying(false);
              setNote("That link did not play. Use the episode file address.");
            }}
          />
        </div>
      )}

      {media.sheet && (
        <div className="fixed inset-0 z-[45] flex items-end justify-center bg-bg/80 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-4">
            <h2 className="text-lg font-semibold">Listen</h2>
            <p className="mt-1 text-sm text-muted">
              Optional. GPS keeps counting either way. The quiet keep-awake clip turns off only while YouTube or the podcast is playing, and comes back when it stops. Leave the screen on. A locked phone can still pause GPS.
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {(["off", "youtube", "podcast"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => choose(mode)}
                  className={
                    "min-h-12 rounded-xl border text-sm font-semibold " +
                    (media.mode === mode
                      ? "border-transparent bg-green text-green-ink"
                      : "border-line bg-bg text-fg")
                  }
                >
                  {modeLabel(mode)}
                </button>
              ))}
            </div>
            {media.mode === "youtube" && (
              <form
                className="mt-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const id = parseYoutubeId(media.youtube);
                  setNote(id ? "Press play in the small window." : "That is not a YouTube link.");
                  media.setSheet(!id);
                }}
              >
                <label className="text-sm text-muted" htmlFor="cab-youtube">
                  YouTube link
                </label>
                <input
                  id="cab-youtube"
                  value={media.youtube}
                  onFocus={() => {
                    if (media.youtube) media.setYoutube("");
                  }}
                  onChange={(event) => media.setYoutube(event.target.value)}
                  placeholder="https://youtu.be/…"
                  aria-label="YouTube link"
                  className="mt-1 h-12 w-full rounded-xl border border-line bg-bg px-3 text-base"
                />
                <button
                  type="submit"
                  className="mt-2 flex h-12 w-full items-center justify-center rounded-xl border border-transparent bg-amber text-base font-semibold text-amber-ink"
                >
                  Show the window
                </button>
              </form>
            )}
            {media.mode === "podcast" && (
              <form
                className="mt-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const url = httpMediaUrl(media.podcast);
                  setNote(url ? "Press play on the episode." : "Paste a full http or https audio link.");
                  media.setSheet(!url);
                }}
              >
                <label className="text-sm text-muted" htmlFor="cab-podcast">
                  Episode audio link
                </label>
                <input
                  id="cab-podcast"
                  value={media.podcast}
                  onFocus={() => {
                    if (media.podcast) media.setPodcast("");
                  }}
                  onChange={(event) => media.setPodcast(event.target.value)}
                  placeholder="https://…/episode.mp3"
                  aria-label="Podcast audio link"
                  className="mt-1 h-12 w-full rounded-xl border border-line bg-bg px-3 text-base"
                />
                <p className="mt-1 text-sm text-muted">Use the file address, usually an .mp3, not the show’s web page.</p>
                <button
                  type="submit"
                  className="mt-2 flex h-12 w-full items-center justify-center rounded-xl border border-transparent bg-amber text-base font-semibold text-amber-ink"
                >
                  Show the player
                </button>
              </form>
            )}
            {note && <p className="mt-2 text-sm text-amber">{note}</p>}
            <button
              type="button"
              onClick={() => media.setSheet(false)}
              className="mt-3 flex h-12 w-full items-center justify-center rounded-xl border border-line bg-bg text-base font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}
      {note && !media.sheet && media.mode === "podcast" && !media.playing && (
        <p className="fixed right-3 bottom-3 z-[24] max-w-xs rounded-xl border border-line bg-surface px-3 py-2 text-sm text-amber">
          {note}
        </p>
      )}
    </>
  );
}
