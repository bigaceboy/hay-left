import {
  CELL_M,
  FT_PER_M,
  M2_PER_ACRE,
  M_PER_FT,
  acreScale,
  alongTrack,
  areaOf,
  crossTrack,
  fromLocal,
  lengthOf,
  makeAb,
  mpsToKmh,
  mpsToMph,
  nearestSwath,
  packCells,
  polygonArea,
  polylineLength,
  pointInPolygon,
  stampSwath,
  travelCourse,
  toLocal,
  unpackCells,
  wrapAngle,
  type AbLine,
  type LngLat,
  type Units,
  type XY,
} from "@/lib/geo";
import {
  advanceCrossing,
  GOOD_ACCURACY_M,
  WORK_COUNT_ACCURACY_M,
  workCountDecision,
  type LocateField,
} from "@/lib/field-locate";
import {
  entryStatus,
  paceSampleOnEntry,
  stepWorkClock,
  waitingClock,
  workCountedMs,
  type WorkClock,
  type WorkGateReason,
} from "@/lib/entry-clock";
import { FIELD_COLORS, fieldColor, isFieldColor, settleFarms, type FarmRec } from "@/lib/farms";
import {
  JOB_IDS,
  blankWork,
  cloneWorkMap,
  compareFieldOrder,
  fieldIdAtLngLat,
  isJobId,
  migrateFieldActivity,
  slimWork,
  type ActivityWork,
  type JobId,
  type WorkMap,
} from "@/lib/field-work";
import { classifyGpsJump, coarseGpsSample, staleGpsSample } from "@/lib/gps-jump";
import {
  emptyPace,
  foldPaceSample,
  phoneAverageMps,
  trackAverageMps,
  RIDICULOUS_MPS,
  type PaceFold,
  type PaceTotals,
} from "@/lib/gps-pace";

export { JOB_IDS };
export type Job = JobId;

export function isJob(value: unknown): value is Job {
  return isJobId(value);
}
/** Guide is the lightbar. Progress tracks acres, time, and the route. */
export type TrackMode = "guide" | "progress";

export type FieldRec = {
  id: string;
  name: string;
  sim: boolean;
  /** Null on the practice field and on a Where I am run, which are not part of a farm. */
  farmId: string | null;
  /** True when this run was started from Where I am and should not join a farm. */
  unassigned?: boolean;
  color: string;
  created: number;
  updated: number;
  origin: LngLat | null;
  boundary: XY[];
  boundaryClosed: boolean;
  pointA: XY | null;
  ab: { ax: number; ay: number; bx: number; by: number; nudge: number } | null;
  path: XY[][];
  coveredB64: string;
  acresM2: number;
  pose: XY & { heading: number } | null;
  /** GPS track for each activity. The path above mirrors the activity that is selected. */
  work?: WorkMap;
  /** Activities this field is on. A field can be on mow and off rake. */
  jobs?: Job[];
  /** Position in the farm list. Missing until the list is reordered. */
  order?: number;
};

export type SessionRec = {
  id: string;
  fieldId: string;
  fieldName: string;
  job: Job;
  started: number;
  seconds: number;
  acresM2: number;
  overlapM2: number;
  distanceM: number;
  avgMps: number;
  /** Time-weighted mean of speeds the phone reported. Missing on older saves. */
  gpsMps?: number;
  gpsSec?: number;
  /** Distance divided by time between fixes. Zeros count. Spikes are left out. */
  trackMps?: number;
  trackSec?: number;
  /** Which reading was on screen at the end of this visit. */
  paceSource?: "phone" | "points";
};

type GpsStatus = "idle" | "searching" | "fix" | "denied" | "unavailable";

export type Snap = {
  booted: boolean;
  units: Units;
  widthFt: number;
  overlapFt: number;
  overlapPct: number;
  offsetFt: number;
  job: Job;
  trackMode: TrackMode;
  /** Catalog id from equipment.ts. Missing on older saves. Width is not rewritten from it. */
  equipmentId: string | null;
  countHeadlands: boolean;
  running: boolean;
  source: "gps" | "practice" | null;
  gpsStatus: GpsStatus;
  recording: boolean;
  painting: boolean;
  boundaryMode: boolean;
  hasFix: boolean;
  speed: number;
  /** Which reading is on screen during a GPS run. Null in practice and between runs. */
  speedFrom: "phone" | "points" | null;
  speedUnit: string;
  accuracy: number;
  accuracyUnit: string;
  cuttingM2: number;
  sessionM2: number;
  overlapM2: number;
  fieldM2: number | null;
  perimeterM: number;
  elapsedSec: number;
  pass: number | null;
  /** Signed meters. Positive = left of the line (steer right). */
  crossM: number | null;
  steer: "left" | "right" | "on" | null;
  ab: "none" | "need-b" | "set";
  message: string | null;
  /** Set while Begin logging anyway is waiting on the boundary. Null on a normal run. */
  entryNote: string | null;
  entryKind: "waiting" | "logging" | "paused" | null;
  fieldName: string | null;
  fieldId: string | null;
  fieldSim: boolean;
  /** Screen wake lock. "failed" means the phone may still sleep. */
  wake: "off" | "awake" | "failed";
  auto: boolean;
  headland: boolean;
  continueName: string | null;
  fields: {
    id: string;
    name: string;
    sim: boolean;
    farmId: string | null;
    color: string;
    acresM2: number;
    boundaryM2: number | null;
    created: number;
    updated: number;
    hasAb: boolean;
    inJob: boolean;
    jobs: Job[];
    done: boolean;
    order: number | null;
  }[];
  sessions: SessionRec[];
  seasonM2: number;
  jobCount: number;
  jobLeftM2: number;
  jobLeftSec: number | null;
  /** Acres still uncovered on the field you are in. Null until that field is outlined. */
  fieldLeftSec: number | null;
  hereName: string | null;
  hereLeftSec: number | null;
  /** Set while a GPS Progress run has driven into a different outlined field. */
  switchOffer: { id: string; name: string } | null;
  paceMps: number;
  rings: PlanRing[];
  farms: { id: string; name: string }[];
  activeFarmId: string | null;
  activeFarmName: string | null;
  /** Last map center for the farm on screen. Null until the farmer pans, searches, or a field is migrated. */
  farmCenter: LngLat | null;
  farmZoom: number;
};

export type PlanRing = {
  id: string;
  name: string;
  origin: LngLat | null;
  boundary: XY[];
  closed: boolean;
  inJob: boolean;
  boundaryM2: number | null;
  coveredM2: number;
  leftSec: number | null;
  color: string;
};

const STORAGE_KEY = "hayline.v1";
const PRACTICE_ORIGIN: LngLat = { lng: -83.2199, lat: 36.34876 };
const HALF_L = 160;
const HALF_W = 55;
const MIN_AB_M = 12;
const DEADBAND_M = 0.45;

type Persisted = {
  v: 1;
  units: Units;
  widthM: number;
  overlapPct: number;
  overlapM?: number;
  offsetM: number;
  job: Job;
  trackMode?: TrackMode;
  countHeadlands: boolean;
  equipmentId?: string | null;
  activeFieldId: string | null;
  activeFarmId?: string | null;
  jobIds?: string[];
  paceMps?: number;
  farms?: FarmRec[];
  fields: FieldRec[];
  sessions: SessionRec[];
};

type Live = {
  booted: boolean;
  units: Units;
  widthM: number;
  overlapPct: number;
  overlapM: number;
  offsetM: number;
  job: Job;
  trackMode: TrackMode;
  countHeadlands: boolean;
  equipmentId: string | null;
  fields: FieldRec[];
  sessions: SessionRec[];
  farms: FarmRec[];
  activeFarmId: string | null;
  activeFieldId: string | null;
  jobIds: string[];
  paceMps: number;
  running: boolean;
  source: "gps" | "practice" | null;
  gpsStatus: GpsStatus;
  recording: boolean;
  boundaryMode: boolean;
  hasFix: boolean;
  x: number;
  y: number;
  heading: number;
  speedMps: number;
  accuracyM: number;
  sessionStarted: number | null;
  pausedMs: number;
  pauseStarted: number | null;
  /** When true, acres, work time, and field pace count only inside the boundary. The route still draws. */
  deferWork: boolean;
  workClock: WorkClock;
  workGateReason: WorkGateReason;
  movingMs: number;
  sessionDistanceM: number;
  /** Both pace totals for this visit. Not saved while the run is still going. */
  pace: PaceTotals;
  paceShow: "phone" | "points";
  phoneStreak: number;
  lastPhoneMps: number | null;
  sessionNew: number;
  sessionOverlap: number;
  overlapKeys: Set<string>;
  recentStamp: Set<string>;
  covered: Set<string>;
  acreScale: number;
  path: XY[][];
  boundary: XY[];
  boundaryClosed: boolean;
  pointA: XY | null;
  ab: AbLine | null;
  message: string | null;
  headland: boolean;
  simSteer: number;
  simThrottle: number;
  auto: boolean;
  autoPass: number;
  autoForward: boolean;
  autoLatch: boolean;
  lastPaint: XY | null;
  gpsReady: boolean;
  lastMoveAt: number;
  wake: "off" | "awake" | "failed";
};

function uid(): string {
  return crypto.randomUUID();
}

function blankLive(): Live {
  return {
    booted: false,
    units: "us",
    widthM: 9 * M_PER_FT,
    overlapPct: 0,
    overlapM: 0,
    offsetM: 0,
    job: "mow",
    trackMode: "progress",
    countHeadlands: false,
    equipmentId: null,
    fields: [],
    sessions: [],
    farms: [],
    activeFarmId: null,
    activeFieldId: null,
    jobIds: [],
    paceMps: 0,
    running: false,
    source: null,
    gpsStatus: "idle",
    recording: true,
    boundaryMode: false,
    hasFix: false,
    x: 0,
    y: 0,
    heading: 0,
    speedMps: 0,
    accuracyM: 0,
    sessionStarted: null,
    pausedMs: 0,
    pauseStarted: null,
    deferWork: false,
    workClock: waitingClock(),
    workGateReason: "none",
    movingMs: 0,
    sessionDistanceM: 0,
    pace: emptyPace(),
    paceShow: "phone",
    phoneStreak: 0,
    lastPhoneMps: null,
    sessionNew: 0,
    sessionOverlap: 0,
    overlapKeys: new Set(),
    recentStamp: new Set(),
    covered: new Set(),
    acreScale: acreScale(9 * M_PER_FT),
    path: [],
    boundary: [],
    boundaryClosed: false,
    pointA: null,
    ab: null,
    message: null,
    headland: false,
    simSteer: 0,
    simThrottle: 0.48,
    auto: false,
    autoPass: 0,
    autoForward: true,
    autoLatch: false,
    lastPaint: null,
    gpsReady: false,
    lastMoveAt: 0,
    wake: "off",
  };
}

