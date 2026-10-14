/** Farms share the hayline.v1 save. Practice fields stay off every farm. */

export const FIELD_COLORS = [
  "#f2d48a",
  "#7ec8ff",
  "#ff8a7a",
  "#b7f27e",
  "#e6b3ff",
  "#ffd27a",
  "#8ef0d0",
  "#ffb4a2",
] as const;

export type FieldColor = (typeof FIELD_COLORS)[number];

export type FarmRec = {
  id: string;
  name: string;
  center: { lng: number; lat: number } | null;
  zoom: number;
  created: number;
  updated: number;
};

export type FarmField = {
  sim?: boolean;
  farmId?: string | null;
  color?: string;
  origin?: unknown;
  /** A quick GPS run that should stay off every named farm. */
  unassigned?: boolean;
};

const DEFAULT_FARM = "Rogersville";

export function fieldColor(index: number): FieldColor {
  const n = FIELD_COLORS.length;
  return FIELD_COLORS[((index % n) + n) % n];
}

export function isFieldColor(value: unknown): value is FieldColor {
  return typeof value === "string" && (FIELD_COLORS as readonly string[]).includes(value);
}

function finitePair(lng: unknown, lat: unknown): { lng: number; lat: number } | null {
  if (typeof lng !== "number" || typeof lat !== "number") return null;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lng, lat };
}

function readCenter(value: unknown): { lng: number; lat: number } | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { lng?: unknown; lat?: unknown };
  return finitePair(row.lng, row.lat);
}

function readFarms(raw: unknown): FarmRec[] {
  if (!Array.isArray(raw)) return [];
  const farms: FarmRec[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || row.id.length === 0) continue;
    const name = typeof row.name === "string" && row.name.trim() ? row.name.trim().slice(0, 40) : "Farm";
    const zoom = typeof row.zoom === "number" && Number.isFinite(row.zoom) ? Math.min(19, Math.max(14, row.zoom)) : 16;
    const created = typeof row.created === "number" && Number.isFinite(row.created) ? row.created : 0;
    const updated = typeof row.updated === "number" && Number.isFinite(row.updated) ? row.updated : created;
    farms.push({ id: row.id, name, center: readCenter(row.center), zoom, created, updated });
  }
  return farms;
}

function centroid(fields: FarmField[]): { lng: number; lat: number } | null {
  let lng = 0;
  let lat = 0;
  let n = 0;
  for (const field of fields) {
    if (field.sim) continue;
    const origin = readCenter(field.origin);
    if (!origin) continue;
    lng += origin.lng;
    lat += origin.lat;
    n += 1;
  }
  if (n === 0) return null;
  return { lng: lng / n, lat: lat / n };
}

/**
 * Old saves have fields and no farms. Those fields land on one farm named
 * Rogersville, centered on the fields already outlined. A save that already
 * has farms is left as the farmer named it.
 */
export function settleFarms<F extends FarmField>(
  fields: F[],
  farmsRaw: unknown,
  activeRaw: unknown,
  newId: () => string,
  now = Date.now(),
): { farms: FarmRec[]; activeFarmId: string } {
  let farms = readFarms(farmsRaw);
  if (farms.length === 0) {
    farms = [
      {
        id: newId(),
        name: DEFAULT_FARM,
        center: centroid(fields),
        zoom: 16,
        created: now,
        updated: now,
      },
    ];
  }
  const active =
    typeof activeRaw === "string" && farms.some((farm) => farm.id === activeRaw) ? activeRaw : farms[0].id;
  const seen = new Map<string, number>();
  for (const field of fields) {
    if (field.sim || field.unassigned) {
      field.farmId = null;
      continue;
    }
    const wanted = typeof field.farmId === "string" ? field.farmId : "";
    const farmId = farms.some((farm) => farm.id === wanted) ? wanted : active;
    field.farmId = farmId;
    const index = seen.get(farmId) ?? 0;
    seen.set(farmId, index + 1);
    if (!isFieldColor(field.color)) field.color = fieldColor(index);
  }
  return { farms, activeFarmId: active };
}
