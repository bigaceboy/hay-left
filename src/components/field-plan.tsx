import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, LocateFixed, Minus, Plus } from "lucide-react";
import { FarmBar } from "@/components/farm-bar";
import { JobToggles, jobLabel } from "@/components/job-toggles";
import { engine, type PlanRing, type Snap } from "@/lib/engine";
import { FIELD_COLORS } from "@/lib/farms";
import { fromLocal, pointInPolygon, polygonArea, toLocal, type LngLat, type Units, type XY } from "@/lib/geo";
import { tilePatch, type TileEntry } from "@/lib/imagery";
import { geocodePlace } from "@/lib/place";

const M_PER_DEG = 111320;
const PRACTICE: LngLat = { lng: -83.2199, lat: 36.34876 };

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

function hexAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  if (!Number.isFinite(n)) return "rgba(242, 212, 138, " + alpha + ")";
  return "rgba(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ", " + alpha + ")";
}

function distToSeg(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function vertexHit(pts: { x: number; y: number }[], x: number, y: number, radius: number): number {
  let best = -1;
  let bestD = radius;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - x, pts[i].y - y);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function edgeHit(pts: { x: number; y: number }[], x: number, y: number, radius: number): number {
  let best = -1;
  let bestD = radius;
  for (let i = 0; i < pts.length; i++) {
    const d = distToSeg({ x, y }, pts[i], pts[(i + 1) % pts.length]);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function farmPoints(rings: PlanRing[]): LngLat[] {
  const points: LngLat[] = [];
  for (const ring of rings) {
    for (const point of ringLngLat(ring)) points.push(point);
  }
  return points;
}

/** Saved farm photo, or a frame around the named fields. Null when the farm has neither. */
function frameFarm(
  rings: PlanRing[],
  saved: LngLat | null,
  savedZoom: number,
): { center: LngLat; zoom: number; fromFields: boolean } | null {
  const points = farmPoints(rings);
  if (points.length > 0) {
    let lng = 0;
    let lat = 0;
    for (const point of points) {
      lng += point.lng;
      lat += point.lat;
    }
    const center = { lng: lng / points.length, lat: lat / points.length };
    const mPerLng = M_PER_DEG * Math.cos((center.lat * Math.PI) / 180);
    let maxM = 30;
    for (const point of points) {
      maxM = Math.max(maxM, Math.abs(point.lng - center.lng) * mPerLng, Math.abs(point.lat - center.lat) * M_PER_DEG);
    }
    const targetMpp = (maxM * 1.45) / 150;
    const raw = Math.log2((156543.03392 * Math.cos((center.lat * Math.PI) / 180)) / Math.max(targetMpp, 0.4));
    return { center, zoom: Math.max(14, Math.min(18, Math.round(raw))), fromFields: true };
  }
  if (saved && Number.isFinite(saved.lng) && Number.isFinite(saved.lat)) {
    const zoom = Number.isFinite(savedZoom) ? Math.max(14, Math.min(19, savedZoom)) : 16;
    return { center: { lng: saved.lng, lat: saved.lat }, zoom, fromFields: false };
  }
  return null;
}

function farmNote(frame: { fromFields: boolean } | null): string {
  if (!frame) return "Finding you…";
  return frame.fromFields
    ? "Farm fields. Drag to look around, or tap Find me."
    : "Saved view. Search a place, or tap Find me.";
}

function slug(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return s || "farm";
}

export function FieldPlan({
  snap,
  onBack,
  onCut,
  title = "Outline fields",
  followStart = false,
}: {
  snap: Snap;
  onBack: () => void;
  onCut?: (id: string) => void;
  title?: string;
  /** Open on the phone's GPS instead of the saved farm, for outlining a new place. */
  followStart?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const openingFrame = frameFarm(snap.rings, snap.farmCenter, snap.farmZoom);
  const opening = openingFrame?.center ?? snap.farmCenter ?? snap.rings.find((r) => r.origin)?.origin ?? PRACTICE;
  const centerRef = useRef<LngLat>({ lng: opening.lng, lat: opening.lat });
  const zoomRef = useRef(openingFrame?.zoom ?? (snap.farmCenter ? snap.farmZoom : 16));
  const cornersRef = useRef<LngLat[]>([]);
  const ringsRef = useRef<PlanRing[]>(snap.rings);
  const followRef = useRef(followStart || openingFrame == null);
  const gotFix = useRef(false);
  const meRef = useRef<LngLat | null>(null);
  const takeFix = useRef<(pos: GeolocationPosition) => void>(() => {});
  const selectedRef = useRef<string | null>(null);
  const editRingRef = useRef<LngLat[] | null>(null);
  const vertexRef = useRef<number | null>(null);
  const seenFarm = useRef(snap.activeFarmId);
  const [corners, setCorners] = useState<LngLat[]>([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState(followStart ? "Finding you…" : farmNote(openingFrame));
  const [pinned, setPinned] = useState(followStart ? "" : openingFrame && snap.activeFarmId ? snap.activeFarmId : "");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editRing, setEditRing] = useState<LngLat[] | null>(null);
  const [vertex, setVertex] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [armDelete, setArmDelete] = useState(false);

  const rememberRef = useRef<() => void>(() => {});
  const commitRef = useRef<() => void>(() => {});
  const selectRef = useRef<(id: string | null, ring: LngLat[] | null, keepSaved?: boolean) => void>(() => {});
  const paintRef = useRef<(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, credit: boolean) => void>(() => {});

  const viewTimer = useRef(0);
  const rememberView = () => {
    window.clearTimeout(viewTimer.current);
    viewTimer.current = window.setTimeout(() => {
      viewTimer.current = 0;
      engine.setFarmView({ lng: centerRef.current.lng, lat: centerRef.current.lat }, zoomRef.current);
    }, 700);
  };
  rememberRef.current = rememberView;

  const selectField = (id: string | null, ring: LngLat[] | null, keepSaved = false) => {
    selectedRef.current = id;
    editRingRef.current = ring;
    vertexRef.current = null;
    setSelectedId(id);
    setEditRing(ring);
    setVertex(null);
    setArmDelete(false);
    if (!keepSaved) setSavedId(null);
    if (id) {
      cornersRef.current = [];
      setCorners([]);
      const found = ringsRef.current.find((item) => item.id === id);
      if (found) setEditName(found.name);
      setNote("Drag a corner. Tap a side to add a point.");
    }
  };
  selectRef.current = selectField;

  commitRef.current = () => {
    const id = selectedRef.current;
    const ll = editRingRef.current;
    const ring = ringsRef.current.find((item) => item.id === id);
    if (!id || !ll || ll.length < 3 || !ring?.origin) return;
    const local: XY[] = ll.map((p) => toLocal(ring.origin as LngLat, p.lng, p.lat));
    engine.updateFieldRing(id, local);
    ringsRef.current = engine.snap().rings;
  };

  useEffect(() => {
    ringsRef.current = snap.rings;
  }, [snap.rings]);

  useEffect(() => {
    if (!selectedId) return;
    const ring = snap.rings.find((item) => item.id === selectedId);
    if (ring) setEditName(ring.name);
  }, [selectedId]);

  useEffect(() => {
    if (seenFarm.current === snap.activeFarmId) return;
    seenFarm.current = snap.activeFarmId;
    cornersRef.current = [];
    setCorners([]);
    selectedRef.current = null;
    editRingRef.current = null;
    vertexRef.current = null;
    setSelectedId(null);
    setEditRing(null);
    setVertex(null);
    setSavedId(null);
    setArmDelete(false);
    setPinned(snap.activeFarmId ?? "");
    const frame = frameFarm(snap.rings, snap.farmCenter, snap.farmZoom);
    if (frame) {
      centerRef.current = frame.center;
      zoomRef.current = frame.zoom;
      followRef.current = false;
      setNote(farmNote(frame));
    } else {
      followRef.current = true;
      setPinned("");
      setNote("Finding you…");
    }
  }, [snap.activeFarmId]);

  useEffect(() => {
    if (!pinned || pinned !== snap.activeFarmId || !snap.farmCenter || !followRef.current) return;
    if (meRef.current && movedMeters(snap.farmCenter, meRef.current) < 30) return;
    centerRef.current = { lng: snap.farmCenter.lng, lat: snap.farmCenter.lat };
    zoomRef.current = snap.farmZoom;
    followRef.current = false;
    setNote("Saved view. Search a place, or tap Find me.");
  }, [pinned, snap.activeFarmId, snap.farmCenter, snap.farmZoom]);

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

  useEffect(() => {
    if (selectedId && !snap.rings.some((ring) => ring.id === selectedId)) {
      selectedRef.current = null;
      editRingRef.current = null;
      vertexRef.current = null;
      setSelectedId(null);
      setEditRing(null);
      setVertex(null);
    }
  }, [snap.rings, selectedId]);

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
      if (followRef.current) setNote("This phone has no GPS. Drag the photo, then tap the corners.");
      return;
    }
    if (followRef.current) setNote("Finding you…");
    const watch = navigator.geolocation.watchPosition(
      (pos) => takeFix.current(pos),
      () => {
        if (!gotFix.current && followRef.current) setNote("No fix yet. Step outside, then tap Find me.");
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

  paintRef.current = (ctx, w, h, dpr, credit) => {
    const center = centerRef.current;
    const z = zoomRef.current;
    const tileZ = Math.max(14, Math.min(19, Math.round(z)));
    const units = snap.units;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#1c2a18";
    ctx.fillRect(0, 0, w, h);
    const nw = toLngLat(0, 0, center, z, w, h);
    const se = toLngLat(w, h, center, z, w, h);
    const a = lngLatToTile(nw.lng, nw.lat, tileZ);
    const b = lngLatToTile(se.lng, se.lat, tileZ);
    const x0 = Math.floor(Math.min(a.x, b.x)) - 1;
    const x1 = Math.floor(Math.max(a.x, b.x)) + 1;
    const y0 = Math.floor(Math.min(a.y, b.y)) - 1;
    const y1 = Math.floor(Math.max(a.y, b.y)) + 1;
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        const tile = tilePatch(tileCache, 80, tileZ, tx, ty);
        if (!tile) continue;
        const tnw = tileToLngLat(tx, ty, tileZ);
        const tse = tileToLngLat(tx + 1, ty + 1, tileZ);
        const p0 = toScreen(tnw, center, z, w, h);
        const p1 = toScreen(tse, center, z, w, h);
        ctx.drawImage(tile.img, tile.sx, tile.sy, tile.sw, tile.sh, p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
      }
    }
    const textAt = (line: string, sub: string, x: number, y: number) => {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(20, 33, 15, 0.8)";
      ctx.fillStyle = "#f7faf6";
      ctx.font = "600 14px Barlow, sans-serif";
      ctx.strokeText(line, x, y - (sub ? 8 : 0));
      ctx.fillText(line, x, y - (sub ? 8 : 0));
      if (!sub) return;
      ctx.font = "600 12px Barlow, sans-serif";
      ctx.strokeText(sub, x, y + 10);
      ctx.fillText(sub, x, y + 10);
    };
    const paintRing = (pts: LngLat[], color: string, title: string, acres: string, selected: boolean) => {
      if (pts.length < 2) return;
      ctx.beginPath();
      const s0 = toScreen(pts[0], center, z, w, h);
      ctx.moveTo(s0.x, s0.y);
      for (let i = 1; i < pts.length; i++) {
        const s = toScreen(pts[i], center, z, w, h);
        ctx.lineTo(s.x, s.y);
      }
      if (pts.length >= 3) ctx.closePath();
      ctx.fillStyle = hexAlpha(color, selected ? 0.38 : 0.24);
      if (pts.length >= 3) ctx.fill();
      if (selected) {
        ctx.lineWidth = 7;
        ctx.strokeStyle = "rgba(247, 250, 246, 0.9)";
        ctx.stroke();
      }
      ctx.lineWidth = selected ? 3 : 2.5;
      ctx.strokeStyle = color;
      ctx.stroke();
      if (title && pts.length >= 3) {
        let x = 0;
        let y = 0;
        for (const p of pts) {
          const s = toScreen(p, center, z, w, h);
          x += s.x;
          y += s.y;
        }
        textAt(title, acres, x / pts.length, y / pts.length);
      }
    };
    for (const ring of ringsRef.current) {
      const editing = ring.id === selectedRef.current && (editRingRef.current?.length ?? 0) >= 3;
      const pts = editing ? (editRingRef.current as LngLat[]) : ringLngLat(ring);
      if (pts.length < 3 || (!ring.closed && !editing)) continue;
      const m2 = editing ? draftArea(pts, pts[0]) : (ring.boundaryM2 ?? 0);
      paintRing(pts, ring.color || FIELD_COLORS[0], ring.name, m2 > 0 ? areaLabel(m2, units) : "", editing);
      if (!editing) continue;
      pts.forEach((p, i) => {
        const s = toScreen(p, center, z, w, h);
        ctx.beginPath();
        ctx.arc(s.x, s.y, i === vertexRef.current ? 11 : 8, 0, Math.PI * 2);
        ctx.fillStyle = "#f7faf6";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = ring.color || FIELD_COLORS[0];
        ctx.stroke();
        ctx.fillStyle = "#14210f";
        ctx.font = "700 11px Barlow, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), s.x, s.y);
      });
    }
    const draft = cornersRef.current;
    if (draft.length > 0) {
      paintRing(draft, "#f7faf6", "", "", false);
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
    if (credit) {
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.font = "600 14px Barlow, sans-serif";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(20, 33, 15, 0.75)";
      ctx.strokeText("Imagery © Esri", 12, h - 10);
      ctx.fillStyle = "#f7faf6";
      ctx.fillText("Imagery © Esri", 12, h - 10);
    }
  };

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
      paintRef.current(ctx, w, h, canvas.width / w, false);
    };
    raf = requestAnimationFrame(draw);

    const pointers = new Map<number, { x: number; y: number }>();
    const drag = { kind: "pan" as "pan" | "vertex", index: 0, dirty: false };
    let pinch = 0;
    let moved = 0;
    let last = { x: 0, y: 0 };

    const localOf = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const llOf = (x: number, y: number) =>
      toLngLat(x, y, centerRef.current, zoomRef.current, wrap.clientWidth, wrap.clientHeight);
    const fieldAt = (x: number, y: number): PlanRing | null => {
      const list = ringsRef.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const ring = list[i];
        if (!ring.closed || !ring.origin || ring.boundary.length < 3) continue;
        const pts = ringLngLat(ring).map((p) => toScreen(p, centerRef.current, zoomRef.current, wrap.clientWidth, wrap.clientHeight));
        if (pointInPolygon({ x, y }, pts)) return ring;
        if (edgeHit(pts, x, y, 18) >= 0) return ring;
      }
      return null;
    };
    const addCorner = (ll: LngLat) => {
      const next = [...cornersRef.current, ll];
      cornersRef.current = next;
      setCorners(next);
      setNote(next.length < 3 ? "Keep tapping corners." : "Save the field, or tap more corners.");
    };

    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest("button, input, select, textarea, form")) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        wrap.setPointerCapture(e.pointerId);
      } catch {
        /* already released */
      }
      moved = 0;
      last = { x: e.clientX, y: e.clientY };
      drag.kind = "pan";
      drag.dirty = false;
      if (pointers.size === 2) {
        const [p, q] = [...pointers.values()];
        pinch = Math.hypot(p.x - q.x, p.y - q.y);
        return;
      }
      if (cornersRef.current.length > 0 || !selectedRef.current || !editRingRef.current) return;
      const local = localOf(e);
      const screens = editRingRef.current.map((p) =>
        toScreen(p, centerRef.current, zoomRef.current, wrap.clientWidth, wrap.clientHeight),
      );
      const v = vertexHit(screens, local.x, local.y, 22);
      if (v >= 0) {
        drag.kind = "vertex";
        drag.index = v;
        vertexRef.current = v;
        setVertex(v);
        return;
      }
      const edge = edgeHit(screens, local.x, local.y, 16);
      if (edge >= 0) {
        const ll = llOf(local.x, local.y);
        const next = editRingRef.current.slice();
        next.splice(edge + 1, 0, ll);
        editRingRef.current = next;
        setEditRing(next);
        drag.kind = "vertex";
        drag.index = edge + 1;
        drag.dirty = true;
        vertexRef.current = edge + 1;
        setVertex(edge + 1);
      }
    };
    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinch > 0) {
        if (drag.kind === "vertex" && drag.dirty) commitRef.current();
        drag.kind = "pan";
        const [p, q] = [...pointers.values()];
        const dist = Math.hypot(p.x - q.x, p.y - q.y);
        zoomRef.current = Math.max(14, Math.min(19, zoomRef.current + Math.log2(dist / pinch)));
        pinch = dist;
        moved = 40;
        followRef.current = false;
        return;
      }
      if (pointers.size !== 1) return;
      if (drag.kind === "vertex" && editRingRef.current) {
        const local = localOf(e);
        const next = editRingRef.current.slice();
        next[drag.index] = llOf(local.x, local.y);
        editRingRef.current = next;
        drag.dirty = true;
        moved = 40;
        setEditRing(next);
        return;
      }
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
      const wasVertex = drag.kind === "vertex";
      const dirty = drag.dirty;
      const wasTap = pointers.size === 1 && moved < 8 && !wasVertex;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (wasVertex) {
        drag.kind = "pan";
        drag.dirty = false;
        if (dirty) commitRef.current();
        return;
      }
      if (pointers.size === 0 && moved >= 8) rememberRef.current();
      if (!wasTap) return;
      const local = localOf(e);
      if (cornersRef.current.length > 0) {
        addCorner(llOf(local.x, local.y));
        return;
      }
      const hit = fieldAt(local.x, local.y);
      if (hit) {
        selectRef.current(hit.id, ringLngLat(hit));
        return;
      }
      if (selectedRef.current) return;
      addCorner(llOf(local.x, local.y));
    };
    const onWheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest("input, button, select, textarea")) return;
      e.preventDefault();
      const local = { x: e.clientX - wrap.getBoundingClientRect().left, y: e.clientY - wrap.getBoundingClientRect().top };
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      const before = toLngLat(local.x, local.y, centerRef.current, zoomRef.current, w, h);
      const step = e.deltaY > 0 ? -0.4 : 0.4;
      zoomRef.current = Math.max(14, Math.min(19, zoomRef.current + step));
      const after = toLngLat(local.x, local.y, centerRef.current, zoomRef.current, w, h);
      centerRef.current = {
        lng: centerRef.current.lng + (before.lng - after.lng),
        lat: centerRef.current.lat + (before.lat - after.lat),
      };
      followRef.current = false;
      rememberRef.current();
    };

    const onTouchGuard = (e: TouchEvent) => {
      if (e.target instanceof Element && e.target.closest("button, input, select, textarea, form")) return;
      if (e.cancelable) e.preventDefault();
    };
    wrap.addEventListener("pointerdown", onDown);
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerup", onUp);
    wrap.addEventListener("pointercancel", onUp);
    wrap.addEventListener("touchstart", onTouchGuard, { passive: false });
    wrap.addEventListener("touchmove", onTouchGuard, { passive: false });
    wrap.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      wrap.removeEventListener("pointerdown", onDown);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerup", onUp);
      wrap.removeEventListener("pointercancel", onUp);
      wrap.removeEventListener("touchstart", onTouchGuard);
      wrap.removeEventListener("touchmove", onTouchGuard);
      wrap.removeEventListener("wheel", onWheel);
    };
  }, []);

  const draftM2 = corners.length >= 3 ? draftArea(corners, corners[0]) : 0;
  const editM2 = editRing && editRing.length >= 3 ? draftArea(editRing, editRing[0]) : 0;
  const shownM2 = corners.length >= 3 ? draftM2 : editM2;
  const jobRings = snap.rings.filter((r) => r.inJob && r.closed);
  const selected = snap.rings.find((ring) => ring.id === selectedId) ?? null;

  const save = () => {
    if (cornersRef.current.length < 3) return;
    const pts = cornersRef.current;
    let lng = 0;
    let lat = 0;
    for (const p of pts) {
      lng += p.lng;
      lat += p.lat;
    }
    const origin = { lng: lng / pts.length, lat: lat / pts.length };
    const ring: XY[] = pts.map((c) => toLocal(origin, c.lng, c.lat));
    const id = engine.addPlannedField(name, origin, ring);
    cornersRef.current = [];
    setCorners([]);
    setName("");
    if (!id) return;
    ringsRef.current = engine.snap().rings;
    if (name.trim()) setEditName(name.trim());
    selectField(id, pts.slice(), true);
    setSavedId(id);
    setNote("Field saved. Drag a corner to adjust it, or outline another.");
  };

  const beginOutline = () => {
    selectedRef.current = null;
    editRingRef.current = null;
    vertexRef.current = null;
    setSelectedId(null);
    setEditRing(null);
    setVertex(null);
    setSavedId(null);
    setArmDelete(false);
    cornersRef.current = [];
    setCorners([]);
    setNote("Tap the corners of the new field.");
  };

  const focusRing = (ring: PlanRing) => {
    const ll = ringLngLat(ring);
    selectField(ring.id, ll);
    if (ll.length === 0) return;
    let lng = 0;
    let lat = 0;
    for (const p of ll) {
      lng += p.lng;
      lat += p.lat;
    }
    centerRef.current = { lng: lng / ll.length, lat: lat / ll.length };
    followRef.current = false;
    rememberView();
  };

  const removePoint = () => {
    const ring = editRingRef.current;
    const index = vertexRef.current;
    if (!ring || index == null || ring.length <= 3) return;
    const next = ring.filter((_, i) => i !== index);
    editRingRef.current = next;
    vertexRef.current = null;
    setEditRing(next);
    setVertex(null);
    commitRef.current();
  };

  const showFarm = () => {
    const next = engine.snap();
    const frame = frameFarm(next.rings, next.farmCenter, next.farmZoom);
    followRef.current = false;
    setPinned(next.activeFarmId ?? "");
    if (!frame) {
      setNote("This farm has no saved view yet.");
      return;
    }
    centerRef.current = frame.center;
    zoomRef.current = frame.zoom;
    setNote(farmNote(frame));
  };

  const locate = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setNote("This phone has no GPS.");
      return;
    }
    followRef.current = true;
    const here = meRef.current;
    if (here) {
      centerRef.current = { lng: here.lng, lat: here.lat };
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

  const searchPlace = async () => {
    setSearching(true);
    setNote("Searching…");
    const hit = await geocodePlace(query);
    setSearching(false);
    if (!hit) {
      setNote("No place found. Try a town, or coordinates like 36.35, -83.22.");
      return;
    }
    centerRef.current = { lng: hit.lng, lat: hit.lat };
    zoomRef.current = 16;
    followRef.current = false;
    engine.setFarmView(centerRef.current, 16);
    setNote(hit.label);
  };

  const download = (kind: "png" | "jpeg") => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const cssW = wrap.clientWidth;
    const cssH = wrap.clientHeight;
    if (cssW < 2 || cssH < 2) return;
    const scale = Math.max(2, Math.min(window.devicePixelRatio || 1, 2.5));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(cssW * scale));
    canvas.height = Math.max(1, Math.floor(cssH * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    try {
      paintRef.current(ctx, cssW, cssH, canvas.width / cssW, true);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            setNote("Could not save the picture.");
            return;
          }
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = slug(snap.activeFarmName || "farm") + "-map." + (kind === "jpeg" ? "jpg" : "png");
          a.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 4000);
          setNote(kind === "jpeg" ? "Saved a JPG of this view." : "Saved a PNG of this view.");
        },
        kind === "jpeg" ? "image/jpeg" : "image/png",
        0.92,
      );
    } catch {
      setNote("Could not save the picture.");
    }
  };

  const zoomBy = (delta: number) => {
    zoomRef.current = Math.max(14, Math.min(19, zoomRef.current + delta));
    followRef.current = false;
    rememberView();
  };

  return (
    <main className="flex h-dvh flex-col bg-bg">
      <header className="px-4 pt-4 pb-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Back"
            onClick={onBack}
            className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface"
          >
            <ChevronLeft className="size-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">{title}</h1>
            <p className="truncate text-sm text-muted">{note}</p>
          </div>
        </div>
        <FarmBar
          snap={snap}
          className="mt-3"
          compact
          hereLabel="Where I am"
          selectedId={pinned}
          onShowFarm={showFarm}
          onPick={(id) => {
            setPinned(id);
            if (!id) {
              followRef.current = true;
              const here = meRef.current;
              if (here) {
                centerRef.current = { lng: here.lng, lat: here.lat };
                if (zoomRef.current < 17) zoomRef.current = 17;
                setNote("Centered on you. Tap the corners.");
              } else {
                setNote("Finding you…");
              }
              return;
            }
            const next = engine.snap();
            const frame = frameFarm(next.rings, next.farmCenter, next.farmZoom);
            if (next.activeFarmId === id && frame) {
              centerRef.current = frame.center;
              zoomRef.current = frame.zoom;
              followRef.current = false;
              setNote(farmNote(frame));
              return;
            }
            followRef.current = true;
            setNote("Finding you…");
          }}
        />
        {pinned === "" && snap.activeFarmName && (
          <p className="mt-2 text-sm text-muted">{"Outlines save on " + snap.activeFarmName + "."}</p>
        )}
      </header>
      <form
        className="mx-4 mb-2 flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void searchPlace();
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Address, town, or coordinates"
          aria-label="Search the map"
          className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-base"
        />
        <button
          type="submit"
          disabled={searching || query.trim().length === 0}
          className="h-10 shrink-0 rounded-xl border border-line bg-surface px-2.5 text-sm font-semibold disabled:opacity-40"
        >
          Search
        </button>
        <button
          type="button"
          aria-label="Download map as PNG"
          onClick={() => download("png")}
          className="h-10 shrink-0 rounded-xl border border-line bg-surface px-2.5 text-sm font-semibold"
        >
          PNG
        </button>
        <button
          type="button"
          aria-label="Download map as JPG"
          onClick={() => download("jpeg")}
          className="h-10 shrink-0 rounded-xl border border-line bg-surface px-2.5 text-sm font-semibold"
        >
          JPG
        </button>
      </form>
      <div ref={wrapRef} className="map-pinch relative min-h-0 flex-1 touch-none bg-map">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
        <p className="map-credit pointer-events-none absolute bottom-1 left-2">Imagery © Esri</p>
        <div className="absolute top-3 right-2 flex flex-col gap-2">
          <Round label="Zoom in" onClick={() => zoomBy(1)}>
            <Plus />
          </Round>
          <Round label="Zoom out" onClick={() => zoomBy(-1)}>
            <Minus />
          </Round>
          <Round label="Find me" onClick={locate}>
            <LocateFixed />
          </Round>
        </div>
      </div>
      <section className="max-h-[32%] overflow-auto border-t border-line bg-bg px-4 pt-3 safe-b">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted">
            {corners.length > 0
              ? corners.length + " corner" + (corners.length === 1 ? "" : "s") + (shownM2 > 0 ? " · " + areaLabel(shownM2, snap.units) : "")
              : selected
                ? (editRing?.length ?? 0) + " corners" + (shownM2 > 0 ? " · " + areaLabel(shownM2, snap.units) : "")
                : "Tap a field, or start an outline"}
          </p>
          <p className="text-sm text-muted">
            {jobRings.length + " in " + jobLabel(snap.job)}
            {snap.jobLeftSec != null ? " · " + leftLabel(snap.jobLeftSec) + " left" : ""}
          </p>
        </div>
        {corners.length > 0 ? (
          <>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Field name"
              aria-label="Field name"
              className="mt-2 h-12 w-full rounded-xl border border-line bg-surface px-3 text-base"
            />
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Btn
                onClick={() => {
                  const next = cornersRef.current.slice(0, -1);
                  cornersRef.current = next;
                  setCorners(next);
                }}
                disabled={corners.length === 0}
              >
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
          </>
        ) : selected ? (
          <>
            <input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              onBlur={(e) => engine.renameField(selected.id, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              aria-label="Rename field"
              className="mt-2 h-12 w-full rounded-xl border border-line bg-surface px-3 text-base"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              {FIELD_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={"Field color " + color}
                  onClick={() => engine.setFieldColor(selected.id, color)}
                  className="h-9 w-9 rounded-full border-2"
                  style={{ background: color, borderColor: selected.color === color ? "#f7faf6" : "transparent" }}
                />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Btn onClick={removePoint} disabled={vertex == null || (editRing?.length ?? 0) <= 3}>
                Remove point
              </Btn>
              {armDelete ? (
                <Btn
                  onClick={() => {
                    if (snap.running && snap.source === "gps" && snap.fieldId === selected.id) {
                      setNote("End the GPS run before deleting this field.");
                      setArmDelete(false);
                      return;
                    }
                    engine.deleteField(selected.id);
                    setArmDelete(false);
                  }}
                >
                  Delete field
                </Btn>
              ) : (
                <Btn onClick={() => setArmDelete(true)}>Delete</Btn>
              )}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Btn onClick={beginOutline}>New outline</Btn>
              <Btn
                onClick={() => {
                  selectedRef.current = null;
                  editRingRef.current = null;
                  vertexRef.current = null;
                  setSelectedId(null);
                  setEditRing(null);
                  setVertex(null);
                  setNote("Tap a field, or tap the map to start an outline.");
                }}
              >
                Done
              </Btn>
            </div>
          </>
        ) : (
          <div className="mt-2">
            <Btn tone="green" onClick={beginOutline}>
              New outline
            </Btn>
          </div>
        )}
        {savedId && onCut && (
          <button
            type="button"
            onClick={() => onCut(savedId)}
            className="mt-2 flex h-14 w-full items-center justify-center rounded-xl bg-green text-base font-semibold text-green-ink"
          >
            Begin cutting this field
          </button>
        )}
        <ul className="mt-3 grid gap-2 pb-3">
          {snap.rings.length === 0 ? (
            <li className="text-sm text-muted">No outlined fields on this farm yet.</li>
          ) : (
            snap.rings.map((r) => {
              const jobs = snap.fields.find((field) => field.id === r.id)?.jobs ?? [];
              return (
              <li
                key={r.id}
                className="rounded-xl border border-line bg-surface px-3 py-2"
                style={{ borderColor: selectedId === r.id ? r.color : undefined }}
              >
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => focusRing(r)} className="min-w-0 flex-1 text-left">
                    <p className="truncate font-semibold">
                      <span className="mr-2 inline-block size-2.5 rounded-full align-middle" style={{ background: r.color }} />
                      {r.name}
                    </p>
                    <p className="text-sm text-muted">
                      {r.boundaryM2 != null ? areaLabel(r.boundaryM2, snap.units) : "No outline"}
                      {r.inJob && r.leftSec != null ? " · " + leftLabel(r.leftSec) : ""}
                    </p>
                  </button>
                  {onCut && (
                    <button
                      type="button"
                      onClick={() => onCut(r.id)}
                      className="h-10 shrink-0 rounded-full bg-amber px-3 text-sm font-semibold text-amber-ink"
                    >
                      {r.coveredM2 > 1 ? "Continue" : "Begin"}
                    </button>
                  )}
                </div>
                <div className="mt-2">
                  <JobToggles fieldId={r.id} jobs={jobs} />
                </div>
              </li>
              );
            })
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
        "flex h-12 w-full items-center justify-center rounded-xl border text-sm font-semibold disabled:opacity-40 " +
        (tone === "green" ? "border-transparent bg-green text-green-ink" : "border-line bg-surface-2 text-fg")
      }
    >
      {children}
    </button>
  );
}
