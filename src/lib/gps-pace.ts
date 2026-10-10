/**
 * Two pace totals for one outing.
 * Phone: speeds the receiver actually reported.
 * Points: distance divided by time between accepted fixes.
 * A stopped tractor is 0 and stays in the average. A spike above the cap is left out.
 */

/** About 27 mph. Faster than a tractor in a hay field, slower than a bad GPS spike. */
export const RIDICULOUS_MPS = 12;
const TRACK_MIN_GAP_SEC = 0.2;
const PHONE_TRUST_GAP_SEC = 4;
const PHONE_TRUST_ACCURACY_M = 30;
const PHONE_WEIGHT_CAP_SEC = 5;
const POINTS_MIN_SEC = 2;
const PHONE_RECOVER_STREAK = 2;

export type PaceTotals = {
  trackDistM: number;
  trackSec: number;
  gpsDistM: number;
  gpsSec: number;
};

export type PaceFold = {
  pace: PaceTotals;
  paceShow: "phone" | "points";
  phoneStreak: number;
  lastPhoneMps: number | null;
};

export type PaceSample = {
  /** Meters from the previous accepted fix. Null when there is no previous fix, or the fix was a relocation. */
  distM: number | null;
  gapSec: number;
  reportedMps: number | null;
  accuracyM: number;
  hasPrevious: boolean;
};

export function emptyPace(): PaceTotals {
  return { trackDistM: 0, trackSec: 0, gpsDistM: 0, gpsSec: 0 };
}

export function emptyFold(): PaceFold {
  return { pace: emptyPace(), paceShow: "phone", phoneStreak: 0, lastPhoneMps: null };
}

export function trackAverageMps(pace: PaceTotals): number | null {
  if (!(pace.trackSec > TRACK_MIN_GAP_SEC)) return null;
  return pace.trackDistM / pace.trackSec;
}

export function phoneAverageMps(pace: PaceTotals): number | null {
  if (!(pace.gpsSec > 0)) return null;
  return pace.gpsDistM / pace.gpsSec;
}

/** True when this pair is kept. A too-fast pair is dropped, distance and time both. */
export function noteTrackSegment(pace: PaceTotals, distM: number, gapSec: number): boolean {
  if (!(gapSec > TRACK_MIN_GAP_SEC) || !Number.isFinite(distM) || distM < 0) return false;
  const segment = distM / gapSec;
  if (!Number.isFinite(segment) || segment > RIDICULOUS_MPS) return false;
  pace.trackDistM += distM;
  pace.trackSec += gapSec;
  return true;
}

/** Weight is the gap, capped so a long hole is not stored as ten minutes at one reading. */
export function notePhoneSpeed(pace: PaceTotals, reportedMps: number | null, gapSec: number): boolean {
  if (reportedMps == null || !Number.isFinite(reportedMps) || reportedMps < 0 || reportedMps > RIDICULOUS_MPS) {
    return false;
  }
  const weight = gapSec > 0 ? Math.min(gapSec, PHONE_WEIGHT_CAP_SEC) : 1;
  pace.gpsDistM += reportedMps * weight;
  pace.gpsSec += weight;
  return true;
}

function phoneTrustedNow(sample: PaceSample, segmentMps: number | null, segmentKept: boolean): boolean {
  const reported = sample.reportedMps;
  const reportedOk =
    reported != null && Number.isFinite(reported) && reported >= 0 && reported <= RIDICULOUS_MPS;
  const fresh = !(sample.gapSec > PHONE_TRUST_GAP_SEC);
  const accurate = Number.isFinite(sample.accuracyM) && sample.accuracyM >= 0 && sample.accuracyM <= PHONE_TRUST_ACCURACY_M;
  const wild = segmentMps != null && !segmentKept;
  let agrees = true;
  if (reportedOk && segmentMps != null && segmentKept) {
    const slack = Math.max(1.5, Math.max(reported as number, segmentMps) * 0.5);
    agrees = Math.abs((reported as number) - segmentMps) <= slack;
  }
  return reportedOk && fresh && accurate && agrees && !wild;
}

/** Fold one accepted fix into both totals and choose which one belongs on screen. */
export function foldPaceSample(prev: PaceFold, sample: PaceSample): PaceFold {
  if (sample.hasPrevious && !(sample.gapSec > 0)) return prev;
  const pace: PaceTotals = {
    trackDistM: prev.pace.trackDistM,
    trackSec: prev.pace.trackSec,
    gpsDistM: prev.pace.gpsDistM,
    gpsSec: prev.pace.gpsSec,
  };
  let segmentMps: number | null = null;
  let segmentKept = false;
  if (sample.distM != null && sample.gapSec > TRACK_MIN_GAP_SEC) {
    segmentMps = sample.distM / sample.gapSec;
    segmentKept = noteTrackSegment(pace, sample.distM, sample.gapSec);
  }
  notePhoneSpeed(pace, sample.reportedMps, sample.hasPrevious ? sample.gapSec : 0);
  const trusted = phoneTrustedNow(sample, segmentMps, segmentKept);
  const phoneStreak = trusted ? prev.phoneStreak + 1 : 0;
  let usePoints = prev.paceShow === "points";
  if (usePoints) {
    if (phoneStreak >= PHONE_RECOVER_STREAK) usePoints = false;
  } else if (!trusted && pace.trackSec >= POINTS_MIN_SEC) {
    usePoints = true;
  }
  return {
    pace,
    paceShow: usePoints ? "points" : "phone",
    phoneStreak,
    lastPhoneMps: trusted && sample.reportedMps != null ? sample.reportedMps : prev.lastPhoneMps,
  };
}
