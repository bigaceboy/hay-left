const test = require('node:test');
const assert = require('node:assert/strict');
const HayLeft = require('./engine.js');

const MPS_TO_MPH = 3600 / 1609.344;

function metersFor(mph, seconds) {
  return (mph / MPS_TO_MPH) * seconds;
}

function northFix(metersNorth, t, acc = 4) {
  const latPerM = 1 / ((HayLeft.EARTH_RADIUS_M * Math.PI) / 180);
  return { lat: 40 + metersNorth * latPerM, lon: -89, t, acc };
}

function runFixes(session, fixes, settings, phase = 'run') {
  return fixes.map((fix) => HayLeft.ingestFix(session, fix, settings, phase));
}

const baseSettings = { accuracyMaxM: 20, maxMph: 12, minMph: 0.4 };

test('haversine distance is meters on a WGS84 sphere', () => {
  assert.equal(HayLeft.EARTH_RADIUS_M, 6371008.8);
  const latPerM = 1 / ((HayLeft.EARTH_RADIUS_M * Math.PI) / 180);
  const north = HayLeft.haversineMeters(40, -89, 40 + 1000 * latPerM, -89);
  assert.ok(Math.abs(north - 1000) < 1e-4);
  assert.equal(HayLeft.haversineMeters(40, -89, 40, -89), 0);
  const nashvilleToLa = HayLeft.haversineMeters(36.1627, -86.7816, 34.0522, -118.2437);
  assert.ok(nashvilleToLa > 2_700_000 && nashvilleToLa < 3_000_000);
});

test('effective width subtracts overlap from nominal width', () => {
  assert.equal(HayLeft.effectiveWidthFeet(9, 6), 8.5);
  assert.equal(HayLeft.effectiveWidthFeet(9, 0), 9);
  assert.equal(HayLeft.effectiveWidthFeet(9, 200), 0);
  assert.equal(HayLeft.effectiveWidthFeet(0, 6), 0);
});

test('acres are path feet times effective width over 43560', () => {
  assert.ok(Math.abs(HayLeft.acresFromPath(5280, 8.25) - 1) < 1e-12);
  assert.equal(HayLeft.acresFromPath(1000, 0), 0);
});

test('formula acres per hour uses width, mph, and efficiency over 8.25', () => {
  const expected = (8.5 * 5 * 1) / 8.25;
  assert.ok(Math.abs(HayLeft.formulaAcresPerHour(8.5, 5) - expected) < 1e-12);
  assert.ok(Math.abs(HayLeft.formulaAcresPerHour(8.5, 5, 0.5) - expected * 0.5) < 1e-12);
  assert.equal(HayLeft.EFFICIENCY, 1);
});

test('speed bands keep the limit and drop over max or under 0.4 mph', () => {
  assert.equal(HayLeft.classifySpeed(12, 12), 'ok');
  assert.equal(HayLeft.classifySpeed(12.01, 12), 'fast');
  assert.equal(HayLeft.classifySpeed(0.4, 12), 'ok');
  assert.equal(HayLeft.classifySpeed(0.39, 12), 'slow');
});

test('drops the first fix and the next good fix is only an anchor', () => {
  const session = HayLeft.createSession();
  const fixes = [
    northFix(0, 0, 3),
    northFix(0, 2000, 3),
    northFix(metersFor(5, 2), 4000, 3),
  ];
  const results = runFixes(session, fixes.slice(0, 2), baseSettings);
  assert.equal(results[0].reason, 'first');
  assert.equal(results[0].accepted, false);
  assert.equal(results[1].reason, 'anchor');
  assert.equal(session.pathFeet, 0);
  const segment = HayLeft.ingestFix(session, fixes[2], baseSettings, 'run');
  assert.equal(segment.reason, 'segment');
  assert.equal(session.kept, 2);
  assert.equal(session.dropped, 1);
  assert.ok(Math.abs(session.lastSpeedMph - 5) < 0.02);
});

