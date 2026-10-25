import { useEffect, useRef, useState } from "react";
import { engine, type Snap } from "@/lib/engine";
import { geocodePlace, type PlaceHit } from "@/lib/place";

/** Farm switcher. Stays off the GPS Progress screen so the cab stays simple. */
export function FarmBar({
  snap,
  className = "mt-4",
  compact = false,
  onPick,
  onView,
  onShowFarm,
  onHere,
  hereLabel,
  selectedId,
}: {
  snap: Snap;
  className?: string;
  compact?: boolean;
  /** Called after a choice, including the farm that was already showing. Empty id is the here choice. */
  onPick?: (id: string) => void;
  /** Opens the farm map without leaving the name row. */
  onView?: () => void;
  /** Frames the saved farm without changing the saved view. Used on Outline after Find me. */
  onShowFarm?: () => void;
  /** Starts GPS progress here, without filing the run on a farm. */
  onHere?: () => void;
  /** Extra first row, used by Outline so the map can follow GPS until a farm is picked. */
  hereLabel?: string;
  /** Selected option when `hereLabel` is set. "" selects that row. */
  selectedId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const [armDelete, setArmDelete] = useState(false);
  const gps = snap.running && snap.source === "gps";
  const farmId = snap.activeFarmId ?? "";
  const farmName = snap.activeFarmName ?? "Farm";
  const value = hereLabel ? (selectedId ?? "") : farmId;

  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        <select
          aria-label="Farm"
          value={value}
          disabled={gps || (snap.farms.length === 0 && !hereLabel)}
          onChange={(e) => {
            const id = e.target.value;
            if (id) engine.switchFarm(id);
            onPick?.(id);
          }}
          className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-base disabled:opacity-60"
        >
          {hereLabel && <option value="">{hereLabel}</option>}
          {snap.farms.map((farm) => (
            <option key={farm.id} value={farm.id}>
              {farm.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={gps}
          onClick={() => setOpen(true)}
          className="h-12 shrink-0 rounded-xl border border-line bg-surface px-3 text-sm font-semibold disabled:opacity-40"
        >
          New farm
        </button>
        {onShowFarm && (
          <button
            type="button"
            onClick={onShowFarm}
            className="h-12 shrink-0 rounded-xl border border-line bg-surface px-2.5 text-sm font-semibold"
          >
            Show farm
          </button>
        )}
      </div>
      {gps && <p className="mt-2 text-sm text-muted">End the GPS run before switching farms.</p>}
      {!compact && (
      <div className="mt-2 flex flex-wrap gap-2">
        {onView && !renaming && (
          <button
            type="button"
            onClick={onView}
            className="h-10 rounded-full bg-amber px-3 text-sm font-semibold text-amber-ink"
          >
            View farm
          </button>
        )}
        {onHere && !renaming && (
          <button
            type="button"
            disabled={gps}
            onClick={onHere}
            className="h-10 rounded-full border border-line bg-surface px-3 text-sm font-semibold disabled:opacity-40"
          >
            Where I am
          </button>
        )}
        {renaming ? (
          <form
            className="flex min-w-0 flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (farmId) engine.renameFarm(farmId, draft);
              setRenaming(false);
            }}
          >
            <input
              value={draft}
              onChange={(e) => {
                const next = e.target.value;
                setDraft(next);
                if (farmId && next.trim()) engine.renameFarm(farmId, next);
              }}
              onBlur={() => {
                if (farmId && draft.trim()) engine.renameFarm(farmId, draft);
              }}
              aria-label="Farm name"
              className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-base"
            />
            <button type="submit" className="h-11 rounded-xl bg-green px-3 text-sm font-semibold text-green-ink">
              Save
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraft(farmName);
              setRenaming(true);
              setArmDelete(false);
            }}
            className="h-10 rounded-full border border-line bg-surface px-3 text-sm font-semibold"
          >
            Rename
          </button>
        )}
        {snap.farms.length > 1 && !renaming && (
          armDelete ? (
            <>
              <button
                type="button"
                disabled={gps}
                onClick={() => {
                  if (farmId) engine.deleteFarm(farmId);
                  setArmDelete(false);
                }}
                className="h-10 rounded-full border border-line bg-surface-2 px-3 text-sm font-semibold text-steer disabled:opacity-40"
              >
                {"Delete " + farmName}
              </button>
              <button
                type="button"
                onClick={() => setArmDelete(false)}
                className="h-10 rounded-full border border-line px-3 text-sm font-semibold"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={gps}
              onClick={() => setArmDelete(true)}
              className="h-10 rounded-full border border-line px-3 text-sm font-semibold disabled:opacity-40"
            >
              Delete farm
            </button>
          )
        )}
      </div>
      )}
      {open && <NewFarmSheet onClose={() => setOpen(false)} />}
    </div>
  );
}

