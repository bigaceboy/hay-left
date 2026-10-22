export const M_PER_FT = 0.3048;
export const FT_PER_M = 3.280839895;
export const M2_PER_ACRE = 4046.8564224;
export const M2_PER_HA = 10000;
export const M_PER_DEG_LAT = 111320;
export const CELL_M = 1;

export type XY = { x: number; y: number };
export type LngLat = { lng: number; lat: number };
export type Units = "us" | "metric";

export type AbLine = {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  ux: number;
  uy: number;
  px: number;
  py: number;
  nudge: number;
};

export function wrapAngle(a: number): number {
  const t = (a + Math.PI) % (Math.PI * 2);
  const n = t < 0 ? t + Math.PI * 2 : t;
  return n - Math.PI;
}

/**
 * Heading along a GPS segment. 0 is north and positive is toward east,
 * matching x += sin(heading) and y += cos(heading).
 * A move under 2 m returns null so a parked fix does not spin the tractor.
 */
export function nextTravelHeading(current: number, dx: number, dy: number): number | null {
  const dist = Math.hypot(dx, dy);
  if (!(dist >= 2)) return null;
  const course = Math.atan2(dx, dy);
  const gain = dist >= 8 ? 0.85 : 0.62;
  return wrapAngle(current + wrapAngle(course - current) * gain);
}

/**
 * Direction of one GPS chord. 0 is north and positive is toward east.
 * A chord under minM returns null so a jittery parked fix does not spin the tractor.
 */
export function travelCourse(dx: number, dy: number, minM = 2.5): number | null {
  if (!(Math.hypot(dx, dy) >= minM)) return null;
  return Math.atan2(dx, dy);
}

/** World-meter camera shift that keeps the ground under a moving finger. */
export function panForFinger(
  panX: number,
  panY: number,
  dx: number,
  dy: number,
  ppm: number,
  rot: number,
): { x: number; y: number } {
  if (!(ppm > 0)) return { x: panX, y: panY };
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return {
    x: panX + (-dx * cos + dy * sin) / ppm,
    y: panY + (dx * sin + dy * cos) / ppm,
  };
}

/**
 * GPS Progress keeps the photo and the outline locked together.
 * Until the farmer pans, the camera sits on the tractor instead of the field center.
 * A saved review keeps the field center. Pan is applied by the caller.
 */
export function progressCameraTarget(input: {
  progress: boolean;
  review: boolean;
  hasFix: boolean;
  tractor: XY;
  anchor: XY | null;
  fieldCenter: XY | null;
}): XY {
  if (!input.progress || input.review) {
    if (input.fieldCenter) return input.fieldCenter;
    return input.tractor;
  }
  if (input.anchor) return input.anchor;
  if (input.hasFix) return input.tractor;
  if (input.fieldCenter) return input.fieldCenter;
  return input.tractor;
}

export function toLocal(origin: LngLat, lng: number, lat: number): XY {
  const mPerLng = M_PER_DEG_LAT * Math.cos((origin.lat * Math.PI) / 180);
  return {
    x: (lng - origin.lng) * mPerLng,
    y: (lat - origin.lat) * M_PER_DEG_LAT,
  };
}

export function fromLocal(origin: LngLat, x: number, y: number): LngLat {
  const mPerLng = M_PER_DEG_LAT * Math.cos((origin.lat * Math.PI) / 180);
  return {
    lng: origin.lng + x / mPerLng,
    lat: origin.lat + y / M_PER_DEG_LAT,
  };
}

export function makeAb(a: XY, b: XY, nudge = 0): AbLine | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 8) return null;
  const ux = dx / len;
  const uy = dy / len;
  return {
    ax: a.x,
    ay: a.y,
    bx: b.x,
    by: b.y,
    ux,
    uy,
    px: -uy,
    py: ux,
    nudge,
  };
}

/** Positive = left of the nudged AB line. */
export function crossTrack(ab: AbLine, p: XY): number {
  return (p.x - ab.ax) * ab.px + (p.y - ab.ay) * ab.py - ab.nudge;
}

export function alongTrack(ab: AbLine, p: XY): number {
  return (p.x - ab.ax) * ab.ux + (p.y - ab.ay) * ab.uy;
}