test('drops fixes with accuracy worse than the setting', () => {
  const session = HayLeft.createSession();
  const fixes = [
    northFix(0, 0, 1),
    northFix(0, 2000, 21),
    northFix(0, 4000, 20),
    northFix(metersFor(5, 2), 6000, null),
  ];
  const results = runFixes(session, fixes, baseSettings);
  assert.equal(results[1].reason, 'accuracy');
  assert.equal(results[2].reason, 'anchor');
  assert.equal(results[3].reason, 'accuracy');
  assert.equal(session.pathFeet, 0);
  assert.equal(session.points.length, 1);
});

test('drops segments shorter than 1s or longer than 15s without bridging a gap', () => {
  const session = HayLeft.createSession();
  const fixes = [
    northFix(0, 0, 4),
    northFix(0, 1000, 4),
    northFix(50, 1500, 4),
    northFix(metersFor(5, 2), 3000, 4),
  ];
  const results = runFixes(session, fixes, baseSettings);
  assert.equal(results[2].reason, 'short');
  assert.equal(results[3].reason, 'segment');
  const twoSecondsFeet = metersFor(5, 2) / 0.3048;
  assert.ok(Math.abs(session.pathFeet - twoSecondsFeet) < 0.5);

  const gapped = HayLeft.createSession();
  const gapDistance = metersFor(5, 16);
  const after = [
    northFix(0, 0, 4),
    northFix(0, 2000, 4),
    northFix(gapDistance, 18000, 4),
    northFix(gapDistance + metersFor(5, 2), 20000, 4),
  ];
  const gapResults = runFixes(gapped, after, baseSettings);
  assert.equal(gapResults[2].reason, 'gap');
  assert.equal(gapResults[3].reason, 'segment');
  assert.ok(Math.abs(gapped.pathFeet - twoSecondsFeet) < 0.5);
  assert.equal(gapped.points[1].gapBefore, true);
  assert.equal(gapped.points[2].gapBefore, false);
});

test('keeps a 1.0s segment and a 15.0s segment', () => {
  const session = HayLeft.createSession();
  const results = runFixes(session, [
    northFix(0, 0, 4),
    northFix(0, 0, 4),
    northFix(metersFor(5, 1), 1000, 4),
    northFix(metersFor(5, 1) + metersFor(5, 15), 16000, 4),
  ], baseSettings);
  assert.equal(results[2].reason, 'segment');
  assert.equal(results[3].reason, 'segment');
  assert.equal(session.dropped, 1);
});

test('drops overspeed segments and does not move the anchor onto the junk fix', () => {
  const session = HayLeft.createSession();
  const junk = northFix(100, 4000, 4);
  const results = runFixes(session, [
    northFix(0, 0, 4),
    northFix(0, 2000, 4),
    junk,
    northFix(metersFor(5, 4), 6000, 4),
  ], baseSettings);
  assert.equal(results[2].reason, 'fast');
  assert.equal(results[3].reason, 'segment');
  const fourSecondsFeet = metersFor(5, 4) / 0.3048;
  assert.ok(Math.abs(session.pathFeet - fourSecondsFeet) < 0.5);
  assert.equal(session.points.some((point) => point.lat === junk.lat), false);
});

test('drops stopped segments under 0.4 mph and does not add area', () => {
  const session = HayLeft.createSession();
  const creep = metersFor(0.1, 2);
  const results = runFixes(session, [
    northFix(0, 0, 4),
    northFix(0, 2000, 4),
    northFix(creep, 4000, 4),
    northFix(creep + metersFor(5, 2), 6000, 4),
  ], baseSettings);
  assert.equal(results[2].reason, 'slow');
  assert.equal(results[2].segmentAdded, false);
  assert.equal(results[3].reason, 'segment');
  const stepFeet = metersFor(5, 2) / 0.3048;
  assert.ok(Math.abs(session.pathFeet - stepFeet) < 0.5);
});

