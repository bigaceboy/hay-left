import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RIDICULOUS_MPS,
  emptyFold,
  foldPaceSample,
  notePhoneSpeed,
  noteTrackSegment,
  phoneAverageMps,
  trackAverageMps,
  type PaceFold,
  type PaceSample,
} from "./gps-pace.ts";

function sample(partial: Partial<PaceSample> & Pick<PaceSample, "distM" | "gapSec">): PaceSample {
  return {
    reportedMps: 4,
    accuracyM: 8,
    hasPrevious: true,
    ...partial,
  };
}

function drive(steps: PaceSample[]): PaceFold {
  return steps.reduce(foldPaceSample, emptyFold());
}

describe("point pace", () => {
  it("gets a speed from two points and refines it with the next", () => {
    const pace = { trackDistM: 0, trackSec: 0, gpsDistM: 0, gpsSec: 0 };
    assert.equal(noteTrackSegment(pace, 8, 2), true);
    assert.equal(trackAverageMps(pace), 4);
    assert.equal(noteTrackSegment(pace, 12, 2), true);
    assert.equal(trackAverageMps(pace), 5);
  });

  it("keeps a stop and drops a spike", () => {
    const pace = { trackDistM: 0, trackSec: 0, gpsDistM: 0, gpsSec: 0 };
    noteTrackSegment(pace, 40, 10);
    noteTrackSegment(pace, 0, 10);
    assert.equal(trackAverageMps(pace), 2);
    assert.equal(noteTrackSegment(pace, 40, 1), false);
    assert.equal(pace.trackDistM, 40);
    assert.equal(pace.trackSec, 20);
    assert.equal(noteTrackSegment(pace, RIDICULOUS_MPS, 1), true);
    assert.equal(noteTrackSegment(pace, RIDICULOUS_MPS + 0.1, 1), false);
  });
});

describe("phone pace", () => {
  it("weights readings by time and caps a long hole", () => {
    const pace = { trackDistM: 0, trackSec: 0, gpsDistM: 0, gpsSec: 0 };
    assert.equal(notePhoneSpeed(pace, 4, 0), true);
    assert.equal(notePhoneSpeed(pace, 0, 600), true);
    assert.equal(pace.gpsSec, 6);
    assert.equal(phoneAverageMps(pace), 4 / 6);
    assert.equal(notePhoneSpeed(pace, null, 1), false);
    assert.equal(notePhoneSpeed(pace, 40, 1), false);
    assert.equal(pace.gpsSec, 6);
  });
});

describe("which reading is on screen", () => {
  it("trusts the phone when it agrees with the points", () => {
    const fold = drive([
      sample({ distM: null, gapSec: 0, hasPrevious: false }),
      sample({ distM: 4, gapSec: 1 }),
      sample({ distM: 4, gapSec: 1 }),
    ]);
    assert.equal(fold.paceShow, "phone");
    assert.ok(Math.abs((phoneAverageMps(fold.pace) as number) - 4) < 1e-9);
    assert.equal(trackAverageMps(fold.pace), 4);
  });

  it("switches to the points when the phone says stopped but the tractor moved", () => {
    const fold = drive([
      sample({ distM: null, gapSec: 0, hasPrevious: false, reportedMps: 4 }),
      sample({ distM: 4, gapSec: 1, reportedMps: 4 }),
      sample({ distM: 8, gapSec: 2, reportedMps: 0 }),
    ]);
    assert.equal(fold.paceShow, "points");
    assert.equal(trackAverageMps(fold.pace), 4);
    assert.equal(phoneAverageMps(fold.pace), 2);
  });

  it("uses the points when the phone sends no speed", () => {
    const fold = drive([
      sample({ distM: null, gapSec: 0, hasPrevious: false, reportedMps: null }),
      sample({ distM: 4, gapSec: 1, reportedMps: null }),
      sample({ distM: 4, gapSec: 1, reportedMps: null }),
    ]);
    assert.equal(fold.paceShow, "points");
    assert.equal(trackAverageMps(fold.pace), 4);
    assert.equal(phoneAverageMps(fold.pace), null);
  });

  it("needs two steady phone readings in a row before switching back", () => {
    let fold = drive([
      sample({ distM: null, gapSec: 0, hasPrevious: false, reportedMps: null }),
      sample({ distM: 4, gapSec: 1, reportedMps: null }),
      sample({ distM: 4, gapSec: 1, reportedMps: null }),
    ]);
    assert.equal(fold.paceShow, "points");
    fold = foldPaceSample(fold, sample({ distM: 4, gapSec: 1, reportedMps: 4 }));
    assert.equal(fold.paceShow, "points");
    fold = foldPaceSample(fold, sample({ distM: 4, gapSec: 1, reportedMps: 4 }));
    assert.equal(fold.paceShow, "phone");
  });

  it("does not trust the phone across a spike or a stale, coarse fix", () => {
    let fold = drive([
      sample({ distM: null, gapSec: 0, hasPrevious: false }),
      sample({ distM: 4, gapSec: 1 }),
      sample({ distM: 4, gapSec: 1 }),
    ]);
    const before = fold.pace.trackSec;
    fold = foldPaceSample(fold, sample({ distM: 40, gapSec: 1, reportedMps: 4 }));
    assert.equal(fold.pace.trackSec, before);
    assert.equal(fold.paceShow, "points");
    assert.equal(fold.lastPhoneMps, 4);

    fold = foldPaceSample(fold, sample({ distM: 4, gapSec: 1, reportedMps: 4, accuracyM: 80 }));
    assert.equal(fold.paceShow, "points");
    fold = foldPaceSample(fold, sample({ distM: 4, gapSec: 1, reportedMps: 4 }));
    fold = foldPaceSample(fold, sample({ distM: 20, gapSec: 6, reportedMps: 3.4 }));
    assert.equal(fold.paceShow, "points");
  });

  it("leaves a relocation out of the point total and caps the phone weight", () => {
    let fold = drive([
      sample({ distM: null, gapSec: 0, hasPrevious: false, reportedMps: 3 }),
      sample({ distM: 6, gapSec: 2, reportedMps: 3 }),
    ]);
    fold = foldPaceSample(fold, sample({ distM: null, gapSec: 600, reportedMps: 0 }));
    assert.equal(fold.pace.trackDistM, 6);
    assert.equal(fold.pace.trackSec, 2);
    assert.equal(fold.pace.gpsSec, 1 + 2 + 5);
  });

  it("ignores a second sample with the same timestamp", () => {
    const once = drive([sample({ distM: null, gapSec: 0, hasPrevious: false, reportedMps: 2 })]);
    const twice = foldPaceSample(once, sample({ distM: 0, gapSec: 0, reportedMps: 9 }));
    assert.equal(twice.pace.gpsSec, once.pace.gpsSec);
    assert.equal(twice.paceShow, "phone");
  });
});
