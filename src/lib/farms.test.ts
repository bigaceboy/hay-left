import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FIELD_COLORS, settleFarms, type FarmField } from "./farms.ts";
import { geocodePlace, parseCoordinates } from "./place.ts";

describe("farm migration", () => {
  it("puts outlined fields on one Rogersville farm and leaves practice off it", () => {
    const fields: FarmField[] = [
      { sim: false, origin: { lng: -83.22, lat: 36.35 } },
      { sim: false, origin: { lng: -83.2, lat: 36.37 }, color: "#7ec8ff" },
      { sim: true, origin: { lng: -83.2199, lat: 36.34876 }, farmId: "nope" },
    ];
    let n = 0;
    const settled = settleFarms(fields, undefined, null, () => "farm-" + ++n, 1000);
    assert.equal(settled.farms.length, 1);
    assert.equal(settled.farms[0].name, "Rogersville");
    assert.equal(settled.farms[0].zoom, 16);
    assert.ok(Math.abs((settled.farms[0].center?.lng ?? 0) + 83.21) < 1e-9);
    assert.ok(Math.abs((settled.farms[0].center?.lat ?? 0) - 36.36) < 1e-9);
    assert.equal(settled.activeFarmId, "farm-1");
    assert.equal(fields[0].farmId, "farm-1");
    assert.equal(fields[0].color, FIELD_COLORS[0]);
    assert.equal(fields[1].farmId, "farm-1");
    assert.equal(fields[1].color, "#7ec8ff");
    assert.equal(fields[2].farmId, null);
  });

  it("keeps a where-I-am field off the named farms", () => {
    const fields: FarmField[] = [{ sim: false, farmId: null, unassigned: true }];
    const settled = settleFarms(
      fields,
      [{ id: "tn", name: "Home", center: null, zoom: 16, created: 1, updated: 1 }],
      "tn",
      () => "x",
      1,
    );
    assert.equal(settled.activeFarmId, "tn");
    assert.equal(fields[0].farmId, null);
  });

  it("keeps named farms and parks an unlabeled field on the active one", () => {
    const fields: FarmField[] = [{ sim: false, farmId: "missing" }, { sim: false, farmId: "va" }];
    const settled = settleFarms(
      fields,
      [
        { id: "tn", name: "Rogersville", center: { lng: -83.01, lat: 36.41 }, zoom: 15, created: 1, updated: 2 },
        { id: "va", name: "Clinchport", center: null, zoom: 40, created: 3, updated: 4 },
      ],
      "va",
      () => "unused",
      1000,
    );
    assert.deepEqual(
      settled.farms.map((farm) => farm.name),
      ["Rogersville", "Clinchport"],
    );
    assert.equal(settled.farms[1].zoom, 19);
    assert.equal(settled.activeFarmId, "va");
    assert.equal(fields[0].farmId, "va");
    assert.equal(fields[1].farmId, "va");
  });

  it("falls back when the saved farm id is gone", () => {
    const settled = settleFarms([], [{ id: "tn", name: "Home", zoom: 16, created: 1, updated: 1 }], "gone", () => "x", 1);
    assert.equal(settled.activeFarmId, "tn");
  });
});

describe("place search", () => {
  it("reads latitude then longitude", () => {
    const hit = parseCoordinates("36.34876, -83.2199");
    assert.deepEqual(hit, { lat: 36.34876, lng: -83.2199 });
  });

  it("reads hemisphere letters in either order", () => {
    const hit = parseCoordinates("83.22 W, 36.35 N");
    assert.ok(hit);
    assert.ok(Math.abs(hit.lat - 36.35) < 1e-9);
    assert.ok(Math.abs(hit.lng + 83.22) < 1e-9);
  });

  it("treats a longitude-first pair as longitude when latitude would not fit", () => {
    assert.equal(parseCoordinates("-183.22, 36.35"), null);
    assert.deepEqual(parseCoordinates("120.5, 36.35"), { lng: 120.5, lat: 36.35 });
  });

  it("uses a coordinate pair without the network", async () => {
    const hit = await geocodePlace("36.35 -83.22");
    assert.ok(hit);
    assert.ok(Math.abs(hit.lat - 36.35) < 1e-9);
    assert.ok(Math.abs(hit.lng + 83.22) < 1e-9);
    assert.equal(await geocodePlace("  "), null);
    assert.equal(await geocodePlace("x"), null);
  });
});