test('pause follows the tractor but does not add area', () => {
  const session = HayLeft.createSession();
  const step = metersFor(5, 2);
  runFixes(session, [
    northFix(0, 0, 4),
    northFix(0, 2000, 4),
  ], baseSettings, 'run');
  const paused = runFixes(session, [
    northFix(step, 4000, 4),
    northFix(step * 2, 6000, 4),
  ], baseSettings, 'pause');
  assert.equal(paused[0].reason, 'paused');
  assert.equal(session.pathFeet, 0);
  assert.equal(session.movingMs, 0);
  const resumed = HayLeft.ingestFix(
    session,
    northFix(step * 3, 8000, 4),
    baseSettings,
    'run'
  );
  assert.equal(resumed.reason, 'segment');
  const stepFeet = step / 0.3048;
  assert.ok(Math.abs(session.pathFeet - stepFeet) < 0.5);
});

test('a cold start keeps the path and drops the first new fix', () => {
  const session = HayLeft.createSession();
  session.pathFeet = 100;
  session.anchor = { lat: 40, lon: -89, t: 1, acc: 4 };
  session.sawFirstFix = true;
  HayLeft.noteColdStart(session);
  assert.equal(session.pathFeet, 100);
  assert.equal(session.anchor, null);
  const result = HayLeft.ingestFix(session, northFix(500, 50_000, 4), baseSettings, 'run');
  assert.equal(result.reason, 'first');
  assert.equal(session.pathFeet, 100);
});

test('measured rate matches the width-speed formula and rolling prefers the last 5 minutes', () => {
  const session = HayLeft.createSession();
  const width = 8.5;
  const fixes = [northFix(0, 0, 4)];
  let meters = 0;
  let t = 0;
  const pushLeg = (mph, seconds) => {
    const steps = seconds / 2;
    const step = metersFor(mph, 2);
    for (let i = 0; i < steps; i++) {
      t += 2000;
      meters += step;
      fixes.push(northFix(meters, t, 4));
    }
  };
  pushLeg(4, 180);
  pushLeg(8, 180);
  runFixes(session, fixes, baseSettings);

  const rolling = HayLeft.windowStats(session, t, width);
  const whole = HayLeft.sessionStats(session, width);
  assert.equal(rolling.ready, true);
  assert.equal(whole.ready, true);

  const slowFeet = (4 * (120 / 3600) * 5280);
  const fastFeet = (8 * (180 / 3600) * 5280);
  const rollingExpected = ((slowFeet + fastFeet) * width / 43560) / (300 / 3600);
  assert.ok(Math.abs(rolling.acresPerHour - rollingExpected) < 0.05);
  assert.ok(Math.abs(rolling.acresPerHour - whole.acresPerHour) > 0.2);

  const chosen = HayLeft.selectRate({
    rolling,
    session: whole,
    backupMph: 5,
    effectiveWidthFeet: width,
  });
  assert.equal(chosen.source, '5-min');
  assert.ok(Math.abs(chosen.acresPerHour - rolling.acresPerHour) < 1e-9);
});

test('time left falls back from rolling to session to backup mph', () => {
  const width = 8.5;
  const backup = HayLeft.selectRate({
    rolling: { ready: false, acresPerHour: 9, mph: 9 },
    session: { ready: false, acresPerHour: 4, mph: 4 },
    backupMph: 5,
    effectiveWidthFeet: width,
  });
  assert.equal(backup.source, 'backup');
  assert.ok(Math.abs(backup.acresPerHour - (width * 5) / 8.25) < 1e-12);

  const sessionRate = HayLeft.selectRate({
    rolling: { ready: false, acresPerHour: 9, mph: 9 },
    session: { ready: true, acresPerHour: 4, mph: 4 },
    backupMph: 5,
    effectiveWidthFeet: width,
  });
  assert.equal(sessionRate.source, 'session');
  assert.equal(sessionRate.acresPerHour, 4);

  assert.equal(HayLeft.acresLeft(10, 12), 0);
  assert.equal(HayLeft.acresLeft(10, 4), 6);
  assert.equal(HayLeft.acresLeft(null, 4), null);
  assert.equal(HayLeft.percentDone(10, 4), 40);
  assert.equal(HayLeft.percentDone(10, 12), 120);
  assert.equal(HayLeft.timeLeftHours(6, 4), 1.5);
  assert.equal(HayLeft.timeLeftHours(0, 4), 0);
  assert.equal(HayLeft.timeLeftHours(6, 0), null);
  assert.equal(HayLeft.timeLeftHours(null, 4), null);
});

