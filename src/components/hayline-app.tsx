import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { format } from "date-fns";
import {
  ChevronLeft,
  ChevronRight,
  Gauge,
  History,
  MapPinned,
  Play,
  Settings,
} from "lucide-react";
import { GuidanceMap } from "@/components/guidance-map";
import { JobToggles } from "@/components/job-toggles";
import { FarmBar, NewFarmSheet } from "@/components/farm-bar";
import { CabMediaLayer, CabMediaProvider, ListenButton } from "@/components/cab-media";
import { FieldPlan } from "@/components/field-plan";
import { MachinePicker } from "@/components/machine-picker";
import { WorkEstimate } from "@/components/work-estimate";
import { engine, type Job, type SessionRec, type Snap } from "@/lib/engine";
import { GOOD_ACCURACY_M, locateField, namedFieldCheck, type LocateDecision } from "@/lib/field-locate";
import { compareFieldOrder } from "@/lib/field-work";
import { formatWidth, jobNoun, machineById } from "@/lib/equipment";
import { M_PER_FT, areaOf, lengthOf, mpsToKmh, mpsToMph, type Units } from "@/lib/geo";

const JOBS: { id: Job; label: string; season: string; done: string }[] = [
  { id: "mow", label: "Mow", season: "Mowed this year", done: "Mowed" },
  { id: "rake", label: "Rake", season: "Raked this year", done: "Raked" },
  { id: "ted", label: "Ted", season: "Tedded this year", done: "Tedded" },
  { id: "bale", label: "Bale", season: "Baled this year", done: "Baled" },
  { id: "plow", label: "Plow", season: "Plowed this year", done: "Plowed" },
  { id: "till", label: "Till", season: "Tilled this year", done: "Tilled" },
  { id: "seed", label: "Seed", season: "Seeded this year", done: "Seeded" },
  { id: "harvest", label: "Harvest", season: "Harvested this year", done: "Harvested" },
];

function jobMeta(job: Job): (typeof JOBS)[number] {
  return JOBS.find((row) => row.id === job) ?? JOBS[0];
}

const PRESETS = [5, 6, 7, 9, 10, 12, 15];

type View = "home" | "work" | "fields" | "history" | "recap" | "plan" | "pick" | "locate" | "check" | "estimate";

function useSnap(): Snap {
  return useSyncExternalStore(engine.subscribe, engine.snap, engine.snap);
}

function areaText(m2: number, units: Units): string {
  const a = areaOf(Math.max(0, m2), units);
  const digits = a.value < 10 ? 2 : 1;
  return a.value.toFixed(digits);
}

function areaUnit(units: Units): string {
  return units === "us" ? "ac" : "ha";
}

function lenText(m: number, units: Units): string {
  const l = lengthOf(Math.abs(m), units);
  const n = l.value < 10 ? l.value.toFixed(1) : String(Math.round(l.value));
  return n + " " + l.unit;
}

function leftLabel(sec: number | null): string {
  if (sec == null) return "—";
  if (sec <= 0) return "Done";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h > 0) return h + " h " + m + " m";
  if (m < 1) return "< 1 min";
  return m + " min";
}

function clock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return h + "h " + m + "m";
  return m + ":" + String(r).padStart(2, "0");
}

function speedText(mps: number, units: Units): string {
  const v = units === "us" ? mpsToMph(mps) : mpsToKmh(mps);
  return v.toFixed(1);
}

function pacePhrase(snap: Snap): string {
  const unit = snap.units === "us" ? "mph" : "km/h";
  const text = speedText(snap.paceMps, snap.units) + " " + unit;
  return snap.speedFrom === "points" ? text + " from points" : text;
}

function speedTile(mps: number | null, units: Units): string {
  if (mps == null) return "—";
  return speedText(mps, units) + (units === "us" ? " mph" : " km/h");
}

function blendedSpeed(rows: SessionRec[], kind: "gps" | "track"): number | null {
  let weighted = 0;
  let sec = 0;
  for (const row of rows) {
    const mps = kind === "gps" ? row.gpsMps : row.trackMps;
    const sampleSec = kind === "gps" ? row.gpsSec : row.trackSec;
    if (mps == null || sampleSec == null || !(sampleSec > 0)) continue;
    weighted += mps * sampleSec;
    sec += sampleSec;
  }
  if (!(sec > 0)) return null;
  return weighted / sec;
}

function sessionSpeed(row: SessionRec, units: Units): string {
  const unit = units === "us" ? "mph" : "km/h";
  if (row.gpsMps == null && row.trackMps == null) return speedText(row.avgMps, units) + " " + unit;
  const phone = row.gpsMps == null ? "—" : speedText(row.gpsMps, units);
  const points = row.trackMps == null ? "—" : speedText(row.trackMps, units);
  return "phone " + phone + " · points " + points + " " + unit;
}

function fieldWorkLine(snap: Snap, fieldId: string, sim: boolean): string {
  if (sim) return "";
  const rows = snap.sessions.filter((row) => row.fieldId === fieldId && row.job === snap.job);
  const live = Boolean(snap.running && snap.fieldId === fieldId && snap.elapsedSec > 0);
  const savedSec = rows.reduce((sum, row) => sum + (Number.isFinite(row.seconds) ? row.seconds : 0), 0);
  const phone = blendedSpeed(rows, "gps");
  const points = blendedSpeed(rows, "track");
  let avgSec = 0;
  let avgWeighted = 0;
  for (const row of rows) {
    if (!(row.seconds > 0) || !Number.isFinite(row.avgMps)) continue;
    avgWeighted += row.avgMps * row.seconds;
    avgSec += row.seconds;
  }
  const avg = avgSec > 0 ? avgWeighted / avgSec : null;
  const unit = snap.units === "us" ? "mph" : "km/h";
  let speed = "";
  if (phone != null || points != null) {
    const phoneText = phone == null ? "—" : speedText(phone, snap.units);
    const pointsText = points == null ? "—" : speedText(points, snap.units);
    speed = "phone " + phoneText + " · points " + pointsText + " " + unit;
  } else if (avg != null) {
    speed = speedText(avg, snap.units) + " " + unit;
  } else if (live && snap.paceMps > 0) {
    speed = pacePhrase(snap);
  }
  const dist = rows.reduce((sum, row) => sum + (Number.isFinite(row.distanceM) ? row.distanceM : 0), 0);
  const parts: string[] = [];
  if (live && savedSec <= 0) parts.push("This outing " + clock(snap.elapsedSec));
  else if (savedSec > 0 || live) {
    parts.push(clock(savedSec + (live ? snap.elapsedSec : 0)) + (live && savedSec > 0 ? " with this outing" : ""));
  }
  if (speed) parts.push(speed);
  if (dist > 20) parts.push(lenText(dist, snap.units));
  if (rows.length > 0) parts.push(rows.length + (rows.length === 1 ? " outing" : " outings"));
  const ring = snap.rings.find((item) => item.id === fieldId);
  const finished = snap.fields.some((field) => field.id === fieldId && field.done);
  const leftM2 = ring?.boundaryM2 != null ? ring.boundaryM2 - ring.coveredM2 : 0;
  if (!finished && ring?.leftSec != null && leftM2 > 1) parts.push(leftLabel(ring.leftSec) + " left");
  if (parts.length === 0) return "No saved outing yet";
  return parts.join(" · ");
}

function paceShownLine(rows: SessionRec[]): string | null {
  const marks = rows
    .map((row) => row.paceSource)
    .filter((mark): mark is "phone" | "points" => mark === "phone" || mark === "points");
  if (marks.length === 0) return null;
  if (marks.every((mark) => mark === "points")) return "On screen while you drove: from the points.";
  if (marks.every((mark) => mark === "phone")) return "On screen while you drove: phone GPS.";
  return "On screen, each field used whichever reading was steadier.";
}

