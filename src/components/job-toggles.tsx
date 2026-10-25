import { engine, JOB_IDS, type Job } from "@/lib/engine";

const LABELS: Record<Job, string> = {
  mow: "Mow",
  rake: "Rake",
  ted: "Ted",
  bale: "Bale",
  plow: "Plow",
  till: "Till",
  seed: "Seed",
  harvest: "Harvest",
};

export function jobLabel(job: string): string {
  return job in LABELS ? LABELS[job as Job] : job;
}

/** One field can be on mowing and off raking. The highlighted activities are the ones it belongs to. */
export function JobToggles({ fieldId, jobs }: { fieldId: string; jobs: readonly string[] }) {
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {JOB_IDS.map((id) => {
        const on = jobs.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            onClick={() => engine.setFieldJob(fieldId, id, !on)}
            className={
              "h-9 rounded-lg text-xs font-semibold " +
              (on ? "bg-green text-green-ink" : "border border-line bg-surface-2 text-fg")
            }
          >
            {LABELS[id]}
          </button>
        );
      })}
    </div>
  );
}
