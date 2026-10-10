const TILE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";

export type TileEntry = { img: HTMLImageElement; ok: boolean; failed: boolean; url?: string };

const EMPTY_TILE_BYTES = 2521;
const EMPTY_TILE_ETAG = "vvvvvvvvvvvvf";

export type TilePatch = {
  img: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

/** Where a child tile sits inside a coarser parent. Level 0 is the child itself. */
export function patchRect(
  level: number,
  childX: number,
  childY: number,
  imgW: number,
  imgH: number,
): { parentX: number; parentY: number; sx: number; sy: number; sw: number; sh: number } {
  const scale = 2 ** level;
  const parentX = Math.floor(childX / scale);
  const parentY = Math.floor(childY / scale);
  const sw = imgW / scale;
  const sh = imgH / scale;
  return {
    parentX,
    parentY,
    sx: (childX - parentX * scale) * sw,
    sy: (childY - parentY * scale) * sh,
    sw,
    sh,
  };
}

export function loadTile(
  cache: Map<string, TileEntry>,
  maxSize: number,
  z: number,
  x: number,
  y: number,
): TileEntry {
  const zi = Math.round(z);
  const key = zi + "/" + y + "/" + x;
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size > maxSize) {
    const first = cache.keys().next().value;
    if (first) {
      const old = cache.get(first);
      if (old?.url) URL.revokeObjectURL(old.url);
      cache.delete(first);
    }
  }
  const img = new Image();
  const entry: TileEntry = { img, ok: false, failed: false };
  const markEmpty = () => {
    entry.failed = true;
  };
  img.onload = () => {
    entry.ok = img.naturalWidth > 0;
    if (!entry.ok) entry.failed = true;
  };
  img.onerror = () => {
    entry.failed = true;
  };
  // Esri answers a missing zoom with a gray "Map data not yet available" jpeg, status 200.
  // A fractional zoom is read as its integer part, so the tile index would be the wrong place.
  void fetch(TILE + "/" + zi + "/" + y + "/" + x)
    .then(async (res) => {
      if (!res.ok) {
        markEmpty();
        return;
      }
      const etag = res.headers.get("etag") ?? "";
      const listed = Number(res.headers.get("content-length") ?? 0);
      if (etag.includes(EMPTY_TILE_ETAG) || listed === EMPTY_TILE_BYTES) {
        markEmpty();
        return;
      }
      const blob = await res.blob();
      if (blob.size === EMPTY_TILE_BYTES) {
        markEmpty();
        return;
      }
      const url = URL.createObjectURL(blob);
      entry.url = url;
      img.src = url;
    })
    .catch(markEmpty);
  cache.set(key, entry);
  return entry;
}

/**
 * The photo for one integer tile. A missing or still-loading tile uses the
 * parent quadrant, so a zoom past the published imagery stays a picture.
 */
export function tilePatch(
  cache: Map<string, TileEntry>,
  maxSize: number,
  z: number,
  x: number,
  y: number,
): TilePatch | null {
  const zi = Math.round(z);
  for (let level = 0; zi - level >= 13; level++) {
    const rect = patchRect(level, x, y, 1, 1);
    const tile = loadTile(cache, maxSize, zi - level, rect.parentX, rect.parentY);
    if (tile.ok && tile.img.naturalWidth > 0 && tile.img.naturalHeight > 0) {
      const src = patchRect(level, x, y, tile.img.naturalWidth, tile.img.naturalHeight);
      return { img: tile.img, sx: src.sx, sy: src.sy, sw: src.sw, sh: src.sh };
    }
    if (!tile.failed && level === 0) continue;
    if (tile.failed) continue;
  }
  return null;
}
