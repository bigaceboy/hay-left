/**
 * Work time for "Begin logging anyway".
 * The route can draw before the tractor reaches the field.
 * Acres, hours, and the field pace wait until a fix is inside, and they pause again outside.
 */

export type WorkClock = {
  /** Ms already closed out as work. The open stretch is added at read time. */
  countedMs: number;
  /** When the current inside stretch started. Null while work is paused. */
  countStarted: number | null;
  /** True once a fix has counted inside the field. */
  entered: boolean;
};

export type WorkGateReason = "inside" | "outside" | "weak" | "none";

export type EntryKind = "waiting" | "logging" | "paused";

export function waitingClock(): WorkClock {
  return { countedMs: 0, countStarted: null, entered: false };
}

/** Open the clock while `counting` and close it while the fix is outside, weak, or paused. */
export function stepWorkClock(clock: WorkClock, now: number, counting: boolean): WorkClock {
  if (counting) {
    if (clock.countStarted != null) {
      return clock.entered ? clock : { ...clock, entered: true };
    }
    return { countedMs: clock.countedMs, countStarted: now, entered: true };
  }
  if (clock.countStarted == null) return clock;
  return {
    countedMs: clock.countedMs + Math.max(0, now - clock.countStarted),
    countStarted: null,
    entered: clock.entered,
  };
}

/** Work milliseconds. Stays at the closed total while the clock is paused. */
export function workCountedMs(clock: WorkClock, now: number): number {
  if (clock.countStarted == null) return clock.countedMs;
  return clock.countedMs + Math.max(0, now - clock.countStarted);
}

export type PaceGapSample = {
  distM: number | null;
  gapSec: number;
  hasPrevious: boolean;
};

/**
 * The first pace sample after a pause must not include the drive outside the field.
 * Dropping the gap keeps the road speed out of the field average.
 */
export function paceSampleOnEntry<T extends PaceGapSample>(sample: T, resumed: boolean): T {
  if (!resumed) return sample;
  return { ...sample, distM: null, gapSec: 0, hasPrevious: false };
}

/** Banner copy while a run is waiting on the selected boundary. */
export function entryStatus(input: {
  name: string;
  entered: boolean;
  counting: boolean;
  recording: boolean;
  reason: WorkGateReason;
}): { note: string; kind: EntryKind } {
  const name = input.name || "the field";
  if (input.counting) return { note: "Logging " + name, kind: "logging" };
  if (!input.entered) return { note: "Waiting to enter " + name, kind: "waiting" };
  if (!input.recording) return { note: "Logging paused", kind: "paused" };
  if (input.reason === "weak" || input.reason === "none") {
    return { note: "GPS weak · time paused", kind: "paused" };
  }
  return { note: "Outside " + name + " · time paused", kind: "paused" };
}
