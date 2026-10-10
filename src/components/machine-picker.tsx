import { useMemo, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { engine, type Snap } from "@/lib/engine";
import { formatWidth, jobNoun, machineById, machinesFor, type Machine } from "@/lib/equipment";
import { M_PER_FT } from "@/lib/geo";

export function MachinePicker({ snap, onClose }: { snap: Snap; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => machinesFor(snap.job, query), [snap.job, query]);
  const chosen = machineById(snap.equipmentId);
  const noun = jobNoun(snap.job);
  const widthOf = (feet: number) => (snap.units === "us" ? feet : feet * M_PER_FT);

  return (
    <div className="fixed inset-0 z-30 overflow-auto bg-bg safe-b">
      <div className="mx-auto w-full max-w-lg">
        <header className="sticky top-0 z-10 flex items-center gap-3 bg-bg px-4 py-3">
          <button
            type="button"
            aria-label="Close machine list"
            onClick={onClose}
            className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface"
          >
            <ChevronLeft className="size-5" />
          </button>
          <h1 className="text-xl font-semibold">Choose a {noun}</h1>
        </header>
        <div className="grid gap-3 px-4 pb-8">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search brand or model"
            aria-label="Search machines"
            className="h-14 rounded-xl border border-line bg-surface px-3 text-base"
          />
          <p className="text-sm text-muted">
            {rows.length} {noun}
            {rows.length === 1 ? "" : "s"}. The list follows the activity you picked. A range starts at the narrow published width. Plow width is bottoms times that cut.
          </p>
          {chosen && (
            <button
              type="button"
              onClick={() => engine.setEquipment(null)}
              className="h-12 rounded-xl border border-line bg-surface-2 text-sm font-semibold"
            >
              Clear {chosen.brand} {chosen.model}
            </button>
          )}
          {rows.length === 0 && (
            <p className="rounded-xl border border-line bg-surface px-3 py-4 text-sm">
              No match. Close this list and set the width with + or − or a preset. You can still cut.
            </p>
          )}
          <ul className="grid gap-2">
            {rows.map((machine) => (
              <li key={machine.id}>
                <MachineRow
                  machine={machine}
                  selected={snap.equipmentId === machine.id}
                  widthLabel={`${formatWidth(widthOf(machine.widthFt))} ${snap.units === "us" ? "ft" : "m"}`}
                  onPick={() => {
                    engine.setEquipment(machine.id, machine.widthFt);
                    onClose();
                  }}
                />
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            Widths are published cutting, raking, tedding, pickup, plow, tillage, seeding, or header widths. Baler width is the pickup, not the bale size. Overlap stays on the dial. If your model is missing, set the width by hand.
          </p>
        </div>
      </div>
    </div>
  );
}

function MachineRow({
  machine,
  selected,
  widthLabel,
  onPick,
}: {
  machine: Machine;
  selected: boolean;
  widthLabel: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className={
        "flex min-h-14 w-full items-start justify-between gap-3 rounded-xl border px-3 py-3 text-left " +
        (selected ? "border-transparent bg-amber text-amber-ink" : "border-line bg-surface")
      }
    >
      <span className="min-w-0">
        <span className="block text-base font-semibold">
          {machine.yours ? "Your " : ""}
          {machine.brand} {machine.model}
        </span>
        <span className={"mt-1 block text-sm " + (selected ? "text-amber-ink" : "text-muted")}>{machine.note}</span>
      </span>
      <span className="num shrink-0 text-lg">{widthLabel}</span>
    </button>
  );
}
