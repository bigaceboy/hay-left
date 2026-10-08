import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, LocateFixed, Minus, Plus } from "lucide-react";
import { engine, type PlanRing, type Snap } from "@/lib/engine";
import { fromLocal, polygonArea, toLocal, type LngLat, type Units, type XY } from "@/lib/geo";

const TILE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";
const M_PER_DEG = 111320;

type TileEntry = { img: HTMLImageElement; ok: boolean };
const tileCache = new Map<string, TileEntry>();

function mppAt(lat: number, z: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}

function lngLatToTile(lng: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const latR = (lat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n;
  return { x, y };
}

function tileToLngLat(x: number, y: number, z: number): LngLat {
  const n = 2 ** z;
  const lng = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lng, lat };
}

function requestTile(z: number, x: number, y: number): TileEntry {
  const key = z + "/" + y + "/" + x;
  const hit = tileCache.get(key);
  if (hit) return hit;
  if (tileCache.size > 80) {
    const first = tileCache.keys().next().value;
    if (first) tileCache.delete(first);
  }
  const img = new Image();
  const entry: TileEntry = { img, ok: false };
  img.onload = () => {
    entry.ok = true;
  };
  img.src = TILE + "/" + z + "/" + y + "/" + x;
  tileCache.set(key, entry);
  return entry;
}

function toScreen(ll: LngLat, center: LngLat, z: number, w: number, h: number): { x: number; y: number } {
  const mpp = mppAt(center.lat, z);
  const mPerLng = M_PER_DEG * Math.cos((center.lat * Math.PI) / 180);
  const dx = (ll.lng - center.lng) * mPerLng;
  const dy = (ll.lat - center.lat) * M_PER_DEG;
  return { x: w / 2 + dx / mpp, y: h / 2 - dy / mpp };
}

function toLngLat(sx: number, sy: number, center: LngLat, z: number, w: number, h: number): LngLat {
  const mpp = mppAt(center.lat, z);
  const mPerLng = M_PER_DEG * Math.cos((center.lat * Math.PI) / 180);
  const dx = (sx - w / 2) * mpp;
  const dy = (h / 2 - sy) * mpp;
  return { lng: center.lng + dx / mPerLng, lat: center.lat + dy / M_PER_DEG };
}

function ringLngLat(ring: PlanRing): LngLat[] {
  if (!ring.origin) return [];
  return ring.boundary.map((p) => fromLocal(ring.origin as LngLat, p.x, p.y));
}

function movedMeters(a: LngLat, b: LngLat): number {
  const mPerLng = M_PER_DEG * Math.cos((a.lat * Math.PI) / 180);
  const dx = (b.lng - a.lng) * mPerLng;
  const dy = (b.lat - a.lat) * M_PER_DEG;
  return Math.hypot(dx, dy);
}

function freshFix(pos: GeolocationPosition): LngLat | null {
  const stamp = pos.timestamp;
  if (Number.isFinite(stamp) && stamp > 1e11 && Date.now() - stamp > 20000) return null;
  const accuracy = pos.coords.accuracy;
  if (accuracy != null && Number.isFinite(accuracy) && accuracy > 1500) return null;
  return { lng: pos.coords.longitude, lat: pos.coords.latitude };
}

function draftArea(corners: LngLat[], origin: LngLat): number {
  if (corners.length < 3) return 0;
  return polygonArea(corners.map((c) => toLocal(origin, c.lng, c.lat)));
}

function areaLabel(m2: number, units: Units): string {
  if (units === "us") {
    const ac = m2 / 4046.8564224;
    return (ac < 10 ? ac.toFixed(2) : ac.toFixed(1)) + " ac";
  }
  const ha = m2 / 10000;
  return (ha < 10 ? ha.toFixed(2) : ha.toFixed(1)) + " ha";
}

function leftLabel(sec: number | null): string {
  if (sec == null) return "—";
  if (sec <= 0) return "Done";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h > 0) return h + " h " + m + " m";
  if (m < 1) return "< 1 min";
  return m + " min";
}

