import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextTravelHeading, panForFinger, progressCameraTarget, travelCourse, wrapAngle } from "./geo.ts";
import { patchRect } from "./imagery.ts";

describe("travel heading", () => {
  it("turns toward east when the track moves east", () => {
    const heading = nextTravelHeading(0, 10, 0);
    assert.ok(heading != null);
    assert.ok(Math.abs(heading - (Math.PI / 2) * 0.85) < 1e-9);
  });

  it("turns toward south on a long southbound segment", () => {
    const heading = nextTravelHeading(0, 0, -20);
    assert.ok(heading != null);
    assert.ok(Math.abs(wrapAngle(heading - Math.PI)) < 0.5);
  });

  it("holds the last heading when the fix barely moves", () => {
    assert.equal(nextTravelHeading(1.2, 0.4, 0.3), null);
  });
});

describe("travel course", () => {
  it("points east, north, and nowhere on a short chord", () => {
    assert.ok(Math.abs((travelCourse(10, 0) ?? 99) - Math.PI / 2) < 1e-9);
    assert.equal(travelCourse(0, 10), 0);
    assert.equal(travelCourse(1, 1), null);
  });
});

describe("map pan", () => {
  it("slides the camera with the finger while north is up", () => {
    const next = panForFinger(0, 0, 20, -10, 2, 0);
    assert.equal(next.x, -10);
    assert.equal(next.y, -5);
  });
});

describe("progress camera", () => {
  const tractor = { x: 12, y: 40 };
  const field = { x: 0, y: 0 };

  it("opens GPS Progress on the tractor", () => {
    const target = progressCameraTarget({
      progress: true,
      review: false,
      hasFix: true,
      tractor,
      anchor: null,
      fieldCenter: field,
    });
    assert.deepEqual(target, tractor);
  });

  it("holds a pan and still frames a saved review on the field", () => {
    const anchor = { x: 8, y: 8 };
    assert.deepEqual(
      progressCameraTarget({ progress: true, review: false, hasFix: true, tractor, anchor, fieldCenter: field }),
      anchor,
    );
    assert.deepEqual(
      progressCameraTarget({ progress: true, review: true, hasFix: true, tractor, anchor: null, fieldCenter: field }),
      field,
    );
  });
});

describe("imagery parent tile", () => {
  it("crops the southeast quadrant of the parent", () => {
    const rect = patchRect(1, 5, 3, 256, 256);
    assert.equal(rect.parentX, 2);
    assert.equal(rect.parentY, 1);
    assert.equal(rect.sx, 128);
    assert.equal(rect.sy, 128);
    assert.equal(rect.sw, 128);
    assert.equal(rect.sh, 128);
  });

  it("uses the whole image at the requested zoom", () => {
    const rect = patchRect(0, 4, 9, 256, 256);
    assert.equal(rect.parentX, 4);
    assert.equal(rect.parentY, 9);
    assert.equal(rect.sx, 0);
    assert.equal(rect.sy, 0);
    assert.equal(rect.sw, 256);
  });
});
