import { useEffect, useRef, type ReactNode } from "react";
import { Compass, Crosshair, Minus, Plus } from "lucide-react";
import { engine } from "@/lib/engine";
import { fromLocal, nearestSwath, panForFinger, toLocal, type LngLat, type XY } from "@/lib/geo";
import { tilePatch, type TileEntry } from "@/lib/imagery";

const tileCache = new Map<string, TileEntry>();

function zoomFor(ppm: number, lat: number): number {
  const mpp = 1 / Math.max(ppm, 0.05);
  const z = Math.log2((156543.03392 * Math.cos((lat * Math.PI) / 180)) / mpp);
  return Math.max(15, Math.min(19, Math.round(z)));
}

function lngLatToTile(lng: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const latR = (lat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n;
  return { x, y };
}

function tileToLngLat(x: number, y: number, z: number): LngLat {
  const n = 2 ** z;
  const lng = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lng, lat };
}

function makeCanopy(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const g = c.getContext("2d");
  if (!g) return c;
  g.fillStyle = "#4f9a32";
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 28 + Math.random() * 70;
    const light = Math.random() > 0.5;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, light ? "rgba(168, 214, 78, 0.55)" : "rgba(24, 78, 22, 0.4)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    g.fillStyle = Math.random() > 0.5 ? "rgba(210, 230, 120, 0.18)" : "rgba(20, 60, 16, 0.16)";
    g.fillRect(x, y, 2, 2);
  }
  return c;
}

let canopy: HTMLCanvasElement | null = null;

function canopyTile(): HTMLCanvasElement {
  if (!canopy) canopy = makeCanopy();
  return canopy;
}

const CANOPY_M = 16;

function roundBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Top-down tractor. Nose is +y, which is forward after the map rotation. About 48px long. */
function drawTractor(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "rgba(0,0,0,0.72)";

  const tire = (x: number, y: number, w: number, h: number) => {
    roundBox(ctx, x, y, w, h, Math.min(w, h) * 0.32);
    ctx.fillStyle = "#171b20";
    ctx.fill();
    ctx.stroke();
    roundBox(ctx, x + w * 0.28, y + h * 0.22, w * 0.44, h * 0.56, 1.2);
    ctx.fillStyle = "#3a414a";
    ctx.fill();
  };
  tire(-18, -20, 8, 18);
  tire(10, -20, 8, 18);
  tire(-14, 8, 5.5, 11);
  tire(8.5, 8, 5.5, 11);

  roundBox(ctx, -9, -14, 18, 18, 3);
  ctx.fillStyle = "#0d4c96";
  ctx.fill();
  ctx.stroke();

  roundBox(ctx, -7, 2, 14, 14, 3);
  ctx.fillStyle = "#2f86ea";
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, 24);
  ctx.lineTo(7, 14);
  ctx.lineTo(-7, 14);
  ctx.closePath();
  ctx.fillStyle = "#3d9bff";
  ctx.fill();
  ctx.stroke();

  roundBox(ctx, -6, -9, 12, 8, 1.6);
  ctx.fillStyle = "#d7ecff";
  ctx.fill();
  ctx.restore();
}