export function HaylineApp() {
  const snap = useSnap();
  const [view, setView] = useState<View>("home");
  const [planFrom, setPlanFrom] = useState<"home" | "pick">("home");
  const [planFollow, setPlanFollow] = useState(false);
  const [estimateFrom, setEstimateFrom] = useState<"home" | "pick" | "fields">("home");
  const [planTitle, setPlanTitle] = useState("Outline fields");
  const [checkId, setCheckId] = useState<string | null>(null);
  const [rig, setRig] = useState(false);
  const [recap, setRecap] = useState<SessionRec | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; body: string; go: () => void } | null>(null);

  useEffect(() => {
    engine.boot();
  }, []);

  useEffect(() => {
    if (view !== "work") return;
    const down = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowLeft") engine.setSteer(-1);
      if (e.key === "ArrowRight") engine.setSteer(1);
      if (e.key === "a" || e.key === "A") engine.setA();
      if (e.key === "b" || e.key === "B") engine.setB();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") engine.setSteer(0);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      engine.setSteer(0);
    };
  }, [view]);

  const openWork = () => setView("work");

  return (
    <CabMediaProvider>
    <>
      {view === "home" && (
        <Home
          snap={snap}
          onGps={() => {
            if (snap.trackMode === "guide") {
              engine.startGps();
              openWork();
              return;
            }
            setView("locate");
          }}
          onReturn={openWork}
          onPractice={() => {
            if (snap.running && snap.source === "gps") return;
            engine.startPractice();
            openWork();
          }}
          onOpenField={(id, sim) => {
            if (sim) {
              engine.startPractice();
              openWork();
              return;
            }
            setCheckId(id);
            setView("check");
          }}
          onFields={() => setView("fields")}
          onPlan={() => {
            setPlanTitle("Outline fields");
            setPlanFrom("home");
            setPlanFollow(false);
            setView("plan");
          }}
          onView={() => {
            setPlanTitle(snap.activeFarmName || "Farm");
            setPlanFrom("home");
            setView("plan");
          }}
          onHere={() => {
            engine.startHere();
            openWork();
          }}
          onHistory={() => setView("history")}
          onRig={() => setRig(true)}
          onEstimate={() => {
            setEstimateFrom("home");
            setView("estimate");
          }}
        />
      )}
      {view === "locate" && (
        <FieldLocate
          snap={snap}
          onCancel={() => setView("home")}
          onLogged={openWork}
        />
      )}
      {view === "check" && checkId && (
        <FieldTapCheck
          fieldId={checkId}
          snap={snap}
          onLogged={openWork}
          onCancel={() => setView("home")}
          onNewField={() => {
            setPlanTitle("Outline fields");
            setPlanFrom("home");
            setPlanFollow(true);
            setView("plan");
          }}
        />
      )}
      {view === "work" && (
        <Work
          snap={snap}
          onBack={() => setView("home")}
          onEnd={() => {
            const rec = engine.finishForReview();
            if (rec) {
              setRecap(rec);
              setView("recap");
            } else {
              engine.keepOuting();
              setView("home");
            }
          }}
          onSwitch={() => {
            engine.pauseField();
            setView("pick");
          }}
          onRig={() => setRig(true)}
        />
      )}
      {view === "pick" && (
        <FieldSwitch
          snap={snap}
          onBack={() => {
            engine.resumeCutting();
            openWork();
          }}
          onPick={(id) => {
            engine.startGps(id);
            openWork();
          }}
          onOutline={() => {
            setPlanTitle("Outline fields");
            setPlanFrom("pick");
            setPlanFollow(false);
            setView("plan");
          }}
          onEstimate={() => {
            setEstimateFrom("pick");
            setView("estimate");
          }}
        />
      )}
      {view === "fields" && (
        <Fields
          snap={snap}
          onBack={() => setView("home")}
          onOpen={(id, sim) => {
            if (sim) {
              engine.startPractice();
              openWork();
              return;
            }
            setCheckId(id);
            setView("check");
          }}
          onDelete={(id, name) =>
            setConfirm({
              title: "Delete " + name + "?",
              body: "The boundary, AB line, and coverage for this field are removed. Past sessions stay in the log.",
              go: () => engine.deleteField(id),
            })
          }
          onEstimate={() => {
            setEstimateFrom("fields");
            setView("estimate");
          }}
        />
      )}
      {view === "history" && <SessionLog snap={snap} onBack={() => setView("home")} />}
      {view === "estimate" && (
        <WorkEstimate
          snap={snap}
          fallbackId={estimateFrom === "pick" && snap.fieldId && !snap.fieldSim ? snap.fieldId : null}
          onBack={() => setView(estimateFrom)}
        />
      )}
      {view === "plan" && (
        <FieldPlan
          snap={snap}
          title={planTitle}
          followStart={planFollow}
          onBack={() => setView(planFrom === "pick" ? "pick" : "home")}
          onCut={
            planFrom === "pick"
              ? (id) => {
                  engine.startGps(id);
                  openWork();
                }
              : undefined
          }
        />
      )}
      {view === "recap" && recap && (
        <Recap
          snap={snap}
          recap={recap}
          visits={engine.outingReview()}
          onSave={() => {
            engine.keepOuting(true);
            setView("home");
          }}
          onDiscard={() => {
            engine.discardOuting();
            setRecap(null);
            setView("home");
          }}
          onAgain={() => {
            const practice = recap.fieldId && snap.fields.some((f) => f.id === recap.fieldId && f.sim);
            if (practice) {
              engine.keepOuting();
              engine.startPractice();
            } else engine.startGps(recap.fieldId);
            openWork();
          }}
        />
      )}
      {rig && (
        <Rig
          snap={snap}
          onClose={() => setRig(false)}
          onClear={() =>
            setConfirm({
              title: "Clear this cutting?",
              body: "Coverage for this activity comes off the map. The outline and the other activities stay.",
              go: () => engine.newCutting(),
            })
          }
          onErase={() =>
            setConfirm({
              title: "Erase everything on this phone?",
              body: "Fields, coverage, and the session log are deleted from this device.",
              go: () => engine.eraseAll(),
            })
          }
        />
      )}
      <CabMediaLayer />
      {confirm && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-bg/80 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-4">
            <h2 className="text-lg font-semibold">{confirm.title}</h2>
            <p className="mt-2 text-sm text-muted">{confirm.body}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Action onClick={() => setConfirm(null)}>Cancel</Action>
              <Action
                tone="danger"
                onClick={() => {
                  confirm.go();
                  setConfirm(null);
                }}
              >
                Confirm
              </Action>
            </div>
          </div>
        </div>
      )}
    </>
    </CabMediaProvider>
  );
}

function WakeNotice({ wake }: { wake: Snap["wake"] }) {
  if (wake === "awake") {
    return <p className="text-center text-sm font-semibold text-on">Screen awake</p>;
  }
  if (wake === "failed") {
    return (
      <button
        type="button"
        onClick={() => engine.keepAwake()}
        className="flex h-14 w-full items-center justify-center rounded-xl border border-transparent bg-amber px-3 text-center text-base font-semibold text-amber-ink"
      >
        Wake lock failed · Tap to keep awake
      </button>
    );
  }
  return null;
}

function fieldNumbers(fields: Snap["fields"]): Map<string, number> {
  const real = fields.filter((f) => !f.sim).sort(compareFieldOrder);
  const map = new Map<string, number>();
  real.forEach((f, i) => map.set(f.id, i + 1));
  return map;
}

function FieldBadge({ n }: { n: number }) {
  return (
    <span className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-amber px-1.5 text-sm font-semibold text-amber-ink">
      {n}
    </span>
  );
}