test('a drawn field outline becomes acres', () => {
  const latPerM = 1 / ((HayLeft.EARTH_RADIUS_M * Math.PI) / 180);
  const side = 100;
  const d = side * latPerM;
  const square = [
    { lat: 0, lon: 0 },
    { lat: d, lon: 0 },
    { lat: d, lon: d },
    { lat: 0, lon: d },
  ];
  const acres = HayLeft.polygonAcres(square);
  const expected = (side * side) / 4046.8564224;
  assert.ok(Math.abs(acres - expected) / expected < 0.002);
  assert.equal(HayLeft.polygonAcres(square.slice(0, 2)), 0);
  assert.ok(Math.abs(HayLeft.polygonAcres(square.slice().reverse()) - acres) < 1e-9);
});

test('several field outlines add their acres', () => {
  const latPerM = 1 / ((HayLeft.EARTH_RADIUS_M * Math.PI) / 180);
  const d = 100 * latPerM;
  const square = [
    { lat: 0, lon: 0 },
    { lat: d, lon: 0 },
    { lat: d, lon: d },
    { lat: 0, lon: d },
  ];
  const shifted = square.map((point) => ({ lat: point.lat + 0.01, lon: point.lon + 0.01 }));
  const one = HayLeft.polygonAcres(square);
  const total = HayLeft.polygonsAcres([square, shifted]);
  assert.ok(Math.abs(total - one * 2) / (one * 2) < 0.002);
  assert.ok(Math.abs(HayLeft.polygonsAcres([square]) - one) < 1e-9);
  assert.equal(HayLeft.polygonsAcres([square.slice(0, 2)]), 0);
  assert.equal(HayLeft.polygonsAcres([]), 0);
});

test('several outlines export as separate boundary polygons', () => {
  const session = HayLeft.createSession();
  const first = [
    { lat: 0, lon: 0 },
    { lat: 0.001, lon: 0 },
    { lat: 0.001, lon: 0.001 },
  ];
  const second = [
    { lat: 1, lon: 1 },
    { lat: 1.001, lon: 1 },
    { lat: 1.001, lon: 1.001 },
  ];
  const geo = JSON.parse(HayLeft.toGeoJSON(session, { field: 'North 40', polygons: [first, second] }));
  assert.equal(geo.features.length, 3);
  assert.equal(geo.features[1].properties.role, 'boundary');
  assert.equal(geo.features[1].properties.part, 1);
  assert.equal(geo.features[2].properties.part, 2);
  assert.equal(geo.features[2].geometry.type, 'Polygon');
  assert.deepEqual(geo.features[2].geometry.coordinates[0][0], [1, 1]);
});

test('a saved outline is a GeoJSON polygon', () => {
  const session = HayLeft.createSession();
  const ring = [
    { lat: 0, lon: 0 },
    { lat: 0.001, lon: 0 },
    { lat: 0.001, lon: 0.001 },
  ];
  const geo = JSON.parse(HayLeft.toGeoJSON(session, { field: 'North 40', polygon: ring }));
  assert.equal(geo.features.length, 2);
  assert.equal(geo.features[1].properties.role, 'boundary');
  assert.equal(geo.features[1].geometry.type, 'Polygon');
  const coords = geo.features[1].geometry.coordinates[0];
  assert.equal(coords.length, 4);
  assert.deepEqual(coords[0], [0, 0]);
  assert.deepEqual(coords[3], [0, 0]);
  const plain = JSON.parse(HayLeft.toGeoJSON(session, { field: 'North 40' }));
  assert.equal(plain.features.length, 1);
});

