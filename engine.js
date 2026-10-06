(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.HayLeft = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Mean Earth radius from the WGS84 ellipsoid. Haversine is spherical.
  const EARTH_RADIUS_M = 6371008.8;
  const METERS_PER_FOOT = 0.3048;
  const FEET_PER_MILE = 5280;
  const SQFT_PER_ACRE = 43560;
  // International acre: 43560 ft² × (0.3048 m)².
  const SQM_PER_ACRE = 4046.8564224;
  const FORMULA_DIVISOR = 8.25;
  const EFFICIENCY = 1;
  const MIN_MPH = 0.4;
  const MPS_TO_MPH = 3600 / 1609.344;
  const MIN_SEGMENT_S = 1;
  const MAX_SEGMENT_S = 15;
  const ROLLING_WINDOW_MS = 5 * 60 * 1000;
  const ROLLING_READY_MS = 60 * 1000;
  const SESSION_READY_MS = 30 * 1000;

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => deg * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function effectiveWidthFeet(widthFeet, overlapInches) {
    const width = Number(widthFeet);
    const overlapFeet = Math.max(0, Number(overlapInches) || 0) / 12;
    if (!(width > 0)) return 0;
    return Math.max(0, width - overlapFeet);
  }

  function acresFromPath(pathFeet, widthFeet) {
    const width = Number(widthFeet);
    if (!(width > 0) || !(pathFeet > 0)) return 0;
    return (pathFeet * width) / SQFT_PER_ACRE;
  }

  // Spherical polygon area on the same WGS84 sphere as the GPS path.
  // This is the known field size, not the cut estimate.
  function polygonAreaSquareMeters(points) {
    if (!points || points.length < 3) return 0;
    const rad = Math.PI / 180;
    let total = 0;
    for (let i = 0; i < points.length; i++) {
      const p1 = points[i];
      const p2 = points[(i + 1) % points.length];
      if (!p1 || !p2) return 0;
      const lat1 = Number(p1.lat);
      const lon1 = Number(p1.lon);
      const lat2 = Number(p2.lat);
      const lon2 = Number(p2.lon);
      if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return 0;
      total += (lon2 - lon1) * rad * (2 + Math.sin(lat1 * rad) + Math.sin(lat2 * rad));
    }
    return Math.abs(total * EARTH_RADIUS_M * EARTH_RADIUS_M / 2);
  }

  function polygonAcres(points) {
    return polygonAreaSquareMeters(points) / SQM_PER_ACRE;
  }

  function polygonsAcres(parts) {
    if (!parts || !parts.length) return 0;
    let total = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const points = part && part.points ? part.points : part;
      total += polygonAcres(points);
    }
    return total;
  }

  function formulaAcresPerHour(widthFeet, mph, efficiency) {
    const width = Number(widthFeet);
    const speed = Number(mph);
    const eff = efficiency == null ? EFFICIENCY : Number(efficiency);
    if (!(width > 0) || !(speed >= 0) || !Number.isFinite(eff)) return 0;
    return (width * speed * eff) / FORMULA_DIVISOR;
  }

  function classifySpeed(mph, maxMph, minMph) {
    const floor = minMph == null ? MIN_MPH : minMph;
    if (mph > maxMph) return 'fast';
    if (mph < floor) return 'slow';
    return 'ok';
  }

  function createSession() {
    return {
      sawFirstFix: false,
      anchor: null,
      pathFeet: 0,
      movingMs: 0,
      kept: 0,
      dropped: 0,
      segments: [],
      points: [],
      lastSpeedMph: null,
      lastAccuracyM: null,
      lastReason: null,
    };
  }

  function noteColdStart(session) {
    session.sawFirstFix = false;
    session.anchor = null;
  }

  function rememberPoint(session, fix, gapBefore) {
    session.points.push({
      lat: fix.lat,
      lon: fix.lon,
      t: fix.t,
      acc: fix.acc,
      gapBefore: Boolean(gapBefore),
    });
    session.anchor = {
      lat: fix.lat,
      lon: fix.lon,
      t: fix.t,
      acc: fix.acc,
    };
    session.kept += 1;
  }

  function reject(session, reason) {
    session.dropped += 1;
    session.lastReason = reason;
    return { accepted: false, reason, segmentAdded: false };
  }

  function ingestFix(session, fix, settings, phase) {
    const accuracyMaxM = settings && settings.accuracyMaxM != null ? settings.accuracyMaxM : 20;
    const maxMph = settings && settings.maxMph != null ? settings.maxMph : 12;
    const minMph = settings && settings.minMph != null ? settings.minMph : MIN_MPH;
    const mode = phase === 'pause' ? 'pause' : 'run';
    session.lastAccuracyM = Number.isFinite(fix.acc) ? fix.acc : null;

    if (!session.sawFirstFix) {
      session.sawFirstFix = true;
      return reject(session, 'first');
    }
    if (!Number.isFinite(fix.acc) || fix.acc > accuracyMaxM) {
      return reject(session, 'accuracy');
    }
    if (!session.anchor) {
      rememberPoint(session, fix, true);
      session.lastReason = 'anchor';
      return { accepted: true, reason: 'anchor', segmentAdded: false };
    }

    const dt = (fix.t - session.anchor.t) / 1000;
    if (!(dt >= MIN_SEGMENT_S)) return reject(session, 'short');

    const distM = haversineMeters(session.anchor.lat, session.anchor.lon, fix.lat, fix.lon);
    const mph = (distM / dt) * MPS_TO_MPH;

    if (dt > MAX_SEGMENT_S) {
      rememberPoint(session, fix, true);
      session.lastSpeedMph = mph;
      session.lastReason = 'gap';
      return { accepted: true, reason: 'gap', segmentAdded: false };
    }

    const band = classifySpeed(mph, maxMph, minMph);
    if (band === 'fast') return reject(session, 'fast');

    if (band === 'slow' || mode === 'pause') {
      rememberPoint(session, fix, true);
      session.lastSpeedMph = mph;
      const reason = mode === 'pause' ? 'paused' : 'slow';
      session.lastReason = reason;
      return { accepted: true, reason, segmentAdded: false };
    }

    const feet = distM / METERS_PER_FOOT;
    session.pathFeet += feet;
    session.movingMs += dt * 1000;
    session.segments.push({ t: fix.t, dt: dt * 1000, feet });
    rememberPoint(session, fix, false);
    session.lastSpeedMph = mph;
    session.lastReason = 'segment';
    return { accepted: true, reason: 'segment', segmentAdded: true };
  }

  function statsFrom(feet, ms, widthFeet) {
    const acres = acresFromPath(feet, widthFeet);
    const hours = ms / 3600000;
    const acresPerHour = hours > 0 ? acres / hours : 0;
    const mph = hours > 0 ? (feet / FEET_PER_MILE) / hours : 0;
    return { feet, ms, acres, acresPerHour, mph };
  }

  function windowStats(session, nowMs, widthFeet) {
    const cutoff = nowMs - ROLLING_WINDOW_MS;
    let feet = 0;
    let ms = 0;
    const segments = session.segments || [];
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      if (segment.t >= cutoff) {
        feet += segment.feet;
        ms += segment.dt;
      }
    }
    const stats = statsFrom(feet, ms, widthFeet);
    stats.ready = ms >= ROLLING_READY_MS && stats.acresPerHour > 0;
    return stats;
  }

  function sessionStats(session, widthFeet) {
    const stats = statsFrom(session.pathFeet, session.movingMs, widthFeet);
    stats.ready = session.movingMs >= SESSION_READY_MS && stats.acresPerHour > 0;
    return stats;
  }

  function selectRate(input) {
    const rolling = input.rolling;
    const whole = input.session;
    if (rolling && rolling.ready && rolling.acresPerHour > 0) {
      return { source: '5-min', acresPerHour: rolling.acresPerHour, mph: rolling.mph };
    }
    if (whole && whole.ready && whole.acresPerHour > 0) {
      return { source: 'session', acresPerHour: whole.acresPerHour, mph: whole.mph };
    }
    const mph = Number(input.backupMph) > 0 ? Number(input.backupMph) : 0;
    return {
      source: 'backup',
      mph,
      acresPerHour: formulaAcresPerHour(input.effectiveWidthFeet, mph, EFFICIENCY),
    };
  }

  function acresLeft(fieldAcres, acresDone) {
    if (fieldAcres == null || !Number.isFinite(Number(fieldAcres))) return null;
    return Math.max(0, Number(fieldAcres) - acresDone);
  }

  function percentDone(fieldAcres, acresDone) {
    if (!(Number(fieldAcres) > 0)) return null;
    return (acresDone / Number(fieldAcres)) * 100;
  }

  function timeLeftHours(acresRemaining, acresPerHour) {
    if (acresRemaining == null || !Number.isFinite(acresRemaining)) return null;
    if (acresRemaining === 0) return 0;
    if (!(acresPerHour > 0)) return null;
    return acresRemaining / acresPerHour;
  }

  function passesLeft(fieldWidthFeet, widthFeet, passCount) {
    if (!(Number(fieldWidthFeet) > 0) || !(Number(widthFeet) > 0)) return null;
    return Math.max(0, Number(fieldWidthFeet) / Number(widthFeet) - (passCount || 0));
  }

  function lastPassMs(marks) {
    if (!marks || marks.length < 2) return null;
    const dt = marks[marks.length - 1] - marks[marks.length - 2];
    return dt > 0 ? dt : null;
  }

  function sessionLog(session, meta) {
    const stats = sessionStats({
      pathFeet: session.pathFeet,
      movingMs: session.movingMs,
    }, meta.effectiveWidthFeet);
    return {
      startedAt: meta.startedAt,
      stoppedAt: meta.stoppedAt,
      movingMs: session.movingMs,
      distanceFeet: session.pathFeet,
      acres: stats.acres,
      averageMph: stats.mph,
    };
  }

  function linesFromPoints(points) {
    const lines = [];
    let current = [];
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      const coord = [point.lon, point.lat];
      if (point.gapBefore) {
        if (current.length >= 2) lines.push(current);
        current = [coord];
      } else if (current.length === 0) {
        current = [coord];
      } else {
        current.push(coord);
      }
    }
    if (current.length >= 2) lines.push(current);
    return lines;
  }

  function boundaryFeature(points, field) {
    if (!points || points.length < 3) return null;
    const ring = [];
    for (let i = 0; i < points.length; i++) {
      const lat = Number(points[i] && points[i].lat);
      const lon = Number(points[i] && points[i].lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      ring.push([lon, lat]);
    }
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
    return {
      type: 'Feature',
      properties: {
        role: 'boundary',
        field: field || '',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    };
  }

  function toGeoJSON(session, props) {
    const meta = props || {};
    const features = [{
      type: 'Feature',
      properties: {
        field: meta.field || '',
        acres_estimated: meta.acresEstimated == null ? null : meta.acresEstimated,
        path_feet: session.pathFeet,
        effective_width_ft: meta.effectiveWidthFeet == null ? null : meta.effectiveWidthFeet,
        started: meta.startedAt || null,
        stopped: meta.stoppedAt || null,
      },
      geometry: {
        type: 'MultiLineString',
        coordinates: linesFromPoints(session.points),
      },
    }];
    const rings = Array.isArray(meta.polygons)
      ? meta.polygons
      : (meta.polygon ? [meta.polygon] : []);
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i] && rings[i].points ? rings[i].points : rings[i];
      const boundary = boundaryFeature(ring, meta.field);
      if (!boundary) continue;
      boundary.properties.part = i + 1;
      features.push(boundary);
    }
    return JSON.stringify({
      type: 'FeatureCollection',
      features: features,
    });
  }

  function toCSV(session) {
    const lines = ['latitude,longitude,time_iso,accuracy_m,gap_before'];
    const points = session.points || [];
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      lines.push([
        point.lat,
        point.lon,
        new Date(point.t).toISOString(),
        point.acc,
        point.gapBefore ? 'true' : 'false',
      ].join(','));
    }
    return lines.join('\n') + '\n';
  }

  function formatDuration(hours) {
    if (hours == null || !Number.isFinite(hours) || hours < 0) return '—';
    if (hours === 0) return '0m';
    const totalMin = Math.round(hours * 60);
    if (totalMin < 1) return '<1m';
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h <= 0) return m + 'm';
    return h + 'h ' + m + 'm';
  }

  function createWakeController(options) {
    const request = options.request;
    const playFallback = options.playFallback;
    const onStatus = options.onStatus;
    const isVisible = options.isVisible || function () { return true; };
    let sentinel = null;
    let wanted = false;
    let pending = null;

    function status() {
      if (sentinel) return { text: 'Screen awake', locked: true, needsTap: false };
      if (pending) return { text: '', locked: false, needsTap: false };
      if (wanted) return { text: 'Wake lock failed', locked: false, needsTap: true };
      return { text: '', locked: false, needsTap: false };
    }

    function publish() {
      if (typeof onStatus === 'function') onStatus(status());
    }

    function onRelease() {
      sentinel = null;
      publish();
      if (wanted) void acquire();
    }

    async function finishRequest() {
      try {
        const next = await request('screen');
        if (!wanted) {
          if (next && typeof next.release === 'function') next.release();
          return false;
        }
        sentinel = next;
        if (next && typeof next.addEventListener === 'function') {
          next.addEventListener('release', onRelease);
        }
        publish();
        return true;
      } catch (err) {
        sentinel = null;
        publish();
        return false;
      }
    }

    function acquire() {
      wanted = true;
      if (typeof playFallback === 'function') playFallback();
      if (sentinel) {
        publish();
        return Promise.resolve(true);
      }
      if (pending) return pending;
      if (typeof request !== 'function') {
        publish();
        return Promise.resolve(false);
      }
      var job;
      job = finishRequest().finally(function () {
        if (pending === job) pending = null;
      });
      pending = job;
      return job;
    }

    function onVisibility(visible) {
      if (visible && wanted) void acquire();
    }

    function stop() {
      wanted = false;
      const current = sentinel;
      sentinel = null;
      publish();
      if (current && typeof current.release === 'function') current.release();
    }

    return {
      acquire,
      onVisibility,
      stop,
      status,
      isVisible,
    };
  }

  return {
    EARTH_RADIUS_M,
    EFFICIENCY,
    MIN_MPH,
    SQFT_PER_ACRE,
    FORMULA_DIVISOR,
    haversineMeters,
    effectiveWidthFeet,
    acresFromPath,
    polygonAcres,
    polygonsAcres,
    formulaAcresPerHour,
    classifySpeed,
    createSession,
    noteColdStart,
    ingestFix,
    windowStats,
    sessionStats,
    selectRate,
    acresLeft,
    percentDone,
    timeLeftHours,
    passesLeft,
    lastPassMs,
    sessionLog,
    toGeoJSON,
    toCSV,
    formatDuration,
    createWakeController,
  };
});
