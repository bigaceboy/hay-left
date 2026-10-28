import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  entryStatus,
  paceSampleOnEntry,
  stepWorkClock,
  waitingClock,
  workCountedMs,
} from "./entry-clock.ts";

describe("work time starts at the field boundary", () => {
  it("counts nothing on the way to the field", () => {
    let clock = waitingClock();
    clock = stepWorkClock(clock, 0, false);
    clock = stepWorkClock(clock, 10_000, false);
    assert.equal(clock.entered, false);
    assert.equal(workCountedMs(clock, 10_000), 0);
  });

  it("starts at the moment the fix enters and ignores the approach", () => {
    let clock = waitingClock();
    clock = stepWorkClock(clock, 0, false);
    clock = stepWorkClock(clock, 10_000, true);
    assert.equal(workCountedMs(clock, 16_000), 6_000);
    assert.equal(clock.entered, true);
  });

  it("pauses outside and resumes on the next entry without adding the gap", () => {
    let clock = waitingClock();
    clock = stepWorkClock(clock, 10_000, true);
    clock = stepWorkClock(clock, 16_000, false);
    assert.equal(workCountedMs(clock, 20_000), 6_000);
    clock = stepWorkClock(clock, 20_000, true);
    assert.equal(workCountedMs(clock, 25_000), 11_000);
  });

  it("pauses while the fix is weak and keeps the earlier work", () => {
    let clock = stepWorkClock(waitingClock(), 0, true);
    clock = stepWorkClock(clock, 4_000, false);
    clock = stepWorkClock(clock, 9_000, false);
    assert.equal(workCountedMs(clock, 9_000), 4_000);
    clock = stepWorkClock(clock, 9_000, true);
    assert.equal(workCountedMs(clock, 12_000), 7_000);
  });

  it("does not log time when the run never enters", () => {
    const clock = stepWorkClock(waitingClock(), 0, false);
    assert.equal(clock.entered, false);
    assert.equal(workCountedMs(clock, 60_000), 0);
  });
});

describe("field pace after the approach", () => {
  it("drops the outside gap on the first sample back inside", () => {
    const sample = paceSampleOnEntry(
      { distM: 800, gapSec: 240, hasPrevious: true, reportedMps: 3 },
      true,
    );
    assert.equal(sample.distM, null);
    assert.equal(sample.gapSec, 0);
    assert.equal(sample.hasPrevious, false);
    assert.equal(sample.reportedMps, 3);
  });

  it("keeps a normal sample once counting is already open", () => {
    const sample = { distM: 12, gapSec: 2, hasPrevious: true };
    assert.equal(paceSampleOnEntry(sample, false), sample);
  });
});

describe("entry status", () => {
  it("waits, then logs, then pauses outside or on a weak fix", () => {
    assert.deepEqual(
      entryStatus({ name: "Field X", entered: false, counting: false, recording: true, reason: "outside" }),
      { note: "Waiting to enter Field X", kind: "waiting" },
    );
    assert.deepEqual(
      entryStatus({ name: "Field X", entered: true, counting: true, recording: true, reason: "inside" }),
      { note: "Logging Field X", kind: "logging" },
    );
    assert.deepEqual(
      entryStatus({ name: "Field X", entered: true, counting: false, recording: true, reason: "outside" }),
      { note: "Outside Field X · time paused", kind: "paused" },
    );
    assert.deepEqual(
      entryStatus({ name: "Field X", entered: true, counting: false, recording: true, reason: "weak" }),
      { note: "GPS weak · time paused", kind: "paused" },
    );
  });
});
