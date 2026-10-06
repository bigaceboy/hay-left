(function () {
  'use strict';

  var map = null;
  var tiles = null;
  var polyLayer = null;
  var markLayer = null;
  var savedLayer = null;
  var points = [];
  var parts = [];
  var onUse = null;
  var wired = false;
  var searchAbort = null;
  var tileProblem = false;

  var TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  var ATTRIBUTION = 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community';

  function $(id) {
    return document.getElementById(id);
  }

  function sanitize(raw) {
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

  function sanitizeParts(raw) {
    if (!Array.isArray(raw)) return [];
    var next = [];
    raw.forEach(function (part) {
      var ring = sanitize(part && part.points ? part.points : part);
      if (ring.length >= 3) next.push(ring);
    });
    return next;
  }

  function copyRing(ring) {
    return ring.map(function (point) {
      return { lat: point.lat, lon: point.lon };
    });
  }

  function finishedParts() {
    var next = parts.map(copyRing);
    if (points.length >= 3) next.push(copyRing(points));
    return next;
  }

  function setMsg(text) {
    $('mapMsg').textContent = text || '';
  }

  function onTileError() {
    if (tileProblem) return;
    tileProblem = true;
    if (!$('mapMsg').textContent) {
      setMsg('Satellite photos did not load. Check the network, then try again.');
    }
  }

  function onTileLoad() {
    if (!tileProblem) return;
    tileProblem = false;
    if ($('mapMsg').textContent.indexOf('Satellite photos') === 0) setMsg('');
  }

  function onMapClick(event) {
    if ($('mapMsg').textContent.indexOf('Field ') === 0) setMsg('');
    points.push({ lat: event.latlng.lat, lon: event.latlng.lng });
    drawShape();
  }

  function ensureMap() {
    if (map) return;
    map = L.map('map', { zoomControl: false, minZoom: 3, maxZoom: 19 });
    tiles = L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: ATTRIBUTION,
    }).addTo(map);
    tiles.on('tileerror', onTileError);
    tiles.on('tileload', onTileLoad);
    map.on('click', onMapClick);
  }

  function ringCenter(ring) {
    var lat = 0;
    var lon = 0;
    ring.forEach(function (point) {
      lat += point.lat;
      lon += point.lon;
    });
    return [lat / ring.length, lon / ring.length];
  }

  function paintList() {
    var list = $('mapFields');
    list.textContent = '';
    if (!parts.length) {
      list.hidden = true;
      return;
    }
    list.hidden = false;
    parts.forEach(function (part, index) {
      var item = document.createElement('li');
      var label = document.createElement('span');
      label.textContent = 'Field ' + (index + 1) + ' · ' + HayLeft.polygonAcres(part).toFixed(2) + ' ac';
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'ghost';
      button.textContent = 'Remove';
      button.addEventListener('click', function () {
        parts.splice(index, 1);
        drawShape();
      });
      item.appendChild(label);
      item.appendChild(button);
      list.appendChild(item);
    });
  }

  function drawShape() {
    if (markLayer) map.removeLayer(markLayer);
    if (polyLayer) map.removeLayer(polyLayer);
    if (savedLayer) map.removeLayer(savedLayer);
    markLayer = L.layerGroup().addTo(map);
    savedLayer = L.layerGroup().addTo(map);
    polyLayer = null;
    parts.forEach(function (part, index) {
      var saved = L.polygon(part.map(function (point) {
        return [point.lat, point.lon];
      }), {
        color: '#ffffff',
        weight: 3,
        fillColor: '#ffe14a',
        fillOpacity: 0.22,
      }).addTo(savedLayer);
      saved.on('click', function (event) {
        L.DomEvent.stopPropagation(event);
      });
      var badge = L.circleMarker(ringCenter(part), {
        radius: 12,
        color: '#10140e',
        weight: 2,
        fillColor: '#ffffff',
        fillOpacity: 1,
      }).addTo(savedLayer);
      badge.bindTooltip(String(index + 1), {
        permanent: true,
        direction: 'center',
        className: 'corner-tip',
      });
      badge.on('click', function (event) {
        L.DomEvent.stopPropagation(event);
      });
    });
    points.forEach(function (point, index) {
      var marker = L.circleMarker([point.lat, point.lon], {
        radius: 12,
        color: '#10140e',
        weight: 2,
        fillColor: '#ffe14a',
        fillOpacity: 1,
      }).addTo(markLayer);
      marker.bindTooltip(String(index + 1), {
        permanent: true,
        direction: 'center',
        className: 'corner-tip',
      });
    });
    if (points.length >= 2) {
      polyLayer = L.polygon(points.map(function (point) {
        return [point.lat, point.lon];
      }), {
        color: '#d6ff4a',
        weight: 3,
        fillColor: '#d6ff4a',
        fillOpacity: 0.28,
      }).addTo(map);
      polyLayer.bringToBack();
    }
    var included = finishedParts();
    var label = 'Tap the corners';
    if (!parts.length && points.length === 1) label = '1 corner';
    else if (!parts.length && points.length === 2) label = '2 corners';
    else if (included.length) {
      label = 'Total ' + HayLeft.polygonsAcres(included).toFixed(2) + ' acres';
      if (parts.length && points.length > 0 && points.length < 3) {
        label += ' · ' + points.length + (points.length === 1 ? ' corner' : ' corners');
      }
    }
    $('mapAcres').textContent = label;
    $('mapAdd').disabled = points.length < 3;
    $('mapUse').disabled = included.length < 1;
    $('mapUse').textContent = included.length > 1 ? 'Use these fields' : 'Use this field';
    paintList();
  }

  function boundsCoords() {
    var coords = [];
    parts.forEach(function (part) {
      part.forEach(function (point) { coords.push([point.lat, point.lon]); });
    });
    points.forEach(function (point) { coords.push([point.lat, point.lon]); });
    return coords;
  }

  function applyView(center) {
    var coords = boundsCoords();
    if (coords.length >= 2) {
      map.fitBounds(coords, { padding: [28, 28], maxZoom: 18 });
      return;
    }
    if (coords.length === 1) {
      map.setView(coords[0], 16);
      return;
    }
    if (center && Number.isFinite(center.lat) && Number.isFinite(center.lon)) {
      map.setView([center.lat, center.lon], 16);
      return;
    }
    map.setView([39.5, -98.35], 5);
  }

  function clearResults() {
    var list = $('mapResults');
    list.textContent = '';
    list.hidden = true;
  }

  function goTo(row) {
    var south = Number(row.boundingbox && row.boundingbox[0]);
    var north = Number(row.boundingbox && row.boundingbox[1]);
    var west = Number(row.boundingbox && row.boundingbox[2]);
    var east = Number(row.boundingbox && row.boundingbox[3]);
    if ([south, north, west, east].every(Number.isFinite) && north > south && east !== west) {
      map.fitBounds([[south, west], [north, east]], { padding: [24, 24], maxZoom: 17 });
      return;
    }
    var lat = Number(row.lat);
    var lon = Number(row.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) map.setView([lat, lon], 16);
  }

  function onSearch(event) {
    event.preventDefault();
    var query = $('mapQuery').value.trim();
    if (!query) return;
    clearResults();
    setMsg('Searching…');
    if (searchAbort) searchAbort.abort();
    searchAbort = new AbortController();
    var url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=' + encodeURIComponent(query);
    fetch(url, {
      headers: { Accept: 'application/json' },
      signal: searchAbort.signal,
    }).then(function (response) {
      if (!response.ok) throw new Error('search');
      return response.json();
    }).then(function (rows) {
      if (!rows || !rows.length) {
        setMsg('No places matched that search.');
        return;
      }
      setMsg('');
      var list = $('mapResults');
      rows.forEach(function (row) {
        var item = document.createElement('li');
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'ghost';
        button.textContent = row.display_name;
        button.addEventListener('click', function () {
          goTo(row);
          clearResults();
        });
        item.appendChild(button);
        list.appendChild(item);
      });
      list.hidden = false;
    }).catch(function (err) {
      if (err && err.name === 'AbortError') return;
      setMsg('Place search needs a network connection.');
    });
  }

  function onLocate() {
    if (!navigator.geolocation) {
      setMsg('Location is not available in this browser.');
      return;
    }
    setMsg('Finding your location…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      setMsg('');
      map.setView([pos.coords.latitude, pos.coords.longitude], 16);
    }, function (err) {
      if (err && err.code === 1) {
        setMsg('Location blocked. Allow location, then try My location again.');
      } else {
        setMsg('Could not get a location fix.');
      }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
  }

  function onUndo() {
    points.pop();
    drawShape();
  }

  function onClear() {
    points = [];
    drawShape();
  }

  function onAdd() {
    if (points.length < 3) return;
    parts.push(copyRing(points));
    points = [];
    drawShape();
    setMsg('Field ' + parts.length + ' added. Draw the next piece, or use the fields.');
  }

  function onUseClick() {
    var next = finishedParts();
    if (!next.length) return;
    var acres = HayLeft.polygonsAcres(next);
    var done = onUse;
    close();
    if (done) done(next, acres);
  }

  function onKey(event) {
    if (event.key === 'Escape' && !$('mapScreen').hidden) close();
  }

  function wire() {
    if (wired) return;
    wired = true;
    $('mapClose').addEventListener('click', close);
    $('mapSearch').addEventListener('submit', onSearch);
    $('mapLocate').addEventListener('click', onLocate);
    $('mapUndo').addEventListener('click', onUndo);
    $('mapClear').addEventListener('click', onClear);
    $('mapAdd').addEventListener('click', onAdd);
    $('mapUse').addEventListener('click', onUseClick);
    document.addEventListener('keydown', onKey);
  }

  function open(options) {
    var opts = options || {};
    onUse = opts.onUse || null;
    parts = sanitizeParts(opts.parts);
    points = [];
    $('mapQuery').value = '';
    clearResults();
    setMsg('');
    $('mapScreen').hidden = false;
    document.documentElement.classList.add('map-open');
    wire();
    ensureMap();
    // Set the view before drawing corners. A background tab may delay
    // requestAnimationFrame, and markers need a center before they can project.
    map.invalidateSize();
    applyView(opts.center);
    drawShape();
    requestAnimationFrame(function () { map.invalidateSize(); });
    setTimeout(function () { map.invalidateSize(); }, 200);
  }

  function close() {
    if (searchAbort) searchAbort.abort();
    $('mapScreen').hidden = true;
    document.documentElement.classList.remove('map-open');
    clearResults();
  }

  window.HayLeftMap = {
    open: open,
    close: close,
  };
})();