const state = blankLive();
let cached: Snap | null = null;
let dirty = true;
const listeners = new Set<() => void>();
let emitTimer = 0;
let simRaf = 0;
let simLast = 0;
let coastRaf = 0;
let coastLast = 0;
let lastRealFixAt = 0;
let lastRealX = 0;
let lastRealY = 0;
/** Start of the current heading chord. Slow GPS ticks are summed until the tractor has actually moved. */
let courseAnchor: { x: number; y: number; at: number } | null = null;
/** A rejected sample. A second one on the same spot is a real move, not a spike. */
let pendingJump: XY | null = null;
let lastLngLat: { lng: number; lat: number; accuracy: number; at: number } | null = null;
let snapFix = false;
let holdCoast = false;
let clockTimer = 0;
let persistTimer = 0;
let watchId = 0;
let crossSeenInside = false;
let crossStreakId: string | null = null;
let crossStreak = 0;
let crossDismissed: string | null = null;
let switchOffer: { id: string; name: string } | null = null;
let msgTimer = 0;
let wakeLock: WakeLockSentinel | null = null;
let droppingWake = false;
/** True while a YouTube video or podcast is actually playing, so the silent clip stays paused. */
let yieldWake = false;
let wakePending = false;
let lastWakeTry = 0;
let lastMediaKick = 0;
let wakeVideo: HTMLVideoElement | null = null;
let wakeAudio: HTMLAudioElement | null = null;
/** Field visits stashed while switching. End commits them; a switch does not finish the job. */
let pendingVisits: SessionRec[] = [];
type FieldBackup = {
  path: XY[][];
  coveredB64: string;
  acresM2: number;
  boundary: XY[];
  boundaryClosed: boolean;
  pose: FieldRec["pose"];
  work: WorkMap;
  jobs: Job[];
};
/** State of each field at the moment this outing started, so Don't save can put it back. */
let outingBackup = new Map<string, FieldBackup>();
/** Fields created during this outing. Don't save removes them. */
let outingNewIds = new Set<string>();
/** Start with no field chosen: the first real fix inside an outline adopts that field. */
let pickFieldOnFix = false;
/** The next startGps counts work only after the fix enters the chosen field. */
let pendingDeferWork = false;
/** The segment that crosses into the field is drawn, but it is not stamped as acres. */
let skipNextStamp = false;
/** Field joined only because Start guessed it. A better fix can undo that join. */
let provisionalJobField: string | null = null;
/** Path length when this outing loaded its field. Growth means the route has started. */
let adoptBaseline = 0;
let heldCurrent: SessionRec | null = null;
let heldVisits: SessionRec[] = [];

function clonePath(path: XY[][]): XY[][] {
  return path.map((stroke) => stroke.map((p) => ({ x: p.x, y: p.y })));
}

function snapshotField(f: FieldRec): void {
  if (outingBackup.has(f.id) || outingNewIds.has(f.id)) return;
  outingBackup.set(f.id, {
    path: clonePath(f.path),
    coveredB64: f.coveredB64,
    acresM2: f.acresM2,
    boundary: f.boundary.map((p) => ({ x: p.x, y: p.y })),
    boundaryClosed: f.boundaryClosed,
    pose: f.pose ? { ...f.pose } : null,
    work: cloneWorkMap(f.work),
    jobs: jobsOf(f),
  });
}

function clearOutingHold(): void {
  outingBackup = new Map();
  outingNewIds = new Set();
  heldCurrent = null;
  heldVisits = [];
  pickFieldOnFix = false;
  provisionalJobField = null;
  adoptBaseline = 0;
}

function jobsOf(f: FieldRec): Job[] {
  return (f.jobs ?? []).filter(isJob);
}

function ensureWork(f: FieldRec): WorkMap {
  if (!f.work) f.work = {};
  return f.work;
}

function workSlot(f: FieldRec, job: Job = state.job): ActivityWork | null {
  return f.work?.[job] ?? null;
}

function mirrorJob(f: FieldRec): void {
  const slot = workSlot(f);
  f.path = slot ? clonePath(slot.path) : [];
  f.coveredB64 = slot?.coveredB64 ?? "";
  f.acresM2 = slot?.acresM2 ?? 0;
}

function saveLiveWork(f: FieldRec): void {
  const work = ensureWork(f);
  const prev = work[state.job];
  const slot: ActivityWork = {
    path: clonePath(state.path),
    coveredB64: packCells(state.covered),
    acresM2: cuttingM2(),
    done: prev?.done === true,
  };
  work[state.job] = slot;
  f.path = clonePath(slot.path);
  f.coveredB64 = slot.coveredB64;
  f.acresM2 = slot.acresM2;
}

function refreshJobIds(): void {
  state.jobIds = state.fields.filter((f) => !f.sim && jobsOf(f).includes(state.job)).map((f) => f.id);
}

function joinCurrentJob(f: FieldRec): boolean {
  if (f.sim) return false;
  const jobs = jobsOf(f);
  if (jobs.includes(state.job)) {
    f.jobs = jobs;
    refreshJobIds();
    return false;
  }
  f.jobs = [...jobs, state.job];
  refreshJobIds();
  return true;
}

function leaveCurrentJob(id: string): void {
  const f = state.fields.find((x) => x.id === id);
  if (!f) return;
  f.jobs = jobsOf(f).filter((job) => job !== state.job);
  const backup = outingBackup.get(id);
  if (backup) backup.jobs = backup.jobs.filter((job) => job !== state.job);
  refreshJobIds();
}

function trackAcres(f: FieldRec): number {
  if (f.sim || !f.work) return f.acresM2;
  return f.work[state.job]?.acresM2 ?? 0;
}

function locatedFields() {
  return state.fields.map((f) => ({
    id: f.id,
    sim: f.sim,
    unassigned: f.unassigned,
    farmId: f.farmId,
    origin: f.origin,
    boundary: f.id === state.activeFieldId ? state.boundary : f.boundary,
    boundaryClosed: f.id === state.activeFieldId ? state.boundaryClosed : f.boundaryClosed,
    jobs: jobsOf(f),
  }));
}

function containingFieldId(lng: number, lat: number): string | null {
  return fieldIdAtLngLat(locatedFields(), lng, lat, state.activeFarmId, state.job);
}

function freshLngLat(): { lng: number; lat: number } | null {
  if (!lastLngLat || Date.now() - lastLngLat.at > 25000) return null;
  return { lng: lastLngLat.lng, lat: lastLngLat.lat };
}

/** Drop a Start guess that never received a point, so the real field can take the outing. */
function releaseUnusedStart(nextId: string): void {
  const id = provisionalJobField;
  provisionalJobField = null;
  if (!id || id === nextId) return;
  if (state.sessionNew !== 0 || pointCount() > adoptBaseline) return;
  if (outingNewIds.has(id)) {
    state.fields = state.fields.filter((x) => x.id !== id);
    outingNewIds.delete(id);
    outingBackup.delete(id);
    if (state.activeFieldId === id) state.activeFieldId = null;
    refreshJobIds();
    return;
  }
  leaveCurrentJob(id);
}

function spacingM(): number {
  const overlap = Math.min(state.widthM * 0.45, Math.max(0, state.overlapM));
  return Math.max(0.5, state.widthM - overlap);
}

function rememberOverlap(meters: number): void {
  state.overlapM = Math.min(state.widthM * 0.45, Math.max(0, meters));
  state.overlapPct = state.widthM > 0 ? (state.overlapM / state.widthM) * 100 : 0;
}

function activeField(): FieldRec | null {
  return state.fields.find((f) => f.id === state.activeFieldId) ?? null;
}

function onThisFarm(f: FieldRec): boolean {
  return !f.sim && state.activeFarmId != null && f.farmId === state.activeFarmId;
}

function preferredRealField(): FieldRec | undefined {
  const job = state.jobIds
    .map((id) => state.fields.find((f) => f.id === id && onThisFarm(f)))
    .filter((f): f is FieldRec => Boolean(f))
    .sort((a, b) => b.updated - a.updated);
  if (job[0]) return job[0];
  return [...state.fields].filter(onThisFarm).sort((a, b) => b.updated - a.updated)[0];
}

function fieldBoundary(f: FieldRec): { ring: XY[]; closed: boolean } {
  if (f.id === state.activeFieldId) return { ring: state.boundary, closed: state.boundaryClosed };
  return { ring: f.boundary, closed: f.boundaryClosed };
}

function fieldAreaM2(f: FieldRec): number | null {
  const { ring, closed } = fieldBoundary(f);
  if (!closed || ring.length < 3) return null;
  return polygonArea(ring);
}

function fieldCoveredM2(f: FieldRec): number {
  if (f.id === state.activeFieldId) return cuttingM2();
  return trackAcres(f);
}

function secondsFor(leftM2: number, paceMps: number): number | null {
  const rate = paceMps * spacingM();
  if (leftM2 <= 1) return 0;
  if (rate < 0.25) return null;
  return leftM2 / rate;
}

function tractorLngLat(): LngLat | null {
  const host = activeField();
  if (!host?.origin || !state.hasFix) return null;
  return fromLocal(host.origin, state.x, state.y);
}

function jobOutlines(): XY[][] {
  const host = activeField();
  if (!host?.origin) return [];
  const rings: XY[][] = [];
  for (const id of state.jobIds) {
    const f = state.fields.find((x) => x.id === id);
    if (!f?.origin || f.id === host.id || !onThisFarm(f) || !f.boundaryClosed || f.boundary.length < 3) continue;
    rings.push(
      f.boundary.map((p) => {
        const ll = fromLocal(f.origin as LngLat, p.x, p.y);
        return toLocal(host.origin as LngLat, ll.lng, ll.lat);
      }),
    );
  }
  return rings;
}

function resetCrossing(): void {
  crossSeenInside = false;
  crossStreakId = null;
  crossStreak = 0;
  crossDismissed = null;
  switchOffer = null;
}

function collectFieldShapes(): LocateField[] {
  const shapes: LocateField[] = [];
  for (const f of state.fields) {
    if (f.sim) continue;
    const live = f.id === state.activeFieldId;
    shapes.push({
      id: f.id,
      name: f.name,
      farmId: f.farmId,
      origin: f.origin ? { lng: f.origin.lng, lat: f.origin.lat } : null,
      boundary: (live ? state.boundary : f.boundary).map((p) => ({ x: p.x, y: p.y })),
      closed: live ? state.boundaryClosed : f.boundaryClosed,
    });
  }
  return shapes;
}

function noteFieldCrossing(): void {
  if (state.source !== "gps" || !state.running || state.trackMode !== "progress") return;
  if (!(state.accuracyM <= GOOD_ACCURACY_M)) return;
  const host = activeField();
  if (!host?.origin || host.sim || !state.activeFieldId) return;
  const next = advanceCrossing({
    activeId: state.activeFieldId,
    point: fromLocal(host.origin, state.x, state.y),
    fields: collectFieldShapes(),
    seenInsideActive: crossSeenInside,
    streakId: crossStreakId,
    streak: crossStreak,
    dismissedId: crossDismissed,
  });
  crossSeenInside = next.seenInsideActive;
  crossStreakId = next.streakId;
  crossStreak = next.streak;
  crossDismissed = next.dismissedId;
  if (next.backInside) switchOffer = null;
  else if (next.raise) switchOffer = next.raise;
}

function fieldContaining(ll: LngLat): FieldRec | null {
  for (const id of state.jobIds) {
    const f = state.fields.find((x) => x.id === id);
    if (!f?.origin || !onThisFarm(f)) continue;
    const { ring, closed } = fieldBoundary(f);
    if (!closed || ring.length < 3) continue;
    const p = toLocal(f.origin, ll.lng, ll.lat);
    if (pointInPolygon(p, ring)) return f;
  }
  return null;
}

function emitNow(): void {
  dirty = true;
  if (emitTimer) {
    clearTimeout(emitTimer);
    emitTimer = 0;
  }
  for (const l of listeners) l();
}

function emitSoon(): void {
  dirty = true;
  if (emitTimer) return;
  emitTimer = window.setTimeout(() => {
    emitTimer = 0;
    for (const l of listeners) l();
  }, 100);
}

function say(text: string): void {
  state.message = text;
  if (msgTimer) clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => {
    state.message = null;
    emitNow();
  }, 4200);
  emitNow();
}

function cellM2(): number {
  return CELL_M * CELL_M * (state.acreScale || acreScale(state.widthM));
}

function cuttingM2(): number {
  return state.covered.size * cellM2();
}

function sessionM2(): number {
  return state.sessionNew * cellM2();
}

function overlapSessionM2(): number {
  return state.sessionOverlap * cellM2();
}

/** Normal runs always count. A deferred run counts only while the open stretch is running. */
function countingWork(): boolean {
  if (!state.deferWork) return true;
  return state.workClock.countStarted != null;
}

function elapsedSecNow(now: number): number {
  if (!state.sessionStarted) return 0;
  if (state.deferWork) return workCountedMs(state.workClock, now) / 1000;
  let paused = state.pausedMs;
  if (!state.recording && state.pauseStarted) paused += now - state.pauseStarted;
  return Math.max(0, (now - state.sessionStarted - paused) / 1000);
}

