import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromLocal, M2_PER_ACRE, type LngLat } from "./geo.ts";
import { locateField, type LocateField } from "./field-locate.ts";
import {
  DEFAULT_SPEED_MPH,
  DEFAULT_WIDTH_FT,
  ESTIMATE_STORAGE_KEY,
  buildEstimate,
  bumpPositive,
  chosenEstimateFieldId,
  fieldAcres,
  formatHoursMinutes,
  parsePositive,
  readEstimateInputs,
  writeEstimateInputs,
} from "./work-estimate.ts";

const origin: LngLat = { lng: -83.22, lat: 36.35 };

function square(id: string, name: string, x0: number): LocateField {
  return {
    id,
    name,
    farmId: "farm",
    origin,
    closed: true,
    boundary: [
      { x: x0, y: 0 },
      { x: x0 + 200, y: 0 },
      { x: x0 + 200, y: 200 },
      { x: x0, y: 200 },
    ],
  };
}

function memoryStore(seed?: string) {
  const mem = new Map<string, string>();
  if (seed != null) mem.set(ESTIMATE_STORAGE_KEY, seed);
  return {
    getItem(key: string) {
      return mem.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      mem.set(key, value);
    },
  };
}

describe("formatHoursMinutes", () => {
  it("reads as hours and minutes", () => {
    assert.equal(formatHoursMinutes(1 + 35 / 60), "1 h 35 min");
    assert.equal(formatHoursMinutes(2), "2 h 0 min");
    assert.equal(formatHoursMinutes(35 / 60), "35 min");
    assert.equal(formatHoursMinutes(0), "0 min");
  });

  it("does not round a short job down to nothing", () => {
    assert.equal(formatHoursMinutes(0.2 / 60), "< 1 min");
  });
});

describe("field work estimate", () => {
  it("uses acres per hour = width in feet × speed in mph / 8.25", () => {
    const acres = 10;
    const view = buildEstimate(acres, "9", "4");
    assert.equal(view.ok, true);
    if (!view.ok) return;
    const rate = (9 * 4) / 8.25;
    assert.ok(Math.abs(view.acresPerHour - rate) < 1e-9);
    assert.equal(view.rateText, "4.36");
    assert.equal(view.idealText, "2 h 18 min");
    assert.equal(view.realisticText, "2 h 45 min");
    assert.equal(view.acresText, "10.0");
  });

  it("shortens the time when the implement is wider or the speed is higher", () => {
    const base = buildEstimate(20, "9", "4");
    const wider = buildEstimate(20, "18", "4");
    const faster = buildEstimate(20, "9", "8");
    assert.equal(base.ok && wider.ok && faster.ok, true);
    if (!base.ok || !wider.ok || !faster.ok) return;
    assert.ok(wider.acresPerHour > base.acresPerHour);
    assert.ok(faster.acresPerHour > base.acresPerHour);
    assert.equal(wider.idealText, faster.idealText);
  });

  it("adds about 20 percent for the realistic time", () => {
    const view = buildEstimate(8.25, "9", "4");
    assert.equal(view.ok, true);
    if (!view.ok) return;
    // 8.25 acres at 9×4/8.25 = 4.3636… ac/h is 1.888… h ideal, × 1.2 realistic.
    assert.equal(view.idealText, "1 h 53 min");
    assert.equal(view.realisticText, "2 h 16 min");
  });

  it("turns a saved outline into acres", () => {
    assert.equal(fieldAcres(10 * M2_PER_ACRE), 10);
    assert.equal(fieldAcres(null), null);
    assert.equal(fieldAcres(0), null);
    assert.equal(fieldAcres(-5), null);
  });

  it("asks for a positive width and speed", () => {
    assert.equal(parsePositive("9"), 9);
    assert.equal(parsePositive(" 4.5 "), 4.5);
    assert.equal(parsePositive("9."), 9);
    assert.equal(parsePositive(""), null);
    assert.equal(parsePositive("0"), null);
    assert.equal(parsePositive("-2"), null);
    assert.equal(parsePositive("fast"), null);
    const badWidth = buildEstimate(10, "0", "4");
    const badSpeed = buildEstimate(10, "9", "0");
    const badBoth = buildEstimate(10, "x", "y");
    assert.equal(badWidth.ok, false);
    assert.equal(badSpeed.ok, false);
    assert.equal(badBoth.ok, false);
    if (badWidth.ok || badSpeed.ok || badBoth.ok) return;
    assert.match(badWidth.message, /width/i);
    assert.match(badSpeed.message, /speed/i);
    assert.match(badBoth.message, /width and a speed/i);
  });

  it("says when the field has no acres", () => {
    const view = buildEstimate(null, "9", "4");
    assert.equal(view.ok, false);
    if (view.ok) return;
    assert.match(view.message, /no outline/i);
  });
});