export function NewFarmSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [place, setPlace] = useState("");
  const [hit, setHit] = useState<PlaceHit | null>(null);
  const [status, setStatus] = useState("The name is saved as you type and shows in the farm list.");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const madeRef = useRef<string | null>(null);
  const hitRef = useRef<PlaceHit | null>(null);
  const nameRef = useRef("");
  hitRef.current = hit;
  nameRef.current = name;

  const keepFarm = () => {
    const clean = nameRef.current.trim();
    if (!clean) return false;
    const placeHit = hitRef.current;
    const spot = placeHit ? { lng: placeHit.lng, lat: placeHit.lat } : null;
    if (!madeRef.current) {
      const id = engine.createFarm(clean, spot, spot ? 16 : undefined);
      if (!id) {
        setStatus("End the GPS run before adding a farm.");
        return false;
      }
      madeRef.current = id;
      setMade(id);
      setStatus(clean + " is in the farm list.");
      return true;
    }
    engine.renameFarm(madeRef.current, clean);
    if (spot) engine.setFarmView(spot, 16);
    setStatus(clean + " is in the farm list.");
    return true;
  };
  const keepRef = useRef(keepFarm);
  keepRef.current = keepFarm;

  useEffect(() => {
    return () => {
      const clean = nameRef.current.trim();
      if (!clean) return;
      const placeHit = hitRef.current;
      const spot = placeHit ? { lng: placeHit.lng, lat: placeHit.lat } : null;
      if (!madeRef.current) {
        const id = engine.createFarm(clean, spot, spot ? 16 : undefined);
        if (id) madeRef.current = id;
        return;
      }
      engine.renameFarm(madeRef.current, clean);
      if (spot) engine.setFarmView(spot, 16);
    };
  }, []);

  useEffect(() => {
    const clean = name.trim();
    if (!clean) return;
    const timer = window.setTimeout(() => {
      keepRef.current();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [name, hit]);

  const search = async () => {
    setBusy(true);
    setStatus("Searching…");
    const found = await geocodePlace(place);
    setBusy(false);
    if (!found) {
      setHit(null);
      setStatus("No place found. Try a town, or coordinates like 36.35, -83.22.");
      return;
    }
    setHit(found);
    setStatus(found.label);
  };

  return (
    <div className="fixed inset-0 z-40 overflow-auto bg-bg safe-b">
      <div className="mx-auto w-full max-w-lg px-4 pt-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">New farm</h2>
          <button
            type="button"
            onClick={() => {
              keepFarm();
              onClose();
            }}
            className="h-12 rounded-xl border border-line bg-surface px-4 text-sm font-semibold"
          >
            Close
          </button>
        </div>
        <p className="mt-2 text-sm text-muted">Name the farm. It is kept on this phone as soon as the name is in the box.</p>
        <label className="mt-4 block text-sm font-semibold text-muted" htmlFor="farm-name">
          Farm name
        </label>
        <input
          id="farm-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Clinchport"
          className="mt-2 h-12 w-full rounded-xl border border-line bg-surface px-3 text-base"
        />
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <input
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            placeholder="Address, town, or 36.35, -83.22"
            aria-label="Place for the new farm"
            className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-base"
          />
          <button
            type="submit"
            disabled={busy || place.trim().length === 0}
            className="h-12 shrink-0 rounded-xl border border-line bg-surface px-3 text-sm font-semibold disabled:opacity-40"
          >
            Search
          </button>
        </form>
        <p className="mt-2 text-sm text-muted">{status}</p>
        <button
          type="button"
          disabled={name.trim().length === 0}
          onClick={() => {
            if (!keepFarm()) return;
            onClose();
          }}
          className="mt-4 flex h-14 w-full items-center justify-center rounded-xl bg-green text-base font-semibold text-green-ink disabled:opacity-40"
        >
          {made ? "Done" : "Create farm"}
        </button>
      </div>
    </div>
  );
}