function StatusSheet({
  field,
  onClose,
  onBegin,
}: {
  field: Snap["fields"][number];
  onClose: () => void;
  onBegin: () => void;
}) {
  const snap = useSnap();
  const live = snap.fields.find((item) => item.id === field.id) ?? field;
  const activity = jobMeta(snap.job);
  const [armClear, setArmClear] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const going = snap.running && snap.fieldId === live.id;
  return (
    <div className="fixed inset-0 z-40 overflow-auto bg-bg safe-b">
      <div className="mx-auto w-full max-w-lg px-4 pt-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-xl font-semibold">{live.name}</h2>
            <p className="text-sm text-muted">
              {activity.label}
              {live.done ? " · complete" : ""}
              {going ? " · GPS is running" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-12 shrink-0 rounded-xl border border-line bg-surface px-4 text-sm font-semibold"
          >
            Close
          </button>
        </div>
        {note && <p className="mt-3 text-sm font-semibold text-amber">{note}</p>}
        {live.sim ? (
          <button
            type="button"
            onClick={() => {
              onBegin();
              onClose();
            }}
            className="mt-4 flex h-12 w-full items-center justify-center rounded-xl bg-green text-base font-semibold text-green-ink"
          >
            Begin
          </button>
        ) : armClear ? (
          <div className="mt-4 grid gap-2">
            <p className="text-sm text-muted">
              {"This clears the " +
                activity.label +
                " GPS track on " +
                live.name +
                ". The outline stays, and other activities stay."}
            </p>
            <button
              type="button"
              onClick={() => {
                const ok = engine.clearFieldActivity(live.id);
                if (!ok) setNote("End the GPS run first.");
                else onClose();
              }}
              className="flex h-12 items-center justify-center rounded-xl border border-line bg-surface-2 text-base font-semibold text-steer"
            >
              {"Clear " + activity.label}
            </button>
            <button
              type="button"
              onClick={() => setArmClear(false)}
              className="flex h-12 items-center justify-center rounded-xl border border-line text-base font-semibold"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="mt-4 grid gap-2">
            <button
              type="button"
              onClick={() => {
                if (going) {
                  setNote("End the GPS run first.");
                  return;
                }
                const ok = engine.completeField(live.id);
                if (!ok) setNote("End the GPS run first.");
                else onClose();
              }}
              className="flex h-12 items-center justify-center rounded-xl bg-green text-base font-semibold text-green-ink"
            >
              Complete
            </button>
            <button
              type="button"
              onClick={() => {
                if (going) {
                  setArmClear(false);
                  setNote("End the GPS run first.");
                  return;
                }
                setNote(null);
                setArmClear(true);
              }}
              className="flex h-12 items-center justify-center rounded-xl border border-line bg-surface text-base font-semibold"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => {
                onBegin();
                onClose();
              }}
              className="flex h-12 items-center justify-center rounded-xl border border-line bg-surface-2 text-base font-semibold"
            >
              {live.acresM2 > 1 ? "Continue" : "Begin"}
            </button>
          </div>
        )}
        {!live.sim && (
          <div className="mt-5">
            <p className="text-sm font-semibold text-muted">Jobs for this field</p>
            <p className="mt-1 text-sm text-muted">Turn on each activity this field belongs to.</p>
            <div className="mt-2">
              <JobToggles fieldId={live.id} jobs={live.jobs} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ReorderSheet({
  fields,
  onClose,
}: {
  fields: { id: string; name: string }[];
  onClose: () => void;
}) {
  const [order, setOrder] = useState(fields.map((field) => field.id));
  const dragId = useRef<string | null>(null);
  const names = new Map(fields.map((field) => [field.id, field.name]));

  const moveBefore = (from: string, to: string) => {
    if (from === to) return;
    setOrder((prev) => {
      const next = prev.filter((id) => id !== from);
      const index = next.indexOf(to);
      if (index < 0) return prev;
      next.splice(index, 0, from);
      return next;
    });
  };

  return (
    <div className="fixed inset-0 z-40 overflow-auto bg-bg safe-b">
      <div className="mx-auto w-full max-w-lg px-4 pt-4 pb-8">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Reorder fields</h2>
            <p className="text-sm text-muted">Drag a field by its handle. The numbers follow this list.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-12 shrink-0 rounded-xl border border-line bg-surface px-4 text-sm font-semibold"
          >
            Cancel
          </button>
        </div>
        <ul className="mt-4 grid gap-2">
          {order.map((id, index) => (
            <li
              key={id}
              data-field-id={id}
              className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-2"
            >
              <button
                type="button"
                aria-label={"Drag " + (names.get(id) ?? "field")}
                className="flex h-11 w-11 shrink-0 touch-none items-center justify-center rounded-lg border border-line bg-surface-2 text-xs font-semibold"
                onPointerDown={(e) => {
                  dragId.current = id;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (dragId.current !== id) return;
                  const rows = document.querySelectorAll("[data-field-id]");
                  let to: string | null = null;
                  let best = Number.POSITIVE_INFINITY;
                  rows.forEach((row) => {
                    const rect = row.getBoundingClientRect();
                    const mid = rect.top + rect.height / 2;
                    const dist = Math.abs(e.clientY - mid);
                    if (dist < best) {
                      best = dist;
                      to = row.getAttribute("data-field-id");
                    }
                  });
                  if (to) moveBefore(id, to);
                }}
                onPointerUp={() => {
                  dragId.current = null;
                }}
                onPointerCancel={() => {
                  dragId.current = null;
                }}
              >
                Drag
              </button>
              <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-amber px-1.5 text-sm font-semibold text-amber-ink">
                {index + 1}
              </span>
              <span className="min-w-0 truncate font-semibold">{names.get(id) ?? "Field"}</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => {
            engine.reorderFields(order);
            onClose();
          }}
          className="mt-4 flex h-14 w-full items-center justify-center rounded-xl bg-green text-base font-semibold text-green-ink"
        >
          Save order
        </button>
      </div>
    </div>
  );
}

function NamedFieldButton({
  id,
  name,
  detail,
  stats,
  action,
  number,
  onOpen,
  tools,
  field,
  onBegin,
}: {
  id: string;
  name: string;
  detail: string;
  stats?: string;
  action: string;
  number?: number;
  onOpen: () => void;
  tools?: boolean;
  field?: Snap["fields"][number];
  onBegin?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [statusOpen, setStatusOpen] = useState(false);
  if (editing) {
    return (
      <li>
        <form
          className="grid gap-2 rounded-xl border border-line bg-surface p-2"
          onSubmit={(e) => {
            e.preventDefault();
            engine.renameField(id, draft);
            setEditing(false);
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Field name"
            autoFocus
            className="h-14 w-full rounded-xl border border-line bg-bg px-3 text-base"
          />
          <div className="grid grid-cols-2 gap-2">
            <button type="submit" className="h-12 rounded-xl bg-green text-base font-semibold text-green-ink">
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="h-12 rounded-xl border border-line bg-surface-2 text-base font-semibold"
            >
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }
  return (
    <li className="grid gap-2">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-3 text-left"
      >
        <span className="flex min-w-0 items-center gap-2">
          {number != null && <FieldBadge n={number} />}
          <span className="min-w-0">
            <span className="block truncate font-semibold">{name}</span>
            <span className="block text-sm text-muted">{detail}</span>
            {stats ? <span className="mt-0.5 block text-sm text-muted">{stats}</span> : null}
          </span>
        </span>
        <span className="shrink-0 text-sm font-semibold text-amber">{action}</span>
      </button>
      {tools && field && onBegin ? (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setDraft(name);
              setEditing(true);
            }}
            className="flex h-9 items-center justify-center rounded-lg border border-line bg-surface-2 text-xs font-semibold"
          >
            Rename
          </button>
          <button
            type="button"
            onClick={() => setStatusOpen(true)}
            className="flex h-9 items-center justify-center rounded-lg border border-line bg-surface-2 text-xs font-semibold"
          >
            Status
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(name);
            setEditing(true);
          }}
          className="flex h-12 w-full items-center justify-center rounded-xl border border-line bg-surface-2 text-sm font-semibold"
        >
          Rename
        </button>
      )}
      {statusOpen && field && onBegin && (
        <StatusSheet field={field} onClose={() => setStatusOpen(false)} onBegin={onBegin} />
      )}
    </li>
  );
}

function WorkRename({ fieldId, fieldName }: { fieldId: string | null; fieldName: string | null }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fieldName ?? "");
  if (!fieldId) return null;
  if (editing) {
    return (
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          engine.renameField(fieldId, draft);
          setEditing(false);
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Field name"
          autoFocus
          className="h-14 w-full rounded-xl border border-line bg-surface px-3 text-base"
        />
        <div className="grid grid-cols-2 gap-2">
          <button type="submit" className="h-12 rounded-xl bg-green text-base font-semibold text-green-ink">
            Save
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="h-12 rounded-xl border border-line bg-surface-2 text-base font-semibold"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }
  return (
    <button
      type="button"
      onClick={() => {
        setDraft(fieldName ?? "");
        setEditing(true);
      }}
      className="flex h-12 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 text-left"
    >
      <span className="min-w-0 truncate font-semibold">{fieldName ?? "Field"}</span>
      <span className="shrink-0 text-sm font-semibold text-amber">Rename</span>
    </button>
  );
}

function FieldTapCheck({
  fieldId,
  snap,
  onLogged,
  onCancel,
  onNewField,
}: {
  fieldId: string;
  snap: Snap;
  onLogged: () => void;
  onCancel: () => void;
  onNewField: () => void;
}) {
  const field = snap.fields.find((item) => item.id === fieldId);
  const name = field?.name ?? "This field";
  const [phase, setPhase] = useState<"wait" | "ask">("wait");
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [meters, setMeters] = useState<number | null>(null);
  const [insideId, setInsideId] = useState<string | null>(null);
  const [newFarm, setNewFarm] = useState(false);
  const onLoggedRef = useRef(onLogged);
  onLoggedRef.current = onLogged;

  useEffect(() => {
    let cancelled = false;
    let watch: number | null = null;
    let timer = 0;
    let latest: { lng: number; lat: number; accuracy: number } | null = null;

    const stop = () => {
      cancelled = true;
      if (watch != null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watch);
      }
      window.clearTimeout(timer);
    };

    const decide = (force: boolean) => {
      if (cancelled) return;
      const list = engine.fieldShapes();
      const target = list.find((item) => item.id === fieldId);
      if (!target) {
        stop();
        setPhase("ask");
        return;
      }
      const result = namedFieldCheck(
        latest ? { lng: latest.lng, lat: latest.lat } : null,
        latest ? latest.accuracy : null,
        target,
        list,
      );
      if (result.action === "log" && engine.beginLoggedField(fieldId)) {
        stop();
        onLoggedRef.current();
        return;
      }
      if (result.action === "wait" && !force) {
        setMeters(result.meters);
        return;
      }
      stop();
      setMeters(result.action === "log" ? null : result.meters);
      setInsideId(result.action === "mismatch" ? result.insideId : null);
      setPhase("ask");
    };

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      decide(true);
      return;
    }
    timer = window.setTimeout(() => decide(true), 12000);
    watch = navigator.geolocation.watchPosition(
      (pos) => {
        latest = {
          lng: pos.coords.longitude,
          lat: pos.coords.latitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 9999,
        };
        if (!cancelled) setAccuracy(latest.accuracy);
        decide(false);
      },
      (err) => {
        if (err.code === 1) decide(true);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => stop();
  }, [fieldId]);

  const other = insideId ? snap.fields.find((item) => item.id === insideId) : undefined;
  const away =
    meters != null
      ? "You are about " + lenText(meters, snap.units) + " from " + name + "."
      : "GPS could not confirm you are in " + name + ".";

  if (newFarm) return <NewFarmSheet onClose={onCancel} />;

  if (phase === "wait") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pt-6 safe-b">
        <h1 className="text-3xl font-semibold tracking-tight">{"Checking " + name}</h1>
        <p className="mt-2 text-sm text-muted">
          Logging stays off until GPS shows you are inside this field.
        </p>
        <p className="num mt-8 text-5xl">{accuracy == null ? "—" : Math.round(accuracy) + " m"}</p>
        <p className="mt-1 text-sm text-muted">Accuracy. A tight fix confirms the field.</p>
        <button
          type="button"
          onClick={onCancel}
          className="mt-auto mb-4 flex h-14 items-center justify-center rounded-xl border border-line bg-surface text-base font-semibold"
        >
          Cancel
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg min-w-0 flex-col overflow-y-auto overflow-x-hidden px-4 pt-6 pb-4 safe-b">
      <h1 className="break-words text-3xl font-semibold tracking-tight">{"Not in " + name}</h1>
      <p className="mt-2 text-sm text-muted">
        {other ? "GPS is inside " + other.name + ". " : ""}
        {away + " Nothing is logged on " + name + "."}
      </p>
      <div className="mt-6 grid w-full min-w-0 gap-3">
        {other && (
          <button
            type="button"
            onClick={() => {
              if (engine.beginLoggedField(other.id)) onLogged();
            }}
            className="flex min-h-16 w-full items-center justify-center rounded-xl bg-green px-3 text-center text-base font-semibold leading-tight text-green-ink"
          >
            {"Log " + other.name}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (engine.beginLoggingAnyway(fieldId)) onLogged();
          }}
          className={
            "flex min-h-16 w-full items-center justify-center rounded-xl px-3 text-center text-base font-semibold leading-tight " +
            (other ? "bg-amber text-amber-ink" : "bg-green text-green-ink")
          }
        >
          Begin logging anyway
        </button>
        <button
          type="button"
          onClick={onNewField}
          className="flex min-h-16 w-full items-center justify-center rounded-xl border border-line bg-surface px-3 text-center text-base font-semibold leading-tight"
        >
          New field
        </button>
        <button
          type="button"
          onClick={() => setNewFarm(true)}
          className="flex min-h-16 w-full items-center justify-center rounded-xl border border-line bg-surface px-3 text-center text-base font-semibold leading-tight"
        >
          New farm
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="flex min-h-16 w-full items-center justify-center rounded-xl border border-line bg-surface-2 px-3 text-center text-base font-semibold leading-tight"
        >
          Cancel
        </button>
      </div>
      <p className="mt-4 text-sm text-muted">
        Begin logging anyway draws the route now. Time and acres start when you enter this field. New field outlines
        where you are. New farm adds a farm. Cancel leaves tracking off.
      </p>
    </main>
  );
}

function EntryNote({ note, kind }: { note: string | null; kind: Snap["entryKind"] }) {
  if (!note || !kind) return null;
  const tone = kind === "logging" ? "bg-green text-green-ink" : "bg-amber text-amber-ink";
  return (
    <p role="status" className={"mt-2 truncate rounded-xl px-3 py-2 text-center text-sm font-semibold " + tone}>
      {note}
    </p>
  );
}

function FieldLocate({
  snap,
  onCancel,
  onLogged,
}: {
  snap: Snap;
  onCancel: () => void;
  onLogged: () => void;
}) {
  const [phase, setPhase] = useState<"wait" | "ask">("wait");
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [decision, setDecision] = useState<LocateDecision | null>(null);
  const onLoggedRef = useRef(onLogged);
  onLoggedRef.current = onLogged;

  useEffect(() => {
    let cancelled = false;
    let watch: number | null = null;
    let timer = 0;
    const finish = (point: { lng: number; lat: number; accuracy: number } | null) => {
      if (cancelled) return;
      cancelled = true;
      if (watch != null) navigator.geolocation.clearWatch(watch);
      window.clearTimeout(timer);
      const result = locateField(
        point ? { lng: point.lng, lat: point.lat } : null,
        point ? point.accuracy : null,
        engine.fieldShapes(),
      );
      if (result.action === "log" && engine.beginLoggedField(result.field.id)) {
        onLoggedRef.current();
        return;
      }
      setAccuracy(point?.accuracy ?? null);
      setDecision(result.action === "ask" ? result : locateField(null, null, engine.fieldShapes()));
      setPhase("ask");
    };
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      finish(null);
      return;
    }
    let best: { lng: number; lat: number; accuracy: number } | null = null;
    timer = window.setTimeout(() => finish(best), 12000);
    watch = navigator.geolocation.watchPosition(
      (pos) => {
        const sample = {
          lng: pos.coords.longitude,
          lat: pos.coords.latitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 9999,
        };
        if (!best || sample.accuracy < best.accuracy) {
          best = sample;
          if (!cancelled) setAccuracy(sample.accuracy);
        }
        if (sample.accuracy <= GOOD_ACCURACY_M) finish(sample);
      },
      (err) => {
        if (err.code === 1) finish(best);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => {
      cancelled = true;
      if (watch != null) navigator.geolocation.clearWatch(watch);
      window.clearTimeout(timer);
    };
  }, []);

  const logField = (id: string) => {
    if (!engine.beginLoggedField(id)) return;
    onLogged();
  };

  if (phase === "wait" || !decision || decision.action !== "ask") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pt-6 safe-b">
        <h1 className="text-3xl font-semibold tracking-tight">Finding your field</h1>
        <p className="mt-2 text-sm text-muted">
          Waiting for a GPS fix tight enough to choose a field. Nothing is logged until that is clear.
        </p>
        <p className="num mt-8 text-5xl">{accuracy == null ? "—" : Math.round(accuracy) + " m"}</p>
        <p className="mt-1 text-sm text-muted">Accuracy. {GOOD_ACCURACY_M} m or better picks the field.</p>
        <button
          type="button"
          onClick={onCancel}
          className="mt-auto mb-4 flex h-14 items-center justify-center rounded-xl border border-line bg-surface text-base font-semibold"
        >
          Cancel
        </button>
      </main>
    );
  }

  const farmName = (id: string | null) => snap.farms.find((farm) => farm.id === id)?.name ?? "";
  const badge = decision.reason === "overlap" ? "Best match" : "Nearest";
  const lead =
    decision.reason === "overlap"
      ? "You are inside more than one field. The deepest match is highlighted."
      : decision.reason === "poor-fix"
        ? "GPS is not tight enough" +
          (accuracy != null && accuracy < 9000 ? " (" + Math.round(accuracy) + " m)" : "") +
          ". Pick the field so nothing is logged to the wrong one."
        : decision.reason === "no-fix"
          ? "No GPS fix yet. Pick the field to log."
          : "You are not inside a saved field. The nearest one is highlighted.";

  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg overflow-auto px-4 pt-6 safe-b">
      <h1 className="text-3xl font-semibold tracking-tight">Which field?</h1>
      <p className="mt-2 text-sm text-muted">{lead}</p>
      <ul className="mt-4 grid gap-2">
        {decision.ranked.length === 0 ? (
          <li className="rounded-xl border border-dashed border-line px-3 py-4 text-sm text-muted">
            No saved fields yet.
          </li>
        ) : (
          decision.ranked.map((hit) => {
            const highlighted = hit.id === decision.highlightId;
            const farm = snap.farms.length > 1 ? farmName(hit.farmId) : "";
            const where = hit.inside
              ? "You are inside this field"
              : Number.isFinite(hit.meters)
                ? lenText(hit.meters, snap.units) + " away"
                : "No saved location";
            return (
              <li key={hit.id}>
                <button
                  type="button"
                  aria-current={highlighted ? "true" : undefined}
                  onClick={() => logField(hit.id)}
                  className={
                    "flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left " +
                    (highlighted ? "border-green bg-surface ring-2 ring-green" : "border-line bg-surface")
                  }
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{hit.name}</span>
                    <span className="block text-sm text-muted">
                      {where}
                      {farm ? " · " + farm : ""}
                    </span>
                  </span>
                  <span className={"shrink-0 text-sm font-semibold " + (highlighted ? "text-green" : "text-amber")}>
                    {highlighted ? badge : "Log"}
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>
      <button
        type="button"
        onClick={() => {
          engine.startHere();
          onLogged();
        }}
        className="mt-3 flex h-14 w-full items-center justify-center rounded-xl border border-line bg-surface text-base font-semibold"
      >
        None of these — log where I am
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="mt-2 mb-4 flex h-14 w-full items-center justify-center rounded-xl border border-line bg-surface-2 text-base font-semibold"
      >
        Cancel
      </button>
    </main>
  );
}

function Home({
  snap,
  onGps,
  onReturn,
  onPractice,
  onOpenField,
  onFields,
  onPlan,
  onView,
  onHere,
  onHistory,
  onRig,
  onEstimate,
}: {
  snap: Snap;
  onGps: () => void;
  onReturn: () => void;
  onPractice: () => void;
  onOpenField: (id: string, sim: boolean) => void;
  onFields: () => void;
  onPlan: () => void;
  onView: () => void;
  onHere: () => void;
  onHistory: () => void;
  onRig: () => void;
  onEstimate: () => void;
}) {
  const [machinesOpen, setMachinesOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);
  const activity = jobMeta(snap.job);
  const widthShown = snap.units === "us" ? snap.widthFt : snap.widthFt * M_PER_FT;
  const widthUnit = snap.units === "us" ? "ft" : "m";
  const chosen = machineById(snap.equipmentId);
  const chosenHere = chosen ? chosen.jobs.includes(snap.job) : false;
  const adjusted = chosen ? Math.abs(snap.widthFt - chosen.widthFt) > 0.05 : false;
  const numbers = fieldNumbers(snap.fields);
  const listed = [...snap.fields].sort(compareFieldOrder);
  const reorderable = listed.filter((field) => !field.sim);
  const progress = snap.trackMode !== "guide";
  const modeName = progress ? "GPS Progress" : "GPS Guide";
  const gpsRunning = snap.running && snap.source === "gps";
  const jobStillOpen = snap.fields.some((field) => !field.sim && field.inJob && !field.done);
  return (
    <>
    <main className="mx-auto min-h-dvh w-full max-w-lg overflow-auto px-4 pt-6 safe-b">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-amber">
            <img src="/favicon.png" alt="" className="size-8 rounded-md" />
            Farm GPS
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Field guidance</h1>
          <p className="mt-1 text-sm text-muted">
            GPS Progress counts acres and time while the field stays put. GPS Guide is the lightbar when you want a straight pass.
          </p>
        </div>
        <button
          type="button"
          aria-label="Rig settings"
          onClick={onRig}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-surface"
        >
          <Settings className="size-5" />
        </button>
      </header>

      <FarmBar snap={snap} onView={onView} onHere={onHere} />

      <section className="mt-5 rounded-2xl border border-line bg-surface px-4 py-4">
        <p className="text-sm text-muted">{activity.season}</p>
        <p className="num mt-1 text-6xl">
          {areaText(snap.seasonM2, snap.units)}
          <span className="ml-2 text-2xl text-muted">{areaUnit(snap.units)}</span>
        </p>
      </section>

      <section className="mt-3">
        <button
          type="button"
          onClick={() => setActivityOpen(true)}
          className="flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left"
        >
          <span>
            <span className="block text-sm text-muted">Activity</span>
            <span className="block text-2xl font-semibold">{activity.label}</span>
          </span>
          <ChevronRight className="size-5 shrink-0" />
        </button>
        <ListenButton />
      </section>

      <section className="mt-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-muted">Implement width</h2>
          <p className="text-sm text-muted">{activity.label}</p>
        </div>
        <button
          type="button"
          onClick={() => setMachinesOpen(true)}
          className="mt-2 flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-left"
        >
          <span className="min-w-0">
            <span className="block truncate text-base font-semibold">
              {chosen ? `${chosen.brand} ${chosen.model}` : `Choose a ${jobNoun(snap.job)}`}
            </span>
            <span className="block text-sm text-muted">
              {chosen
                ? adjusted
                  ? "Width changed by hand"
                  : chosenHere
                    ? `Catalog ${formatWidth(chosen.widthFt)} ft`
                    : `Listed as a ${chosen.jobs.map(jobNoun).join(" and ")}`
                : "Sets the width. Overlap stays yours."}
            </span>
          </span>
          <ChevronRight className="size-5 shrink-0" />
        </button>
        <div className="mt-2 flex items-center gap-2">
          <Action onClick={() => engine.setWidthFt(snap.widthFt - (snap.units === "us" ? 0.5 : 0.328))}>−</Action>
          <div className="flex h-16 flex-1 flex-col items-center justify-center rounded-xl border border-line bg-surface">
            <span className="num text-4xl">{formatWidth(widthShown)}</span>
            <span className="text-xs text-muted">{widthUnit}</span>
          </div>
          <Action onClick={() => engine.setWidthFt(snap.widthFt + (snap.units === "us" ? 0.5 : 0.328))}>+</Action>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {PRESETS.map((ft) => (
            <button
              key={ft}
              type="button"
              onClick={() => engine.setWidthFt(ft)}
              className={
                "h-10 rounded-full border px-3 text-sm font-semibold " +
                (Math.abs(snap.widthFt - ft) < 0.06
                  ? "border-transparent bg-amber text-amber-ink"
                  : "border-line bg-surface text-fg")
              }
            >
              {ft} ft
            </button>
          ))}
        </div>
        <OverlapPicker snap={snap} />
      </section>

      <section className="mt-5">
        <h2 className="text-sm font-semibold text-muted">GPS mode</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => engine.setTrackMode("progress")}
            className={
              "min-h-16 rounded-xl border px-3 py-2 text-left " +
              (progress ? "border-transparent bg-green text-green-ink" : "border-line bg-surface text-fg")
            }
          >
            <span className="block text-sm font-semibold">GPS Progress</span>
            <span className={"mt-0.5 block text-xs " + (progress ? "text-green-ink/80" : "text-muted")}>
              Acres, time left, and the route
            </span>
          </button>
          <button
            type="button"
            onClick={() => engine.setTrackMode("guide")}
            className={
              "min-h-16 rounded-xl border px-3 py-2 text-left " +
              (!progress ? "border-transparent bg-green text-green-ink" : "border-line bg-surface text-fg")
            }
          >
            <span className="block text-sm font-semibold">GPS Guide</span>
            <span className={"mt-0.5 block text-xs " + (!progress ? "text-green-ink/80" : "text-muted")}>
              Lightbar and AB line
            </span>
          </button>
        </div>
      </section>

      <div className="mt-4 grid gap-2">
        {gpsRunning && (
          <div className="rounded-2xl border border-green bg-surface px-4 py-3">
            <p className="font-semibold">Tracking is still running</p>
            <p className="mt-1 text-sm text-muted">
              {(snap.fieldName ?? "This field") +
                " keeps counting while you change the width or overlap. Return continues the same route."}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={gpsRunning ? onReturn : onGps}
          className="flex h-14 items-center justify-center gap-2 rounded-xl bg-green text-base font-semibold text-green-ink"
        >
          <Play className="size-5" />
          {gpsRunning ? "Back to " + modeName : "Start " + modeName}
        </button>
        <button
          type="button"
          onClick={onEstimate}
          className="flex h-14 items-center justify-center gap-2 rounded-xl bg-amber text-base font-semibold text-amber-ink"
        >
          <Gauge className="size-5" />
          Estimate
        </button>
        <p className="text-center text-sm text-muted">
          {gpsRunning
            ? "GPS stays on. End the run from the map when you are done."
            : progress
              ? "Finds the field you are in, then logs that one."
              : snap.jobCount > 0
                ? "Starts the job on " + (snap.continueName ?? "the outlined fields")
                : snap.continueName
                  ? "Continues " + snap.continueName
                  : "Starts a new field when the fix locks"}
        </p>
        <button
          type="button"
          onClick={onPlan}
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface text-sm font-semibold"
        >
          <MapPinned className="size-4" />
          Outline fields
        </button>
        <button
          type="button"
          onClick={onPractice}
          disabled={gpsRunning}
          className="flex h-12 items-center justify-center rounded-xl border border-line bg-surface-2 text-sm font-semibold"
        >
          {gpsRunning ? "End the GPS run before practice" : "Practice drive"}
        </button>
      </div>

      {snap.jobCount > 0 && (
        <section className="mt-4 rounded-2xl border border-line bg-surface px-4 py-3">
          <p className="text-sm text-muted">This job</p>
          {jobStillOpen ? (
            <>
              <p className="mt-1 text-lg font-semibold">
                {snap.jobCount} field{snap.jobCount === 1 ? "" : "s"} · {areaText(snap.jobLeftM2, snap.units)} {areaUnit(snap.units)} left
              </p>
              <p className="text-sm text-muted">
                {snap.jobLeftSec == null
                  ? "Time left shows once the tractor is moving."
                  : leftLabel(snap.jobLeftSec) + " at " + pacePhrase(snap)}
              </p>
            </>
          ) : (
            <>
              <p className="mt-1 text-lg font-semibold">
                {snap.jobCount} field{snap.jobCount === 1 ? "" : "s"} · {activity.label} complete
              </p>
              <p className="text-sm text-muted">The whole job is covered.</p>
            </>
          )}
        </section>
      )}

      <section className="mt-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            {snap.activeFarmName ? "Fields · " + snap.activeFarmName : "Fields"}
          </h2>
          <div className="flex items-center gap-3">
            {reorderable.length > 1 && (
              <button type="button" onClick={() => setReorderOpen(true)} className="text-sm font-semibold text-amber">
                Reorder
              </button>
            )}
            <button type="button" onClick={onFields} className="text-sm font-semibold text-amber">
              All fields
            </button>
          </div>
        </div>
        {listed.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-line px-3 py-4 text-sm text-muted">
            No fields yet. Practice drive loads a sample field so you can try the lightbar before you mow.
          </p>
        ) : (
          <ul className="mt-2 grid gap-3">
            {listed.map((f) => (
              <NamedFieldButton
                key={f.id}
                id={f.id}
                name={f.name}
                number={f.sim ? undefined : numbers.get(f.id)}
                detail={
                  (f.done
                    ? (f.boundaryM2 != null
                        ? areaText(f.boundaryM2, snap.units) + " " + areaUnit(snap.units) + " field · "
                        : "") +
                      activity.label +
                      " complete"
                    : areaText(f.acresM2, snap.units) +
                      " " +
                      areaUnit(snap.units) +
                      " covered" +
                      (f.boundaryM2 != null
                        ? " · " + areaText(f.boundaryM2, snap.units) + " " + areaUnit(snap.units) + " field"
                        : "")) +
                  (f.hasAb ? " · AB saved" : "") +
                  (f.inJob ? " · In " + activity.label : "")
                }
                stats={fieldWorkLine(snap, f.id, f.sim)}
                action={f.sim ? "Practice" : f.acresM2 > 1 ? "Continue" : "Begin"}
                onOpen={() => onOpenField(f.id, f.sim)}
                tools
                field={f}
                onBegin={() => onOpenField(f.id, f.sim)}
              />
            ))}
          </ul>
        )}
        <button type="button" onClick={onHistory} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold">
          <History className="size-4" />
          Session log
        </button>
        <p className="mt-3 text-sm text-muted">The number is the list order. Reorder changes it.</p>
      </section>

      <p className="mt-6 text-sm text-muted">
        Guidance only — you still drive. Phone GPS is usually 10–15 ft, enough to hold a hay swath, not a crop row. Works with no cell signal once the page is open.
      </p>
    </main>
    {activityOpen && (
      <ActivitySheet
        job={snap.job}
        onClose={() => setActivityOpen(false)}
        onPick={(job) => {
          engine.setJob(job);
          setActivityOpen(false);
        }}
      />
    )}
    {machinesOpen && <MachinePicker snap={snap} onClose={() => setMachinesOpen(false)} />}
    {reorderOpen && <ReorderSheet fields={reorderable} onClose={() => setReorderOpen(false)} />}
    </>
  );
}

function ActivitySheet({
  job,
  onClose,
  onPick,
}: {
  job: Job;
  onClose: () => void;
  onPick: (job: Job) => void;
}) {
  return (
    <div className="fixed inset-0 z-30 overflow-auto bg-bg safe-b">
      <div className="mx-auto w-full max-w-lg">
        <header className="sticky top-0 z-10 flex items-center gap-3 bg-bg px-4 py-3">
          <button
            type="button"
            aria-label="Close activity list"
            onClick={onClose}
            className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface"
          >
            <ChevronLeft className="size-5" />
          </button>
          <div>
            <h1 className="text-xl font-semibold">Activity</h1>
            <p className="text-sm text-muted">Pick this before the implement.</p>
          </div>
        </header>
        <div className="grid grid-cols-2 gap-2 px-4 pb-8">
          {JOBS.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => onPick(row.id)}
              className={
                "min-h-16 rounded-xl border text-lg font-semibold " +
                (job === row.id
                  ? "border-transparent bg-green text-green-ink"
                  : "border-line bg-surface text-fg")
              }
            >
              {row.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Work({
  snap,
  onBack,
  onEnd,
  onSwitch,
  onRig,
}: {
  snap: Snap;
  onBack: () => void;
  onEnd: () => void;
  onSwitch: () => void;
  onRig: () => void;
}) {
  if (snap.trackMode === "progress" && snap.source !== "practice") {
    return <ProgressWork snap={snap} onBack={onBack} onEnd={onEnd} onSwitch={onSwitch} onRig={onRig} />;
  }
  const coach =
    snap.message ??
    (snap.ab === "none"
      ? "Line up on the first pass, then tap Set A."
      : snap.ab === "need-b"
        ? "Drive straight at least 40 ft, then tap Set B."
        : null);
  const turning = snap.headland && snap.ab === "set";
  const tone = turning
    ? "text-amber"
    : snap.steer === "on"
      ? "text-on"
      : snap.steer == null
        ? "text-fg"
        : Math.abs(snap.crossM ?? 0) < 1.2
          ? "text-amber"
          : "text-steer";
  const steerWord = turning
    ? "HEADLAND"
    : snap.ab !== "set"
      ? snap.ab === "need-b"
        ? "DRIVE ON"
        : "SET A LINE"
      : !snap.hasFix
        ? "NO FIX"
        : snap.steer === "left"
          ? "STEER LEFT"
          : snap.steer === "right"
            ? "STEER RIGHT"
            : "ON LINE";
  const lamps = lampStates(snap.crossM, snap.steer);

  return (
    <section className="work-screen">
      <div className="lightbar border-b border-line bg-bg px-3 pt-3 pb-2">
        <div className="flex items-end justify-between gap-3">
          <button
            type="button"
            aria-label="Back"
            onClick={onBack}
            className="mb-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface"
          >
            <ChevronLeft className="size-5" />
          </button>
          <p className={"min-w-0 flex-1 text-sm font-semibold tracking-wide " + tone}>{steerWord}</p>
          <p className={"num text-5xl " + tone}>{snap.crossM == null ? "—" : lenText(snap.crossM, snap.units)}</p>
        </div>
        <div className="mt-2 flex gap-1">
          {lamps.map((lamp, i) => (
            <span key={i} className={"lamp " + (lamp === "off" ? "" : lamp)} />
          ))}
        </div>
        <EntryNote note={snap.entryNote} kind={snap.entryKind} />
      </div>
      <div className="status-line flex items-center gap-2 border-b border-line px-3 py-1 text-xs text-muted">
        <p className="min-w-0 flex-1 truncate">
          {snap.fieldName ?? "Field"}
          {" · "}
          {snap.source === "practice" ? "Practice" : snap.gpsStatus === "fix" ? "GPS" : "GPS searching"}
        </p>
        <p className="shrink-0">
          {clock(snap.elapsedSec)}
          {snap.headland ? " · Headland" : !snap.recording ? " · Paused" : snap.painting ? " · Painting" : " · Ready"}
          {snap.pass != null && Math.abs(snap.pass) < 40 ? " · Pass " + (snap.pass > 0 ? "+" : "") + snap.pass : ""}
        </p>
        <button type="button" aria-label="Rig settings" onClick={onRig} className="flex h-8 w-8 shrink-0 items-center justify-center text-fg">
          <Settings className="size-4" />
        </button>
      </div>
      <div className="map-stage relative min-h-0">
        <GuidanceMap />
        <div className="pointer-events-none absolute top-2 right-16 left-2 grid grid-cols-3 gap-1">
          <Stat k={snap.speedFrom === "points" ? "From points" : "Speed"} v={snap.speed.toFixed(1)} u={snap.speedUnit} />
          <Stat
            k={jobMeta(snap.job).done}
            v={areaText(snap.cuttingM2, snap.units)}
            u={
              snap.fieldM2 != null
                ? "of " + areaText(snap.fieldM2, snap.units) + " " + areaUnit(snap.units)
                : areaUnit(snap.units)
            }
          />
          <Stat
            k={snap.source === "gps" ? "GPS" : "Today"}
            v={snap.source === "gps" ? (snap.hasFix ? snap.accuracy.toFixed(0) : "—") : areaText(snap.sessionM2, snap.units)}
            u={snap.source === "gps" ? snap.accuracyUnit : areaUnit(snap.units)}
          />
          {snap.jobCount > 0 && (
            <div className="col-span-3 rounded-lg bg-bg/85 px-2 py-1">
              <p className="text-xs text-muted">
                {snap.jobLeftSec == null
                  ? "Time left starts when you move"
                  : (snap.hereName ? snap.hereName + " " + leftLabel(snap.hereLeftSec) + " · " : "") +
                    "Job " +
                    leftLabel(snap.jobLeftSec) + " · " + pacePhrase(snap)}
              </p>
            </div>
          )}
        </div>
        {coach && (
          <p className="pointer-events-none absolute bottom-3 left-3 right-16 rounded-xl border border-line bg-surface px-3 py-2 text-sm">
            {coach}
          </p>
        )}
      </div>
      <div className="controls grid gap-2 border-t border-line bg-bg p-2 safe-b">
        <WakeNotice wake={snap.wake} />
        <ListenButton compact />
        <div className="grid grid-cols-4 gap-2">
          <Action tone={snap.ab === "none" ? "amber" : "ghost"} onClick={() => engine.setA()}>
            Set A
          </Action>
          <Action tone={snap.ab === "need-b" ? "amber" : "ghost"} onClick={() => engine.setB()}>
            Set B
          </Action>
          <Action onClick={() => engine.toggleRecording()}>{snap.recording ? "Pause" : "Paint"}</Action>
          <Action tone="danger" onClick={onEnd}>
            End
          </Action>
        </div>
        <button
          type="button"
          onClick={onSwitch}
          className="flex h-14 items-center justify-center rounded-xl border border-transparent bg-amber text-base font-semibold text-amber-ink"
        >
          Switch field
        </button>
        <WorkRename fieldId={snap.fieldId} fieldName={snap.fieldName} />
        <div className="grid grid-cols-4 gap-2">
          <Action tone={snap.boundaryMode ? "green" : "ghost"} onClick={() => engine.toggleBoundary()}>
            Edge
          </Action>
          <Action onClick={() => engine.nudge(-1)}>Nudge L</Action>
          <Action onClick={() => engine.nudge(1)}>Nudge R</Action>
          {snap.source === "practice" ? (
            <Action tone={snap.auto ? "amber" : "ghost"} onClick={() => engine.toggleAuto()}>
              {snap.auto ? "Stop demo" : "Demo"}
            </Action>
          ) : (
            <Action onClick={() => engine.setAPlus()}>A+</Action>
          )}
        </div>
        {snap.boundaryMode && (
          <div className="grid grid-cols-2 gap-2">
            <Action tone="green" onClick={() => engine.closeBoundary()}>
              Close field · {lenText(snap.perimeterM, snap.units)}
            </Action>
            <Action onClick={() => engine.clearBoundary()}>Clear edge</Action>
          </div>
        )}
        {snap.source === "practice" && !snap.auto && (
          <div className="grid grid-cols-4 gap-2">
            <Hold label="Steer left" onDown={() => engine.setSteer(-1)} onUp={() => engine.setSteer(0)}>
              <ChevronLeft className="size-5" />
            </Hold>
            <Action onClick={() => engine.bumpThrottle(-1)}>Slower</Action>
            <Action onClick={() => engine.bumpThrottle(1)}>Faster</Action>
            <Hold label="Steer right" onDown={() => engine.setSteer(1)} onUp={() => engine.setSteer(0)}>
              <ChevronRight className="size-5" />
            </Hold>
          </div>
        )}
      </div>
    </section>
  );
}

function ProgressWork({
  snap,
  onBack,
  onEnd,
  onSwitch,
  onRig,
}: {
  snap: Snap;
  onBack: () => void;
  onEnd: () => void;
  onSwitch: () => void;
  onRig: () => void;
}) {
  const unit = areaUnit(snap.units);
  const leftM2 = snap.fieldM2 == null ? null : Math.max(0, snap.fieldM2 - snap.cuttingM2);
  const pace = speedText(snap.paceMps, snap.units) + " " + (snap.units === "us" ? "mph" : "km/h");
  const gps =
    snap.gpsStatus === "fix" ? "GPS" : snap.gpsStatus === "denied" ? "GPS blocked" : snap.gpsStatus === "searching" ? "GPS searching" : "GPS";
  return (
    <section className="work-screen">
      <div className="lightbar border-b border-line bg-bg px-3 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Back"
            onClick={onBack}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface"
          >
            <ChevronLeft className="size-5" />
          </button>
          <p className="min-w-0 flex-1 truncate text-base font-semibold">{snap.fieldName ?? "Field"}</p>
          <p className="num shrink-0 text-2xl">{clock(snap.elapsedSec)}</p>
          <button type="button" aria-label="Rig settings" onClick={onRig} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
            <Settings className="size-5" />
          </button>
        </div>
        {snap.entryNote ? (
          <EntryNote note={snap.entryNote} kind={snap.entryKind} />
        ) : (
          snap.message?.startsWith("Logging:") && (
            <p role="status" className="mt-2 truncate rounded-xl bg-green px-3 py-2 text-center text-sm font-semibold text-green-ink">
              {snap.message}
            </p>
          )
        )}
        <div className="mt-2 grid grid-cols-4 gap-1">
          <Readout k="Covered" v={areaText(snap.cuttingM2, snap.units)} u={unit} />
          <Readout k="Left" v={leftM2 == null ? "—" : areaText(leftM2, snap.units)} u={leftM2 == null ? "outline field" : unit} />
          <Readout
            k="Farming"
            v={clock(snap.elapsedSec)}
            u={
              snap.entryKind === "waiting"
                ? "waiting"
                : snap.entryKind === "paused" || !snap.recording
                  ? "paused"
                  : "this run"
            }
          />
          <Readout
            k="Time left"
            v={leftM2 == null ? "—" : leftLabel(snap.fieldLeftSec)}
            u={leftM2 == null ? "need a field" : snap.fieldLeftSec == null ? "drive to estimate" : pace}
          />
        </div>
      </div>
      <div className="status-line flex items-center gap-2 border-b border-line px-3 py-1 text-xs text-muted">
        <p className="min-w-0 flex-1 truncate">
          {gps}
          {snap.hasFix ? " · " + snap.speed.toFixed(1) + " " + snap.speedUnit + (snap.speedFrom === "points" ? " from points" : "") : ""}
          {snap.fieldM2 != null ? " · " + areaText(snap.fieldM2, snap.units) + " " + unit + " field" : ""}
          {snap.jobCount > 1 ? " · job " + areaText(snap.jobLeftM2, snap.units) + " " + unit + " left" : ""}
        </p>
        <p className="shrink-0">{!snap.recording ? "Paused" : snap.painting ? "Painting" : "Ready"}</p>
      </div>
      <div className="map-stage relative min-h-0">
        <GuidanceMap />
        {snap.message && !snap.message.startsWith("Logging:") && (
          <p className="pointer-events-none absolute bottom-3 left-3 right-16 rounded-xl border border-line bg-surface px-3 py-2 text-sm">
            {snap.message}
          </p>
        )}
      </div>
      <div className="controls grid gap-2 border-t border-line bg-bg p-2 safe-b">
        {snap.switchOffer && (
          <div className="rounded-xl border border-amber bg-surface px-3 py-3">
            <p className="text-sm font-semibold">You entered {snap.switchOffer.name}.</p>
            <p className="mt-1 text-sm text-muted">Switch logging to that field?</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => engine.acceptFieldSwitch()}
                className="h-12 rounded-xl bg-green text-base font-semibold text-green-ink"
              >
                Switch
              </button>
              <button
                type="button"
                onClick={() => engine.stayOnField()}
                className="h-12 rounded-xl border border-line bg-surface-2 text-base font-semibold"
              >
                Stay
              </button>
            </div>
          </div>
        )}
        <WakeNotice wake={snap.wake} />
        <ListenButton compact />
        <div className="grid grid-cols-2 gap-2">
          <Action onClick={() => engine.toggleRecording()}>{snap.recording ? "Pause" : "Paint"}</Action>
          <Action onClick={onSwitch}>Switch field</Action>
        </div>
        <button
          type="button"
          onClick={onEnd}
          className="flex h-14 items-center justify-center rounded-xl border border-line bg-surface-2 text-base font-semibold text-steer"
        >
          End
        </button>
      </div>
    </section>
  );
}

function lampStates(crossM: number | null, steer: Snap["steer"]): Array<"off" | "good" | "warn" | "hot"> {
  const center = 8;
  const lamps: Array<"off" | "good" | "warn" | "hot"> = Array.from({ length: 17 }, () => "off");
  if (steer === "on" || crossM == null) {
    lamps[center] = "good";
    if (steer === "on") {
      lamps[center - 1] = "good";
      lamps[center + 1] = "good";
    }
    return lamps;
  }
  const count = Math.max(1, Math.round(Math.min(Math.abs(crossM) / 2.4, 1) * 8));
  const dir = steer === "right" ? 1 : -1;
  for (let i = 1; i <= count; i++) {
    const idx = center + dir * i;
    lamps[idx] = i >= 6 ? "hot" : "warn";
  }
  return lamps;
}

function OverlapPicker({ snap }: { snap: Snap }) {
  const us = snap.units === "us";
  const shown = us ? snap.overlapFt : snap.overlapFt * M_PER_FT;
  const unit = us ? "ft" : "m";
  const widthShown = us ? snap.widthFt : snap.widthFt * M_PER_FT;
  const passFt = Math.max(snap.widthFt - snap.overlapFt, snap.widthFt * 0.55);
  const passShown = us ? passFt : passFt * M_PER_FT;
  const presetsFt = [0, 0.5, 1, 1.5, 2];
  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-muted">Overlap</h2>
        <p className="text-sm text-muted">
          Pass every {formatWidth(passShown)} {unit}
        </p>
      </div>
      <p className="mt-1 text-sm text-muted">
        Taken off the {formatWidth(widthShown)} {unit} {jobNoun(snap.job)} so the next pass overlaps the last one.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Action onClick={() => engine.setOverlapFt(snap.overlapFt - 0.5)}>−</Action>
        <div className="flex h-16 flex-1 flex-col items-center justify-center rounded-xl border border-line bg-surface">
          <span className="num text-4xl">{shown.toFixed(1)}</span>
          <span className="text-xs text-muted">{unit}</span>
        </div>
        <Action onClick={() => engine.setOverlapFt(snap.overlapFt + 0.5)}>+</Action>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {presetsFt.map((ft) => {
          const label = ft === 0 ? "None" : (us ? ft.toFixed(1) : (ft * M_PER_FT).toFixed(2)) + " " + unit;
          return (
            <button
              key={ft}
              type="button"
              onClick={() => engine.setOverlapFt(ft)}
              className={
                "h-10 rounded-full border px-3 text-sm font-semibold " +
                (Math.abs(snap.overlapFt - ft) < 0.08
                  ? "border-transparent bg-amber text-amber-ink"
                  : "border-line bg-surface text-fg")
              }
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Readout({ k, v, u }: { k: string; v: string; u: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface px-1.5 py-1">
      <p className="truncate text-[0.65rem] text-muted">{k}</p>
      <p className="num truncate text-xl">{v}</p>
      <p className="truncate text-[0.65rem] text-muted">{u}</p>
    </div>
  );
}

function Stat({ k, v, u }: { k: string; v: string; u: string }) {
  return (
    <div className="rounded-lg bg-bg/85 px-2 py-1">
      <p className="text-xs text-muted">{k}</p>
      <p className="num text-2xl">{v}</p>
      <p className="truncate text-xs text-muted">{u}</p>
    </div>
  );
}

function FieldSwitch({
  snap,
  onBack,
  onPick,
  onOutline,
  onEstimate,
}: {
  snap: Snap;
  onBack: () => void;
  onPick: (id: string) => void;
  onOutline: () => void;
  onEstimate: () => void;
}) {
  const numbers = fieldNumbers(snap.fields);
  const ordered = snap.fields.filter((f) => !f.sim).sort(compareFieldOrder);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg overflow-auto safe-b">
      <SheetHeader title="Switch field" onBack={onBack} />
      <p className="px-4 text-sm text-muted">
        {snap.fieldName
          ? snap.fieldName + " is paused and saved. GPS stays on. Back keeps cutting this field."
          : "Pick a field. GPS stays on."}
      </p>
      <div className="px-4 pt-3">
        <button
          type="button"
          onClick={onEstimate}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-amber text-base font-semibold text-amber-ink"
        >
          <Gauge className="size-5" />
          Estimate
        </button>
      </div>
      <div className="px-4 pt-3">
        <WakeNotice wake={snap.wake} />
      </div>
      <ul className="mt-3 grid gap-3 px-4">
        {ordered.length === 0 ? (
          <li className="rounded-xl border border-dashed border-line px-3 py-4 text-sm text-muted">
            No saved fields yet. Outline the next one, then begin cutting it.
          </li>
        ) : (
          ordered.map((f) => {
            const here = f.id === snap.fieldId;
            const label = here ? "Resume" : f.acresM2 > 1 ? "Continue" : "Begin";
            return (
              <NamedFieldButton
                key={f.id}
                id={f.id}
                name={f.name}
                number={numbers.get(f.id)}
                detail={
                  (f.done
                    ? (f.boundaryM2 != null
                        ? areaText(f.boundaryM2, snap.units) + " " + areaUnit(snap.units) + " field · "
                        : "") +
                      jobMeta(snap.job).label +
                      " complete"
                    : areaText(f.acresM2, snap.units) +
                      " " +
                      areaUnit(snap.units) +
                      " covered" +
                      (f.boundaryM2 != null ? " of " + areaText(f.boundaryM2, snap.units) : "")) +
                  (here ? " · Paused" : f.inJob ? " · In " + jobMeta(snap.job).label : "")
                }
                stats={fieldWorkLine(snap, f.id, false)}
                action={label}
                onOpen={() => onPick(f.id)}
              />
            );
          })
        )}
      </ul>
      <div className="px-4 pt-3">
        <button
          type="button"
          onClick={onOutline}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface text-base font-semibold"
        >
          <MapPinned className="size-5" />
          Outline a new field
        </button>
      </div>
    </main>
  );
}

function Fields({
  snap,
  onBack,
  onOpen,
  onDelete,
  onEstimate,
}: {
  snap: Snap;
  onBack: () => void;
  onOpen: (id: string, sim: boolean) => void;
  onDelete: (id: string, name: string) => void;
  onEstimate: () => void;
}) {
  const [name, setName] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const numbers = fieldNumbers(snap.fields);
  const ordered = [...snap.fields].sort((a, b) => {
    if (a.sim !== b.sim) return a.sim ? 1 : -1;
    return (numbers.get(a.id) ?? 99) - (numbers.get(b.id) ?? 99);
  });
  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg overflow-auto safe-b">
      <SheetHeader title="Fields" onBack={onBack} />
      <p className="px-4 pb-3 text-sm text-muted">
        Outline adds one field at a time. The number follows the list order. Reorder on the home screen changes it. Pick the activities each field belongs to.
        {snap.activeFarmName ? " Showing " + snap.activeFarmName + "." : ""}
      </p>
      <FarmBar snap={snap} className="px-4 pb-3" />
      <div className="px-4 pb-3">
        <button
          type="button"
          onClick={onEstimate}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-amber text-base font-semibold text-amber-ink"
        >
          <Gauge className="size-5" />
          Estimate
        </button>
      </div>
      {ordered.length === 0 ? (
        <p className="px-4 text-sm text-muted">No fields saved yet.</p>
      ) : (
        <ul className="grid gap-2 px-4">
          {ordered.map((f) => (
            <li key={f.id} className="rounded-xl border border-line bg-surface p-3">
              {editId === f.id ? (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    engine.renameField(f.id, name);
                    setEditId(null);
                  }}
                >
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-12 flex-1 rounded-xl border border-line bg-bg px-3 text-base"
                    aria-label="Field name"
                  />
                  <Action tone="green" onClick={() => { engine.renameField(f.id, name); setEditId(null); }}>
                    Save
                  </Action>
                </form>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      {!f.sim && numbers.get(f.id) != null && <FieldBadge n={numbers.get(f.id) as number} />}
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{f.name}</p>
                        <p className="text-sm text-muted">
                          {f.done
                            ? (f.boundaryM2 != null
                                ? areaText(f.boundaryM2, snap.units) + " " + areaUnit(snap.units) + " field · "
                                : "") +
                              jobMeta(snap.job).label +
                              " complete"
                            : areaText(f.acresM2, snap.units) +
                              " " +
                              areaUnit(snap.units) +
                              " covered" +
                              (f.boundaryM2 != null ? " of " + areaText(f.boundaryM2, snap.units) : "")}
                          {f.hasAb ? " · AB line saved" : ""}
                          {f.sim ? " · Practice" : ""}
                        </p>
                        {!f.sim && <p className="mt-1 text-sm text-muted">{fieldWorkLine(snap, f.id, false)}</p>}
                      </div>
                    </div>
                    <MapPinned className="mt-1 size-4 shrink-0 text-amber" aria-hidden />
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <Action tone="green" onClick={() => onOpen(f.id, f.sim)}>
                      {f.sim ? "Practice" : "Open"}
                    </Action>
                    <Action
                      onClick={() => {
                        setEditId(f.id);
                        setName(f.name);
                      }}
                    >
                      Rename
                    </Action>
                    <Action tone="danger" onClick={() => onDelete(f.id, f.name)}>
                      Delete
                    </Action>
                  </div>
                  {!f.sim && (
                    <div className="mt-3">
                      <p className="mb-2 text-sm text-muted">Jobs</p>
                      <JobToggles fieldId={f.id} jobs={f.jobs} />
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function SessionLog({ snap, onBack }: { snap: Snap; onBack: () => void }) {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg overflow-auto safe-b">
      <SheetHeader title="Session log" onBack={onBack} />
      <p className="px-4 pb-3 text-sm text-muted">A saved outing keeps its red route on the field map.</p>
      {snap.sessions.length === 0 ? (
        <p className="px-4 text-sm text-muted">Finished jobs land here with acres, time, and average speed.</p>
      ) : (
        <ul className="grid gap-2 px-4">
          {snap.sessions.map((s) => (
            <li key={s.id} className="rounded-xl border border-line bg-surface px-3 py-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-semibold">{s.fieldName}</p>
                <p className="num text-2xl">
                  {areaText(s.acresM2, snap.units)}
                  <span className="ml-1 text-sm text-muted">{areaUnit(snap.units)}</span>
                </p>
              </div>
              <p className="mt-1 text-sm text-muted">
                {jobMeta(s.job).label} · {format(s.started, "MMM d · h:mm a")} · {clock(s.seconds)} ·{" "}
                {sessionSpeed(s, snap.units)}
                {s.overlapM2 > 1 ? " · overlap " + areaText(s.overlapM2, snap.units) : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function Recap({
  snap,
  recap,
  visits,
  onSave,
  onDiscard,
  onAgain,
}: {
  snap: Snap;
  recap: SessionRec;
  visits: SessionRec[];
  onSave: () => void;
  onDiscard: () => void;
  onAgain: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const rows = visits.length > 0 ? visits : [recap];
  const acres = rows.reduce((sum, row) => sum + row.acresM2, 0);
  const seconds = rows.reduce((sum, row) => sum + row.seconds, 0);
  const overlap = rows.reduce((sum, row) => sum + row.overlapM2, 0);
  const distance = rows.reduce((sum, row) => sum + row.distanceM, 0);
  const phone = blendedSpeed(rows, "gps");
  const points = blendedSpeed(rows, "track");
  const dual = rows.some((row) => row.gpsMps != null || row.trackMps != null);
  const unitWord = snap.units === "us" ? "mph" : "km/h";
  const shown = paceShownLine(rows);
  const summary =
    rows.map((row) => row.fieldName).join(", ") +
    ": " +
    areaText(acres, snap.units) +
    " " +
    areaUnit(snap.units) +
    " in " +
    clock(seconds) +
    (phone != null ? ". Phone GPS " + speedText(phone, snap.units) + " " + unitWord : "") +
    (points != null ? ". From points " + speedText(points, snap.units) + " " + unitWord : "");
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pt-6 safe-b">
      <p className="text-sm font-semibold text-amber">Save this outing?</p>
      <h1 className="mt-1 text-3xl font-semibold">{rows.length > 1 ? rows.length + " fields" : recap.fieldName}</h1>
      <div className="mt-3 h-64 overflow-hidden rounded-2xl border border-line">
        <GuidanceMap lockField />
      </div>
      <p className="mt-1 text-xs text-muted">Red line is the route on {snap.fieldName ?? "this field"}.</p>
      <p className="num mt-3 text-5xl">
        {areaText(acres, snap.units)}
        <span className="ml-2 text-2xl text-muted">{areaUnit(snap.units)}</span>
      </p>
      <p className="mt-1 text-sm text-muted">New coverage this outing. Save keeps it on the field. Don’t save puts the map back.</p>
      <dl className="mt-4 grid grid-cols-2 gap-2">
        <Tile k="Time" v={clock(seconds)} />
        <Tile k="Distance" v={lenText(distance, snap.units)} />
        {dual ? (
          <>
            <Tile k="Phone GPS" v={speedTile(phone, snap.units)} />
            <Tile k="From points" v={speedTile(points, snap.units)} />
          </>
        ) : (
          <Tile k="Average" v={speedTile(recap.avgMps, snap.units)} />
        )}
        <Tile k="Overlap" v={areaText(overlap, snap.units) + " " + areaUnit(snap.units)} />
      </dl>
      {shown && <p className="mt-2 text-sm text-muted">{shown}</p>}
      {rows.length > 1 && (
        <ul className="mt-3 grid gap-1 text-sm text-muted">
          {rows.map((row) => (
            <li key={row.id}>
              {row.fieldName}: {areaText(row.acresM2, snap.units)} {areaUnit(snap.units)} · {clock(row.seconds)}
              {row.gpsMps != null || row.trackMps != null ? " · " + sessionSpeed(row, snap.units) : ""}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto grid gap-2 pt-6">
        <button type="button" onClick={onSave} className="h-14 rounded-xl bg-green text-base font-semibold text-green-ink">
          Save outing
        </button>
        <button type="button" onClick={onAgain} className="h-12 rounded-xl border border-line bg-surface-2 text-sm font-semibold">
          Save and keep going
        </button>
        <button type="button" onClick={onDiscard} className="h-12 rounded-xl border border-line bg-surface-2 text-sm font-semibold text-steer">
          Don’t save
        </button>
        <Action
          onClick={() => {
            void navigator.clipboard?.writeText(summary).then(() => setCopied(true));
          }}
        >
          {copied ? "Copied" : "Copy summary"}
        </Action>
      </div>
    </main>
  );
}

function Tile({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-3">
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="num mt-1 text-2xl">{v}</dd>
    </div>
  );
}

function Rig({
  snap,
  onClose,
  onClear,
  onErase,
}: {
  snap: Snap;
  onClose: () => void;
  onClear: () => void;
  onErase: () => void;
}) {
  const [backup, setBackup] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [fieldName, setFieldName] = useState(snap.fieldName ?? "");
  const offsetShown = snap.units === "us" ? snap.offsetFt : snap.offsetFt * M_PER_FT;
  return (
    <div className="fixed inset-0 z-20 overflow-auto bg-bg safe-b">
      <div className="mx-auto w-full max-w-lg">
        <SheetHeader title="Rig" onBack={onClose} />
        <div className="grid gap-4 px-4 pb-8">
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">Field name</span>
            <input
              value={fieldName}
              onChange={(e) => setFieldName(e.target.value)}
              onBlur={() => engine.rename(fieldName)}
              className="h-12 rounded-xl border border-line bg-surface px-3 text-base"
            />
          </label>
          <div>
            <p className="text-sm font-semibold">Units</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Action tone={snap.units === "us" ? "amber" : "ghost"} onClick={() => engine.setUnits("us")}>
                Feet & acres
              </Action>
              <Action tone={snap.units === "metric" ? "amber" : "ghost"} onClick={() => engine.setUnits("metric")}>
                Meters & hectares
              </Action>
            </div>
          </div>
          <div>
            <OverlapPicker snap={snap} />
          </div>
          <div>
            <p className="text-sm font-semibold">Antenna left or right of the implement</p>
            <p className="text-sm text-muted">Positive means the phone is right of the mower center.</p>
            <div className="mt-2 flex items-center gap-2">
              <Action onClick={() => engine.setOffsetFt(snap.offsetFt - (snap.units === "us" ? 0.5 : 0.328))}>−</Action>
              <div className="flex h-12 flex-1 items-center justify-center rounded-xl border border-line bg-surface">
                <span className="num text-2xl">
                  {offsetShown.toFixed(1)} {snap.units === "us" ? "ft" : "m"}
                </span>
              </div>
              <Action onClick={() => engine.setOffsetFt(snap.offsetFt + (snap.units === "us" ? 0.5 : 0.328))}>+</Action>
            </div>
          </div>
          <Action tone={snap.countHeadlands ? "green" : "ghost"} onClick={() => engine.setCountHeadlands(!snap.countHeadlands)}>
            {snap.countHeadlands ? "Counting headland turns" : "Skip headlands — don’t paint turns"}
          </Action>
          <Action onClick={() => engine.resetAb()}>Clear AB line</Action>
          <Action onClick={onClear}>New cutting — clear coverage</Action>
          <div>
            <p className="text-sm font-semibold">Move data to another phone</p>
            <p className="text-sm text-muted">Copy a backup here, paste it on the other phone, then restore.</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Action
                onClick={() => {
                  const raw = engine.exportBackup();
                  setBackup(raw);
                  void navigator.clipboard?.writeText(raw).then(
                    () => setNote("Backup copied."),
                    () => setNote("Backup is in the box. Copy it by hand if needed."),
                  );
                }}
              >
                Copy backup
              </Action>
              <Action
                onClick={() => {
                  const ok = engine.importBackup(backup);
                  setNote(ok ? "Backup restored." : "That backup could not be read.");
                }}
              >
                Restore
              </Action>
            </div>
            <textarea
              value={backup}
              onChange={(e) => setBackup(e.target.value)}
              rows={4}
              className="mt-2 w-full rounded-xl border border-line bg-surface p-3 text-xs"
              placeholder="Paste a backup here"
            />
            {note && <p className="mt-1 text-sm text-amber">{note}</p>}
          </div>
          <Action tone="danger" onClick={onErase}>
            Erase all data on this phone
          </Action>
          <p className="flex items-start gap-2 text-sm text-muted">
            <Gauge className="mt-0.5 size-4 shrink-0" />
            The job screen says Screen awake while the lock holds. If it says Wake lock failed, tap that button. A quiet clip also stays playing so the phone is less likely to sleep. Listen can play a YouTube video or a podcast instead, and the quiet clip pauses while that is playing. Coverage pauses in a headland turn unless you turn that off.
          </p>
        </div>
      </div>
    </div>
  );
}

function SheetHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="flex items-center gap-3 px-4 pt-5 pb-4">
      <button
        type="button"
        aria-label="Back"
        onClick={onBack}
        className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface"
      >
        <ChevronLeft className="size-5" />
      </button>
      <h1 className="text-xl font-semibold">{title}</h1>
    </header>
  );
}

function Action({
  children,
  onClick,
  tone = "ghost",
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  tone?: "green" | "amber" | "ghost" | "danger";
  disabled?: boolean;
}) {
  const toneClass =
    tone === "green"
      ? "border-transparent bg-green text-green-ink"
      : tone === "amber"
        ? "border-transparent bg-amber text-amber-ink"
        : tone === "danger"
          ? "border-line bg-surface-2 text-steer"
          : "border-line bg-surface-2 text-fg";
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={"flex h-12 items-center justify-center rounded-xl border px-2 text-sm font-semibold " + toneClass}
    >
      {children}
    </button>
  );
}

function Hold({
  label,
  onDown,
  onUp,
  children,
}: {
  label: string;
  onDown: () => void;
  onUp: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className="flex h-12 touch-none items-center justify-center rounded-xl border border-line bg-surface-2"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown();
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {children}
    </button>
  );
}