export function GuidanceMap({ lockField = false }: { lockField?: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const compassRef = useRef<HTMLDivElement>(null);
  const ppmRef = useRef(8);
  const headingUp = useRef(true);
  const lockFieldRef = useRef(lockField);
  lockFieldRef.current = lockField;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      lockKey = "";
      fitOnce();
    };

    const workingZoom = () => {
      const sc = engine.scene();
      const w = wrap.clientWidth || 360;
      ppmRef.current = (w * 0.86) / (5.5 * Math.max(sc.spacing, 0.5));
      headingUp.current = true;
    };
    /** Whole outline on screen, inside the speed and message overlays. North up so the shape reads. */
    const fitField = () => {
      const sc = engine.scene();
      const viewW = wrap.clientWidth || 360;
      const viewH = wrap.clientHeight || 480;
      const hasField = sc.boundary.length >= 3;
      const points = hasField ? sc.boundary : [
        { x: sc.x - 55, y: sc.y - 55 },
        { x: sc.x + 55, y: sc.y - 55 },
        { x: sc.x + 55, y: sc.y + 55 },
        { x: sc.x - 55, y: sc.y + 55 },
      ];
      const tractorY = viewH * 0.62;
      const upPx = Math.max(36, tractorY - 86);
      const downPx = Math.max(36, viewH - 72 - tractorY);
      const sidePx = Math.max(36, viewW / 2 - 16);
      let ppm = 80;
      for (const p of points) {
        const dx = Math.abs(p.x - sc.x);
        const dy = p.y - sc.y;
        ppm = Math.min(ppm, sidePx / Math.max(dx, 1));
        ppm = Math.min(ppm, (dy >= 0 ? upPx : downPx) / Math.max(Math.abs(dy), 1));
      }
      ppmRef.current = Math.min(80, Math.max(0.15, ppm * 0.92));
      headingUp.current = hasField ? false : headingUp.current;
    };
    let didFit = false;
    let lockKey = "";
    let lockCenter: XY | null = null;
    let panX = 0;
    let panY = 0;
    let viewRot = 0;
    const fitOnce = () => {
      if (didFit || wrap.clientWidth < 2 || wrap.clientHeight < 2) return;
      fitField();
      didFit = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const cssVar = (name: string, fallback: string) => {
      const v = getComputedStyle(wrap).getPropertyValue(name).trim();
      return v || fallback;
    };

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (w < 2 || h < 2) return;
      const dpr = canvas.width / w;
      const sc = engine.scene();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = cssVar("--color-map", "#3e6e38");
      ctx.fillRect(0, 0, w, h);

      const outline = sc.boundaryClosed && sc.boundary.length >= 3 ? sc.boundary : null;
      let routeRing: XY[] | null = null;
      if (!outline && lockFieldRef.current) {
        routeRing = [];
        for (const stroke of sc.path) for (const p of stroke) routeRing.push(p);
        if (routeRing.length < 2) routeRing = null;
      }
      const lockRing = outline ?? routeRing;
      const fieldLock = Boolean(lockRing) && (lockFieldRef.current || (sc.trackMode === "progress" && outline));
      if (fieldLock && lockRing) {
        let hash = lockRing.length;
        for (const p of lockRing) hash += Math.round(p.x) + Math.round(p.y) * 0.001;
        const key = hash.toFixed(1);
        if (key !== lockKey || !lockCenter) {
          let sx = 0;
          let sy = 0;
          for (const p of lockRing) {
            sx += p.x;
            sy += p.y;
          }
          const cam = { x: sx / lockRing.length, y: sy / lockRing.length };
          lockCenter = cam;
          lockKey = key;
          const side = Math.max(36, w / 2 - 16);
          const up = Math.max(36, h / 2 - 24);
          let ppm = 80;
          for (const p of lockRing) {
            ppm = Math.min(ppm, side / Math.max(Math.abs(p.x - cam.x), 1));
            ppm = Math.min(ppm, up / Math.max(Math.abs(p.y - cam.y), 1));
          }
          ppmRef.current = Math.min(80, Math.max(0.15, ppm * 0.9));
          headingUp.current = false;
          panX = 0;
          panY = 0;
        }
      }
      const ppm = ppmRef.current;
      const anchorY = fieldLock ? h * 0.5 : h * 0.62;
      const baseX = fieldLock && lockCenter ? lockCenter.x : sc.x;
      const baseY = fieldLock && lockCenter ? lockCenter.y : sc.y;
      const camX = baseX + panX;
      const camY = baseY + panY;
      const rot = !fieldLock && headingUp.current ? sc.heading : 0;
      viewRot = rot;
      ctx.save();
      ctx.translate(w / 2, anchorY);
      ctx.rotate(rot ? -rot : 0);
      ctx.scale(ppm, -ppm);
      ctx.translate(-camX, -camY);

      const worldAt = (sx: number, sy: number): XY => {
        const rx = sx - w / 2;
        const ry = sy - anchorY;
        const cos = Math.cos(rot);
        const sin = Math.sin(rot);
        const sx2 = rx * cos - ry * sin;
        const sy2 = rx * sin + ry * cos;
        return { x: camX + sx2 / ppm, y: camY - sy2 / ppm };
      };
      const view = [worldAt(0, 0), worldAt(w, 0), worldAt(0, h), worldAt(w, h)];
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const c of view) {
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minY = Math.min(minY, c.y);
        maxY = Math.max(maxY, c.y);
      }
      const pad = CANOPY_M;
      for (let x = Math.floor(minX / CANOPY_M) * CANOPY_M - pad; x < maxX + pad; x += CANOPY_M) {
        for (let y = Math.floor(minY / CANOPY_M) * CANOPY_M - pad; y < maxY + pad; y += CANOPY_M) {
          ctx.drawImage(canopyTile(), x, y, CANOPY_M, CANOPY_M);
        }
      }

      const origin = sc.origin;
      if (origin) {
        const corners = view;
        let minLng = Infinity;
        let maxLng = -Infinity;
        let minLat = Infinity;
        let maxLat = -Infinity;
        for (const c of corners) {
          const ll = fromLocal(origin, c.x, c.y);
          minLng = Math.min(minLng, ll.lng);
          maxLng = Math.max(maxLng, ll.lng);
          minLat = Math.min(minLat, ll.lat);
          maxLat = Math.max(maxLat, ll.lat);
        }
        let z = zoomFor(ppm, origin.lat);
        let nw = lngLatToTile(minLng, maxLat, z);
        let se = lngLatToTile(maxLng, minLat, z);
        let x0 = Math.floor(nw.x) - 1;
        let x1 = Math.floor(se.x) + 1;
        let y0 = Math.floor(nw.y) - 1;
        let y1 = Math.floor(se.y) + 1;
        while ((x1 - x0 > 10 || y1 - y0 > 10) && z > 13) {
          z -= 1;
          nw = lngLatToTile(minLng, maxLat, z);
          se = lngLatToTile(maxLng, minLat, z);
          x0 = Math.floor(nw.x) - 1;
          x1 = Math.floor(se.x) + 1;
          y0 = Math.floor(nw.y) - 1;
          y1 = Math.floor(se.y) + 1;
        }
        if (x1 - x0 > 12) {
          const mid = Math.round((x0 + x1) / 2);
          x0 = mid - 6;
          x1 = mid + 6;
        }
        if (y1 - y0 > 12) {
          const mid = Math.round((y0 + y1) / 2);
          y0 = mid - 6;
          y1 = mid + 6;
        }
        for (let tx = x0; tx <= x1; tx++) {
          for (let ty = y0; ty <= y1; ty++) {
            const tile = tilePatch(tileCache, 72, z, tx, ty);
            if (!tile) continue;
            const nw = tileToLngLat(tx, ty, z);
            const se = tileToLngLat(tx + 1, ty + 1, z);
            const a = toLocal(origin, nw.lng, nw.lat);
            const b = toLocal(origin, se.lng, se.lat);
            const tw = b.x - a.x;
            const th = b.y - a.y;
            if (tile.sw === 0 || tile.sh === 0 || tw === 0 || th === 0) continue;
            ctx.save();
            ctx.globalAlpha = ppm > 14 ? 0.28 : ppm > 8 ? 0.55 : 0.88;
            // North is +y. A negative dest height would flip the photo against the outline.
            ctx.translate(a.x, a.y);
            ctx.scale(tw / tile.sw, th / tile.sh);
            ctx.drawImage(tile.img, tile.sx, tile.sy, tile.sw, tile.sh, 0, 0, tile.sw, tile.sh);
            ctx.restore();
          }
        }
      }

      if (sc.outlines) {
        ctx.lineWidth = 1.4 / ppm;
        ctx.strokeStyle = "rgba(242, 212, 138, 0.9)";
        ctx.fillStyle = "rgba(228, 184, 46, 0.12)";
        for (const ring of sc.outlines) {
          if (ring.length < 3) continue;
          ctx.beginPath();
          ctx.moveTo(ring[0].x, ring[0].y);
          for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }

      if (sc.boundary.length > 1) {
        ctx.beginPath();
        ctx.moveTo(sc.boundary[0].x, sc.boundary[0].y);
        for (let i = 1; i < sc.boundary.length; i++) ctx.lineTo(sc.boundary[i].x, sc.boundary[i].y);
        if (sc.boundaryClosed) ctx.closePath();
        ctx.lineWidth = 1.2 / ppm;
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.stroke();
      }

      const swath = cssVar("--color-swath", "#e4b82e");
      ctx.lineCap = "butt";
      ctx.lineJoin = "round";
      ctx.strokeStyle = swath;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = Math.max(sc.widthM, 0.4);
      for (const stroke of sc.path) {
        if (stroke.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(stroke[0].x, stroke[0].y);
        for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i].x, stroke[i].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (fieldLock || lockFieldRef.current || sc.trackMode === "progress") {
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const stroke of sc.path) {
          if (stroke.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(stroke[0].x, stroke[0].y);
          for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i].x, stroke[i].y);
          ctx.strokeStyle = "rgba(0,0,0,0.72)";
          ctx.lineWidth = 7 / ppm;
          ctx.stroke();
          ctx.strokeStyle = "#ff3b30";
          ctx.lineWidth = 4 / ppm;
          ctx.stroke();
        }
      }

      if (fieldLock && sc.hasFix) {
        ctx.save();
        ctx.translate(sc.x, sc.y);
        ctx.rotate(sc.heading);
        ctx.scale(1 / ppm, 1 / ppm);
        drawTractor(ctx);
        ctx.restore();
      }

      if (sc.ab && !fieldLock) {
        const cross = (sc.x - sc.ab.ax) * sc.ab.px + (sc.y - sc.ab.ay) * sc.ab.py - sc.ab.nudge;
        const { n } = nearestSwath(cross, sc.spacing);
        const reach = 900;
        const span = Math.min(8, Math.ceil(Math.hypot(w, h) / ppm / sc.spacing) + 2);
        const guide = cssVar("--color-guide", "#3d9bff");
        for (let i = n - span; i <= n + span; i++) {
          const off = i * sc.spacing + sc.ab.nudge;
          const cx = sc.ab.ax + sc.ab.px * off;
          const cy = sc.ab.ay + sc.ab.py * off;
          const x1 = cx - sc.ab.ux * reach;
          const y1 = cy - sc.ab.uy * reach;
          const x2 = cx + sc.ab.ux * reach;
          const y2 = cy + sc.ab.uy * reach;
          if (i === n) {
            ctx.globalAlpha = 0.34;
            ctx.strokeStyle = swath;
            ctx.lineWidth = Math.max(sc.widthM, 0.4);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            ctx.globalAlpha = 1;
            const half = sc.widthM / 2;
            const px = -sc.ab.uy;
            const py = sc.ab.ux;
            ctx.strokeStyle = "rgba(255, 244, 180, 0.28)";
            ctx.lineWidth = 0.08;
            const step = 1.15;
            const along0 = (sc.x - cx) * sc.ab.ux + (sc.y - cy) * sc.ab.uy;
            for (let d = along0 - 70; d <= along0 + 90; d += step) {
              const x = cx + sc.ab.ux * d;
              const y = cy + sc.ab.uy * d;
              ctx.beginPath();
              ctx.moveTo(x - px * half, y - py * half);
              ctx.lineTo(x + px * half, y + py * half);
              ctx.stroke();
            }
          }
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineWidth = (i === n ? 3.4 : 2.2) / ppm;
          ctx.strokeStyle = i === n ? guide : "#f2d15a";
          ctx.globalAlpha = i === n ? 1 : 0.9;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      if (sc.pointA) {
        ctx.fillStyle = cssVar("--color-fg", "#f4f7f2");
        ctx.beginPath();
        ctx.arc(sc.pointA.x, sc.pointA.y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (!fieldLock) {
        ctx.save();
        ctx.translate(w / 2, anchorY);
        ctx.rotate(headingUp.current ? 0 : sc.heading);
        ctx.scale(1, -1);
        drawTractor(ctx);
        ctx.restore();
      }

      if (compassRef.current) {
        const deg = !fieldLock && headingUp.current ? (-sc.heading * 180) / Math.PI : 0;
        compassRef.current.style.transform = `rotate(${deg}deg)`;
      }
    };
    raf = requestAnimationFrame(draw);

    const api = {
      zoom(factor: number) {
        ppmRef.current = Math.min(80, Math.max(0.15, ppmRef.current * factor));
      },
      fit() {
        panX = 0;
        panY = 0;
        lockKey = "";
        didFit = true;
        const sc = engine.scene();
        const locked = lockFieldRef.current || (sc.trackMode === "progress" && sc.boundaryClosed && sc.boundary.length >= 3);
        if (!locked) fitField();
        headingUp.current = false;
      },
      follow() {
        workingZoom();
      },
      toggleHeading() {
        const sc = engine.scene();
        const locked = lockFieldRef.current || (sc.trackMode === "progress" && sc.boundaryClosed && sc.boundary.length >= 3);
        if (locked) {
          headingUp.current = false;
          return;
        }
        headingUp.current = !headingUp.current;
      },
    };
    mapApi = api;

    let pinchDist = 0;
    let pinchMid = { x: 0, y: 0 };
    const pointers = new Map<number, { x: number; y: number }>();
    const clampZoom = (factor: number) => {
      ppmRef.current = Math.min(80, Math.max(0.15, ppmRef.current * factor));
    };
    const onButton = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest("button"));
    const shift = (dx: number, dy: number) => {
      const next = panForFinger(panX, panY, dx, dy, ppmRef.current, viewRot);
      panX = next.x;
      panY = next.y;
    };
    const onDown = (e: PointerEvent) => {
      if (onButton(e.target)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        wrap.setPointerCapture(e.pointerId);
      } catch {
        /* already released */
      }
      if (pointers.size === 2) {
        const [p, q] = [...pointers.values()];
        pinchDist = Math.hypot(p.x - q.x, p.y - q.y);
        pinchMid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      }
    };
    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinchDist > 0) {
        const [p, q] = [...pointers.values()];
        const dist = Math.hypot(p.x - q.x, p.y - q.y);
        const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        if (dist > 0) clampZoom(dist / pinchDist);
        shift(mid.x - pinchMid.x, mid.y - pinchMid.y);
        pinchDist = dist;
        pinchMid = mid;
        return;
      }
      if (pointers.size !== 1) return;
      shift(e.clientX - prev.x, e.clientY - prev.y);
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchDist = 0;
    };
    const onWheel = (e: WheelEvent) => {
      if (onButton(e.target)) return;
      e.preventDefault();
      clampZoom(e.deltaY > 0 ? 0.9 : 1.12);
    };
    const onTouchStart = (e: TouchEvent) => {
      if (onButton(e.target)) return;
      if (e.cancelable) e.preventDefault();
    };
    const onTouchMove = (e: TouchEvent) => {
      if (onButton(e.target)) return;
      if (e.cancelable) e.preventDefault();
    };
    wrap.addEventListener("pointerdown", onDown);
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerup", onUp);
    wrap.addEventListener("pointercancel", onUp);
    wrap.addEventListener("touchstart", onTouchStart, { passive: false });
    wrap.addEventListener("touchmove", onTouchMove, { passive: false });
    wrap.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      wrap.removeEventListener("pointerdown", onDown);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerup", onUp);
      wrap.removeEventListener("pointercancel", onUp);
      wrap.removeEventListener("touchstart", onTouchStart);
      wrap.removeEventListener("touchmove", onTouchMove);
      wrap.removeEventListener("wheel", onWheel);
      mapApi = null;
    };
  }, []);

  return (
    <div ref={wrapRef} className="map-pinch relative h-full min-h-0 w-full bg-map touch-none">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" />
      <p className="map-credit pointer-events-none absolute bottom-1 left-2">Imagery © Esri</p>
      <div className="absolute top-3 right-2 flex flex-col items-center gap-2">
        <div ref={compassRef} className="pointer-events-none flex h-8 w-11 items-start justify-center text-fg">
          <span className="num text-sm">N</span>
        </div>
        <MapBtn label="Zoom in" onClick={() => mapApi?.zoom(1.25)}>
          <Plus />
        </MapBtn>
        <MapBtn label="Zoom out" onClick={() => mapApi?.zoom(0.8)}>
          <Minus />
        </MapBtn>
        <MapBtn label="Fit field" onClick={() => mapApi?.fit()}>
          <Crosshair />
        </MapBtn>
        <MapBtn label="Toggle heading up" onClick={() => mapApi?.toggleHeading()}>
          <Compass />
        </MapBtn>
      </div>
    </div>
  );
}

let mapApi: {
  zoom: (factor: number) => void;
  fit: () => void;
  follow: () => void;
  toggleHeading: () => void;
} | null = null;

function MapBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-bg/80 text-fg [&_svg]:size-5"
    >
      {children}
    </button>
  );
}
