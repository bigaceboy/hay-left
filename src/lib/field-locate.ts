import { pointInPolygon, toLocal, type LngLat, type XY } from "./geo.ts";

/** A fix tighter than this can choose a field on its own. Looser fixes only fill the picker. */
export const GOOD_ACCURACY_M = 25;
/** A field saved as a pin, not an outline, matches only inside this radius. */
export const CENTER_REACH_M = 400;
/** Overlapping outlines this close in depth are a tie, so the picker asks. */
export const DEPTH_TIE_M = 8;
/** Two pins this close in distance are a tie, so the picker asks. */
export const CENTER_TIE_M = 80;
/** Fixes in a row inside the next field before the switch prompt. */
export const CROSS_FIXES = 4;

export type LocateField = {
  id: string;
  name: string;
  farmId: string | null;
  origin: LngLat | null;
  boundary: XY[];
  closed: boolean;
};

export type LocateHit = {
  id: string;
  name: string;
  farmId: string | null;
  /** 0 when the fix is inside an outline. Infinity when the field has no location. */
  meters: number;
  inside: boolean;
  depthM: number;
};

export type LocateDecision =
  | { action: "log"; field: LocateHit; reason: "inside" | "center" }
  | {
      action: "ask";
      reason: "outside" | "poor-fix" | "overlap" | "no-fix";
      highlightId: string | null;
      ranked: LocateHit[];
    };

function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function edgeDistance(p: XY, ring: XY[]): number {
  let min = Infinity;
  for (let i = 0; i < ring.length; i++) {
    min = Math.min(min, distToSegment(p, ring[i], ring[(i + 1) % ring.length]));
  }
  return min;
}

export function isCenterOnly(field: LocateField): boolean {
  return Boolean(field.origin) && !(field.closed && field.boundary.length >= 3);
}

function blankHit(field: LocateField): LocateHit {
  return {
    id: field.id,
    name: field.name,
    farmId: field.farmId,
    meters: Number.POSITIVE_INFINITY,
    inside: false,
    depthM: 0,
  };
}

export function measureField(point: LngLat, field: LocateField): LocateHit {
  if (!field.origin) return blankHit(field);
  const local = toLocal(field.origin, point.lng, point.lat);
  const ring = field.closed && field.boundary.length >= 3 ? field.boundary : null;
  if (!ring) {
    return { ...blankHit(field), meters: Math.hypot(local.x, local.y) };
  }
  if (pointInPolygon(local, ring)) {
    return { ...blankHit(field), meters: 0, inside: true, depthM: edgeDistance(local, ring) };
  }
  return { ...blankHit(field), meters: edgeDistance(local, ring) };
}

function byNear(a: LocateHit, b: LocateHit): number {
  if (a.inside !== b.inside) return a.inside ? -1 : 1;
  if (a.inside && b.inside && a.depthM !== b.depthM) return b.depthM - a.depthM;
  return a.meters - b.meters;
}

function finiteHighlight(ranked: LocateHit[]): string | null {
  return ranked.find((hit) => Number.isFinite(hit.meters))?.id ?? null;
}

/**
 * Pick the field that contains the fix.
 * An outline wins over a pin. A poor fix never logs by itself.
 */
export function locateField(point: LngLat | null, accuracyM: number | null, fields: LocateField[]): LocateDecision {
  const usable =
    point && Number.isFinite(point.lng) && Number.isFinite(point.lat) ? point : null;
  if (!usable) {
    const ranked = fields.map(blankHit);
    return { action: "ask", reason: "no-fix", highlightId: null, ranked };
  }
  const ranked = fields.map((field) => measureField(usable, field)).sort(byNear);
  const highlightId = finiteHighlight(ranked);
  const poor = accuracyM == null || !Number.isFinite(accuracyM) || accuracyM > GOOD_ACCURACY_M;
  if (poor) return { action: "ask", reason: "poor-fix", highlightId, ranked };

  const inside = ranked.filter((hit) => hit.inside);
  if (inside.length === 1) return { action: "log", field: inside[0], reason: "inside" };
  if (inside.length > 1) {
    const best = inside[0];
    const next = inside[1];
    if (best.depthM - next.depthM >= DEPTH_TIE_M) return { action: "log", field: best, reason: "inside" };
    return { action: "ask", reason: "overlap", highlightId: best.id, ranked };
  }

  const centerIds = new Set(fields.filter(isCenterOnly).map((field) => field.id));
  const centers = ranked.filter((hit) => centerIds.has(hit.id) && hit.meters <= CENTER_REACH_M);
  const nearestOutline = ranked.find((hit) => !centerIds.has(hit.id) && Number.isFinite(hit.meters));
  if (centers.length > 0) {
    const best = centers[0];
    const second = centers[1];
    const outlineCloser = Boolean(nearestOutline && nearestOutline.meters <= best.meters + 20);
    const clear = !second || best.meters + CENTER_TIE_M <= second.meters;
    if (!outlineCloser && clear) return { action: "log", field: best, reason: "center" };
  }
  return { action: "ask", reason: "outside", highlightId, ranked };
}

export function advanceCrossing(input: {
  activeId: string;
  point: LngLat;
  fields: LocateField[];
  seenInsideActive: boolean;
  streakId: string | null;
  streak: number;
  dismissedId: string | null;
}): {
  seenInsideActive: boolean;
  streakId: string | null;
  streak: number;
  dismissedId: string | null;
  raise: { id: string; name: string } | null;
  backInside: boolean;
} {
  const active = input.fields.find((field) => field.id === input.activeId);
  const activeHit = active ? measureField(input.point, active) : null;
  const inActive = Boolean(
    activeHit && (activeHit.inside || (active && isCenterOnly(active) && activeHit.meters <= CENTER_REACH_M)),
  );
  if (inActive) {
    return {
      seenInsideActive: true,
      streakId: null,
      streak: 0,
      dismissedId: null,
      raise: null,
      backInside: true,
    };
  }
  if (!input.seenInsideActive) {
    return {
      seenInsideActive: false,
      streakId: null,
      streak: 0,
      dismissedId: input.dismissedId,
      raise: null,
      backInside: false,
    };
  }
  const others = input.fields
    .filter((field) => field.id !== input.activeId)
    .map((field) => measureField(input.point, field))
    .filter((hit) => hit.inside)
    .sort((a, b) => b.depthM - a.depthM);
  if (others.length === 0) {
    return {
      seenInsideActive: true,
      streakId: null,
      streak: 0,
      dismissedId: input.dismissedId,
      raise: null,
      backInside: false,
    };
  }
  const best = others[0];
  if (input.dismissedId === best.id) {
    return {
      seenInsideActive: true,
      streakId: best.id,
      streak: 0,
      dismissedId: input.dismissedId,
      raise: null,
      backInside: false,
    };
  }
  const streak = input.streakId === best.id ? input.streak + 1 : 1;
  return {
    seenInsideActive: true,
    streakId: best.id,
    streak,
    dismissedId: input.dismissedId,
    raise: streak >= CROSS_FIXES ? { id: best.id, name: best.name } : null,
    backInside: false,
  };
}