function currentWorkDecision(): { count: boolean; reason: WorkGateReason } {
  const field = activeField();
  if (!field?.origin || !state.hasFix) return { count: false, reason: "none" };
  const shape = collectFieldShapes().find((item) => item.id === field.id);
  if (!shape) return { count: false, reason: "none" };
  return workCountDecision(fromLocal(field.origin, state.x, state.y), state.accuracyM, shape);
}

function syncWorkGate(now: number): void {
  if (!state.deferWork) return;
  const decision = currentWorkDecision();
  state.workGateReason = decision.reason;
  const counting = decision.count && state.recording;
  state.workClock = stepWorkClock(state.workClock, now, counting);
}

function entryBanner(): { note: string; kind: "waiting" | "logging" | "paused" } {
  return entryStatus({
    name: activeField()?.name ?? "the field",
    entered: state.workClock.entered,
    counting: countingWork(),
    recording: state.recording,
    reason: state.workGateReason,
  });
}

/** Instant speed stays on speedMps for painting. This is only what the screen and time-left use. */
function shownSpeed(): { mps: number; from: "phone" | "points" | null; pace: number } {
  if (state.deferWork && state.running && !countingWork()) {
    const mps = state.speedMps > RIDICULOUS_MPS ? 0 : state.speedMps;
    return { mps, from: state.hasFix ? "phone" : null, pace: state.paceMps };
  }
  const track = trackAverageMps(state.pace);
  if (state.running && state.source === "gps" && state.paceShow === "points" && track != null) {
    return { mps: track, from: "points", pace: track };
  }
  let mps = state.speedMps;
  if (state.running && state.source === "gps" && state.phoneStreak === 0 && mps > RIDICULOUS_MPS) {
    mps = state.lastPhoneMps != null ? state.lastPhoneMps : 0;
  }
  return { mps, from: state.running && state.source === "gps" ? "phone" : null, pace: state.paceMps };
}

function buildSnap(): Snap {
  const units = state.units;
  const shown = shownSpeed();
  const speed = units === "us" ? mpsToMph(shown.mps) : mpsToKmh(shown.mps);
  const acc = lengthOf(state.accuracyM, units);
  let crossM: number | null = null;
  let steer: Snap["steer"] = null;
  let pass: number | null = null;
  if (state.ab && state.hasFix) {
    const p = here();
    const cross = crossTrack(state.ab, p);
    const nearest = nearestSwath(cross, spacingM());
    crossM = nearest.err;
    pass = nearest.n;
    if (nearest.err > DEADBAND_M) steer = "right";
    else if (nearest.err < -DEADBAND_M) steer = "left";
    else steer = "on";
  }
  const now = Date.now();
  const elapsedSec = elapsedSecNow(now);
  const banner = state.deferWork && state.running && state.source === "gps" ? entryBanner() : null;
  const boundaryM2 = state.boundaryClosed ? polygonArea(state.boundary) : null;
  const year = new Date().getFullYear();
  let seasonM2 = 0;
  for (const s of state.sessions) {
    if (s.job === state.job && new Date(s.started).getFullYear() === year) seasonM2 += s.acresM2;
  }
  const recent = preferredRealField();
  const ll = tractorLngLat();
  const inside = ll ? fieldContaining(ll) : null;
  const rings: PlanRing[] = [];
  let jobLeftM2 = 0;
  let jobLeftSec = 0;
  let jobTimed = 0;
  let jobCount = 0;
  const outlined = state.fields.filter(onThisFarm).sort((a, b) =>
    compareFieldOrder(
      { sim: a.sim, order: a.order, created: a.created, name: a.name },
      { sim: b.sim, order: b.order, created: b.created, name: b.name },
    ),
  );
  for (const f of outlined) {
    const boundaryM2 = fieldAreaM2(f);
    const coveredM2 = fieldCoveredM2(f);
    const leftM2 = boundaryM2 == null ? 0 : Math.max(0, boundaryM2 - coveredM2);
    const inJob = state.jobIds.includes(f.id);
    // A finished activity counts as the whole field. GPS gaps from a locked phone are not leftover work.
    const finished = workSlot(f)?.done === true;
    const leftSec = boundaryM2 == null || finished ? null : secondsFor(leftM2, shown.pace);
    if (inJob && boundaryM2 != null) {
      jobCount += 1;
      if (!finished) {
        jobLeftM2 += leftM2;
        if (leftSec != null) {
          jobLeftSec += leftSec;
          jobTimed += 1;
        }
      }
    }
    rings.push({
      id: f.id,
      name: f.name,
      origin: f.origin,
      boundary: (f.id === state.activeFieldId ? state.boundary : f.boundary).map((p) => ({ x: p.x, y: p.y })),
      closed: f.id === state.activeFieldId ? state.boundaryClosed : f.boundaryClosed,
      inJob,
      boundaryM2,
      coveredM2,
      leftSec,
      color: isFieldColor(f.color) ? f.color : FIELD_COLORS[0],
    });
  }
  const farmNow = activeFarm();
  const hereArea = inside ? fieldAreaM2(inside) : null;
  const hereLeft = inside && hereArea != null ? Math.max(0, hereArea - fieldCoveredM2(inside)) : null;
  const activeLeftM2 = boundaryM2 == null ? null : Math.max(0, boundaryM2 - cuttingM2());
  const fieldLeftSec = activeLeftM2 == null ? null : secondsFor(activeLeftM2, shown.pace);

  return {
    booted: state.booted,
    units,
    widthFt: state.widthM * FT_PER_M,
    overlapFt: state.overlapM * FT_PER_M,
    overlapPct: state.overlapPct,
    offsetFt: state.offsetM * FT_PER_M,
    job: state.job,
    trackMode: state.trackMode,
    countHeadlands: state.countHeadlands,
    equipmentId: state.equipmentId,
    running: state.running,
    source: state.source,
    gpsStatus: state.gpsStatus,
    recording: state.recording,
    painting: state.running && state.recording && !state.headland && state.hasFix && countingWork(),
    boundaryMode: state.boundaryMode,
    hasFix: state.hasFix,
    speed,
    speedFrom: shown.from,
    speedUnit: units === "us" ? "mph" : "km/h",
    accuracy: acc.value,
    accuracyUnit: acc.unit,
    cuttingM2: cuttingM2(),
    sessionM2: sessionM2(),
    overlapM2: overlapSessionM2(),
    fieldM2: boundaryM2,
    perimeterM: polylineLength(state.boundary),
    elapsedSec,
    pass,
    crossM,
    steer,
    ab: state.ab ? "set" : state.pointA ? "need-b" : "none",
    message: state.message,
    entryNote: banner?.note ?? null,
    entryKind: banner?.kind ?? null,
    fieldName: activeField()?.name ?? null,
    fieldId: state.activeFieldId,
    fieldSim: activeField()?.sim ?? false,
    wake: state.wake,
    auto: state.auto,
    headland: state.headland,
    continueName: recent?.name ?? null,
    fields: [...state.fields]
      .filter((f) => f.sim || onThisFarm(f))
      .sort((a, b) => b.updated - a.updated)
      .map((f) => ({
        id: f.id,
        name: f.name,
        sim: f.sim,
        farmId: f.farmId,
        color: f.color || FIELD_COLORS[0],
        acresM2: f.id === state.activeFieldId ? cuttingM2() : trackAcres(f),
        boundaryM2: fieldAreaM2(f),
        created: f.created,
        updated: f.updated,
        hasAb: f.id === state.activeFieldId ? Boolean(state.ab) : Boolean(f.ab),
        inJob: jobsOf(f).includes(state.job),
        jobs: jobsOf(f),
        done: workSlot(f)?.done === true,
        order: typeof f.order === "number" && Number.isFinite(f.order) ? f.order : null,
      })),
    sessions: state.sessions.slice(0, 80),
    seasonM2,
    jobCount,
    jobLeftM2,
    jobLeftSec: jobTimed > 0 ? jobLeftSec : null,
    fieldLeftSec,
    hereName: inside?.name ?? null,
    hereLeftSec: hereLeft == null ? null : secondsFor(hereLeft, shown.pace),
    switchOffer: switchOffer ? { id: switchOffer.id, name: switchOffer.name } : null,
    paceMps: shown.pace,
    rings,
    farms: state.farms.map((farm) => ({ id: farm.id, name: farm.name })),
    activeFarmId: state.activeFarmId,
    activeFarmName: farmNow?.name ?? null,
    farmCenter: farmNow?.center ? { lng: farmNow.center.lng, lat: farmNow.center.lat } : null,
    farmZoom: farmNow?.zoom ?? 16,
  };
}

function activeFarm(): FarmRec | null {
  return state.farms.find((farm) => farm.id === state.activeFarmId) ?? null;
}

function loadField(f: FieldRec): void {
  state.activeFieldId = f.id;
  const split = !f.sim && f.work != null;
  const slot = split ? workSlot(f) : null;
  const coveredSrc = split ? (slot?.coveredB64 ?? "") : f.coveredB64;
  const pathSrc = split ? (slot?.path ?? []) : f.path;
  const acresSrc = split ? (slot?.acresM2 ?? 0) : f.acresM2;
  state.covered = coveredSrc ? unpackCells(coveredSrc) : new Set();
  state.path = clonePath(Array.isArray(pathSrc) ? pathSrc.filter(Array.isArray) : []);
  if (split) {
    f.path = clonePath(state.path);
    f.coveredB64 = coveredSrc;
    f.acresM2 = acresSrc;
  }
  state.boundary = f.boundary.map((p) => ({ x: p.x, y: p.y }));
  state.boundaryClosed = f.boundaryClosed;
  state.pointA = f.pointA ? { ...f.pointA } : null;
  state.ab = f.ab ? makeAb({ x: f.ab.ax, y: f.ab.ay }, { x: f.ab.bx, y: f.ab.by }, f.ab.nudge) : null;
  state.acreScale =
    acresSrc > 0 && state.covered.size > 0 ? acresSrc / (state.covered.size * CELL_M * CELL_M) : acreScale(state.widthM);
  const pose = f.pose;
  if (pose) {
    state.x = pose.x;
    state.y = pose.y;
    state.heading = pose.heading;
    state.hasFix = true;
  } else if (f.sim) {
    state.x = HALF_W - state.widthM;
    state.y = -HALF_L + 8;
    state.heading = 0;
    state.hasFix = true;
  } else {
    state.hasFix = false;
  }
  const tail = state.path[state.path.length - 1];
  state.lastPaint = tail && tail.length ? { ...tail[tail.length - 1] } : null;
  state.sessionNew = 0;
  state.sessionOverlap = 0;
  state.overlapKeys = new Set();
  state.recentStamp.clear();
  state.sessionDistanceM = 0;
  state.movingMs = 0;
  resetPace();
  state.headland = false;
  state.gpsReady = false;
}

function syncActive(): void {
  const f = activeField();
  if (!f) return;
  f.boundary = state.boundary;
  f.boundaryClosed = state.boundaryClosed;
  f.pointA = state.pointA ? { ...state.pointA } : null;
  f.ab = state.ab
    ? { ax: state.ab.ax, ay: state.ab.ay, bx: state.ab.bx, by: state.ab.by, nudge: state.ab.nudge }
    : null;
  f.pose = { x: state.x, y: state.y, heading: state.heading };
  f.updated = Date.now();
  if (f.sim) {
    f.path = state.path;
    f.acresM2 = cuttingM2();
    f.coveredB64 = packCells(state.covered);
    return;
  }
  if (state.deferWork && !state.workClock.entered) {
    const savedPath = state.path;
    const savedCovered = state.covered;
    const slot = outingBackup.get(f.id)?.work?.[state.job];
    state.path = clonePath(slot?.path ?? []);
    state.covered = slot?.coveredB64 ? unpackCells(slot.coveredB64) : new Set();
    saveLiveWork(f);
    state.path = savedPath;
    state.covered = savedCovered;
    return;
  }
  saveLiveWork(f);
}

