import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ChevronRight, Pause, Play } from "lucide-react";
import {
  clipboardYoutubeUrl,
  formatMediaClock,
  httpMediaUrl,
  parseYoutubeId,
  readYoutubeDuration,
  readYoutubePlayerState,
  readYoutubeSeconds,
  readYoutubeSpot,
  shouldResumeYoutube,
  writeYoutubeSpot,
  YOUTUBE_SEEK_TOUCH_PX,
  YOUTUBE_VIEWER_PLAY_PX,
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
      const nextId = parseYoutubeId(youtube);
      const spot = readYoutubeSpot();
      if (spot && nextId && spot.id !== nextId) writeYoutubeSpot("", 0);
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

async function pasteClipboardYoutube(setYoutube: (value: string) => void) {
  if (typeof navigator === "undefined" || !navigator.clipboard?.readText) return;
  try {
    const url = clipboardYoutubeUrl(await navigator.clipboard.readText());
    if (url) setYoutube(url);
  } catch {
    /* The phone did not share the clipboard. The box still takes a paste. */
  }
}

function openListen(media: CabMediaApi) {
  media.setSheet(true);
  if (media.mode === "youtube") void pasteClipboardYoutube(media.setYoutube);
}

function YoutubeSeekBar({
  position,
  duration,
  onSeek,
}: {
  position: number;
  duration: number;
  onSeek: (seconds: number) => void;
}) {
  const ready = duration > 0;
  const shown = ready ? Math.min(duration, Math.max(0, position)) : 0;
  const pct = ready ? (shown / duration) * 100 : 0;
  return (
    <div
      className="absolute inset-x-0 bottom-0 z-20 translate-y-1/2 touch-none"
      style={{ height: YOUTUBE_SEEK_TOUCH_PX }}
    >
      {ready && (
        <div className="pointer-events-none absolute inset-x-3 bottom-0 flex justify-between text-[0.65rem] leading-none font-semibold text-fg">
          <span>{formatMediaClock(shown)}</span>
          <span>{formatMediaClock(duration)}</span>
        </div>
      )}
      <div className="pointer-events-none absolute top-1/2 right-3 left-3 h-1 -translate-y-1/2 rounded-full bg-white/40">
        <div className="h-full rounded-full bg-amber" style={{ width: `${pct}%` }} />
      </div>
      <div
        className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow ring-1 ring-black/40"
        style={{ left: `calc(0.75rem + (100% - 1.5rem) * ${pct / 100})` }}
      />
      <input
        type="range"
        min={0}
        max={ready ? duration : 0}
        step={0.1}
        value={shown}
        disabled={!ready}
        aria-label="Seek"
        aria-valuetext={
          ready
            ? `${formatMediaClock(shown)} of ${formatMediaClock(duration)}`
            : "Video length unknown"
        }
        onChange={(event) => {
          const seconds = Number(event.target.value);
          if (Number.isFinite(seconds)) onSeek(seconds);
        }}
        className="cab-seek absolute top-0 left-3 m-0 h-full cursor-pointer disabled:cursor-default"
        style={{ width: "calc(100% - 1.5rem)" }}
      />
    </div>
  );
}

export function ListenButton({ compact = false }: { compact?: boolean }) {
  const media = useCabMedia();
  const label = modeLabel(media.mode) + (media.playing ? " · playing" : "");
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => openListen(media)}
        className="flex h-12 items-center justify-center rounded-xl border border-line bg-surface px-3 text-base font-semibold"
      >
        Listen · {label}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => openListen(media)}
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
  const fileRef = useRef<HTMLInputElement>(null);
  const localUrlRef = useRef("");
  const playedRef = useRef(0);
  const lowSamples = useRef(0);
  const resumeCheck = useRef(false);
  const resumeFor = useRef<{ id: string; seconds: number } | null>(null);
  const [note, setNote] = useState("");
  const [localEpisode, setLocalEpisode] = useState<{ url: string; name: string } | null>(null);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const seekHold = useRef<{ seconds: number; until: number } | null>(null);
  const [chromeUntil, setChromeUntil] = useState(0);
  const hideTimer = useRef<number | null>(null);
  const youtubeId = media.mode === "youtube" ? parseYoutubeId(media.youtube) : null;
  const podcastUrl = media.mode === "podcast" ? httpMediaUrl(media.podcast) : null;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  if (youtubeId && resumeFor.current?.id !== youtubeId) {
    const saved = readYoutubeSpot();
    resumeFor.current = { id: youtubeId, seconds: saved?.id === youtubeId ? saved.seconds : 0 };
  }
  const youtubeSrc = youtubeId
    ? youtubeEmbedUrl(youtubeId, origin, resumeFor.current?.seconds ?? 0)
    : "";
  const showPause = media.playing && chromeUntil > Date.now();

  const revealPause = () => {
    if (hideTimer.current != null) window.clearTimeout(hideTimer.current);
    const ms = 2000;
    setChromeUntil(Date.now() + ms);
    hideTimer.current = window.setTimeout(() => {
      hideTimer.current = null;
      setChromeUntil(0);
    }, ms);
  };
  const revealPauseRef = useRef(revealPause);
  revealPauseRef.current = revealPause;

  useEffect(() => {
    seekHold.current = null;
    setPosition(resumeFor.current?.id === youtubeId ? resumeFor.current.seconds : 0);
    setDuration(0);
  }, [youtubeId]);

  useEffect(() => {
    if (!media.playing || !youtubeId) return;
    revealPauseRef.current();
    return () => {
      if (hideTimer.current != null) {
        window.clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
    };
  }, [media.playing, youtubeId]);

  const postCommand = (func: string, args: unknown[] = []) => {
    const frame = frameRef.current?.contentWindow;
    if (!frame) return;
    frame.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  };

  const rememberTime = (id: string, seconds: number) => {
    if (!(seconds >= 0)) return;
    playedRef.current = seconds;
    writeYoutubeSpot(id, seconds);
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (activeMode !== "youtube") return;
      if (!youtubeMessageOrigin(event.origin)) return;
      if (frameRef.current && event.source !== frameRef.current.contentWindow) return;
      const playerState = readYoutubePlayerState(event.data);
      if (playerState != null) setPlayingRef.current(youtubeHoldsWake(playerState));
      const reportedDuration = readYoutubeDuration(event.data);
      if (reportedDuration != null) setDuration(reportedDuration);
      const seconds = readYoutubeSeconds(event.data);
      const id = resumeFor.current?.id;
      if (seconds == null || !id) return;
      const kept = Math.max(playedRef.current, resumeFor.current?.seconds ?? 0);
      if (resumeCheck.current && shouldResumeYoutube(seconds, kept)) {
        resumeCheck.current = false;
        postCommand("seekTo", [Math.floor(kept), true]);
        return;
      }
      // A scrub just moved the thumb. Ignore a stale clock until the player catches up.
      const hold = seekHold.current;
      if (hold && Date.now() < hold.until && Math.abs(seconds - hold.seconds) > 1.5) return;
      seekHold.current = null;
      // A reload can report 0 before the saved place is restored. One low sample is not a rewind.
      if (seconds < 1.5 && kept >= 8) {
        lowSamples.current += 1;
        if (lowSamples.current < 4) return;
      }
      lowSamples.current = 0;
      rememberTime(id, seconds);
      setPosition(seconds);
    };
    const askTime = () => {
      postCommand("getCurrentTime");
      postCommand("getDuration");
    };
    const onHide = () => {
      const id = resumeFor.current?.id;
      if (id && playedRef.current > 0) writeYoutubeSpot(id, playedRef.current);
      askTime();
    };
    const onShow = () => {
      if (activeMode !== "youtube" || !resumeFor.current?.id) return;
      resumeCheck.current = true;
      askTime();
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") onHide();
      else onShow();
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVis);
    const timer = window.setInterval(askTime, 2000);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (localUrlRef.current) URL.revokeObjectURL(localUrlRef.current);
    };
  }, []);

  const choose = (mode: Mode) => {
    media.setPlaying(false);
    media.setMode(mode);
    setNote("");
    if (mode === "youtube") void pasteClipboardYoutube(media.setYoutube);
    if (mode !== "podcast" && localUrlRef.current) {
      URL.revokeObjectURL(localUrlRef.current);
      localUrlRef.current = "";
      setLocalEpisode(null);
    }
  };

  const onEpisode = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (localUrlRef.current) URL.revokeObjectURL(localUrlRef.current);
    const url = URL.createObjectURL(file);
    localUrlRef.current = url;
    setLocalEpisode({ url, name: file.name });
    setNote(file.name);
    media.setSheet(false);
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
    const height = media.mode === "podcast" ? 180 : 230;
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
            <button
              type="button"
              onClick={() => choose("off")}
              className="rounded-md px-2 py-1 text-muted"
            >
              Stop
            </button>
          </div>
          <div className="relative">
            <iframe
              ref={frameRef}
              title="YouTube"
              src={youtubeSrc}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              onLoad={() => {
                const frame = frameRef.current?.contentWindow;
                if (!frame) return;
                frame.postMessage('{"event":"listening","id":1,"channel":"widget"}', "*");
                const seconds = resumeFor.current?.seconds ?? 0;
                if (seconds >= 1)
                  frame.postMessage(
                    JSON.stringify({ event: "command", func: "seekTo", args: [seconds, true] }),
                    "*",
                  );
                frame.postMessage(
                  JSON.stringify({ event: "command", func: "getDuration", args: [] }),
                  "*",
                );
              }}
              className="pointer-events-none aspect-video w-full bg-black"
            />
            {media.playing && (
              <button type="button" aria-label="Show pause" onClick={revealPause} className="absolute inset-0" />
            )}
            {(!media.playing || showPause) && (
              <button
                type="button"
                aria-label={media.playing ? "Pause" : "Play"}
                onClick={() => postCommand(media.playing ? "pauseVideo" : "playVideo")}
                className="absolute top-1/2 left-1/2 z-10 grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-black/55 text-white shadow"
                style={{ width: YOUTUBE_VIEWER_PLAY_PX, height: YOUTUBE_VIEWER_PLAY_PX }}
              >
                {media.playing ? (
                  <Pause className="size-5" />
                ) : (
                  <Play className="size-5 translate-x-px" />
                )}
              </button>
            )}
            <YoutubeSeekBar
              position={position}
              duration={duration}
              onSeek={(seconds) => {
                seekHold.current = { seconds, until: Date.now() + 1500 };
                setPosition(seconds);
                const id = resumeFor.current?.id;
                if (id) rememberTime(id, seconds);
                postCommand("seekTo", [Math.floor(seconds), true]);
              }}
            />
          </div>
          <div aria-hidden style={{ height: YOUTUBE_SEEK_TOUCH_PX / 2 + 8 }} />
          <p className="px-2 pb-1 text-[0.65rem] text-muted">Drag the bar. GPS keeps running.</p>
        </div>
      )}

      {media.mode === "podcast" && (localEpisode || podcastUrl) && (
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
            <span className="truncate">{localEpisode ? localEpisode.name : "Podcast"}</span>
            <button
              type="button"
              onClick={() => choose("off")}
              className="rounded-md px-2 py-1 text-muted"
            >
              Stop
            </button>
          </div>
          <audio
            key={localEpisode?.url ?? podcastUrl}
            src={localEpisode?.url ?? podcastUrl ?? undefined}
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
              Optional. GPS keeps counting either way. The quiet keep-awake clip turns off only
              while YouTube or the podcast is playing, and comes back when it stops. Leave the
              screen on. A locked phone can still pause GPS.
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
                  setNote(
                    url ? "Press play on the episode." : "Paste a full http or https audio link.",
                  );
                  media.setSheet(!url);
                }}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept="audio/*,.mp3,.m4a,.m4b,.aac,.ogg,.wav"
                  className="sr-only"
                  onChange={onEpisode}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="mt-3 flex h-12 w-full items-center justify-center rounded-xl border border-line bg-bg text-base font-semibold"
                >
                  Downloaded on this phone
                </button>
                <p className="mt-1 text-sm text-muted">
                  Opens the phone’s audio list. Pocket Casts keeps its downloads inside that app, so
                  an episode shows up here only when the phone shares it.
                </p>
                <label className="mt-3 block text-sm text-muted" htmlFor="cab-podcast">
                  Episode audio link
                </label>
                <input
                  id="cab-podcast"
                  value={media.podcast}
                  onFocus={() => {
                    if (media.podcast) media.setPodcast("");
                  }}
                  onChange={(event) => {
                    if (localUrlRef.current) {
                      URL.revokeObjectURL(localUrlRef.current);
                      localUrlRef.current = "";
                      setLocalEpisode(null);
                    }
                    media.setPodcast(event.target.value);
                  }}
                  placeholder="https://…/episode.mp3"
                  aria-label="Podcast audio link"
                  className="mt-1 h-12 w-full rounded-xl border border-line bg-bg px-3 text-base"
                />
                <p className="mt-1 text-sm text-muted">
                  Or paste a file address, usually an .mp3, not the show’s web page.
                </p>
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
