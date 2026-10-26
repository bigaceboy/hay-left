import { M2_PER_ACRE } from "./geo.ts";

/** Cab defaults for a time estimate. The last numbers the farmer typed replace these until reset. */
export const DEFAULT_WIDTH_FT = 9;
export const DEFAULT_SPEED_MPH = 4;
export const ESTIMATE_STORAGE_KEY = "hayline.estimate.v1";

/** Acres per hour = width (ft) × speed (mph) / 8.25 at 100% efficiency. */
const CAPACITY_DIVISOR = 8.25;
/** Turns and overlap. Realistic time is the ideal time plus about 20%. */
const REALISTIC_FACTOR = 1.2;

export type EstimateResult =
  | { ok: false; message: string }
  | {
      ok: true;
      acresText: string;
      rateText: string;
      idealText: string;
      realisticText: string;
      acresPerHour: number;
    };

type Reader = { getItem(key: string): string | null };
type Writer = { setItem(key: string, value: string): void };

export function parsePositive(raw: string): number | null {
  const text = raw.trim();
  if (!/^(?:\d+\.?|\d*\.\d+)$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

export function formatAcres(acres: number): string {
  if (!Number.isFinite(acres) || acres < 0) return "—";
  const digits = acres < 10 ? 2 : 1;
  return acres.toFixed(digits);
}

/** Hours as "1 h 35 min", or minutes alone when the job is under an hour. */
export function formatHoursMinutes(hours: number): string {
  if (!Number.isFinite(hours) || hours < 0) return "—";
  const totalMin = Math.round(hours * 60);
  if (totalMin < 1) return hours > 0 ? "< 1 min" : "0 min";
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return h + " h " + m + " min";
  return m + " min";
}

/** Outline area in acres. Covered ground is not the field size. */
export function fieldAcres(boundaryM2: number | null): number | null {
  if (boundaryM2 == null || !Number.isFinite(boundaryM2) || boundaryM2 <= 0) return null;
  return boundaryM2 / M2_PER_ACRE;
}

export function buildEstimate(acres: number | null, widthRaw: string, speedRaw: string): EstimateResult {
  const width = parsePositive(widthRaw);
  const speed = parsePositive(speedRaw);
  if (width == null && speed == null) {
    return { ok: false, message: "Enter a width and a speed greater than zero." };
  }
  if (width == null) return { ok: false, message: "Enter a width greater than zero." };
  if (speed == null) return { ok: false, message: "Enter a speed greater than zero." };
  if (acres == null || !Number.isFinite(acres) || acres <= 0) {
    return { ok: false, message: "This field has no outline yet, so there are no acres to estimate." };
  }
  const acresPerHour = (width * speed) / CAPACITY_DIVISOR;
  const idealHours = acres / acresPerHour;
  return {
    ok: true,
    acresText: formatAcres(acres),
    rateText: formatAcres(acresPerHour),
    idealText: formatHoursMinutes(idealHours),
    realisticText: formatHoursMinutes(idealHours * REALISTIC_FACTOR),
    acresPerHour,
  };
}

function formatStored(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

export function readEstimateInputs(store: Reader | null): { width: string; speed: string } {
  const fallback = { width: String(DEFAULT_WIDTH_FT), speed: String(DEFAULT_SPEED_MPH) };
  if (!store) return fallback;
  try {
    const raw = store.getItem(ESTIMATE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { widthFt?: unknown; speedMph?: unknown };
    const width =
      typeof parsed.widthFt === "number" && Number.isFinite(parsed.widthFt) && parsed.widthFt > 0
        ? formatStored(parsed.widthFt)
        : fallback.width;
    const speed =
      typeof parsed.speedMph === "number" && Number.isFinite(parsed.speedMph) && parsed.speedMph > 0
        ? formatStored(parsed.speedMph)
        : fallback.speed;
    return { width, speed };
  } catch {
    return fallback;
  }
}

export function writeEstimateInputs(store: Writer | null, widthFt: number, speedMph: number): void {
  if (!store) return;
  if (!(widthFt > 0) || !Number.isFinite(widthFt) || !(speedMph > 0) || !Number.isFinite(speedMph)) return;
  store.setItem(ESTIMATE_STORAGE_KEY, JSON.stringify({ widthFt, speedMph }));
}

/** Step an input by `delta`. A step that would hit zero leaves the current text alone. */
export function bumpPositive(raw: string, delta: number, fallback: number): string {
  const base = parsePositive(raw) ?? fallback;
  const next = Math.round((base + delta) * 1000) / 1000;
  if (!(next > 0)) return raw;
  return String(next);
}

/**
 * GPS log wins until the farmer taps a field. A fallback (the field already
 * on screen) is only used when GPS did not log one. Same log/ask split as
 * auto field select: a poor fix, a tie, or standing outside does not log.
 */
export function chosenEstimateFieldId(input: {
  pickedId: string | null;
  detectedId: string | null;
  fallbackId: string | null;
  ids: readonly string[];
}): string | null {
  const known = new Set(input.ids);
  for (const id of [input.pickedId, input.detectedId, input.fallbackId]) {
    if (id && known.has(id)) return id;
  }
  return null;
}
