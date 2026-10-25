import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compareFieldOrder,
  fieldIdAtLngLat,
  migrateFieldActivity,
  slimWork,
  type LocatedField,
} from "./field-work.ts";

const square = (size: number): { x: number; y: number }[] => [
  { x: -size, y: -size },
  { x: size, y: -size },
  { x: size, y: size },
  { x: -size, y: size },
];

describe("activity migration", () => {
  it("files an old track under the latest outing and joins only the saved activity", () => {
    const moved = migrateFieldActivity({
      path: [[{ x: 1, y: 2 }]],
      coveredB64: "abc",
      acresM2: 40,
      inLegacyJob: true,
      sessions: [
        { job: "mow", started: 10 },
        { job: "rake", started: 50 },
      ],
      fallbackJob: "mow",
    });
    assert.equal(moved.work.rake?.coveredB64, "abc");
    assert.equal(moved.work.rake?.path[0][0].x, 1);
    assert.equal(moved.work.mow, undefined);
    assert.deepEqual(moved.jobs, ["mow"]);
  });

  it("uses the selected activity when the field was never saved as an outing", () => {
    const moved = migrateFieldActivity({
      path: [[{ x: 3, y: 4 }]],
      coveredB64: "",
      acresM2: 12,
      inLegacyJob: true,
      sessions: [],
      fallbackJob: "bale",
    });
    assert.equal(moved.work.bale?.acresM2, 12);
    assert.deepEqual(moved.jobs, ["bale"]);
  });

  it("leaves a field off every activity when it was not in the old job list", () => {
    const moved = migrateFieldActivity({
      path: [],
      coveredB64: "",
      acresM2: 0,
      inLegacyJob: false,
      sessions: [],
      fallbackJob: "mow",
    });
    assert.deepEqual(moved.jobs, []);
    assert.deepEqual(moved.work, {});
  });

  it("keeps a track that was already split by activity", () => {
    const moved = migrateFieldActivity({
      path: [[{ x: 9, y: 9 }]],
      coveredB64: "legacy",
      acresM2: 99,
      work: { ted: { path: [[{ x: 1, y: 1 }]], coveredB64: "ted-cells", acresM2: 5, done: true } },
      jobs: ["ted", "bale", "nope"],
      inLegacyJob: true,
      sessions: [{ job: "mow", started: 1 }],
      fallbackJob: "mow",
    });
    assert.equal(moved.work.ted?.done, true);
    assert.equal(moved.work.ted?.coveredB64, "ted-cells");
    assert.equal(moved.work.mow, undefined);
    assert.deepEqual(moved.jobs, ["ted", "bale"]);
  });

  it("drops coverage cells in the slim copy and keeps the route", () => {
    const slim = slimWork({
      mow: { path: [[{ x: 1, y: 2 }]], coveredB64: "heavy", acresM2: 8, done: false },
    });
    assert.equal(slim?.mow?.coveredB64, "");
    assert.equal(slim?.mow?.path[0][0].y, 2);
    assert.equal(slim?.mow?.acresM2, 8);
  });
});

describe("field at a fix", () => {
  const origin = { lng: -83.22, lat: 36.35 };
  const fields: LocatedField[] = [
    {
      id: "big",
      farmId: "church",
      origin,
      boundary: square(80),
      boundaryClosed: true,
      jobs: ["mow", "rake"],
    },
    {
      id: "small",
      farmId: "church",
      origin,
      boundary: square(20),
      boundaryClosed: true,
      jobs: ["mow"],
    },
    {
      id: "other-farm",
      farmId: "home",
      origin,
      boundary: square(10),
      boundaryClosed: true,
      jobs: ["mow"],
    },
    {
      id: "open",
      farmId: "church",
      origin,
      boundary: square(5),
      boundaryClosed: false,
      jobs: ["mow"],
    },
  ];

  it("prefers the outline already on this activity", () => {
    assert.equal(fieldIdAtLngLat(fields, origin.lng, origin.lat, "church", "rake"), "big");
  });

  it("uses the smaller outline when several match the activity", () => {
    assert.equal(fieldIdAtLngLat(fields, origin.lng, origin.lat, "church", "mow"), "small");
  });

  it("still picks a containing field that is not on the activity yet", () => {
    const bare = fields.map((field) => ({ ...field, jobs: [] as string[] }));
    assert.equal(fieldIdAtLngLat(bare, origin.lng, origin.lat, "church", "mow"), "small");
  });

  it("ignores a fix outside every outline", () => {
    assert.equal(fieldIdAtLngLat(fields, -80, 30, "church", "mow"), null);
  });
});

describe("field order", () => {
  it("keeps creation order until the farmer reorders", () => {
    const rows = [
      { name: "B", created: 2, sim: false },
      { name: "A", created: 1, sim: false },
      { name: "Practice", created: 0, sim: true },
    ].sort(compareFieldOrder);
    assert.deepEqual(
      rows.map((row) => row.name),
      ["A", "B", "Practice"],
    );
  });

  it("uses the saved order ahead of creation time", () => {
    const rows = [
      { name: "First made", created: 1, order: 1, sim: false },
      { name: "Second made", created: 2, order: 0, sim: false },
    ].sort(compareFieldOrder);
    assert.deepEqual(
      rows.map((row) => row.name),
      ["Second made", "First made"],
    );
  });
});
