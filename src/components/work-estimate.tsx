import { useEffect, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { engine, type Snap } from "@/lib/engine";
import { locateField, type LocateDecision } from "@/lib/field-locate";
import {
  DEFAULT_SPEED_MPH,
  DEFAULT_WIDTH_FT,
  buildEstimate,
  bumpPositive,
  chosenEstimateFieldId,
  fieldAcres,
  formatAcres,
  parsePositive,
  readEstimateInputs,
  writeEstimateInputs,
} from "@/lib/work-estimate";

function browserStore(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function sameDecision(prev: LocateDecision | null, next: LocateDecision): boolean {
  if (!prev || prev.action !== next.action) return false;
  if (prev.action === "log" && next.action === "log") return prev.field.id === next.field.id;
  return prev.action === "ask" && next.action === "ask" && prev.reason === next.reason && prev.highlightId === next.highlightId;
}

function gpsLine(
  decision: LocateDecision | null,
  problem: string | null,
  selectedName: string | null,
): string {
  if (!decision) return problem ?? "Checking GPS for the field you are in.";
  if (decision.action === "log") {
    if (selectedName && selectedName !== decision.field.name) {
      return "You are inside " + decision.field.name + ". This estimate is for " + selectedName + ".";
    }
    return "You are inside " + decision.field.name + ".";
  }
  if (decision.reason === "poor-fix") return "GPS is not tight enough to choose a field. Pick one below.";
  if (decision.reason === "overlap") return "You are inside more than one field. Pick the one to estimate.";
  if (decision.reason === "no-fix") return problem ?? "No GPS fix yet. Pick a field, or wait for a fix.";
  return "You are not inside a saved field. Pick one below.";
}

export function WorkEstimate({
  snap,
  fallbackId,
  onBack,
}: {
  snap: Snap;
  /** Field already on screen. GPS replaces this when it logs a field and the farmer has not picked. */
  fallbackId: string | null;
  onBack: () => void;
}) {
  const [width, setWidth] = useState(String(DEFAULT_WIDTH_FT));
  const [speed, setSpeed] = useState(String(DEFAULT_SPEED_MPH));
  const [hydrated, setHydrated] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [decision, setDecision] = useState<LocateDecision | null>(null);
  const [gpsProblem, setGpsProblem] = useState<string | null>(null);

  useEffect(() => {
    const saved = readEstimateInputs(browserStore());
    setWidth(saved.width);
    setSpeed(saved.speed);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const widthFt = parsePositive(width);
    const speedMph = parsePositive(speed);
    if (widthFt != null && speedMph != null) writeEstimateInputs(browserStore(), widthFt, speedMph);
  }, [hydrated, width, speed]);

  useEffect(() => {
    const applyEngineFix = () => {
      const fix = engine.gpsFix();
      if (!fix) return;
      const next = locateField({ lng: fix.lng, lat: fix.lat }, fix.accuracyM, engine.fieldShapes());
      setGpsProblem(null);
      setDecision((prev) => (sameDecision(prev, next) ? prev : next));
    };
    applyEngineFix();
    return engine.subscribe(applyEngineFix);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let watch: number | null = null;
    const apply = (point: { lng: number; lat: number } | null, accuracy: number | null) => {
      if (cancelled) return;
      setDecision(locateField(point, accuracy, engine.fieldShapes()));
    };
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      if (!engine.gpsFix()) {
        setGpsProblem("Location is off. Pick a field from the list.");
        apply(null, null);
      }
      return;
    }
    watch = navigator.geolocation.watchPosition(
      (pos) => {
        if (cancelled) return;
        setGpsProblem(null);
        const accuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
        apply({ lng: pos.coords.longitude, lat: pos.coords.latitude }, accuracy);
      },
      (err) => {
        if (cancelled) return;
        if (engine.gpsFix()) return;
        if (err.code === 1) {
          setGpsProblem("Location is off. Pick a field from the list.");
          apply(null, null);
          return;
        }
        setGpsProblem("No GPS fix yet. Pick a field, or wait for a fix.");
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    );
    return () => {
      cancelled = true;
      if (watch != null) navigator.geolocation.clearWatch(watch);
    };
  }, []);

  const fields = snap.fields.filter((field) => !field.sim);
  const detectedId = decision?.action === "log" ? decision.field.id : null;
  const selectedId = chosenEstimateFieldId({
    pickedId,
    detectedId,
    fallbackId,
    ids: fields.map((field) => field.id),
  });
  const selected = fields.find((field) => field.id === selectedId) ?? null;
  const acres = selected ? fieldAcres(selected.boundaryM2) : null;
  const view = selected ? buildEstimate(acres, width, speed) : null;
  const detectedName = detectedId ? (fields.find((field) => field.id === detectedId)?.name ?? null) : null;
  const widthBad = parsePositive(width) == null;
  const speedBad = parsePositive(speed) == null;

  return (
    <main className="mx-auto box-border min-h-dvh w-full max-w-lg overflow-x-hidden overflow-y-auto px-3 pt-5 safe-b">
      <header className="flex items-center gap-3 pb-4">
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className="flex h-14 w-14 items-center justify-center rounded-xl border border-line bg-surface"
        >
          <ChevronLeft className="size-6" />
        </button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Estimate</h1>
          <p className="text-base text-fg">How long a field takes to work</p>
        </div>
      </header>

      <p className="text-base text-fg">{gpsLine(decision, gpsProblem, selected?.name ?? null)}</p>

      <section className="mt-4" aria-live="polite">
        {!selected && (
          <p className="rounded-2xl border border-dashed border-line px-4 py-4 text-lg font-semibold">
            Pick a field to estimate.
          </p>
        )}
        {selected && (
          <div className="rounded-2xl border border-line bg-surface px-4 py-4">
            <p className="text-base font-semibold">Field</p>
            <p className="mt-1 truncate text-2xl font-semibold">{selected.name}</p>
            <p className="num mt-2 text-5xl">
              {acres == null ? "—" : formatAcres(acres)}
              <span className="ml-2 text-2xl text-fg">acres</span>
            </p>
          </div>
        )}
        {view && !view.ok && <p className="mt-3 text-lg font-semibold text-amber">{view.message}</p>}
        {view?.ok && (
          <div className="mt-3 grid gap-3">
            <div className="rounded-2xl border border-line bg-surface px-4 py-4">
              <p className="text-base font-semibold">Ideal time</p>
              <p className="num mt-1 text-5xl">{view.idealText}</p>
              <p className="mt-2 text-base">Straight passes. No extra for turns.</p>
            </div>
            <div className="rounded-2xl border-2 border-amber bg-surface px-4 py-4">
              <p className="text-base font-semibold text-amber">Realistic time</p>
              <p className="num mt-1 text-5xl">{view.realisticText}</p>
              <p className="mt-2 text-base">About 20% more for turns and overlap.</p>
            </div>
            <p className="text-lg font-semibold">
              {view.rateText} acres per hour
              <span className="mt-1 block text-base font-normal">At this width and speed. Times update as you change them.</span>
            </p>
          </div>
        )}
      </section>

      <section className="mt-5 grid min-w-0 gap-4">
        <div className="min-w-0">
          <label htmlFor="estimate-width" className="text-base font-semibold">
            Implement width (ft)
          </label>
          <div className="mt-2 grid w-full grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-center gap-2">
            <button
              type="button"
              aria-label="Decrease width"
              onClick={() => setWidth((prev) => bumpPositive(prev, -0.5, DEFAULT_WIDTH_FT))}
              className="flex h-16 w-full items-center justify-center rounded-xl border border-line bg-surface text-3xl font-semibold leading-none"
            >
              −
            </button>
            <input
              id="estimate-width"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              value={width}
              aria-invalid={widthBad}
              onChange={(event) => setWidth(event.target.value)}
              className={
                "num box-border h-16 w-full min-w-0 max-w-full rounded-xl border bg-bg px-1 text-center text-3xl " +
                (widthBad ? "border-steer" : "border-line")
              }
            />
            <button
              type="button"
              aria-label="Increase width"
              onClick={() => setWidth((prev) => bumpPositive(prev, 0.5, DEFAULT_WIDTH_FT))}
              className="flex h-16 w-full items-center justify-center rounded-xl border border-line bg-surface text-3xl font-semibold leading-none"
            >
              +
            </button>
          </div>
        </div>
        <div className="min-w-0">
          <label htmlFor="estimate-speed" className="text-base font-semibold">
            Speed (mph)
          </label>
          <div className="mt-2 grid w-full grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-center gap-2">
            <button
              type="button"
              aria-label="Decrease speed"
              onClick={() => setSpeed((prev) => bumpPositive(prev, -0.5, DEFAULT_SPEED_MPH))}
              className="flex h-16 w-full items-center justify-center rounded-xl border border-line bg-surface text-3xl font-semibold leading-none"
            >
              −
            </button>
            <input
              id="estimate-speed"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              value={speed}
              aria-invalid={speedBad}
              onChange={(event) => setSpeed(event.target.value)}
              className={
                "num box-border h-16 w-full min-w-0 max-w-full rounded-xl border bg-bg px-1 text-center text-3xl " +
                (speedBad ? "border-steer" : "border-line")
              }
            />
            <button
              type="button"
              aria-label="Increase speed"
              onClick={() => setSpeed((prev) => bumpPositive(prev, 0.5, DEFAULT_SPEED_MPH))}
              className="flex h-16 w-full items-center justify-center rounded-xl border border-line bg-surface text-3xl font-semibold leading-none"
            >
              +
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setWidth(String(DEFAULT_WIDTH_FT));
            setSpeed(String(DEFAULT_SPEED_MPH));
          }}
          className="flex h-14 w-full items-center justify-center rounded-xl text-base font-semibold text-amber"
        >
          Reset to 9 ft and 4 mph
        </button>
      </section>

      {detectedId && detectedId !== selectedId && detectedName && (
        <button
          type="button"
          onClick={() => setPickedId(detectedId)}
          className="mt-4 flex h-14 w-full items-center justify-center rounded-xl bg-green text-base font-semibold text-green-ink"
        >
          Use {detectedName}
        </button>
      )}

      <section className="mt-5 pb-6">
        <h2 className="text-base font-semibold">Fields</h2>
        {fields.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-line px-4 py-4 text-base">
            No saved fields yet. Outline a field, then estimate it.
          </p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {fields.map((field) => {
              const rowAcres = fieldAcres(field.boundaryM2);
              const here = field.id === selectedId;
              const inside = field.id === detectedId;
              return (
                <li key={field.id}>
                  <button
                    type="button"
                    aria-pressed={here}
                    onClick={() => setPickedId(field.id)}
                    className={
                      "flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left " +
                      (here ? "border-green bg-surface ring-2 ring-green" : "border-line bg-surface")
                    }
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-lg font-semibold">{field.name}</span>
                      <span className="block text-base">{rowAcres == null ? "No outline" : formatAcres(rowAcres) + " acres"}</span>
                    </span>
                    <span className={"shrink-0 text-base font-semibold " + (inside ? "text-green" : "text-amber")}>
                      {inside ? "Inside" : here ? "Selected" : "Use"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