test('session stats stay unready until 30s and rolling until 60s', () => {
  const short = HayLeft.createSession();
  short.segments.push({ t: 20_000, dt: 20_000, feet: 100 });
  short.movingMs = 20_000;
  short.pathFeet = 100;
  assert.equal(HayLeft.sessionStats(short, 8.5).ready, false);
  assert.equal(HayLeft.windowStats(short, 20_000, 8.5).ready, false);

  const mid = HayLeft.createSession();
  mid.segments.push({ t: 45_000, dt: 45_000, feet: 300 });
  mid.movingMs = 45_000;
  mid.pathFeet = 300;
  assert.equal(HayLeft.sessionStats(mid, 8.5).ready, true);
  assert.equal(HayLeft.windowStats(mid, 45_000, 8.5).ready, false);
});

test('pass backup estimates passes left and the last full pass', () => {
  assert.equal(HayLeft.passesLeft(85, 8.5, 3), 7);
  assert.equal(HayLeft.passesLeft(null, 8.5, 3), null);
  assert.equal(HayLeft.lastPassMs([1000, 7000, 13000]), 6000);
  assert.equal(HayLeft.lastPassMs([1000]), null);
});

test('session log reports moving time, distance, acres, and average mph', () => {
  const session = HayLeft.createSession();
  session.pathFeet = 5280;
  session.movingMs = 12 * 60 * 1000;
  const log = HayLeft.sessionLog(session, {
    startedAt: 10,
    stoppedAt: 20,
    effectiveWidthFeet: 8.25,
  });
  assert.equal(log.startedAt, 10);
  assert.equal(log.stoppedAt, 20);
  assert.equal(log.movingMs, 12 * 60 * 1000);
  assert.equal(log.distanceFeet, 5280);
  assert.ok(Math.abs(log.acres - 1) < 1e-12);
  assert.ok(Math.abs(log.averageMph - 5) < 1e-9);
});

test('exports a gap as separate GeoJSON lines and CSV of accepted points only', () => {
  const session = HayLeft.createSession();
  const fixes = [northFix(0, 0, 4)];
  let meters = 0;
  let t = 0;
  for (let i = 0; i < 3; i++) {
    t += 2000;
    meters += metersFor(5, 2);
    fixes.push(northFix(meters, t, 4));
  }
  t += 20000;
  meters += metersFor(5, 20);
  fixes.push(northFix(meters, t, 4));
  fixes.push(northFix(meters, t + 500, 50));
  t += 2000;
  meters += metersFor(5, 2);
  fixes.push(northFix(meters, t, 4));
  runFixes(session, fixes, baseSettings);

  const geo = JSON.parse(HayLeft.toGeoJSON(session, { field: 'North 40' }));
  assert.equal(geo.type, 'FeatureCollection');
  const lines = geo.features[0].geometry.coordinates;
  assert.equal(geo.features[0].geometry.type, 'MultiLineString');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].length, 3);
  assert.equal(lines[1].length, 2);
  assert.equal(lines[0][0][0], session.points[0].lon);
  assert.equal(lines[0][0][1], session.points[0].lat);
  assert.equal(geo.features[0].properties.field, 'North 40');

  const csv = HayLeft.toCSV(session);
  const rows = csv.trim().split('\n');
  assert.equal(rows[0], 'latitude,longitude,time_iso,accuracy_m,gap_before');
  assert.equal(rows.length - 1, session.points.length);
  assert.equal(session.points.length, 5);
  assert.ok(!csv.includes(',50,'));
});