/** An approach that never entered the field is not stored as work. */
function dropUnworkedApproach(): void {
  if (!state.deferWork || state.workClock.entered) return;
  const f = activeField();
  const slot = f ? outingBackup.get(f.id)?.work?.[state.job] : undefined;
  state.path = clonePath(slot?.path ?? []);
  state.covered = slot?.coveredB64 ? unpackCells(slot.coveredB64) : new Set();
  state.sessionNew = 0;
  state.sessionOverlap = 0;
  state.sessionDistanceM = 0;
  state.movingMs = 0;
  state.deferWork = false;
}

function toPersisted(): Persisted {
  return {
    v: 1,
    units: state.units,
    widthM: state.widthM,
    overlapPct: state.overlapPct,
    overlapM: state.overlapM,
    offsetM: state.offsetM,
    job: state.job,
    trackMode: state.trackMode,
    countHeadlands: state.countHeadlands,
    equipmentId: state.equipmentId,
    activeFieldId: state.activeFieldId,
    activeFarmId: state.activeFarmId,
    jobIds: state.jobIds,
    paceMps: state.paceMps,
    farms: state.farms,
    fields: state.fields,
    sessions: state.sessions,
  };
}

function persist(): void {
  syncActive();
  const data = toPersisted();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    const slim: Persisted = {
      ...data,
      fields: state.fields.map((f) => ({ ...f, coveredB64: "", work: slimWork(f.work) })),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
    } catch {
      /* storage full — keep working in memory */
    }
  }
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = 0;
    persist();
  }, 2500);
}

function applyPersisted(data: Persisted): void {
  state.units = data.units === "metric" ? "metric" : "us";
  state.widthM = Number.isFinite(data.widthM) && data.widthM > 0.4 ? data.widthM : 9 * M_PER_FT;
  if (Number.isFinite(data.overlapM) && (data.overlapM as number) >= 0) {
    rememberOverlap(data.overlapM as number);
  } else {
    const pct = Number.isFinite(data.overlapPct) ? data.overlapPct : 0;
    rememberOverlap(state.widthM * Math.max(0, pct / 100));
  }
  state.offsetM = Number.isFinite(data.offsetM) ? data.offsetM : 0;
  state.job = isJob(data.job) ? data.job : "mow";
  state.trackMode = data.trackMode === "guide" ? "guide" : "progress";
  state.countHeadlands = Boolean(data.countHeadlands);
  state.equipmentId = validEquipmentId(data.equipmentId);
  state.fields = Array.isArray(data.fields) ? data.fields : [];
  state.fields.forEach((f, i) => {
    if (!Number.isFinite(f.created)) f.created = Number.isFinite(f.updated) ? f.updated : i + 1;
  });
  state.sessions = Array.isArray(data.sessions) ? data.sessions : [];
  const legacyJobIds = new Set(Array.isArray(data.jobIds) ? data.jobIds : []);
  for (const f of state.fields) {
    if (f.sim) continue;
    if (typeof f.order !== "number" || !Number.isFinite(f.order)) delete f.order;
    const migrated = migrateFieldActivity({
      path: f.path,
      coveredB64: f.coveredB64,
      acresM2: f.acresM2,
      work: f.work,
      jobs: f.jobs,
      inLegacyJob: legacyJobIds.has(f.id),
      sessions: state.sessions.filter((row) => row.fieldId === f.id),
      fallbackJob: state.job,
    });
    f.work = migrated.work;
    f.jobs = migrated.jobs;
    mirrorJob(f);
  }
  refreshJobIds();
  state.paceMps = Number.isFinite(data.paceMps) && (data.paceMps as number) > 0 ? (data.paceMps as number) : 0;
  state.acreScale = acreScale(state.widthM);
  const settled = settleFarms(state.fields, data.farms, data.activeFarmId, uid);
  state.farms = settled.farms;
  state.activeFarmId = settled.activeFarmId;
  const wanted = data.activeFieldId;
  const f = state.fields.find((x) => x.id === wanted) ?? state.fields[0];
  if (f) loadField(f);
}

function validEquipmentId(id: unknown): string | null {
  return typeof id === "string" && /^[a-z0-9-]{1,80}$/.test(id) ? id : null;
}

function nextFieldName(): string {
  const list = state.fields.filter(onThisFarm);
  let n = list.length;
  for (const f of list) {
    const match = /^Field (\d+)$/.exec(f.name.trim());
    if (match) n = Math.max(n, Number(match[1]));
  }
  return "Field " + (n + 1);
}

function nextFieldColor(farmId: string | null): string {
  const n = state.fields.filter((f) => !f.sim && f.farmId === farmId).length;
  return fieldColor(n);
}

function makePractice(): FieldRec {
  const boundary: XY[] = [
    { x: -HALF_W, y: -HALF_L },
    { x: HALF_W, y: -HALF_L },
    { x: HALF_W, y: HALF_L },
    { x: -HALF_W, y: HALF_L },
  ];
  return {
    id: uid(),
    name: "Practice field",
    sim: true,
    farmId: null,
    color: "#7ec8ff",
    created: Date.now(),
    updated: Date.now(),
    origin: PRACTICE_ORIGIN,
    boundary,
    boundaryClosed: true,
    pointA: null,
    ab: null,
    path: [],
    coveredB64: "",
    acresM2: 0,
    pose: { x: HALF_W - 9 * M_PER_FT, y: -HALF_L + 8, heading: 0 },
  };
}

function makeHereField(): FieldRec {
  const named = state.fields.filter((f) => f.unassigned).map((f) => f.name);
  let name = "Here";
  if (named.includes(name)) {
    let n = 2;
    while (named.includes("Here " + n)) n += 1;
    name = "Here " + n;
  }
  return {
    id: uid(),
    name,
    sim: false,
    farmId: null,
    unassigned: true,
    color: nextFieldColor(null),
    created: Date.now(),
    updated: Date.now(),
    origin: null,
    boundary: [],
    boundaryClosed: false,
    pointA: null,
    ab: null,
    path: [],
    coveredB64: "",
    acresM2: 0,
    pose: null,
    jobs: [],
    work: {},
  };
}

function makeRealField(): FieldRec {
  const farmId = state.activeFarmId;
  return {
    id: uid(),
    name: nextFieldName(),
    sim: false,
    farmId,
    color: nextFieldColor(farmId),
    created: Date.now(),
    updated: Date.now(),
    origin: null,
    boundary: [],
    boundaryClosed: false,
    pointA: null,
    ab: null,
    path: [],
    coveredB64: "",
    acresM2: 0,
    pose: null,
    jobs: [],
    work: {},
  };
}

function implementPoint(x: number, y: number, heading: number): XY {
  const o = state.offsetM;
  return { x: x + Math.cos(heading) * o, y: y - Math.sin(heading) * o };
}

function here(): XY {
  return implementPoint(state.x, state.y, state.heading);
}

function updateHeadland(): void {
  if (!state.ab || state.countHeadlands || !state.running) {
    state.headland = false;
    return;
  }
  const abH = Math.atan2(state.ab.ux, state.ab.uy);
  const d1 = Math.abs(wrapAngle(state.heading - abH));
  const d2 = Math.abs(wrapAngle(state.heading - (abH + Math.PI)));
  state.headland = Math.min(d1, d2) > 0.6;
}

function noteMotion(dtMs: number, from: XY | null, to: XY): void {
  if (!countingWork()) return;
  if (!from) return;
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  if (d < 0.05 || d > 80) return;
  state.sessionDistanceM += d;
  if (state.speedMps > 0.35) state.movingMs += dtMs;
}

function pointCount(): number {
  let n = 0;
  for (const stroke of state.path) n += stroke.length;
  return n;
}

function paintTo(to: XY): void {
  const from = state.lastPaint;
  if (!from) {
    state.lastPaint = { ...to };
    return;
  }
  const blocked =
    !state.recording ||
    state.headland ||
    !state.running ||
    (state.accuracyM > WORK_COUNT_ACCURACY_M && state.source === "gps");
  if (blocked) {
    state.lastPaint = { ...to };
    state.recentStamp.clear();
    return;
  }
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  if (dist < 0.8) return;
  if (dist > 25) {
    state.lastPaint = { ...to };
    return;
  }
  state.lastPaint = { ...to };
  let stroke = state.path[state.path.length - 1];
  if (!stroke) {
    stroke = [];
    state.path.push(stroke);
  }
  if (stroke.length === 0) {
    stroke.push({ ...from });
  } else {
    const prev = stroke[stroke.length - 1];
    if (Math.hypot(prev.x - from.x, prev.y - from.y) > 2.5) {
      stroke = [{ ...from }];
      state.path.push(stroke);
    }
  }
  stroke.push({ ...to });
  while (pointCount() > 9000 && state.path.length > 1) state.path.shift();
  if (!countingWork()) {
    skipNextStamp = state.deferWork;
    state.recentStamp.clear();
    return;
  }
  if (skipNextStamp) {
    skipNextStamp = false;
    state.recentStamp.clear();
    return;
  }
  const hit = stampSwath(
    state.covered,
    state.overlapKeys,
    from.x,
    from.y,
    to.x,
    to.y,
    state.widthM / 2,
    state.recentStamp,
  );
  state.sessionNew += hit.added;
  state.sessionOverlap += hit.overlap;
}

