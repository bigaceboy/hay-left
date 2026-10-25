import { pointInPolygon, polygonArea, toLocal, type LngLat, type XY } from "./geo.ts";

export const JOB_IDS = ["mow", "rake", "ted", "bale", "plow", "till", "seed", "harvest"] as const;
export type JobId = (typeof JOB_IDS)[number];

export function isJobId(value: unknown): value is JobId {
  return typeof value === "string" && (JOB_IDS as readonly string[]).includes(value);
}

export type ActivityWork = {
  path: XY[][];
  coveredB64: string;
  acresM2: number;
  done: boolean;
};

export type WorkMap = Partial<Record<JobId, ActivityWork>>;

export function blankWork(): ActivityWork {
  return { path: [], coveredB64: "", acresM2: 0, done: false };
}

function copyPath(path: XY[][]): XY[][] {
  return path.map((stroke) => stroke.map((p) => ({ x: p.x, y: p.y })));
}

export function cloneWorkMap(work: WorkMap | undefined): WorkMap {
  const out: WorkMap = {};
  if (!work) return out;
  for (const job of JOB_IDS) {
    const slot = work[job];
    if (!slot) continue;
    out[job] = {
      path: copyPath(slot.path),
      coveredB64: slot.coveredB64,
      acresM2: slot.acresM2,
      done: slot.done,
    };
  }
  return out;
}

/** Coverage cells are the heavy part. A full save can drop them and keep the route. */
export function slimWork(work: WorkMap | undefined): WorkMap | undefined {
  if (!work) return work;
  const out: WorkMap = {};
  for (const job of JOB_IDS) {
    const slot = work[job];
    if (!slot) continue;
    out[job] = { path: slot.path, coveredB64: "", acresM2: slot.acresM2, done: slot.done };
  }
  return out;
}

function readPath(raw: unknown): XY[][] {
  if (!Array.isArray(raw)) return [];
  const strokes: XY[][] = [];
  for (const stroke of raw) {
    if (!Array.isArray(stroke)) continue;
    const pts: XY[] = [];
    for (const point of stroke) {
      if (!point || typeof point !== "object") continue;
      const row = point as { x?: unknown; y?: unknown };
      if (typeof row.x !== "number" || typeof row.y !== "number") continue;
      if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
      pts.push({ x: row.x, y: row.y });
    }
    if (pts.length > 0) strokes.push(pts);
  }
  return strokes;
}

function readSlot(raw: unknown): ActivityWork | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { path?: unknown; coveredB64?: unknown; acresM2?: unknown; done?: unknown };
  const path = readPath(row.path);
  const coveredB64 = typeof row.coveredB64 === "string" ? row.coveredB64 : "";
  const acresM2 = typeof row.acresM2 === "number" && Number.isFinite(row.acresM2) ? Math.max(0, row.acresM2) : 0;
  const done = row.done === true;
  if (path.length === 0 && coveredB64.length === 0 && acresM2 === 0 && !done) return null;
  return { path, coveredB64, acresM2, done };
}

function hasTrack(path: XY[][], coveredB64: string, acresM2: number): boolean {
  return path.some((stroke) => stroke.length > 0) || coveredB64.length > 0 || acresM2 > 1;
}

function uniqueJobs(raw: unknown[]): JobId[] {
  const out: JobId[] = [];
  for (const item of raw) {
    if (!isJobId(item) || out.includes(item)) continue;
    out.push(item);
  }
  return out;
}

function latestSessionJob(sessions: { job: unknown; started: unknown }[]): JobId | null {
  let best: JobId | null = null;
  let at = -Infinity;
  for (const row of sessions) {
    if (!isJobId(row.job)) continue;
    const started = typeof row.started === "number" && Number.isFinite(row.started) ? row.started : 0;
    if (started > at) {
      at = started;
      best = row.job;
    }
  }
  return best;
}

export type MigrateInput = {
  path: unknown;
  coveredB64: unknown;
  acresM2: unknown;
  work?: unknown;
  jobs?: unknown;
  /** True when the old single job list included this field. */
  inLegacyJob: boolean;
  sessions: { job: unknown; started: unknown }[];
  /** Activity selected in the save. Used when the field has no outing yet. */
  fallbackJob: JobId;
};

/**
 * Older saves keep one track per field. That track is filed under the latest
 * outing's activity, or under the selected activity when no outing was saved.
 * A field that was "in this job" joins only that selected activity.
 */
export function migrateFieldActivity(input: MigrateInput): { work: WorkMap; jobs: JobId[] } {
  const legacyPath = readPath(input.path);
  const legacyCovered = typeof input.coveredB64 === "string" ? input.coveredB64 : "";
  const legacyAcres =
    typeof input.acresM2 === "number" && Number.isFinite(input.acresM2) ? Math.max(0, input.acresM2) : 0;

  const work: WorkMap = {};
  const hadWork = Boolean(input.work && typeof input.work === "object");
  if (hadWork) {
    const row = input.work as Record<string, unknown>;
    for (const job of JOB_IDS) {
      const slot = readSlot(row[job]);
      if (slot) work[job] = slot;
    }
  } else if (hasTrack(legacyPath, legacyCovered, legacyAcres)) {
    const host = latestSessionJob(input.sessions) ?? input.fallbackJob;
    work[host] = { path: legacyPath, coveredB64: legacyCovered, acresM2: legacyAcres, done: false };
  }

  const jobs = Array.isArray(input.jobs) ? uniqueJobs(input.jobs) : input.inLegacyJob ? [input.fallbackJob] : [];
  return { work, jobs };
}

export type LocatedField = {
  id: string;
  sim?: boolean;
  unassigned?: boolean;
  farmId: string | null;
  origin: LngLat | null;
  boundary: XY[];
  boundaryClosed: boolean;
  jobs?: readonly string[];
};

/** Closed outline on this farm that contains the fix. A field already on the activity wins, then the smaller outline. */
export function fieldIdAtLngLat(
  fields: readonly LocatedField[],
  lng: number,
  lat: number,
  farmId: string | null,
  job: string,
): string | null {
  if (farmId == null || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const hits: LocatedField[] = [];
  for (const field of fields) {
    if (field.sim || field.unassigned || field.farmId !== farmId) continue;
    if (!field.origin || !field.boundaryClosed || field.boundary.length < 3) continue;
    const point = toLocal(field.origin, lng, lat);
    if (pointInPolygon(point, field.boundary)) hits.push(field);
  }
  if (hits.length === 0) return null;
  const inJob = hits.filter((field) => (field.jobs ?? []).includes(job));
  const pool = inJob.length > 0 ? inJob : hits;
  pool.sort((a, b) => polygonArea(a.boundary) - polygonArea(b.boundary) || a.id.localeCompare(b.id));
  return pool[0]?.id ?? null;
}

export type OrderedField = {
  sim?: boolean;
  order?: number | null;
  created: number;
  name: string;
};

/** Practice last. An explicit order wins. Fields that were never reordered stay in the order they were created. */
export function compareFieldOrder(a: OrderedField, b: OrderedField): number {
  if (Boolean(a.sim) !== Boolean(b.sim)) return a.sim ? 1 : -1;
  const aOrder = typeof a.order === "number" && Number.isFinite(a.order) ? a.order : null;
  const bOrder = typeof b.order === "number" && Number.isFinite(b.order) ? b.order : null;
  if (aOrder != null && bOrder != null && aOrder !== bOrder) return aOrder - bOrder;
  if ((aOrder != null) !== (bOrder != null)) return aOrder != null ? -1 : 1;
  if (a.created !== b.created) return a.created - b.created;
  return a.name.localeCompare(b.name);
}
