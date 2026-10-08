import type { XY } from "@/lib/geo";

/** A fix this much older than "now" is a cached point from somewhere else. */
const STALE_MS = 20_000;
/** A cell or Wi-Fi guess, not a tractor. Real GPS in the open is well under this. */
const COARSE_M = 1500;
/** After the watch has been quiet this long, the next fix can be a new place. */
const QUIET_SEC = 12;
/** Two samples inside this distance agree, so the new place is real. */
const AGREE_M = 40;

export function staleGpsSample(timestamp: number, now: number): boolean {
  if (!Number.isFinite(timestamp) || timestamp < 1e11) return false;
  const age = now - timestamp;
  return age > STALE_MS && age < 24 * 60 * 60 * 1000;
}

export function coarseGpsSample(accuracy: number | null | undefined): boolean {
  return accuracy != null && Number.isFinite(accuracy) && accuracy > COARSE_M;
}

/**
 * A one-sample teleport while fixes are arriving is a glitch and is rejected.
 * A move after the phone slept, or a second sample that lands on the same spot,
 * is where the tractor actually is.
 */
export function classifyGpsJump(input: {
  jumpM: number;
  gapSec: number;
  speedMps: number;
  pending: XY | null;
  raw: XY;
}): { accept: boolean; pending: XY | null } {
  const gap = Number.isFinite(input.gapSec) && input.gapSec > 0 ? input.gapSec : 0;
  const speed = Number.isFinite(input.speedMps) && input.speedMps > 0 ? input.speedMps : 0;
  const allow = gap >= QUIET_SEC ? gap * 45 + 100 : Math.max(8, speed * Math.max(gap, 1) + 12);
  if (!(input.jumpM > allow)) return { accept: true, pending: null };
  if (input.pending && Math.hypot(input.raw.x - input.pending.x, input.raw.y - input.pending.y) <= AGREE_M) {
    return { accept: true, pending: null };
  }
  return { accept: false, pending: { x: input.raw.x, y: input.raw.y } };
}