function onPose(
  raw: XY,
  heading: number | null,
  speedIn: number | null,
  accuracyM: number,
  t: number,
  elapsedMs?: number,
): void {
  const prevGuided = state.hasFix ? here() : null;
  const prevRaw = state.hasFix ? { x: state.x, y: state.y } : null;
  const dt = elapsedMs != null ? elapsedMs : state.lastMoveAt ? t - state.lastMoveAt : 0;
  const sinceReal = lastRealFixAt ? t - lastRealFixAt : 0;
  const coastWasRolling =
    state.source === "gps" &&
    sinceReal >= 80 &&
    sinceReal <= 2200 &&
    state.speedMps >= 0.45 &&
    state.speedMps <= 8 &&
    state.accuracyM <= 25;
  const reported = speedIn != null && speedIn >= 0 ? speedIn : null;
  const rejoining = snapFix && state.source === "gps";
  let relocated = false;
  if (!rejoining && state.source === "gps" && (lastRealFixAt || prevRaw)) {
    const anchor = lastRealFixAt ? { x: lastRealX, y: lastRealY } : prevRaw;
    if (anchor) {
      const jump = Math.hypot(raw.x - anchor.x, raw.y - anchor.y);
      const gapSec = lastRealFixAt ? Math.max(0, sinceReal / 1000) : Math.max(0, dt / 1000);
      const judged = classifyGpsJump({
        jumpM: jump,
        gapSec,
        speedMps: reported ?? state.speedMps,
        pending: pendingJump,
        raw,
      });
      pendingJump = judged.pending;
      if (!judged.accept) return;
      relocated = jump > 40;
    }
  } else {
    pendingJump = null;
  }
  if (state.source === "practice") {
    if (heading != null && Number.isFinite(heading)) {
      if (!state.hasFix) state.heading = heading;
      else state.heading = wrapAngle(state.heading + wrapAngle(heading - state.heading) * 0.45);
    }
  } else if (!rejoining && !relocated && lastRealFixAt && courseAnchor) {
    const dx = raw.x - courseAnchor.x;
    const dy = raw.y - courseAnchor.y;
    const dist = Math.hypot(dx, dy);
    const span = Math.max(0.05, ((t || Date.now()) - courseAnchor.at) / 1000);
    const seg = dist / span;
    // Phone compass heading points the handset, not the tractor. Follow the track.
    if (seg >= 0.25 && seg < RIDICULOUS_MPS) {
      const course = travelCourse(dx, dy);
      if (course != null) {
        state.heading = course;
        courseAnchor = { x: raw.x, y: raw.y, at: t || Date.now() };
      }
    }
  }
  let speedMps = reported != null ? reported : state.speedMps;
  if (!relocated && reported == null && state.source === "gps" && lastRealFixAt && sinceReal > 200 && sinceReal < 8000) {
    speedMps = Math.hypot(raw.x - lastRealX, raw.y - lastRealY) / (sinceReal / 1000);
  } else if (!relocated && reported == null && prevRaw && dt > 200 && dt < 8000) {
    speedMps = Math.hypot(raw.x - prevRaw.x, raw.y - prevRaw.y) / (dt / 1000);
  }
  if (relocated && reported == null) speedMps = 0;
  state.lastMoveAt = t;
  state.x = raw.x;
  state.y = raw.y;
  state.speedMps = speedMps;
  state.accuracyM = accuracyM;
  state.hasFix = true;
  const wasCounting = countingWork();
  syncWorkGate(t || Date.now());
  const nowCounting = countingWork();
  if (nowCounting && speedMps > 0.5 && speedMps < 9) {
    state.paceMps = state.paceMps > 0 ? state.paceMps * 0.92 + speedMps * 0.08 : speedMps;
  }
  // The outing average must not replace speedMps. Painting and coast follow the instant reading.
  // A deferred run skips this until the fix is inside, so the drive to the field stays out of the pace.
  if (state.source === "gps" && state.running && !rejoining && nowCounting) {
    const gapSec = lastRealFixAt ? Math.max(0, sinceReal / 1000) : 0;
    const distM = lastRealFixAt && !relocated ? Math.hypot(raw.x - lastRealX, raw.y - lastRealY) : null;
    const next: PaceFold = foldPaceSample(
      {
        pace: state.pace,
        paceShow: state.paceShow,
        phoneStreak: state.phoneStreak,
        lastPhoneMps: state.lastPhoneMps,
      },
      paceSampleOnEntry(
        { distM, gapSec, reportedMps: reported, accuracyM, hasPrevious: lastRealFixAt > 0 },
        !wasCounting,
      ),
    );
    state.pace = next.pace;
    state.paceShow = next.paceShow;
    state.phoneStreak = next.phoneStreak;
    state.lastPhoneMps = next.lastPhoneMps;
  }
  if (state.source === "gps") {
    const at = t || Date.now();
    if (!courseAnchor || relocated) courseAnchor = { x: raw.x, y: raw.y, at };
    lastRealFixAt = at;
    lastRealX = raw.x;
    lastRealY = raw.y;
  }
  const imp = here();
  updateHeadland();
  if (!rejoining && state.running && state.sessionStarted && nowCounting && wasCounting) {
    noteMotion(coastWasRolling ? 0 : dt, prevGuided, imp);
  }
  if (!rejoining && state.boundaryMode && state.running) {
    const last = state.boundary[state.boundary.length - 1];
    if (!last || Math.hypot(imp.x - last.x, imp.y - last.y) > 4) {
      state.boundary.push({ ...imp });
      state.boundaryClosed = false;
    }
  }
  const canPaint =
    state.running &&
    (state.source === "practice" || state.gpsReady) &&
    (state.source === "practice" || speedMps > 0.35);
  if (rejoining) {
    state.lastPaint = { ...imp };
    snapFix = false;
    holdCoast = false;
  } else if (canPaint) paintTo(imp);
  else state.lastPaint = { ...imp };
  if (state.source === "gps") state.gpsReady = true;
  noteFieldCrossing();
  schedulePersist();
  emitSoon();
}

function stopGps(): void {
  if (watchId && typeof navigator !== "undefined" && navigator.geolocation) {
    navigator.geolocation.clearWatch(watchId);
  }
  watchId = 0;
}

function stopLoops(): void {
  if (simRaf) cancelAnimationFrame(simRaf);
  simRaf = 0;
  if (coastRaf) cancelAnimationFrame(coastRaf);
  coastRaf = 0;
  coastLast = 0;
  lastRealFixAt = 0;
  courseAnchor = null;
  pendingJump = null;
  snapFix = false;
  holdCoast = false;
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = 0;
  stopGps();
  resetCrossing();
  void releaseWake();
}

function mediaPlaying(): boolean {
  const videoOn = Boolean(wakeVideo && !wakeVideo.paused && !wakeVideo.ended);
  const audioOn = Boolean(wakeAudio && !wakeAudio.paused && !wakeAudio.ended);
  return videoOn || audioOn;
}

function kickWakeMedia(): void {
  if (droppingWake || yieldWake || !state.running) return;
  const now = Date.now();
  if (now - lastMediaKick < 1000) return;
  lastMediaKick = now;
  startWakeMedia();
}

function ensureWakeMedia(): void {
  if (typeof document === "undefined") return;
  if (!wakeVideo) {
    const video = document.createElement("video");
    video.src = "/keepawake.mp4";
    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.setAttribute("muted", "");
    video.setAttribute("aria-hidden", "true");
    video.style.cssText = "position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0.02;pointer-events:none;";
    video.addEventListener("ended", kickWakeMedia);
    video.addEventListener("pause", kickWakeMedia);
    document.body.appendChild(video);
    wakeVideo = video;
  }
  if (!wakeAudio) {
    const audio = document.createElement("audio");
    audio.src = "/silence.wav";
    audio.loop = true;
    audio.preload = "auto";
    audio.volume = 0.04;
    audio.setAttribute("playsinline", "true");
    audio.setAttribute("aria-hidden", "true");
    audio.addEventListener("ended", kickWakeMedia);
    audio.addEventListener("pause", kickWakeMedia);
    document.body.appendChild(audio);
    wakeAudio = audio;
  }
}

/** play() has to run in the same tap as Start, before any await, or iOS will block it. */
function startWakeMedia(): void {
  if (yieldWake) return;
  ensureWakeMedia();
  void wakeVideo?.play().catch(() => undefined);
  void wakeAudio?.play().catch(() => undefined);
}

function stopWakeMedia(): void {
  wakeVideo?.pause();
  wakeAudio?.pause();
}

function onWakeRelease(): void {
  wakeLock = null;
  if (droppingWake || !state.running) return;
  if (document.visibilityState !== "visible" || Date.now() - lastWakeTry < 400) {
    state.wake = "failed";
    emitNow();
    return;
  }
  void acquireWakeLock();
}

async function acquireWakeLock(): Promise<void> {
  if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
    state.wake = "failed";
    emitNow();
    return;
  }
  if (wakeLock && !wakeLock.released) {
    state.wake = "awake";
    emitNow();
    return;
  }
  if (wakePending) return;
  wakePending = true;
  lastWakeTry = Date.now();
  try {
    const lock = await navigator.wakeLock.request("screen");
    wakeLock = lock;
    lock.addEventListener("release", onWakeRelease);
    state.wake = "awake";
  } catch {
    wakeLock = null;
    state.wake = "failed";
  } finally {
    wakePending = false;
  }
  emitNow();
}

function holdWake(): void {
  if (!state.running) return;
  startWakeMedia();
  void acquireWakeLock();
}

async function releaseWake(): Promise<void> {
  droppingWake = true;
  stopWakeMedia();
  try {
    await wakeLock?.release();
  } catch {
    /* already released */
  }
  wakeLock = null;
  droppingWake = false;
  state.wake = "off";
}

function beginSession(): void {
  state.sessionStarted = Date.now();
  state.pausedMs = 0;
  state.pauseStarted = state.recording ? null : Date.now();
  state.movingMs = 0;
  state.sessionDistanceM = 0;
  resetPace();
  state.sessionNew = 0;
  state.sessionOverlap = 0;
  state.overlapKeys = new Set();
  state.recentStamp.clear();
  state.lastMoveAt = Date.now();
  state.gpsReady = state.source === "practice";
  state.lastPaint = state.hasFix ? here() : null;
  state.deferWork = false;
  state.workClock = waitingClock();
  state.workGateReason = "none";
  skipNextStamp = false;
}

function makeVisit(): SessionRec | null {
  if (state.deferWork && !state.workClock.entered) return null;
  const ran = state.sessionDistanceM > 8 || state.sessionNew > 0;
  if (!ran || !state.sessionStarted || !state.activeFieldId) return null;
  const seconds = elapsedSecNow(Date.now());
  const avg = state.movingMs > 500 ? state.sessionDistanceM / (state.movingMs / 1000) : 0;
  const gpsMps = phoneAverageMps(state.pace);
  const pointsMps = trackAverageMps(state.pace);
  const gpsVisit = state.source === "gps";
  return {
    id: uid(),
    fieldId: state.activeFieldId,
    fieldName: activeField()?.name ?? "Field",
    job: state.job,
    started: state.sessionStarted,
    seconds,
    acresM2: sessionM2(),
    overlapM2: overlapSessionM2(),
    distanceM: state.sessionDistanceM,
    avgMps: avg,
    ...(gpsVisit && gpsMps != null ? { gpsMps, gpsSec: state.pace.gpsSec } : {}),
    ...(gpsVisit && pointsMps != null ? { trackMps: pointsMps, trackSec: state.pace.trackSec } : {}),
    ...(gpsVisit && (gpsMps != null || pointsMps != null)
      ? { paceSource: state.paceShow === "points" && pointsMps != null ? ("points" as const) : ("phone" as const) }
      : {}),
  };
}

function resetPace(): void {
  state.pace = emptyPace();
  state.paceShow = "phone";
  state.phoneStreak = 0;
  state.lastPhoneMps = null;
}

function commitVisits(current: SessionRec | null): void {
  const all = current ? [...pendingVisits, current] : [...pendingVisits];
  pendingVisits = [];
  for (let i = all.length - 1; i >= 0; i--) state.sessions.unshift(all[i]);
  if (state.sessions.length > 300) state.sessions.length = 300;
}

/** Save outing means the farmer is done with those fields. The route stays. */
function finishSavedFields(visits: SessionRec[]): void {
  const seen = new Set<string>();
  for (const visit of visits) {
    if (!visit.fieldId || seen.has(visit.fieldId + ":" + visit.job)) continue;
    seen.add(visit.fieldId + ":" + visit.job);
    const f = state.fields.find((x) => x.id === visit.fieldId && !x.sim);
    if (!f) continue;
    const job = isJob(visit.job) ? visit.job : state.job;
    if (f.id === state.activeFieldId && job === state.job) syncActive();
    const work = ensureWork(f);
    const prev = work[job] ?? blankWork();
    work[job] = {
      path: clonePath(prev.path),
      coveredB64: prev.coveredB64,
      acresM2: prev.acresM2,
      done: true,
    };
    if (job === state.job) mirrorJob(f);
    f.updated = Date.now();
  }
}

/** Next GPS fix is a fresh position in this field's frame, not a jump from the field we left. */
function acceptNextFix(): void {
  snapFix = true;
  lastRealFixAt = 0;
  courseAnchor = null;
  pendingJump = null;
  holdCoast = false;
  state.gpsReady = false;
  state.lastPaint = null;
}

function startClock(): void {
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = window.setInterval(() => {
    if (state.running) emitSoon();
  }, 1000);
  void holdWake();
}

function abHeading(): number {
  if (!state.ab) return 0;
  return Math.atan2(state.ab.ux, state.ab.uy);
}

function steerTo(desired: number, crossErr: number, _speed: number, travel: number): number {
  const headingErr = wrapAngle(desired - state.heading);
  const align = Math.max(0, 1 - Math.abs(headingErr) / 0.9);
  const crossCmd = align * Math.max(-0.22, Math.min(0.22, travel * crossErr * 0.12));
  return Math.max(-1, Math.min(1, headingErr * 4 + crossCmd));
}

function boundaryEnds(): { min: number; max: number } | null {
  if (!state.ab || state.boundary.length < 2) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const p of state.boundary) {
    const a = alongTrack(state.ab, p);
    if (a < min) min = a;
    if (a > max) max = a;
  }
  if (!Number.isFinite(min)) return null;
  return { min, max };
}

