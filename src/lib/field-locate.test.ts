import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromLocal, type LngLat } from "./geo.ts";
import {
  CENTER_REACH_M,
  CROSS_FIXES,
  advanceCrossing,
  locateField,
  namedFieldCheck,
  workCountDecision,
  type LocateField,
} from "./field-locate.ts";

const origin: LngLat = { lng: -83.22, lat: 36.35 };

function square(id: string, name: string, x0: number, y0: number, x1: number, y1: number): LocateField {
  return {
    id,
    name,
    farmId: "farm",
    origin,
    closed: true,
    boundary: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  };
}

function pin(id: string, name: string, x: number, y: number): LocateField {
  return {
    id,
    name,
    farmId: "farm",
    origin: fromLocal(origin, x, y),
    boundary: [],
    closed: false,
  };
}

const fieldX = square("x", "Field X", 0, 0, 100, 100);
const fieldY = square("y", "Field Y", 500, 0, 600, 100);
const insideX = fromLocal(origin, 50, 50);
const outside = fromLocal(origin, -40, 50);

describe("locateField", () => {
  it("logs the field that contains the fix, not the first field in the list", () => {
    const decision = locateField(insideX, 8, [fieldY, fieldX]);
    assert.equal(decision.action, "log");
    if (decision.action !== "log") return;
    assert.equal(decision.field.id, "x");
    assert.equal(decision.field.name, "Field X");
    assert.equal(decision.reason, "inside");
  });

  it("asks when the fix is outside every outline and highlights the nearest", () => {
    const decision = locateField(outside, 8, [fieldY, fieldX]);
    assert.equal(decision.action, "ask");
    if (decision.action !== "ask") return;
    assert.equal(decision.reason, "outside");
    assert.equal(decision.highlightId, "x");
  });

  it("asks on a poor fix even when the point sits inside a field", () => {
    const decision = locateField(insideX, 80, [fieldY, fieldX]);
    assert.equal(decision.action, "ask");
    if (decision.action !== "ask") return;
    assert.equal(decision.reason, "poor-fix");
    assert.equal(decision.highlightId, "x");
  });

  it("asks when there is no fix", () => {
    const decision = locateField(null, null, [fieldY, fieldX]);
    assert.equal(decision.action, "ask");
    if (decision.action !== "ask") return;
    assert.equal(decision.reason, "no-fix");
    assert.equal(decision.highlightId, null);
  });

  it("logs the outline the point is deepest inside", () => {
    const sliver = square("s", "Sliver", 0, 0, 40, 100);
    const point = fromLocal(origin, 35, 50);
    const decision = locateField(point, 6, [sliver, fieldX]);
    assert.equal(decision.action, "log");
    if (decision.action !== "log") return;
    assert.equal(decision.field.id, "x");
  });

  it("asks when two outlines are about equally deep", () => {
    const twin = square("t", "Twin", 0, 0, 100, 100);
    const point = fromLocal(origin, 50, 50);
    const decision = locateField(point, 6, [fieldX, twin]);
    assert.equal(decision.action, "ask");
    if (decision.action !== "ask") return;
    assert.equal(decision.reason, "overlap");
    assert.ok(decision.highlightId === "x" || decision.highlightId === "t");
  });

  it("logs the nearest pin inside the reach when no outline contains the fix", () => {
    const near = pin("near", "Pin field", 0, 0);
    const far = pin("far", "Far pin", 300, 0);
    const point = fromLocal(origin, 30, 0);
    const decision = locateField(point, 5, [far, near]);
    assert.equal(decision.action, "log");
    if (decision.action !== "log") return;
    assert.equal(decision.field.id, "near");
    assert.equal(decision.reason, "center");
  });

  it("asks when the nearest pin is beyond the reach", () => {
    const near = pin("near", "Pin field", 0, 0);
    const point = fromLocal(origin, CENTER_REACH_M + 50, 0);
    const decision = locateField(point, 5, [near]);
    assert.equal(decision.action, "ask");
    if (decision.action !== "ask") return;
    assert.equal(decision.reason, "outside");
    assert.equal(decision.highlightId, "near");
  });

  it("asks instead of a pin when an outline edge is closer", () => {
    const near = pin("near", "Pin field", 200, 0);
    const point = fromLocal(origin, -15, 50);
    const decision = locateField(point, 5, [fieldX, near]);
    assert.equal(decision.action, "ask");
    if (decision.action !== "ask") return;
    assert.equal(decision.highlightId, "x");
  });
});