describe("estimate defaults", () => {
  it("starts at 9 ft and 4 mph", () => {
    assert.equal(DEFAULT_WIDTH_FT, 9);
    assert.equal(DEFAULT_SPEED_MPH, 4);
    assert.deepEqual(readEstimateInputs(null), { width: "9", speed: "4" });
    assert.deepEqual(readEstimateInputs(memoryStore()), { width: "9", speed: "4" });
  });

  it("remembers the last width and speed and ignores junk", () => {
    const store = memoryStore();
    writeEstimateInputs(store, 12.5, 5);
    assert.deepEqual(readEstimateInputs(store), { width: "12.5", speed: "5" });
    writeEstimateInputs(store, 0, 3);
    assert.deepEqual(readEstimateInputs(store), { width: "12.5", speed: "5" });
    assert.deepEqual(readEstimateInputs(memoryStore("{")), { width: "9", speed: "4" });
    assert.deepEqual(readEstimateInputs(memoryStore(JSON.stringify({ widthFt: -1, speedMph: 6 }))), {
      width: "9",
      speed: "6",
    });
  });

  it("steps width and speed without drifting", () => {
    assert.equal(bumpPositive("9", 0.5, 9), "9.5");
    assert.equal(bumpPositive("0.5", -0.5, 9), "0.5");
    assert.equal(bumpPositive("nope", 0.5, 4), "4.5");
  });
});

describe("which field to estimate", () => {
  const north = square("north", "North", 0);
  const south = square("south", "South", 800);
  const insideNorth = fromLocal(origin, 40, 40);

  it("uses the field auto field select would log", () => {
    const decision = locateField(insideNorth, 8, [south, north]);
    assert.equal(decision.action, "log");
    const detectedId = decision.action === "log" ? decision.field.id : null;
    assert.equal(
      chosenEstimateFieldId({
        pickedId: null,
        detectedId,
        fallbackId: "south",
        ids: ["south", "north"],
      }),
      "north",
    );
  });

  it("keeps a field the farmer picked instead of the one GPS found", () => {
    const decision = locateField(insideNorth, 8, [south, north]);
    assert.equal(decision.action, "log");
    const detectedId = decision.action === "log" ? decision.field.id : null;
    assert.equal(
      chosenEstimateFieldId({
        pickedId: "south",
        detectedId,
        fallbackId: "north",
        ids: ["south", "north"],
      }),
      "south",
    );
  });

  it("does not invent a field when GPS only asks", () => {
    const decision = locateField(insideNorth, 80, [south, north]);
    assert.equal(decision.action, "ask");
    assert.equal(
      chosenEstimateFieldId({
        pickedId: null,
        detectedId: null,
        fallbackId: null,
        ids: ["south", "north"],
      }),
      null,
    );
    assert.equal(
      chosenEstimateFieldId({
        pickedId: null,
        detectedId: null,
        fallbackId: "south",
        ids: ["south", "north"],
      }),
      "south",
    );
  });
});