function stepAuto(speed: number): number {
  const p = here();
  if (!state.pointA && state.hasFix) {
    state.pointA = { x: p.x, y: p.y };
    say("A is set. Driving the reference pass.");
  }
  if (!state.ab) {
    const a = state.pointA;
    if (a && Math.hypot(p.x - a.x, p.y - a.y) > 36) {
      const made = makeAb(a, p, 0);
      if (made) {
        state.ab = made;
        state.autoPass = 0;
        state.autoForward = true;
        say("B is set. Parallel lines are up.");
      }
    }
    return steerTo(0, 0, speed, 1);
  }
  const abH = abHeading();
  const along = alongTrack(state.ab, p);
  const cross = crossTrack(state.ab, p);
  const ends = boundaryEnds();
  const min = ends?.min ?? -20;
  const max = ends?.max ?? 90;
  const margin = 8;
  const inEnd =
    (state.autoForward && along > max - margin) || (!state.autoForward && along < min + margin);
  if (inEnd && !state.autoLatch) {
    state.autoForward = !state.autoForward;
    state.autoPass += 1;
    state.autoLatch = true;
  } else if (!inEnd && along > min + margin + 12 && along < max - margin - 12) {
    state.autoLatch = false;
  }
  const targetCross = state.autoPass * spacingM();
  if (state.autoPass > 5) {
    state.auto = false;
    say("Demo finished. Steer it yourself, or run the demo again.");
    return 0;
  }
  const desired = state.autoForward ? abH : wrapAngle(abH + Math.PI);
  return steerTo(desired, cross - targetCross, speed, state.autoForward ? 1 : -1);
}

function stepSim(dt: number): void {
  const rate = state.auto ? 16 : 1;
  let left = Math.min(dt, 0.05) * rate;
  while (left > 0.0001) {
    const simDt = Math.min(0.04, left);
    left -= simDt;
    const mph = 2.2 + state.simThrottle * 5.8;
    const speed = mph * 0.44704;
    let steer = state.simSteer;
    if (state.auto) steer = stepAuto(speed);
    const heading = wrapAngle(state.heading + steer * 1.15 * simDt);
    const move = speed * (Math.abs(steer) > 0.8 ? 0.35 : 1);
    const nx = state.x + Math.sin(heading) * move * simDt;
    const ny = state.y + Math.cos(heading) * move * simDt;
    onPose({ x: nx, y: ny }, heading, speed, 0.4, Date.now(), simDt * 1000);
  }
}

function coastStep(dt: number): void {
  if (holdCoast) return;
  if (state.source !== "gps" || !state.running || !state.hasFix) return;
  if (state.accuracyM > 25) return;
  if (state.speedMps < 0.45 || state.speedMps > 8) return;
  const since = Date.now() - lastRealFixAt;
  if (since < 80 || since > 2200) return;
  const move = state.speedMps * dt;
  const prev = here();
  state.x += Math.sin(state.heading) * move;
  state.y += Math.cos(state.heading) * move;
  const imp = here();
  updateHeadland();
  if (state.sessionStarted) noteMotion(dt * 1000, prev, imp);
  if (state.gpsReady) paintTo(imp);
  emitSoon();
}

function coastFrame(now: number): void {
  const dt = coastLast ? Math.min(0.05, (now - coastLast) / 1000) : 0.016;
  coastLast = now;
  if (!document.hidden) coastStep(dt);
  coastRaf = requestAnimationFrame(coastFrame);
}

function startCoast(): void {
  if (coastRaf) return;
  coastLast = 0;
  coastRaf = requestAnimationFrame(coastFrame);
}

function simFrame(now: number): void {
  const dt = simLast ? Math.min(0.05, (now - simLast) / 1000) : 0.016;
  simLast = now;
  if (!document.hidden && state.running && state.source === "practice") stepSim(dt);
  simRaf = requestAnimationFrame(simFrame);
}

function armGpsWatch(): void {
  if (typeof navigator === "undefined" || !navigator.geolocation) return;
  stopGps();
  watchId = navigator.geolocation.watchPosition(onGps, onGpsError, {
    enableHighAccuracy: true,
    maximumAge: 0,
    timeout: 20000,
  });
  startCoast();
}

/** The watch does not repeat a fix while the tractor is parked, so replay the last one in the new field. */
function reuseLastFix(): void {
  if (!lastLngLat || Date.now() - lastLngLat.at > 15000) return;
  const field = activeField();
  if (!field?.origin || field.sim) return;
  const local = toLocal(field.origin, lastLngLat.lng, lastLngLat.lat);
  state.gpsStatus = "fix";
  onPose(local, null, 0, lastLngLat.accuracy, Date.now());
}

function activityHasTrack(f: FieldRec): boolean {
  const slot = workSlot(f);
  if (!slot) return f.acresM2 > 1 || f.coveredB64.length > 0 || f.path.some((stroke) => stroke.length > 0);
  return slot.acresM2 > 1 || slot.coveredB64.length > 0 || slot.path.some((stroke) => stroke.length > 0);
}

/** The first accepted fix can move a fresh Start onto the outline the tractor is inside. */
function maybeAdoptField(lng: number, lat: number): void {
  if (!pickFieldOnFix || !state.running || state.source !== "gps") return;
  pickFieldOnFix = false;
  if (state.sessionNew !== 0 || pointCount() > adoptBaseline) return;
  const hitId = containingFieldId(lng, lat);
  if (!hitId || hitId === state.activeFieldId) return;
  const hit = state.fields.find((x) => x.id === hitId && !x.sim);
  if (!hit) return;
  releaseUnusedStart(hit.id);
  joinCurrentJob(hit);
  snapshotField(hit);
  loadField(hit);
  adoptBaseline = pointCount();
  resetCrossing();
  const continuing = activityHasTrack(hit);
  say(
    continuing
      ? "Continuing " + hit.name + ". Coverage is still on the map."
      : "Starting " + hit.name + ". The field stays on the map.",
  );
}

function onGps(pos: GeolocationPosition): void {
  const c = pos.coords;
  if (staleGpsSample(pos.timestamp, Date.now()) || coarseGpsSample(c.accuracy)) return;
  lastLngLat = { lng: c.longitude, lat: c.latitude, accuracy: c.accuracy ?? 20, at: Date.now() };
  maybeAdoptField(c.longitude, c.latitude);
  const field = activeField();
  if (!field || field.sim) return;
  if (!field.origin) {
    field.origin = { lng: c.longitude, lat: c.latitude };
    state.x = 0;
    state.y = 0;
    state.hasFix = false;
    state.lastPaint = null;
  }
  const local = toLocal(field.origin, c.longitude, c.latitude);
  const speed = c.speed != null && c.speed >= 0 ? c.speed : null;
  state.gpsStatus = "fix";
  onPose(local, null, speed, c.accuracy ?? 20, pos.timestamp || Date.now());
}

function onGpsError(err: GeolocationPositionError): void {
  const fresh = state.gpsStatus === "fix" && lastRealFixAt > 0 && Date.now() - lastRealFixAt < 30000;
  if (err.code !== 1 && fresh) return;
  state.gpsStatus = err.code === 1 ? "denied" : "unavailable";
  say(
    err.code === 1
      ? "Location is blocked. Allow GPS, or use Practice drive."
      : "No GPS fix yet. Step outside, or use Practice drive.",
  );
  emitNow();
}

export type Scene = {
  x: number;
  y: number;
  heading: number;
  path: XY[][];
  boundary: XY[];
  boundaryClosed: boolean;
  ab: AbLine | null;
  pointA: XY | null;
  widthM: number;
  spacing: number;
  origin: LngLat | null;
  hasFix: boolean;
  outlines: XY[][];
  trackMode: TrackMode;
};

const scene: Scene = {
  x: 0,
  y: 0,
  heading: 0,
  path: [],
  boundary: [],
  boundaryClosed: false,
  ab: null,
  pointA: null,
  widthM: 3,
  spacing: 3,
  origin: null,
  hasFix: false,
  outlines: [],
  trackMode: "progress",
};