export function FieldPlan({
  snap,
  onBack,
  onCut,
}: {
  snap: Snap;
  onBack: () => void;
  onCut?: (id: string) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const centerRef = useRef<LngLat>(snap.rings.find((r) => r.origin)?.origin ?? { lng: -83.2199, lat: 36.34876 });
  const zoomRef = useRef(16);
  const cornersRef = useRef<LngLat[]>([]);
  const ringsRef = useRef<PlanRing[]>(snap.rings);
  const followRef = useRef(true);
  const gotFix = useRef(false);
  const meRef = useRef<LngLat | null>(null);
  const takeFix = useRef<(pos: GeolocationPosition) => void>(() => {});
  const [corners, setCorners] = useState<LngLat[]>([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState("Drag the photo. Tap a corner of the field.");
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    ringsRef.current = snap.rings;
  }, [snap.rings]);

  useEffect(() => {
    if (gotFix.current || !followRef.current) return;
    const known = snap.rings.find((r) => r.origin && r.boundary.length > 0);
    if (!known?.origin) return;
    const ring = ringLngLat(known);
    if (ring.length === 0) return;
    let lng = 0;
    let lat = 0;
    for (const p of ring) {
      lng += p.lng;
      lat += p.lat;
    }
    centerRef.current = { lng: lng / ring.length, lat: lat / ring.length };
  }, [snap.rings]);

  takeFix.current = (pos) => {
    const ll = freshFix(pos);
    if (!ll) return;
    meRef.current = ll;
    const first = !gotFix.current;
    gotFix.current = true;
    const moved = movedMeters(centerRef.current, ll);
    if (followRef.current && (first || moved > 120)) {
      centerRef.current = ll;
      if (first) zoomRef.current = Math.max(zoomRef.current, 17);
      setNote("Centered on you. Tap the corners.");
    }
  };

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setNote("This phone has no GPS. Drag the photo, then tap the corners.");
      return;
    }
    setNote("Finding you…");
    const watch = navigator.geolocation.watchPosition(
      (pos) => takeFix.current(pos),
      () => {
        if (!gotFix.current) setNote("No fix yet. Step outside, then tap Find me.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    const onVis = () => {
      if (document.visibilityState !== "visible" || !followRef.current) return;
      navigator.geolocation.getCurrentPosition((pos) => takeFix.current(pos), () => {}, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 20000,
      });
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.max(1, Math.floor(wrap.clientWidth * dpr));
      canvas.height = Math.max(1, Math.floor(wrap.clientHeight * dpr));
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (w < 2 || h < 2) return;
      const dpr = canvas.width / w;
      const center = centerRef.current;
      const z = zoomRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#1c2a18";
      ctx.fillRect(0, 0, w, h);
      const nw = toLngLat(0, 0, center, z, w, h);
      const se = toLngLat(w, h, center, z, w, h);
      const a = lngLatToTile(nw.lng, nw.lat, z);
      const b = lngLatToTile(se.lng, se.lat, z);
      const x0 = Math.floor(Math.min(a.x, b.x)) - 1;
      const x1 = Math.floor(Math.max(a.x, b.x)) + 1;
      const y0 = Math.floor(Math.min(a.y, b.y)) - 1;
      const y1 = Math.floor(Math.max(a.y, b.y)) + 1;
      for (let tx = x0; tx <= x1; tx++) {
        for (let ty = y0; ty <= y1; ty++) {
          const tile = requestTile(z, tx, ty);
          if (!tile.ok) continue;
          const tnw = tileToLngLat(tx, ty, z);
          const tse = tileToLngLat(tx + 1, ty + 1, z);
          const p0 = toScreen(tnw, center, z, w, h);
          const p1 = toScreen(tse, center, z, w, h);
          ctx.drawImage(tile.img, p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
        }
      }
      const paintRing = (pts: LngLat[], fill: string, stroke: string, nameText: string) => {
        if (pts.length < 2) return;
        ctx.beginPath();
        const s0 = toScreen(pts[0], center, z, w, h);
        ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < pts.length; i++) {
          const s = toScreen(pts[i], center, z, w, h);
          ctx.lineTo(s.x, s.y);
        }
        if (pts.length >= 3) ctx.closePath();
        ctx.fillStyle = fill;
        if (pts.length >= 3) ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = stroke;
        ctx.stroke();
        if (nameText && pts.length >= 3) {
          let x = 0;
          let y = 0;
          for (const p of pts) {
            const s = toScreen(p, center, z, w, h);
            x += s.x;
            y += s.y;
          }
          ctx.font = "600 13px Barlow, sans-serif";
          ctx.fillStyle = "#f7faf6";
          ctx.textAlign = "center";
          ctx.fillText(nameText, x / pts.length, y / pts.length);
        }
      };
      for (const ring of ringsRef.current) {
        const pts = ringLngLat(ring);
        if (pts.length < 3 || !ring.closed) continue;
        paintRing(
          pts,
          ring.inJob ? "rgba(228, 184, 46, 0.28)" : "rgba(255,255,255,0.08)",
          ring.inJob ? "#f2d48a" : "rgba(255,255,255,0.7)",
          ring.name,
        );
      }
      const draft = cornersRef.current;
      if (draft.length > 0) {
        paintRing(draft, "rgba(255,255,255,0.16)", "#ffffff", "");
        draft.forEach((p, i) => {
          const s = toScreen(p, center, z, w, h);
          ctx.beginPath();
          ctx.arc(s.x, s.y, 8, 0, Math.PI * 2);
          ctx.fillStyle = "#f7faf6";
          ctx.fill();
          ctx.fillStyle = "#14210f";
          ctx.font = "700 11px Barlow, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(i + 1), s.x, s.y);
        });
      }
      const here = meRef.current;
      if (here) {
        const s = toScreen(here, center, z, w, h);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 16, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(61, 155, 255, 0.28)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(s.x, s.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = "#3d9bff";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#f7faf6";
        ctx.stroke();
      }
    };
    raf = requestAnimationFrame(draw);

    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let moved = 0;
    let last = { x: 0, y: 0 };

    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest("button")) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        wrap.setPointerCapture(e.pointerId);
      } catch {
        /* already released */
      }
      moved = 0;
      last = { x: e.clientX, y: e.clientY };
      if (pointers.size === 2) {
        const [p, q] = [...pointers.values()];
        pinch = Math.hypot(p.x - q.x, p.y - q.y);
      }
    };
    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinch > 0) {
        const [p, q] = [...pointers.values()];
        const dist = Math.hypot(p.x - q.x, p.y - q.y);
        const next = zoomRef.current + Math.log2(dist / pinch);
        zoomRef.current = Math.max(14, Math.min(19, next));
        pinch = dist;
        moved = 40;
        return;
      }
      if (pointers.size !== 1) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      moved += Math.hypot(dx, dy);
      last = { x: e.clientX, y: e.clientY };
      if (moved < 8) return;
      if (followRef.current) {
        followRef.current = false;
        setNote("Map held here. Tap Find me to jump back to you.");
      }
      const center = centerRef.current;
      const scale = mppAt(center.lat, zoomRef.current);
      const mPerLng = M_PER_DEG * Math.cos((center.lat * Math.PI) / 180);
      centerRef.current = {
        lng: center.lng - (dx * scale) / mPerLng,
        lat: center.lat + (dy * scale) / M_PER_DEG,
      };
    };
    const onUp = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      const wasTap = pointers.size === 1 && moved < 8;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!wasTap) return;
      const rect = wrap.getBoundingClientRect();
      const ll = toLngLat(e.clientX - rect.left, e.clientY - rect.top, centerRef.current, zoomRef.current, wrap.clientWidth, wrap.clientHeight);
      const next = [...cornersRef.current, ll];
      cornersRef.current = next;
      setCorners(next);
      setNote(next.length < 3 ? "Keep tapping corners." : "Save the field, or tap more corners.");
    };

    wrap.addEventListener("pointerdown", onDown);
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerup", onUp);
    wrap.addEventListener("pointercancel", onUp);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      wrap.removeEventListener("pointerdown", onDown);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerup", onUp);
      wrap.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const origin = snap.rings.find((r) => r.origin)?.origin ?? centerRef.current;
  const acres = draftArea(corners, origin);
  const jobRings = snap.rings.filter((r) => r.inJob && r.closed);

  const save = () => {
    if (cornersRef.current.length < 3) return;
    const farm = snap.rings.find((r) => r.origin)?.origin ?? centerRef.current;
    const ring: XY[] = cornersRef.current.map((c) => toLocal(farm, c.lng, c.lat));
    const id = engine.addPlannedField(name, farm, ring);
    cornersRef.current = [];
    setCorners([]);
    setName("");
    if (id && onCut) {
      setSavedId(id);
      setNote("Field saved. Begin cutting it, or outline another.");
    } else {
      setSavedId(null);
      setNote("Field saved. Tap the next field, or go back.");
    }
  };

  const undo = () => {
    const next = cornersRef.current.slice(0, -1);
    cornersRef.current = next;
    setCorners(next);
  };

  const locate = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setNote("This phone has no GPS.");
      return;
    }
    followRef.current = true;
    const here = meRef.current;
    if (here) {
      centerRef.current = here;
      zoomRef.current = 17;
      setNote("Centered on you. Tap the corners.");
    } else {
      setNote("Finding you…");
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => takeFix.current(pos),
      () => {
        if (!gotFix.current) setNote("No fix yet. Step outside, then tap Find me.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  };

  return (
    <main className="flex h-dvh flex-col bg-bg">
      <header className="flex items-center gap-3 px-4 pt-4 pb-3">
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface"
        >
          <ChevronLeft className="size-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">Outline fields</h1>
          <p className="truncate text-sm text-muted">{note}</p>
        </div>
      </header>
      <div ref={wrapRef} className="map-pinch relative min-h-0 flex-1 bg-map">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
        <p className="map-credit pointer-events-none absolute bottom-1 left-2">Imagery © Esri</p>
        <div className="absolute top-3 right-2 flex flex-col gap-2">
          <Round label="Zoom in" onClick={() => (zoomRef.current = Math.min(19, zoomRef.current + 1))}>
            <Plus />
          </Round>
          <Round label="Zoom out" onClick={() => (zoomRef.current = Math.max(14, zoomRef.current - 1))}>
            <Minus />
          </Round>
          <Round label="Find me" onClick={locate}>
            <LocateFixed />
          </Round>
        </div>
      </div>
      <section className="max-h-[46%] overflow-auto border-t border-line bg-bg px-4 pt-3 safe-b">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted">
            {corners.length} corner{corners.length === 1 ? "" : "s"}
            {acres > 0 ? " · " + areaLabel(acres, snap.units) : ""}
          </p>
          <p className="text-sm text-muted">
            {jobRings.length} in this job
            {snap.jobLeftSec != null ? " · " + leftLabel(snap.jobLeftSec) + " left" : ""}
          </p>
        </div>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Field name"
          aria-label="Field name"
          className="mt-2 h-12 w-full rounded-xl border border-line bg-surface px-3 text-base"
        />
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Btn onClick={undo} disabled={corners.length === 0}>
            Undo
          </Btn>
          <Btn
            onClick={() => {
              cornersRef.current = [];
              setCorners([]);
            }}
            disabled={corners.length === 0}
          >
            Clear
          </Btn>
          <Btn tone="green" onClick={save} disabled={corners.length < 3}>
            Save field
          </Btn>
        </div>
        {savedId && onCut && (
          <button
            type="button"
            onClick={() => onCut(savedId)}
            className="mt-2 flex h-14 w-full items-center justify-center rounded-xl bg-green text-base font-semibold text-green-ink"
          >
            Begin cutting this field
          </button>
        )}
        <p className="mt-3 text-sm text-muted">Time left uses the acres still to cut, your speed, and the cut width minus overlap.</p>
        <ul className="mt-2 grid gap-2 pb-3">
          {snap.rings.length === 0 ? (
            <li className="text-sm text-muted">No outlined fields yet.</li>
          ) : (
            snap.rings.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{r.name}</p>
                  <p className="text-sm text-muted">
                    {r.boundaryM2 != null ? areaLabel(r.boundaryM2, snap.units) : "No outline"}
                    {r.inJob && r.leftSec != null ? " · " + leftLabel(r.leftSec) : ""}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {onCut && (
                    <button
                      type="button"
                      onClick={() => onCut(r.id)}
                      className="h-12 rounded-full bg-amber px-3 text-sm font-semibold text-amber-ink"
                    >
                      {r.coveredM2 > 1 ? "Continue" : "Begin"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => engine.toggleJobField(r.id)}
                    className={
                      "h-12 shrink-0 rounded-full px-3 text-sm font-semibold " +
                      (r.inJob ? "bg-green text-green-ink" : "border border-line bg-surface-2")
                    }
                  >
                    {r.inJob ? "In job" : "Add"}
                  </button>
                </div>
              </li>
            ))
          )}
        </ul>
      </section>
    </main>
  );
}

function Round({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-bg/80 text-fg [&_svg]:size-5"
    >
      {children}
    </button>
  );
}

function Btn({
  children,
  onClick,
  disabled,
  tone = "ghost",
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "ghost" | "green";
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={
        "flex h-12 items-center justify-center rounded-xl border text-sm font-semibold disabled:opacity-40 " +
        (tone === "green" ? "border-transparent bg-green text-green-ink" : "border-line bg-surface-2 text-fg")
      }
    >
      {children}
    </button>
  );
}