test('duration formatting is cab-sized', () => {
  assert.equal(HayLeft.formatDuration(null), '—');
  assert.equal(HayLeft.formatDuration(0), '0m');
  assert.equal(HayLeft.formatDuration(0.004), '<1m');
  assert.equal(HayLeft.formatDuration(2.25), '2h 15m');
  assert.equal(HayLeft.formatDuration(1 / 60), '1m');
});

function fakeSentinel() {
  let onRelease = () => {};
  return {
    addEventListener(type, fn) {
      if (type === 'release') onRelease = fn;
    },
    release() {
      onRelease();
    },
  };
}

test('wake lock plays fallback media before the request settles', async () => {
  const order = [];
  let resolveRequest;
  const wake = HayLeft.createWakeController({
    request() {
      order.push('request');
      return new Promise((resolve) => {
        resolveRequest = resolve;
      });
    },
    playFallback() {
      order.push('play');
    },
    isVisible: () => true,
  });
  const pending = wake.acquire();
  assert.deepEqual(order, ['play', 'request']);
  resolveRequest(fakeSentinel());
  assert.equal(await pending, true);
  assert.equal(wake.status().text, 'Screen awake');
  assert.equal(wake.status().locked, true);
  assert.equal(wake.status().needsTap, false);
});

test('missing or denied wake lock reports failure and asks for a tap', async () => {
  let played = 0;
  const missing = HayLeft.createWakeController({
    request: null,
    playFallback() { played += 1; },
    isVisible: () => true,
  });
  assert.equal(await missing.acquire(), false);
  assert.equal(played, 1);
  assert.deepEqual(missing.status(), {
    text: 'Wake lock failed',
    locked: false,
    needsTap: true,
  });

  const denied = HayLeft.createWakeController({
    request() {
      throw new Error('denied');
    },
    playFallback() {},
    isVisible: () => true,
  });
  assert.equal(await denied.acquire(), false);
  assert.equal(denied.status().text, 'Wake lock failed');
  assert.equal(denied.status().needsTap, true);
});

test('re-requests the wake lock after release and when the page becomes visible', async () => {
  const sentinels = [];
  let visible = true;
  const wake = HayLeft.createWakeController({
    request() {
      const sentinel = fakeSentinel();
      sentinels.push(sentinel);
      return Promise.resolve(sentinel);
    },
    playFallback() {},
    isVisible: () => visible,
  });
  await wake.acquire();
  visible = false;
  sentinels[0].release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(sentinels.length, 2);
  assert.equal(wake.status().text, 'Screen awake');

  const calls = [];
  let held = null;
  const visibleWake = HayLeft.createWakeController({
    request() {
      calls.push('request');
      held = fakeSentinel();
      return Promise.resolve(held);
    },
    playFallback() {},
    isVisible: () => true,
  });
  await visibleWake.acquire();
  visibleWake.onVisibility(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 1);

  held.release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 2);
  visibleWake.onVisibility(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(calls.length >= 2);
  assert.equal(visibleWake.status().locked, true);
});

test('wake lock does not report failure while the request is still open', async () => {
  let resolveRequest;
  const wake = HayLeft.createWakeController({
    request() {
      return new Promise((resolve) => {
        resolveRequest = resolve;
      });
    },
    playFallback() {},
    isVisible: () => true,
  });
  const pending = wake.acquire();
  assert.equal(wake.status().needsTap, false);
  assert.equal(wake.status().locked, false);
  assert.equal(wake.status().text, '');
  resolveRequest(fakeSentinel());
  await pending;
  assert.equal(wake.status().text, 'Screen awake');
});

test('stopping the session does not acquire the wake lock again', async () => {
  let calls = 0;
  let held = null;
  const wake = HayLeft.createWakeController({
    request() {
      calls += 1;
      held = fakeSentinel();
      return Promise.resolve(held);
    },
    playFallback() {},
    isVisible: () => true,
  });
  await wake.acquire();
  wake.stop();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
  assert.equal(wake.status().needsTap, false);
  assert.equal(wake.status().locked, false);
  wake.onVisibility(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
});
