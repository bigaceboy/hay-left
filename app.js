(function () {
  'use strict';

  var KEY = 'hay-left-v1';
  var GEO_OPTIONS = {
    enableHighAccuracy: true,
    maximumAge: 0,
    timeout: 10000,
  };

  var mode = 'idle';
  var detached = false;
  var session = HayLeft.createSession();
  var passes = [];
  var history = [];
  var startedAt = null;
  var stoppedAt = null;
  var watchId = null;
  var gpsMsg = '';
  var storageMsg = '';
  var persistTimer = 0;
  var wake = null;
  var fieldParts = [];

  function $(id) {
    return document.getElementById(id);
  }

  function tracking() {
    return (mode === 'running' || mode === 'paused') && !detached;
  }

  function readSettings() {
    return {
      fieldName: $('fieldName').value,
      fieldAcres: $('fieldAcres').value,
      widthFeet: $('widthFeet').value,
      overlapInches: $('overlapInches').value,
      accuracyMaxM: $('accuracyMax').value,
      maxMph: $('maxMph').value,
      fieldWidthFeet: $('fieldWidth').value,
      backupMph: $('backupMph').value,
    };
  }

  function numberOr(value, fallback) {
    if (value === '' || value == null) return fallback;
    var n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function numberOrNull(value) {
    if (value === '' || value == null) return null;
    var n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function currentNumbers() {
    var settings = readSettings();
    return {
      fieldName: settings.fieldName.trim(),
      fieldAcres: numberOrNull(settings.fieldAcres),
      widthFeet: numberOrNull(settings.widthFeet),
      overlapInches: numberOr(settings.overlapInches, 0),
      accuracyMaxM: numberOr(settings.accuracyMaxM, 20),
      maxMph: numberOr(settings.maxMph, 12),
      fieldWidthFeet: numberOrNull(settings.fieldWidthFeet),
      backupMph: numberOr(settings.backupMph, 5),
    };
  }

  function setVal(id, value) {
    if (value == null) return;
    $(id).value = value;
  }

  function acresText(n) {
    if (n == null || !Number.isFinite(n)) return '—';
    return n.toFixed(2);
  }

  function mphText(n) {
    if (n == null || !Number.isFinite(n)) return '—';
    return n.toFixed(1);
  }

  function rateText(n) {
    if (!(n > 0) || !Number.isFinite(n)) return '—';
    return n.toFixed(1) + ' ac/hr';
  }

  function clock(ms) {
    if (!ms) return '—';
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function payload() {
    return {
      settings: readSettings(),
      mode: mode,
      startedAt: startedAt,
      stoppedAt: stoppedAt,
      passes: passes,
      history: history,
      session: session,
      fieldParts: fieldParts,
    };
  }

  function persist() {
    var data = payload();
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      storageMsg = '';
    } catch (err) {
      try {
        data.session = Object.assign({}, session, {
          points: session.points.slice(-800),
          segments: session.segments.slice(-800),
        });
        localStorage.setItem(KEY, JSON.stringify(data));
        storageMsg = 'Phone storage was tight, so only the latest track was kept. Export if you need the whole line.';
      } catch (err2) {
        storageMsg = 'Could not save this session on the phone.';
      }
    }
  }

  function schedulePersist() {
    if (persistTimer) return;
    persistTimer = setTimeout(function () {
      persistTimer = 0;
      persist();
    }, 1000);
  }

  function restoreSession(raw) {
    var next = HayLeft.createSession();
    if (!raw) return next;
    Object.keys(next).forEach(function (key) {
      if (raw[key] != null) next[key] = raw[key];
    });
    next.segments = raw.segments || [];
    next.points = raw.points || [];
    return next;
  }

  function cleanPolygon(raw) {
    if (!Array.isArray(raw)) return [];
    var next = [];
    raw.forEach(function (point) {
      if (!point) return;
      var lat = Number(point.lat);
      var lon = Number(point.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      next.push({ lat: lat, lon: lon });
    });
    return next;
  }

  function cleanParts(raw) {
    if (!Array.isArray(raw)) return [];
    var parts = [];
    raw.forEach(function (part) {
      var points = cleanPolygon(part && part.points ? part.points : part);
      if (points.length >= 3) parts.push(points);
    });
    return parts;
  }

  function load() {
    var raw = null;
    try {
      raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    } catch (err) {
      gpsMsg = 'Saved session could not be read.';
      return;
    }
    if (!raw) return;
    var settings = raw.settings || {};
    setVal('fieldName', settings.fieldName);
    setVal('fieldAcres', settings.fieldAcres);
    setVal('widthFeet', settings.widthFeet);
    setVal('overlapInches', settings.overlapInches);
    setVal('accuracyMax', settings.accuracyMaxM);
    setVal('maxMph', settings.maxMph);
    setVal('fieldWidth', settings.fieldWidthFeet);
    setVal('backupMph', settings.backupMph);
    session = restoreSession(raw.session);
    passes = raw.passes || [];
    history = raw.history || [];
    startedAt = raw.startedAt || null;
    stoppedAt = raw.stoppedAt || null;
    fieldParts = cleanParts(raw.fieldParts);
    if (!fieldParts.length) {
      var legacy = cleanPolygon(raw.fieldPolygon);
      if (legacy.length >= 3) fieldParts = [legacy];
    }
    if (raw.mode === 'running' || raw.mode === 'paused') {
      mode = raw.mode;
      detached = true;
    } else if (raw.mode === 'stopped') {
      mode = 'stopped';
    }
  }

  // play() has to be called in the same turn as Start. iOS drops the gesture after an await.
  function playKeepAwake() {
    var video = $('keepVideo');
    var audio = $('keepAudio');
    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    var videoPromise = video.play();
    if (videoPromise && typeof videoPromise.catch === 'function') videoPromise.catch(function () {});
    audio.loop = true;
    audio.muted = true;
    audio.volume = 0;
    var audioPromise = audio.play();
    if (audioPromise && typeof audioPromise.catch === 'function') audioPromise.catch(function () {});
  }

  function pauseMedia() {
    $('keepVideo').pause();
    $('keepAudio').pause();
  }

  function paintWake() {
    var status = wake.status();
    var el = $('wakeStatus');
    var detail = $('wakeDetail');
    var button = $('tapAwake');
    var videoOn = !$('keepVideo').paused;
    if (status.locked) {
      el.textContent = 'Screen awake';
      el.className = 'wake good';
      detail.textContent = '';
      button.hidden = true;
      return;
    }
    if (status.needsTap && tracking()) {
      el.textContent = 'Wake lock failed';
      el.className = 'wake bad';
      detail.textContent = videoOn ? 'Video keep-awake on' : '';
      button.hidden = false;
      return;
    }
    button.hidden = true;
    detail.textContent = '';
    el.className = 'wake';
    if (tracking()) el.textContent = 'Keeping screen on';
    else if (detached) el.textContent = 'Screen sleeps until you resume';
    else if (mode === 'stopped') el.textContent = 'Screen can sleep';
    else el.textContent = 'Screen sleeps until Start';
  }

  function startWatch() {
    if (!navigator.geolocation) {
      gpsMsg = 'This phone has no GPS.';
      return;
    }
    if (watchId != null) return;
    watchId = navigator.geolocation.watchPosition(onFix, onGeoError, GEO_OPTIONS);
  }

  function clearWatch() {
    if (watchId != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId);
    }
    watchId = null;
  }

  function beginTracking() {
    $('setup').open = false;
    // Same user gesture as the button: media first, then the wake lock request.
    playKeepAwake();
    wake.acquire();
    startWatch();
    render();
    persist();
  }

  function onStart() {
    var numbers = currentNumbers();
    if (!(numbers.widthFeet > 0)) {
      gpsMsg = 'Enter a mower width in feet.';
      render();
      return;
    }
    if (!(HayLeft.effectiveWidthFeet(numbers.widthFeet, numbers.overlapInches) > 0)) {
      gpsMsg = 'Overlap is wider than the mower.';
      render();
      return;
    }
    session = HayLeft.createSession();
    passes = [];
    startedAt = Date.now();
    stoppedAt = null;
    mode = 'running';
    detached = false;
    gpsMsg = '';
    beginTracking();
  }

  function onResumeLast() {
    detached = false;
    gpsMsg = '';
    HayLeft.noteColdStart(session);
    beginTracking();
  }

  function onPause() {
    mode = 'paused';
    render();
    persist();
  }

  function onResume() {
    mode = 'running';
    detached = false;
    if (watchId == null) {
      HayLeft.noteColdStart(session);
      startWatch();
    }
    playKeepAwake();
    wake.acquire();
    render();
    persist();
  }

  function pushHistory() {
    var numbers = currentNumbers();
    var width = HayLeft.effectiveWidthFeet(numbers.widthFeet || 0, numbers.overlapInches);
    var log = HayLeft.sessionLog(session, {
      startedAt: startedAt,
      stoppedAt: stoppedAt,
      effectiveWidthFeet: width,
    });
    history.unshift({
      fieldName: numbers.fieldName,
      fieldAcres: numbers.fieldAcres,
      passes: passes.length,
      startedAt: log.startedAt,
      stoppedAt: log.stoppedAt,
      movingMs: log.movingMs,
      distanceFeet: log.distanceFeet,
      acres: log.acres,
      averageMph: log.averageMph,
    });
    if (history.length > 30) history.length = 30;
  }

  function onStop() {
    clearWatch();
    mode = 'stopped';
    stoppedAt = Date.now();
    detached = false;
    wake.stop();
    pauseMedia();
    pushHistory();
    render();
    persist();
  }

  function onContinue() {
    if (history[0] && history[0].startedAt === startedAt) history.shift();
    mode = 'running';
    stoppedAt = null;
    detached = false;
    gpsMsg = '';
    HayLeft.noteColdStart(session);
    beginTracking();
  }

  function onNew() {
    var ok = window.confirm('Clear this track and start a new session? Export the GeoJSON or CSV first if you still need the points.');
    if (!ok) return;
    clearWatch();
    session = HayLeft.createSession();
    passes = [];
    startedAt = null;
    stoppedAt = null;
    mode = 'idle';
    detached = false;
    gpsMsg = '';
    wake.stop();
    pauseMedia();
    $('setup').open = true;
    render();
    persist();
  }

  function onAddPass() {
    passes.push(Date.now());
    render();
    persist();
  }

  function fileSlug() {
    var name = currentNumbers().fieldName || 'session';
    var clean = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return clean || 'session';
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function exportGeo() {
    var numbers = currentNumbers();
    var width = HayLeft.effectiveWidthFeet(numbers.widthFeet || 0, numbers.overlapInches);
    var acres = HayLeft.acresFromPath(session.pathFeet, width);
    download(fileSlug() + '.geojson', HayLeft.toGeoJSON(session, {
      field: numbers.fieldName,
      acresEstimated: Number(acres.toFixed(4)),
      effectiveWidthFeet: width,
      startedAt: startedAt,
      stoppedAt: stoppedAt,
      polygons: fieldParts,
    }), 'application/geo+json');
  }

  function onDraw() {
    var last = session.points.length ? session.points[session.points.length - 1] : session.anchor;
    HayLeftMap.open({
      parts: fieldParts,
      center: last ? { lat: last.lat, lon: last.lon } : null,
      onUse: function (nextParts, acres) {
        fieldParts = nextParts;
        $('fieldAcres').value = acres.toFixed(2);
        render();
        persist();
      },
    });
  }

  function exportCsv() {
    download(fileSlug() + '.csv', HayLeft.toCSV(session), 'text/csv');
  }

  function onFix(pos) {
    gpsMsg = '';
    var numbers = currentNumbers();
    if (mode === 'running' || mode === 'paused') {
      HayLeft.ingestFix(session, {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        t: pos.timestamp,
        acc: pos.coords.accuracy,
      }, {
        accuracyMaxM: numbers.accuracyMaxM,
        maxMph: numbers.maxMph,
      }, mode === 'paused' ? 'pause' : 'run');
    }
    render();
    schedulePersist();
  }

  function onGeoError(err) {
    if (err && err.code === 1) {
      gpsMsg = 'Location blocked. Allow location for Hay Left, then tap Start again.';
    } else if (err && err.code === 3) {
      gpsMsg = 'GPS timed out. Still trying.';
    } else {
      gpsMsg = 'No GPS fix yet.';
    }
    render();
  }

  function show(id, visible) {
    $(id).hidden = !visible;
  }

  function fillLog(rows) {
    var dl = $('logList');
    dl.textContent = '';
    rows.forEach(function (row) {
      var dt = document.createElement('dt');
      dt.textContent = row[0];
      var dd = document.createElement('dd');
      dd.textContent = row[1];
      dl.appendChild(dt);
      dl.appendChild(dd);
    });
  }

  function render() {
    var numbers = currentNumbers();
    var width = HayLeft.effectiveWidthFeet(numbers.widthFeet || 0, numbers.overlapInches);
    var acres = HayLeft.acresFromPath(session.pathFeet, width);
    var left = HayLeft.acresLeft(numbers.fieldAcres, acres);
    var now = session.segments.length ? session.segments[session.segments.length - 1].t : Date.now();
    var rolling = HayLeft.windowStats(session, now, width);
    var whole = HayLeft.sessionStats(session, width);
    var chosen = HayLeft.selectRate({
      rolling: rolling,
      session: whole,
      backupMph: numbers.backupMph,
      effectiveWidthFeet: width,
    });
    var hours = HayLeft.timeLeftHours(left, chosen.acresPerHour);
    var formula = HayLeft.formulaAcresPerHour(width, chosen.mph || 0, HayLeft.EFFICIENCY);
    var backupFormula = HayLeft.formulaAcresPerHour(width, numbers.backupMph, HayLeft.EFFICIENCY);
    var pct = HayLeft.percentDone(numbers.fieldAcres, acres);
    var passLeft = HayLeft.passesLeft(numbers.fieldWidthFeet, width, passes.length);
    var passMs = HayLeft.lastPassMs(passes);

    $('fieldHeading').textContent = numbers.fieldName || 'Field';
    $('widthPreview').textContent = 'Effective width ' + width.toFixed(2) + ' ft (nominal minus overlap).';
    if (fieldParts.length) {
      var noun = fieldParts.length === 1 ? 'field' : 'fields';
      $('drawnNote').hidden = false;
      $('drawnNote').textContent = fieldParts.length + ' ' + noun + ' · ' + HayLeft.polygonsAcres(fieldParts).toFixed(2) + ' acres.';
    } else {
      $('drawnNote').hidden = true;
      $('drawnNote').textContent = '';
    }
    $('timeLeft').textContent = HayLeft.formatDuration(hours);
    if (detached) {
      $('timeSub').textContent = 'Saved on this phone. Resume to start GPS.';
    } else if (mode === 'paused') {
      $('timeSub').textContent = 'Paused. Wake lock stays on. Area is not counting.';
    } else if (left == null && (mode === 'running' || mode === 'stopped')) {
      $('timeSub').textContent = 'Enter field acres for time left.';
    } else if (chosen.source === 'backup' && mode !== 'idle') {
      $('timeSub').textContent = 'Backup mph until a GPS rate is ready.';
    } else if (chosen.source === '5-min') {
      $('timeSub').textContent = 'From the last 5 minutes of moving.';
    } else if (chosen.source === 'session') {
      $('timeSub').textContent = 'From this session. The 5-minute rate is not ready.';
    } else {
      $('timeSub').textContent = 'Time left uses acres left and the mowing rate.';
    }

    $('acresLeft').textContent = acresText(left);
    $('acresDone').textContent = acresText(acres);
    $('pct').textContent = pct == null ? '—' : Math.round(pct) + '% done';
    $('bar').style.width = pct == null ? '0%' : Math.min(100, Math.max(0, pct)) + '%';
    $('mph').textContent = mphText(session.lastSpeedMph);
    $('acc').textContent = session.lastAccuracyM == null ? '—' : String(Math.round(session.lastAccuracyM));
    $('acc').className = 'stat' + ((session.lastAccuracyM != null && session.lastAccuracyM > numbers.accuracyMaxM) ? ' bad' : '');
    $('fixes').textContent = session.kept + ' / ' + session.dropped;

    if (mode === 'idle' && session.pathFeet === 0) {
      $('moveLine').textContent = '';
    } else {
      $('moveLine').textContent = (session.pathFeet / 5280).toFixed(2) + ' mi · moving ' + HayLeft.formatDuration(session.movingMs / 3600000);
    }

    var hints = {
      accuracy: 'Last fix dropped: accuracy worse than your limit.',
      fast: 'Last fix dropped: faster than max mph.',
      short: 'Last fix dropped: under 1 second.',
      gap: 'GPS gap. No straight line was drawn across it.',
      slow: 'Sitting still. Area is not counting.',
      first: 'Waiting for the next GPS fix.',
    };
    $('dropHint').textContent = (mode === 'paused' || !hints[session.lastReason]) ? '' : hints[session.lastReason];

    $('measuredKicker').textContent = chosen.source === 'backup' ? 'Backup rate' : 'Measured';
    $('measured').textContent = rateText(chosen.source === 'backup' ? backupFormula : chosen.acresPerHour);
    $('formula').textContent = rateText(formula);
    var detail = width.toFixed(1) + ' ft × ' + (chosen.mph || 0).toFixed(1) + ' mph × 1.0 / 8.25';
    if (chosen.source !== 'backup') {
      detail += ' · Backup ' + numbers.backupMph.toFixed(1) + ' mph → ' + (backupFormula > 0 ? backupFormula.toFixed(1) + ' ac/hr' : '—');
    }
    $('formulaDetail').textContent = detail;

    $('passCount').textContent = String(passes.length);
    $('passLeft').textContent = passLeft == null ? '—' : passLeft.toFixed(1);
    $('passTime').textContent = passMs == null ? '—' : HayLeft.formatDuration(passMs / 3600000);

    var chip = 'Ready';
    if (detached) chip = 'Saved';
    else if (mode === 'running') chip = 'Live';
    else if (mode === 'paused') chip = 'Paused';
    else if (mode === 'stopped') chip = 'Stopped';
    $('modeChip').textContent = chip;

    var panel = $('readout');
    panel.className = 'panel' + (tracking() && mode === 'running' ? ' live' : '') + (tracking() && mode === 'paused' ? ' paused' : '');

    show('startBtn', mode === 'idle');
    show('resumeLastBtn', detached);
    show('pauseBtn', mode === 'running' && !detached);
    show('resumeBtn', mode === 'paused' && !detached);
    show('passBtn', (mode === 'running' || mode === 'paused') && !detached);
    show('stopBtn', (mode === 'running' || mode === 'paused') && !detached);
    show('continueBtn', mode === 'stopped');
    show('newBtn', mode === 'stopped');
    show('currentLog', mode === 'stopped');

    if (mode === 'stopped') {
      var log = HayLeft.sessionLog(session, {
        startedAt: startedAt,
        stoppedAt: stoppedAt,
        effectiveWidthFeet: width,
      });
      var clockMs = startedAt && stoppedAt ? stoppedAt - startedAt : 0;
      fillLog([
        ['Start', clock(log.startedAt)],
        ['Stop', clock(log.stoppedAt)],
        ['Moving', HayLeft.formatDuration(log.movingMs / 3600000)],
        ['Clock', HayLeft.formatDuration(clockMs / 3600000)],
        ['Distance', (log.distanceFeet / 5280).toFixed(2) + ' mi'],
        ['Acres', acresText(log.acres) + ' est.'],
        ['Average', mphText(log.averageMph) + ' mph'],
        ['Passes', String(passes.length)],
      ]);
    }

    var past = history.filter(function (item, index) {
      return !(mode === 'stopped' && index === 0 && item.startedAt === startedAt);
    });
    show('historyWrap', past.length > 0);
    show('log', mode === 'stopped' || past.length > 0);
    var ul = $('history');
    ul.textContent = '';
    past.forEach(function (item) {
      var li = document.createElement('li');
      li.textContent = [
        item.fieldName || 'Field',
        clock(item.startedAt),
        acresText(item.acres) + ' ac',
        mphText(item.averageMph) + ' mph',
        (item.passes || 0) + ' passes',
      ].join(' · ');
      ul.appendChild(li);
    });

    $('gpsMsg').textContent = gpsMsg;
    $('gpsMsg').hidden = !gpsMsg;
    $('storageMsg').textContent = storageMsg;
    $('storageMsg').hidden = !storageMsg;
    $('insecure').hidden = window.isSecureContext;

    if (mode === 'running' && !detached && hours != null) {
      document.title = HayLeft.formatDuration(hours) + ' · Hay Left';
    } else {
      document.title = 'Hay Left';
    }
    paintWake();
  }

  function onVisibility() {
    var visible = document.visibilityState === 'visible';
    if (wake) wake.onVisibility(visible);
    if (visible && tracking()) playKeepAwake();
    if (!visible) persist();
  }

  function bind() {
    $('setupForm').addEventListener('submit', function (event) { event.preventDefault(); });
    $('setupForm').addEventListener('input', function () {
      render();
      persist();
    });
    $('startBtn').addEventListener('click', onStart);
    $('resumeLastBtn').addEventListener('click', onResumeLast);
    $('pauseBtn').addEventListener('click', onPause);
    $('resumeBtn').addEventListener('click', onResume);
    $('stopBtn').addEventListener('click', onStop);
    $('passBtn').addEventListener('click', onAddPass);
    $('continueBtn').addEventListener('click', onContinue);
    $('newBtn').addEventListener('click', onNew);
    $('tapAwake').addEventListener('click', function () {
      playKeepAwake();
      wake.acquire();
    });
    $('exportGeo').addEventListener('click', exportGeo);
    $('exportCsv').addEventListener('click', exportCsv);
    $('drawField').addEventListener('click', onDraw);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', persist);
    window.addEventListener('pageshow', function () {
      if (!tracking()) return;
      playKeepAwake();
      wake.acquire();
      if (watchId == null) startWatch();
    });
  }

  function init() {
    wake = HayLeft.createWakeController({
      request: ('wakeLock' in navigator)
        ? function (type) { return navigator.wakeLock.request(type); }
        : null,
      playFallback: playKeepAwake,
      onStatus: paintWake,
      isVisible: function () { return document.visibilityState === 'visible'; },
    });
    load();
    if (mode !== 'idle') $('setup').open = false;
    bind();
    render();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  init();
})();
