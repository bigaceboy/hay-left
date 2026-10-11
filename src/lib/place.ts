/** Place search for outlining a farm from the laptop. Coordinates work with no network. */

export type PlaceHit = { lng: number; lat: number; label: string };

const ESRI =
  "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates";
const PHOTON = "https://photon.komoot.io/api/";

type Hemi = "N" | "S" | "E" | "W";

function hemiOf(token: string): Hemi | null {
  const h = token.toUpperCase();
  return h === "N" || h === "S" || h === "E" || h === "W" ? h : null;
}

/** "36.35, -83.22", "36.35 -83.22", and "36.35 N, 83.22 W". */
export function parseCoordinates(raw: string): { lng: number; lat: number } | null {
  const text = raw.trim().replace(/[°º]/g, " ").replace(/,/g, " ").replace(/\s+/g, " ");
  if (!text) return null;
  const pieces: { n: number; hemi: Hemi | null }[] = [];
  for (const token of text.split(" ")) {
    const match = token.match(/^([NSEW])?(-?\d+(?:\.\d+)?)([NSEW])?$/i);
    if (match) {
      const hemi = hemiOf(match[1] || "") ?? hemiOf(match[3] || "");
      const n = Number(match[2]);
      if (!Number.isFinite(n)) return null;
      pieces.push({ n, hemi });
      continue;
    }
    const hemi = hemiOf(token);
    const last = pieces[pieces.length - 1];
    if (!hemi || !last || last.hemi) return null;
    last.hemi = hemi;
  }
  if (pieces.length !== 2) return null;

  let lat: number | null = null;
  let lng: number | null = null;
  if (pieces.some((piece) => piece.hemi)) {
    const bare: number[] = [];
    for (const piece of pieces) {
      if (piece.hemi === "N" || piece.hemi === "S") lat = piece.hemi === "S" ? -Math.abs(piece.n) : Math.abs(piece.n);
      else if (piece.hemi === "E" || piece.hemi === "W") lng = piece.hemi === "W" ? -Math.abs(piece.n) : Math.abs(piece.n);
      else bare.push(piece.n);
    }
    if (bare.length === 1) {
      if (lat == null) lat = bare[0];
      else if (lng == null) lng = bare[0];
    }
  } else {
    const a = pieces[0].n;
    const b = pieces[1].n;
    if (Math.abs(a) > 90 && Math.abs(b) <= 90) {
      lng = a;
      lat = b;
    } else {
      lat = a;
      lng = b;
    }
  }
  if (lat == null || lng == null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lng, lat };
}

async function esriHit(query: string): Promise<PlaceHit | null> {
  const url = ESRI + "?f=json&maxLocations=1&forStorage=false&singleLine=" + encodeURIComponent(query);
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    candidates?: { address?: string; location?: { x?: number; y?: number } }[];
  };
  const hit = data.candidates?.[0];
  const lng = hit?.location?.x;
  const lat = hit?.location?.y;
  if (typeof lng !== "number" || typeof lat !== "number" || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const label = typeof hit?.address === "string" && hit.address.trim() ? hit.address.trim() : query;
  return { lng, lat, label };
}

async function photonHit(query: string): Promise<PlaceHit | null> {
  const url = PHOTON + "?limit=1&q=" + encodeURIComponent(query);
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    features?: { geometry?: { coordinates?: number[] }; properties?: { name?: string; state?: string; country?: string } }[];
  };
  const feature = data.features?.[0];
  const coords = feature?.geometry?.coordinates;
  if (!coords || coords.length < 2 || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return null;
  const props = feature?.properties;
  const label = [props?.name, props?.state, props?.country].filter((part) => typeof part === "string" && part).join(", ");
  return { lng: coords[0], lat: coords[1], label: label || query };
}

/** Pan the map to an address, a place name, or a coordinate pair. */
export async function geocodePlace(raw: string): Promise<PlaceHit | null> {
  const query = raw.trim();
  if (!query) return null;
  const local = parseCoordinates(query);
  if (local) return { ...local, label: query };
  if (query.length < 2) return null;
  try {
    const esri = await esriHit(query);
    if (esri) return esri;
  } catch {
    /* try the backup geocoder */
  }
  try {
    return await photonHit(query);
  } catch {
    return null;
  }
}