export const engine = {
  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
  snap(): Snap {
    if (!dirty && cached) return cached;
    cached = buildSnap();
    dirty = false;
    return cached;
  },
  scene(): Scene {
    const p = here();
    scene.x = p.x;
    scene.y = p.y;
    scene.heading = state.heading;
    scene.path = state.path;
    scene.boundary = state.boundary;
    scene.boundaryClosed = state.boundaryClosed;
    scene.ab = state.ab;
    scene.pointA = state.pointA;
    scene.widthM = state.widthM;
    scene.spacing = spacingM();
    scene.origin = activeField()?.origin ?? null;
    scene.hasFix = state.hasFix;
    scene.outlines = jobOutlines();
    scene.trackMode = state.trackMode;
    return scene;
  },
  boot(): void {
    if (state.booted) return;
    state.booted = true;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) applyPersisted(JSON.parse(raw) as Persisted);
    } catch {
      /* ignore broken backup */
    }
    if (state.farms.length === 0) {
      const settled = settleFarms(state.fields, [], null, uid);
      state.farms = settled.farms;
      state.activeFarmId = settled.activeFarmId;
    }
    const onVis = () => {
      if (!state.running) return;
      if (document.visibilityState === "hidden") {
        if (state.source === "gps") holdCoast = true;
        return;
      }
      void holdWake();
      if (state.source !== "gps") return;
      const gapMs = lastRealFixAt ? Date.now() - lastRealFixAt : 0;
      snapFix = true;
      holdCoast = true;
      armGpsWatch();
      if (gapMs > 3000) say("Screen was off. That stretch was not counted.");
    };
    document.addEventListener("visibilitychange", onVis);
    // pointerup starts the silent video inside the finger-up gesture. click asks for the lock.
    // A lock request started on pointerup can be rejected before click, so the lock waits for click.
    const onPointerUp = () => {
      if (!state.running) return;
      if (state.wake === "awake" && mediaPlaying()) return;
      startWakeMedia();
    };
    const onClick = () => {
      if (!state.running) return;
      if (state.wake === "awake" && mediaPlaying()) return;
      holdWake();
    };
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("click", onClick);
    window.addEventListener("pagehide", () => {
      if (heldCurrent || heldVisits.length > 0) engine.keepOuting();
      else persist();
    });
    ensureWakeMedia();
    emitNow();
  },
  /** Ask again for the screen lock and the silent keep-awake media. Call from a tap. */
  keepAwake(): void {
    holdWake();
  },
  /**
   * A playing YouTube video or podcast holds the audio session, so the silent clip pauses.
   * GPS watching is unchanged. Pausing the show starts the silent clip again while a run is going.
   */
  yieldWakeToCab(playing: boolean): void {
    yieldWake = playing;
    if (playing) {
      stopWakeMedia();
      return;
    }
    if (!state.running || droppingWake) return;
    startWakeMedia();
  },
  setUnits(units: Units): void {
    state.units = units;
    persist();
    emitNow();
  },
  setWidthFt(ft: number): void {
    const next = Math.min(80, Math.max(2, ft));
    state.widthM = next * M_PER_FT;
    rememberOverlap(state.overlapM);
    // A width fix at the start of a pass should recount those first cells. A long cutting keeps its scale.
    if (state.covered.size === 0 || cuttingM2() < 200) state.acreScale = acreScale(state.widthM);
    persist();
    emitNow();
  },
  setOverlapFt(ft: number): void {
    rememberOverlap(ft * M_PER_FT);
    persist();
    emitNow();
  },
  setOffsetFt(ft: number): void {
    state.offsetM = Math.max(-20, Math.min(20, ft)) * M_PER_FT;
    persist();
    emitNow();
  },
  setTrackMode(mode: TrackMode): void {
    state.trackMode = mode === "guide" ? "guide" : "progress";
    persist();
    emitNow();
  },
  setJob(job: Job): void {
    if (!isJob(job) || job === state.job) return;
    const f = activeField();
    const real = Boolean(f && !f.sim);
    if (real && state.running && state.source === "gps") {
      const leaving = makeVisit();
      if (leaving) pendingVisits.push(leaving);
    }
    if (real) syncActive();
    state.job = job;
    refreshJobIds();
    if (real && f) {
      loadField(f);
      if (state.running) beginSession();
    }
    persist();
    emitNow();
  },
  /** Remember a catalog machine and, when a width is passed, apply that width. Clearing the id leaves the width alone. */
  setEquipment(id: string | null, widthFt?: number): void {
    state.equipmentId = validEquipmentId(id);
    if (state.equipmentId && widthFt != null) {
      this.setWidthFt(widthFt);
      return;
    }
    persist();
    emitNow();
  },
  setCountHeadlands(on: boolean): void {
    state.countHeadlands = on;
    updateHeadland();
    persist();
    emitNow();
  },
  setSteer(v: number): void {
    state.auto = false;
    state.simSteer = Math.max(-1, Math.min(1, v));
  },
  bumpThrottle(dir: number): void {
    state.simThrottle = Math.max(0, Math.min(1, state.simThrottle + dir * 0.12));
    emitSoon();
  },
  startPractice(): void {
    syncActive();
    stopLoops();
    let f = state.fields.find((x) => x.sim);
    if (!f) {
      f = makePractice();
      state.fields.unshift(f);
    }
    loadField(f);
    if (f.sim) f.origin = { ...PRACTICE_ORIGIN };
    snapshotField(f);
    state.source = "practice";
    state.running = true;
    state.recording = true;
    state.gpsStatus = "idle";
    state.auto = false;
    state.simSteer = 0;
    beginSession();
    simLast = 0;
    simRaf = requestAnimationFrame(simFrame);
    startClock();
    say("Practice field. Line up, tap Set A, drive straight, tap Set B.");
    persist();
  },
  /** Outlines and pins for every saved field, including farms that are not on screen. */
  fieldShapes(): LocateField[] {
    return collectFieldShapes();
  },
  /** Last fix from the GPS run already in progress. Does not start or stop the watch. */
  gpsFix(): { lng: number; lat: number; accuracyM: number } | null {
    if (state.source !== "gps" || !state.running || !lastLngLat) return null;
    return { lng: lastLngLat.lng, lat: lastLngLat.lat, accuracyM: lastLngLat.accuracy };
  },
  /**
   * Start GPS on a field the farmer or the locator chose.
   * Moves the cab onto that field's farm. Does nothing when the id is unknown.
   */
  beginLoggedField(id: string): boolean {
    const f = state.fields.find((x) => x.id === id && !x.sim);
    if (!f) return false;
    if (f.farmId && f.farmId !== state.activeFarmId) state.activeFarmId = f.farmId;
    this.startGps(f.id);
    return state.activeFieldId === f.id;
  },
  /**
   * Start GPS on the selected field even though the fix is still outside it.
   * The route draws now. Time, pace, and acres wait until the fix enters that boundary.
   */
  beginLoggingAnyway(id: string): boolean {
    pendingDeferWork = true;
    const ok = this.beginLoggedField(id);
    if (!ok) pendingDeferWork = false;
    return ok && state.deferWork;
  },
  acceptFieldSwitch(): void {
    const offer = switchOffer;
    if (!offer) return;
    switchOffer = null;
    this.beginLoggedField(offer.id);
  },
  stayOnField(): void {
    if (switchOffer) crossDismissed = switchOffer.id;
    switchOffer = null;
    crossStreak = 0;
    emitNow();
  },
  /** GPS progress at the phone, not filed on a farm. */
  startHere(): void {
    if (state.running && state.source === "gps") return;
    state.trackMode = "progress";
    const field = makeHereField();
    state.fields.unshift(field);
    this.startGps(field.id);
  },
  startGps(fieldId?: string): void {
    if (!state.running && (heldCurrent || heldVisits.length > 0)) this.keepOuting();
    const explicit = typeof fieldId === "string" && fieldId.length > 0;
    let f = explicit ? state.fields.find((x) => x.id === fieldId && !x.sim) : undefined;
    let standingIn = false;
    if (!explicit) {
      const fix = freshLngLat();
      const hitId = fix ? containingFieldId(fix.lng, fix.lat) : null;
      if (hitId) {
        f = state.fields.find((x) => x.id === hitId && !x.sim);
        standingIn = Boolean(f);
      }
      if (!f) f = preferredRealField();
    }
    if (!f && explicit) {
      pendingDeferWork = false;
      return;
    }
    let createdNow = false;
    if (!f) {
      f = makeRealField();
      state.fields.unshift(f);
      createdNow = true;
    }
    if (f.sim) {
      pendingDeferWork = false;
      return;
    }

    const sameCut = state.running && state.source === "gps" && state.activeFieldId === f.id;
    if (sameCut) {
      pendingDeferWork = false;
      if (explicit) pickFieldOnFix = false;
      state.recording = true;
      state.boundaryMode = false;
      if (state.pauseStarted) {
        state.pausedMs += Date.now() - state.pauseStarted;
        state.pauseStarted = null;
      }
      if (!watchId) armGpsWatch();
      if (!clockTimer) startClock();
      say("Continuing " + f.name + ".");
      persist();
      emitNow();
      return;
    }

    const unused =
      provisionalJobField != null &&
      provisionalJobField !== f.id &&
      state.sessionNew === 0 &&
      pointCount() <= adoptBaseline;
    if (state.running && state.activeFieldId && state.activeFieldId !== f.id && !unused) {
      const leaving = makeVisit();
      if (leaving) pendingVisits.push(leaving);
    }
    if (!unused) syncActive();
    releaseUnusedStart(f.id);
    if (createdNow) outingNewIds.add(f.id);
    const added = joinCurrentJob(f);
    if (!createdNow) snapshotField(f);
    provisionalJobField = !explicit && (createdNow || added) ? f.id : null;
    pickFieldOnFix = !explicit && !standingIn;

    const watchAlive = state.running && state.source === "gps" && watchId !== 0;
    if (!watchAlive) stopLoops();
    resetCrossing();

    loadField(f);
    adoptBaseline = pointCount();
    state.source = "gps";
    state.running = true;
    state.recording = true;
    state.auto = false;
    state.boundaryMode = false;
    state.gpsStatus = "searching";
    beginSession();
    if (pendingDeferWork) {
      state.deferWork = true;
      pendingDeferWork = false;
    }
    acceptNextFix();
    if (!clockTimer) startClock();
    else void holdWake();
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      state.gpsStatus = "unavailable";
      say("This phone has no GPS. Use Practice drive to learn the lightbar.");
      persist();
      emitNow();
      return;
    }
    if (!watchId) armGpsWatch();
    else reuseLastFix();
    if (!state.deferWork) {
      const continuing = activityHasTrack(f);
      say(
        state.trackMode === "progress"
          ? "Logging: " + f.name
          : continuing
            ? "Continuing " + f.name + ". Coverage is still on the map."
            : f.ab
              ? "Starting " + f.name + ". Guidance restored."
              : "Starting " + f.name + ". Tap Set A when you are lined up.",
      );
    }
    persist();
    emitNow();
  },
  pauseField(): void {
    if (!state.running) return;
    state.boundaryMode = false;
    if (state.recording) {
      state.recording = false;
      state.pauseStarted = Date.now();
    }
    syncWorkGate(Date.now());
    syncActive();
    persist();
    say("Field paused. Pick the next one, or outline it.");
    emitNow();
  },
  resumeCutting(): void {
    if (!state.running) return;
    if (!state.recording) {
      state.recording = true;
      if (state.pauseStarted) {
        state.pausedMs += Date.now() - state.pauseStarted;
        state.pauseStarted = null;
      }
    }
    syncWorkGate(Date.now());
    const name = activeField()?.name ?? "This field";
    say(name + " — coverage is painting again.");
    emitNow();
  },
  toggleAuto(): void {
    if (state.source !== "practice" || !state.running) return;
    state.auto = !state.auto;
    if (state.auto) {
      if (activeField()?.sim) {
        state.x = HALF_W - state.widthM;
        state.y = -HALF_L + 8;
        state.heading = 0;
        state.pointA = null;
        state.ab = null;
        state.headland = false;
        state.lastPaint = here();
      }
      state.autoPass = 0;
      state.autoForward = true;
      state.autoLatch = false;
      state.simSteer = 0;
      say("Demo is driving. It sets A and B, then paints parallel passes.");
    } else {
      say("Demo stopped. The wheel is yours.");
    }
    emitNow();
  },
  setA(): void {
    if (!state.hasFix) {
      say("Waiting for a position.");
      return;
    }
    const p = here();
    state.pointA = { x: p.x, y: p.y };
    state.ab = null;
    say("A is set. Drive straight at least 40 ft, then tap Set B.");
    persist();
    emitNow();
  },
  setB(): void {
    if (!state.pointA || !state.hasFix) {
      say("Set A first.");
      return;
    }
    const p = here();
    const dist = Math.hypot(p.x - state.pointA.x, p.y - state.pointA.y);
    if (dist < MIN_AB_M) {
      say("Too short. Drive a bit farther along the first pass.");
      return;
    }
    const made = makeAb(state.pointA, p, 0);
    if (!made) {
      say("Could not set that line. Drive a little farther.");
      return;
    }
    state.ab = made;
    say("Line is set. Each pass is one mower width over.");
    persist();
    emitNow();
  },
  setAPlus(): void {
    if (!state.pointA || !state.hasFix) {
      say("Set A first.");
      return;
    }
    const ahead = {
      x: state.pointA.x + Math.sin(state.heading) * 40,
      y: state.pointA.y + Math.cos(state.heading) * 40,
    };
    const made = makeAb(state.pointA, ahead, 0);
    if (!made) return;
    state.ab = made;
    say("A+ line uses your current heading.");
    persist();
    emitNow();
  },
  resetAb(): void {
    state.ab = null;
    state.pointA = null;
    state.headland = false;
    say("Guidance cleared. Coverage stays.");
    persist();
    emitNow();
  },
  nudge(dir: -1 | 1): void {
    if (!state.ab) {
      say("Set a line before nudging it.");
      return;
    }
    const step = state.units === "us" ? 0.5 * M_PER_FT : 0.1;
    state.ab = { ...state.ab, nudge: state.ab.nudge - dir * step };
    say(dir < 0 ? "Line nudged left." : "Line nudged right.");
    persist();
    emitNow();
  },
  toggleRecording(): void {
    state.recording = !state.recording;
    if (!state.recording) state.pauseStarted = Date.now();
    else if (state.pauseStarted) {
      state.pausedMs += Date.now() - state.pauseStarted;
      state.pauseStarted = null;
    }
    syncWorkGate(Date.now());
    say(state.recording ? "Coverage is painting again." : "Coverage paused. Guidance stays on.");
    emitNow();
  },
  toggleBoundary(): void {
    state.boundaryMode = !state.boundaryMode;
    if (state.boundaryMode) {
      say("Boundary on. Drive the edge. Close it when you get back.");
    } else {
      say("Boundary paused.");
    }
    emitNow();
  },
  closeBoundary(): void {
    if (state.boundary.length < 3) {
      say("Need more of the edge before it can close.");
      return;
    }
    state.boundaryClosed = true;
    state.boundaryMode = false;
    const m2 = polygonArea(state.boundary);
    const nice = areaOf(m2, state.units);
    say("Field is " + nice.value.toFixed(2) + " " + nice.unit + ".");
    persist();
    emitNow();
  },
  clearBoundary(): void {
    state.boundary = [];
    state.boundaryClosed = false;
    state.boundaryMode = false;
    persist();
    emitNow();
  },
  newCutting(): void {
    state.covered = new Set();
    state.path = [];
    state.lastPaint = state.hasFix ? here() : null;
    state.sessionNew = 0;
    state.sessionOverlap = 0;
    state.overlapKeys = new Set();
    state.recentStamp.clear();
    state.acreScale = acreScale(state.widthM);
    const host = activeField();
    if (host && !host.sim) {
      ensureWork(host)[state.job] = blankWork();
      mirrorJob(host);
    }
    say("Map cleared for the next pass. The outline stays.");
    persist();
    emitNow();
  },
  rename(name: string): void {
    const f = activeField();
    if (!f) return;
    f.name = name.trim().slice(0, 40) || f.name;
    persist();
    emitNow();
  },
  renameField(id: string, name: string): void {
    const f = state.fields.find((x) => x.id === id);
    if (!f) return;
    f.name = name.trim().slice(0, 40) || f.name;
    for (const s of state.sessions) if (s.fieldId === id) s.fieldName = f.name;
    persist();
    emitNow();
  },
  addPlannedField(name: string, origin: LngLat, ring: XY[]): string | null {
    if (!origin || ring.length < 3) return null;
    const f = makeRealField();
    f.name = name.trim().slice(0, 40) || nextFieldName();
    f.origin = { lng: origin.lng, lat: origin.lat };
    f.boundary = ring.map((p) => ({ x: p.x, y: p.y }));
    f.boundaryClosed = true;
    f.updated = Date.now();
    state.fields.unshift(f);
    if (state.running) outingNewIds.add(f.id);
    say(f.name + " is saved. Choose the activity when you start it.");
    persist();
    emitNow();
    return f.id;
  },
  toggleJobField(id: string): void {
    const f = state.fields.find((x) => x.id === id && !x.sim);
    if (!f) return;
    this.setFieldJob(id, state.job, !jobsOf(f).includes(state.job));
  },
  setFieldJob(id: string, job: Job, on: boolean): void {
    const f = state.fields.find((x) => x.id === id && !x.sim);
    if (!f || !isJob(job)) return;
    const jobs = jobsOf(f);
    f.jobs = on ? (jobs.includes(job) ? jobs : [...jobs, job]) : jobs.filter((item) => item !== job);
    refreshJobIds();
    persist();
    emitNow();
  },
  /** Marks this activity done and keeps the route. Refuses while this field's GPS run is live. */
  completeField(id: string): boolean {
    if (state.running && state.activeFieldId === id) {
      say("End the GPS run first.");
      return false;
    }
    const f = state.fields.find((x) => x.id === id && !x.sim);
    if (!f) return false;
    if (f.id === state.activeFieldId) syncActive();
    const work = ensureWork(f);
    const prev = work[state.job] ?? blankWork();
    work[state.job] = {
      path: clonePath(prev.path),
      coveredB64: prev.coveredB64,
      acresM2: prev.acresM2,
      done: true,
    };
    mirrorJob(f);
    f.updated = Date.now();
    persist();
    emitNow();
    return true;
  },
  /** Drops this activity's track and its saved outings. The outline and other activities stay. */
  clearFieldActivity(id: string): boolean {
    if (state.running && state.activeFieldId === id) {
      say("End the GPS run first.");
      return false;
    }
    const f = state.fields.find((x) => x.id === id && !x.sim);
    if (!f) return false;
    const work = ensureWork(f);
    delete work[state.job];
    state.sessions = state.sessions.filter((row) => !(row.fieldId === id && row.job === state.job));
    if (f.id === state.activeFieldId) {
      state.path = [];
      state.covered = new Set();
      state.lastPaint = null;
      state.sessionNew = 0;
      state.sessionOverlap = 0;
      state.overlapKeys = new Set();
      state.recentStamp.clear();
      state.acreScale = acreScale(state.widthM);
    }
    mirrorJob(f);
    f.updated = Date.now();
    persist();
    emitNow();
    return true;
  },
  reorderFields(ids: string[]): void {
    const seen = new Set<string>();
    let n = 0;
    for (const id of ids) {
      if (seen.has(id)) continue;
      const f = state.fields.find((x) => x.id === id && onThisFarm(x));
      if (!f) continue;
      f.order = n;
      seen.add(id);
      n += 1;
    }
    const rest = state.fields.filter(onThisFarm).sort((a, b) => a.created - b.created || a.name.localeCompare(b.name));
    for (const f of rest) {
      if (seen.has(f.id)) continue;
      f.order = n;
      n += 1;
    }
    persist();
    emitNow();
  },
  deleteField(id: string): void {
    if (state.running && state.activeFieldId === id) return;
    state.fields = state.fields.filter((f) => f.id !== id);
    state.jobIds = state.jobIds.filter((x) => x !== id);
    if (state.activeFieldId === id) {
      state.activeFieldId = state.fields[0]?.id ?? null;
      const next = activeField();
      if (next) loadField(next);
    }
    persist();
    emitNow();
  },
  createFarm(name: string, center: LngLat | null, zoom?: number): string | null {
    if (state.running && state.source === "gps") return null;
    const clean = name.trim().slice(0, 40);
    if (!clean) return null;
    const now = Date.now();
    const z = typeof zoom === "number" && Number.isFinite(zoom) ? Math.min(19, Math.max(14, zoom)) : 16;
    const spot =
      center && Number.isFinite(center.lng) && Number.isFinite(center.lat) ? { lng: center.lng, lat: center.lat } : null;
    const farm: FarmRec = { id: uid(), name: clean, center: spot, zoom: z, created: now, updated: now };
    state.farms.push(farm);
    state.activeFarmId = farm.id;
    persist();
    emitNow();
    return farm.id;
  },
  renameFarm(id: string, name: string): void {
    const farm = state.farms.find((item) => item.id === id);
    if (!farm) return;
    farm.name = name.trim().slice(0, 40) || farm.name;
    farm.updated = Date.now();
    persist();
    emitNow();
  },
  /** False while a GPS run is going, so the cab stays on the farm being cut. */
  switchFarm(id: string): boolean {
    if (state.running && state.source === "gps") return false;
    const farm = state.farms.find((item) => item.id === id);
    if (!farm) return false;
    if (farm.id === state.activeFarmId) return true;
    state.activeFarmId = farm.id;
    persist();
    emitNow();
    return true;
  },
  deleteFarm(id: string): boolean {
    if (state.running && state.source === "gps") return false;
    if (state.farms.length <= 1) return false;
    if (!state.farms.some((farm) => farm.id === id)) return false;
    const doomed = new Set(state.fields.filter((f) => !f.sim && f.farmId === id).map((f) => f.id));
    state.fields = state.fields.filter((f) => !doomed.has(f.id));
    state.jobIds = state.jobIds.filter((x) => !doomed.has(x));
    state.farms = state.farms.filter((farm) => farm.id !== id);
    if (state.activeFarmId === id) state.activeFarmId = state.farms[0]?.id ?? null;
    if (state.activeFieldId && doomed.has(state.activeFieldId)) {
      const next = preferredRealField() ?? state.fields.find((f) => f.sim);
      if (next) loadField(next);
      else {
        state.activeFieldId = null;
        state.path = [];
        state.covered = new Set();
        state.boundary = [];
        state.boundaryClosed = false;
        state.pointA = null;
        state.ab = null;
        state.hasFix = false;
      }
    }
    persist();
    emitNow();
    return true;
  },
  setFarmView(center: LngLat, zoom: number): void {
    const farm = activeFarm();
    if (!farm || !Number.isFinite(center.lng) || !Number.isFinite(center.lat)) return;
    farm.center = { lng: center.lng, lat: center.lat };
    farm.zoom = Math.min(19, Math.max(14, zoom));
    farm.updated = Date.now();
    persist();
    emitNow();
  },
  setFieldColor(id: string, color: string): void {
    if (!isFieldColor(color)) return;
    const f = state.fields.find((x) => x.id === id && !x.sim);
    if (!f) return;
    f.color = color;
    persist();
    emitNow();
  },
  /**
   * Replace a saved outline. Points stay in the field's existing local frame.
   * The live boundary is updated too, or the next save would put the old shape back.
   */
  updateFieldRing(id: string, ring: XY[]): boolean {
    const f = state.fields.find((x) => x.id === id && !x.sim);
    if (!f?.origin || ring.length < 3) return false;
    const next = ring.map((p) => ({ x: p.x, y: p.y }));
    f.boundary = next;
    f.boundaryClosed = true;
    f.updated = Date.now();
    if (f.id === state.activeFieldId) {
      state.boundary = next.map((p) => ({ x: p.x, y: p.y }));
      state.boundaryClosed = true;
    }
    persist();
    emitNow();
    return true;
  },
  /** Stop GPS and hold the outing until Save or Don't save. */
  finishForReview(): SessionRec | null {
    dropUnworkedApproach();
    syncActive();
    const current = makeVisit();
    const shown = current ?? pendingVisits[pendingVisits.length - 1] ?? null;
    heldCurrent = current;
    heldVisits = pendingVisits.splice(0, pendingVisits.length);
    state.running = false;
    state.auto = false;
    state.boundaryMode = false;
    state.recording = true;
    state.sessionStarted = null;
    state.pauseStarted = null;
    stopLoops();
    persist();
    emitNow();
    return shown;
  },
  /** Saves the outing. finish marks those fields done for this activity. Save and keep going does not. */
  keepOuting(finish = false): void {
    const visits = heldVisits;
    const current = heldCurrent;
    heldVisits = [];
    heldCurrent = null;
    pendingVisits = visits;
    const saved = current ? [...visits, current] : [...visits];
    commitVisits(current);
    if (finish) finishSavedFields(saved);
    clearOutingHold();
    persist();
    emitNow();
  },
  discardOuting(): void {
    for (const id of outingNewIds) {
      state.fields = state.fields.filter((f) => f.id !== id);
    }
    for (const [id, backup] of outingBackup) {
      const f = state.fields.find((x) => x.id === id);
      if (!f) continue;
      f.path = clonePath(backup.path);
      f.coveredB64 = backup.coveredB64;
      f.acresM2 = backup.acresM2;
      f.boundary = backup.boundary.map((p) => ({ x: p.x, y: p.y }));
      f.boundaryClosed = backup.boundaryClosed;
      f.pose = backup.pose ? { ...backup.pose } : null;
      if (!f.sim) {
        f.work = cloneWorkMap(backup.work);
        f.jobs = [...(backup.jobs ?? [])];
      }
    }
    refreshJobIds();
    if (state.activeFieldId && !state.fields.some((f) => f.id === state.activeFieldId)) {
      state.activeFieldId = state.fields.find((f) => !f.sim)?.id ?? state.fields[0]?.id ?? null;
    }
    const next = activeField();
    if (next) loadField(next);
    else {
      state.activeFieldId = null;
      state.path = [];
      state.covered = new Set();
      state.boundary = [];
      state.boundaryClosed = false;
      state.pointA = null;
      state.ab = null;
      state.hasFix = false;
    }
    pendingVisits = [];
    clearOutingHold();
    persist();
    emitNow();
  },
  /** Visits waiting on the save / don't-save screen. */
  outingReview(): SessionRec[] {
    const all = [...heldVisits];
    if (heldCurrent) all.push(heldCurrent);
    return all;
  },
  endSession(): SessionRec | null {
    dropUnworkedApproach();
    const current = makeVisit();
    const shown = current ?? pendingVisits[pendingVisits.length - 1] ?? null;
    commitVisits(current);
    state.running = false;
    state.auto = false;
    state.boundaryMode = false;
    state.recording = true;
    state.sessionStarted = null;
    state.pauseStarted = null;
    stopLoops();
    persist();
    emitNow();
    return shown;
  },
  eraseAll(): void {
    if (state.running) this.endSession();
    const fresh = blankLive();
    fresh.booted = true;
    Object.assign(state, fresh);
    state.covered = new Set();
    state.overlapKeys = new Set();
    const settled = settleFarms(state.fields, [], null, uid);
    state.farms = settled.farms;
    state.activeFarmId = settled.activeFarmId;
    pendingVisits = [];
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    emitNow();
  },
  exportBackup(): string {
    syncActive();
    return JSON.stringify(toPersisted());
  },
  importBackup(raw: string): boolean {
    try {
      const data = JSON.parse(raw) as Persisted;
      if (!data || data.v !== 1 || !Array.isArray(data.fields)) return false;
      if (state.running) this.endSession();
      applyPersisted(data);
      persist();
      emitNow();
      return true;
    } catch {
      return false;
    }
  },
};