describe("advanceCrossing", () => {
  const base = {
    activeId: "x",
    fields: [fieldX, fieldY],
    seenInsideActive: false,
    streakId: null as string | null,
    streak: 0,
    dismissedId: null as string | null,
  };

  it("stays quiet until the tractor has been inside the active field", () => {
    const next = advanceCrossing({ ...base, point: fromLocal(origin, 550, 50) });
    assert.equal(next.raise, null);
    assert.equal(next.seenInsideActive, false);
  });

  it("prompts only after several fixes inside the next field", () => {
    let state = advanceCrossing({ ...base, point: insideX });
    assert.equal(state.seenInsideActive, true);
    assert.equal(state.raise, null);
    const entered = fromLocal(origin, 550, 50);
    for (let i = 0; i < CROSS_FIXES - 1; i++) {
      state = advanceCrossing({ ...base, ...state, point: entered });
      assert.equal(state.raise, null);
    }
    state = advanceCrossing({ ...base, ...state, point: entered });
    assert.deepEqual(state.raise, { id: "y", name: "Field Y" });
  });

  it("does not repeat a prompt the farmer dismissed until they return", () => {
    const entered = fromLocal(origin, 550, 50);
    const held = advanceCrossing({
      ...base,
      point: entered,
      seenInsideActive: true,
      dismissedId: "y",
    });
    assert.equal(held.raise, null);
    const back = advanceCrossing({ ...base, ...held, point: insideX });
    assert.equal(back.dismissedId, null);
    assert.equal(back.backInside, true);
  });
});

describe("namedFieldCheck", () => {
  const house = fromLocal(origin, -8000, 0);

  it("logs when a tight fix is inside the named field", () => {
    assert.equal(namedFieldCheck(insideX, 8, fieldX, [fieldY]).action, "log");
  });

  it("refuses a tight fix that is miles from the named field", () => {
    const decision = namedFieldCheck(house, 12, fieldX, [fieldY]);
    assert.equal(decision.action, "mismatch");
    if (decision.action !== "mismatch") return;
    assert.ok((decision.meters ?? 0) > 1000);
    assert.equal(decision.insideId, null);
  });

  it("names the other field when the fix is inside that one", () => {
    const decision = namedFieldCheck(fromLocal(origin, 550, 50), 8, fieldX, [fieldY]);
    assert.equal(decision.action, "mismatch");
    if (decision.action !== "mismatch") return;
    assert.equal(decision.insideId, "y");
  });

  it("waits when the fix is close but not tight enough to be sure", () => {
    const decision = namedFieldCheck(outside, 80, fieldX);
    assert.equal(decision.action, "wait");
  });

  it("waits until there is a fix", () => {
    assert.equal(namedFieldCheck(null, null, fieldX).action, "wait");
  });
});

describe("workCountDecision", () => {
  it("counts a tight fix inside the boundary", () => {
    assert.deepEqual(workCountDecision(insideX, 8, fieldX), { count: true, reason: "inside" });
  });

  it("does not count a fix outside the boundary", () => {
    assert.deepEqual(workCountDecision(outside, 8, fieldX), { count: false, reason: "outside" });
  });

  it("pauses on a weak fix near the field and counts again once it is inside", () => {
    assert.equal(workCountDecision(outside, 80, fieldX).count, false);
    assert.equal(workCountDecision(outside, 80, fieldX).reason, "weak");
    assert.deepEqual(workCountDecision(insideX, 8, fieldX), { count: true, reason: "inside" });
  });

  it("pauses a loose fix even when the point sits inside the outline", () => {
    assert.deepEqual(workCountDecision(insideX, 40, fieldX), { count: false, reason: "weak" });
  });

  it("does not count when there is no fix", () => {
    assert.deepEqual(workCountDecision(null, null, fieldX), { count: false, reason: "none" });
  });
});
