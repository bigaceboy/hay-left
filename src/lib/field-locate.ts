import { pointInPolygon, toLocal, type LngLat, type XY } from "./geo.ts";

/** A fix tighter than this can choose a field on its own. Looser fixes only fill the picker. */
export const GOOD_ACCURACY_M = 25;
/** Looser than this, a fix does not count acres or work time. The route uses the same limit. */
export const WORK_COUNT_ACCURACY_M = 30;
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

export type NamedFieldCheck =
  | { action: "log" }
  | { action: "wait"; meters: number | null }
  | { action: "mismatch"; meters: number | null; insideId: string | null };

/** Extra meters past the accuracy circle before a fix counts as outside the named field. */
const CLEAR_GAP_M = 20;

function accuracyOf(accuracyM: number | null): number | null {
  if (accuracyM == null || !Number.isFinite(accuracyM) || accuracyM < 0) return null;
  return accuracyM;
}

function insideNamed(point: LngLat, accuracyM: number | null, field: LocateField): boolean {
  if (!field.origin || accuracyM == null) return false;
  const hit = measureField(point, field);
  if (isCenterOnly(field)) return accuracyM <= GOOD_ACCURACY_M && hit.meters <= CENTER_REACH_M;
  if (!hit.inside) return false;
  if (accuracyM <= GOOD_ACCURACY_M) return true;
  return hit.depthM >= accuracyM;
}

function outsideNamed(point: LngLat, accuracyM: number | null, field: LocateField): boolean {
  if (!field.origin) return true;
  const hit = measureField(point, field);
  const slop = (accuracyM ?? 200) + (isCenterOnly(field) ? CENTER_REACH_M : CLEAR_GAP_M);
  if (isCenterOnly(field)) return hit.meters > slop;
  if (hit.inside) return false;
  if (!Number.isFinite(hit.meters)) return true;
  return hit.meters > slop;
}

/**
 * A named field is logged only when this fix is inside it.
 * A fix that is clearly somewhere else is a mismatch, so the track is not written there.
 */
export function namedFieldCheck(
  point: LngLat | null,
  accuracyM: number | null,
  target: LocateField,
  others: LocateField[] = [],
): NamedFieldCheck {
  const usable = point && Number.isFinite(point.lng) && Number.isFinite(point.lat) ? point : null;
  if (!usable) return { action: "wait", meters: null };
  const accuracy = accuracyOf(accuracyM);
  const hit = measureField(usable, target);
  const meters = Number.isFinite(hit.meters) ? hit.meters : null;
  if (insideNamed(usable, accuracy, target)) return { action: "log" };
  if (!outsideNamed(usable, accuracy, target)) return { action: "wait", meters };
  let insideId: string | null = null;
  for (const field of others) {
    if (field.id === target.id) continue;
    if (insideNamed(usable, accuracy, field)) {
      insideId = field.id;
      break;
    }
  }
  return { action: "mismatch", meters, insideId };
}

export type WorkCountDecision = {
  count: boolean;
  reason: "inside" | "outside" | "weak" | "none";
};

/**
 * Acres, work time, and field pace count only when this fix is inside the named field.
 * A weak fix, or a fix outside the boundary, pauses counting. The route is drawn either way.
 */
export function workCountDecision(
  point: LngLat | null,
  accuracyM: number | null,
  field: LocateField,
): WorkCountDecision {
  const usable = point && Number.isFinite(point.lng) && Number.isFinite(point.lat) ? point : null;
  if (!usable) return { count: false, reason: "none" };
  const accuracy = accuracyOf(accuracyM);
  if (accuracy == null) return { count: false, reason: "none" };
  const hit = measureField(usable, field);
  if (insideNamed(usable, accuracy, field) && accuracy <= WORK_COUNT_ACCURACY_M) {
    return { count: true, reason: "inside" };
  }
  if (!hit.inside && Number.isFinite(hit.meters) && hit.meters > 0) {
    if (accuracy > WORK_COUNT_ACCURACY_M && !outsideNamed(usable, accuracy, field)) {
      return { count: false, reason: "weak" };
    }
    return { count: false, reason: "outside" };
  }
  if (outsideNamed(usable, accuracy, field)) return { count: false, reason: "outside" };
  return { count: false, reason: "weak" };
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