export function nearestSwath(cross: number, spacing: number): { n: number; err: number } {
  if (spacing <= 0.2) return { n: 0, err: cross };
  const n = Math.round(cross / spacing);
  return { n, err: cross - n * spacing };
}

export function polygonArea(pts: XY[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    a += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(a) / 2;
}

export function pointInPolygon(p: XY, ring: XY[]): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i].y;
    const yj = ring[j].y;
    const xi = ring[i].x;
    const xj = ring[j].x;
    const crosses = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function polylineLength(pts: XY[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return d;
}

export function cellsAcross(halfW: number): number {
  const lim = Math.ceil(halfW / CELL_M);
  let n = 0;
  for (let k = -lim; k <= lim; k++) {
    if (Math.abs(k * CELL_M) <= halfW) n++;
  }
  return Math.max(1, n);
}

export function acreScale(widthM: number): number {
  const half = widthM / 2;
  return widthM / (cellsAcross(half) * CELL_M);
}

/** Paint the swath between two implement positions into a 1 m grid.
 * `recent` is the cells touched by the previous stamp; they are replaced
 * with this stamp. Shared edge cells are not counted as overlap.
 */
export function stampSwath(
  covered: Set<string>,
  overlapKeys: Set<string>,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  halfW: number,
  recent: Set<string>,
): { added: number; overlap: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.05 || halfW <= 0) return { added: 0, overlap: 0 };
  const prev = new Set(recent);
  recent.clear();
  const steps = Math.max(1, Math.ceil(len / 0.5));
  const px = -dy / len;
  const py = dx / len;
  const lateral = Math.ceil(halfW / CELL_M);
  let added = 0;
  let overlap = 0;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = ax + dx * t;
    const y = ay + dy * t;
    for (let k = -lateral; k <= lateral; k++) {
      const d = k * CELL_M;
      if (Math.abs(d) > halfW) continue;
      const key = Math.round(x + px * d) + "," + Math.round(y + py * d);
      if (recent.has(key)) continue;
      recent.add(key);
      if (!covered.has(key)) {
        covered.add(key);
        added++;
      } else if (!prev.has(key) && !overlapKeys.has(key)) {
        overlapKeys.add(key);
        overlap++;
      }
    }
  }
  return { added, overlap };
}

export function cellKey(x: number, y: number): string {
  return Math.round(x) + "," + Math.round(y);
}

export function packCells(cells: Set<string>): string {
  if (cells.size === 0) return "";
  const buf = new Int16Array(cells.size * 2);
  let i = 0;
  for (const k of cells) {
    const cut = k.indexOf(",");
    const x = Number(k.slice(0, cut));
    const y = Number(k.slice(cut + 1));
    if (x > 32767 || x < -32768 || y > 32767 || y < -32768) continue;
    buf[i++] = x;
    buf[i++] = y;
  }
  const used = buf.subarray(0, i);
  const bytes = new Uint8Array(used.buffer, used.byteOffset, used.byteLength);
  let bin = "";
  const chunk = 0x8000;
  for (let p = 0; p < bytes.length; p += chunk) {
    bin += String.fromCharCode(...bytes.subarray(p, p + chunk));
  }
  return btoa(bin);
}

export function unpackCells(b64: string): Set<string> {
  const set = new Set<string>();
  if (!b64) return set;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) & 255;
  const view = new DataView(bytes.buffer);
  for (let i = 0; i + 3 < bytes.length; i += 4) {
    set.add(view.getInt16(i, true) + "," + view.getInt16(i + 2, true));
  }
  return set;
}

export function mpsToMph(mps: number): number {
  return mps * 2.2369362921;
}

export function mpsToKmh(mps: number): number {
  return mps * 3.6;
}

export function areaOf(m2: number, units: Units): { value: number; unit: string } {
  if (units === "us") return { value: m2 / M2_PER_ACRE, unit: "ac" };
  return { value: m2 / M2_PER_HA, unit: "ha" };
}

export function lengthOf(m: number, units: Units): { value: number; unit: string } {
  if (units === "us") return { value: m * FT_PER_M, unit: "ft" };
  return { value: m, unit: "m" };
}
