import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyGpsJump, coarseGpsSample, staleGpsSample } from "./gps-jump.ts";

const home = { x: 0, y: 0 };
const farm = { x: 8000, y: 0 };

describe("gps jump filter", () => {
  it("keeps a normal step and drops one wild sample", () => {
    const step = classifyGpsJump({
      jumpM: 4,
      gapSec: 1,
      speedMps: 2,
      pending: null,
      raw: { x: 4, y: 0 },
    });
    assert.equal(step.accept, true);
    assert.equal(step.pending, null);

    const spike = classifyGpsJump({
      jumpM: 8000,
      gapSec: 1,
      speedMps: 0,
      pending: null,
      raw: farm,
    });
    assert.equal(spike.accept, false);
    assert.deepEqual(spike.pending, farm);
  });

  it("accepts the farm once a second sample agrees", () => {
    const first = classifyGpsJump({
      jumpM: 8000,
      gapSec: 1,
      speedMps: 0,
      pending: null,
      raw: farm,
    });
    const second = classifyGpsJump({
      jumpM: 8000,
      gapSec: 1,
      speedMps: 0,
      pending: first.pending,
      raw: { x: 8004, y: 2 },
    });
    assert.equal(second.accept, true);
    assert.equal(second.pending, null);
  });

  it("accepts a drive that happened while the phone was asleep", () => {
    const moved = classifyGpsJump({
      jumpM: 8000,
      gapSec: 10 * 60,
      speedMps: 0,
      pending: null,
      raw: farm,
    });
    assert.equal(moved.accept, true);
  });

  it("still rejects a five-mile jump that arrives in a few seconds", () => {
    const flash = classifyGpsJump({
      jumpM: 8000,
      gapSec: 12,
      speedMps: 0,
      pending: null,
      raw: farm,
    });
    assert.equal(flash.accept, false);
  });

  it("ignores a cached or mile-wide sample", () => {
    const now = 1_800_000_000_000;
    assert.equal(staleGpsSample(now - 60_000, now), true);
    assert.equal(staleGpsSample(now - 5_000, now), false);
    assert.equal(staleGpsSample(0, now), false);
    assert.equal(coarseGpsSample(5000), true);
    assert.equal(coarseGpsSample(12), false);
    assert.equal(coarseGpsSample(null), false);
    assert.equal(home.x, 0);
  });
});
