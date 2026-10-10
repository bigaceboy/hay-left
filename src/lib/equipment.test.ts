import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EQUIPMENT, formatWidth, machineById, machinesFor } from "./equipment.ts";

describe("equipment catalog", () => {
  it("keeps unique ids and widths the guidance math can use", () => {
    const ids = new Set<string>();
    for (const machine of EQUIPMENT) {
      assert.equal(ids.has(machine.id), false, machine.id);
      ids.add(machine.id);
      assert.equal(/^[a-z0-9-]{1,80}$/.test(machine.id), true, machine.id);
      assert.ok(machine.widthFt >= 2 && machine.widthFt <= 80, machine.id);
      assert.ok(machine.jobs.length > 0, machine.id);
      assert.ok(machine.note.length > 10, machine.id);
    }
    assert.ok(EQUIPMENT.length > 100);
  });

  it("pins the BR7060 pickups and the Massey Ferguson 25", () => {
    const balers = machinesFor("bale", "br7060");
    assert.deepEqual(
      balers.filter((machine) => machine.yours).map((machine) => machine.widthFt),
      [3.75, 5, 5.92, 6.83],
    );
    const tedder = machineById("mf-25");
    assert.ok(tedder);
    assert.equal(tedder.widthFt, 8);
    assert.deepEqual(tedder.jobs, ["ted", "rake"]);
    assert.equal(machinesFor("ted", "massey 25")[0]?.id, "mf-25");
    assert.equal(machinesFor("mow", "br7060").length, 0);
    assert.equal(machineById("jd-3710-6")?.widthFt, 7);
    assert.equal(machineById("jd-3710-8")?.widthFt, 9.33);
    assert.equal(machineById("jd-1590-15")?.widthFt, 15);
    assert.equal(machineById("jd-1775nt-12")?.widthFt, 30);
    assert.equal(machineById("ci-3020-30")?.widthFt, 30);
    assert.ok(machinesFor("plow", "").length >= 3);
    assert.ok(machinesFor("till", "").length >= 4);
    assert.ok(machinesFor("seed", "").length >= 4);
    assert.ok(machinesFor("harvest", "").length >= 4);
    assert.equal(formatWidth(3.75), "3.75");
    assert.equal(formatWidth(5.92), "5.92");
    assert.equal(formatWidth(9), "9.0");
  });
});
