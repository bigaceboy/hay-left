# Hay Left

Hay Left is a cab screen for cutting hay. It watches GPS while the phone is open, throws out junk fixes, and estimates acres done from path length times mower width. You enter the field acres, or draw the field on a satellite photo and Hay Left fills them in. It shows acres left, time left, and a pass counter.

The estimate is path length times width. It does not draw a polygon, so a headland overlap in the path is not removed except by the width you enter. Overlap is already in the effective width, and the formula efficiency stays at 1.0.

```
acres/hour = (effective width feet × mph × 1.0) / 8.25
effective width = nominal width − overlap
acres = (path feet × effective width feet) / 43560
```

Time left uses the acres-per-hour from the last 5 minutes of accepted movement. If that window is not ready, it uses the session rate. If that is not ready either, it uses the backup mph in the formula above. The formula result sits next to the measured rate.

A fix is dropped when accuracy is worse than your limit (default 20 m), when it is the first fix, or when the segment is shorter than 1 second, longer than 15 seconds, faster than your max (default 12 mph), or slower than 0.4 mph. A gap does not become a straight line. Pause stops the acre count and leaves the screen awake. Stop ends GPS.

## Install on iPhone

GPS and the home-screen app need a secure page. Open an `https://` address in Safari. `http://` on the local network will not share location.

1. Open Hay Left in Safari.
2. Allow location when Safari asks.
3. Leave the page open for a few seconds so it can save itself for offline use.
4. Tap Share.
5. Tap Add to Home Screen.
6. Open Hay Left from the home screen icon, not from the Safari tab.
7. Enter field acres, or tap **Draw field on satellite** and tap the corners of the field. Enter mower width and overlap. Tap Start.
8. Confirm the status says **Screen awake**. The screen should stay on past the Auto-Lock time.
9. If the status says **Wake lock failed**, tap **Tap to keep awake**. A silent video keeps the screen on when the wake lock is missing or denied.
10. Turn off Low Power Mode for the session. It can ignore the wake lock.

iOS suspends GPS when the screen locks. Hay Left does not track in the background. The phone has to stay on this screen.

Check the install: after Start, set the phone down for longer than Settings → Display & Brightness → Auto-Lock. The screen should stay lit and the acre count should keep moving while you drive.

After the first load, the app shell works with no account and no network. The phone's own GPS still has to see the sky.

**Draw field on satellite** loads Esri and Maxar satellite photos so you can outline the field. That needs a network connection while the photos load. A complicated shape can be several fields. Tap **Add field** after each piece. The acres add together. The outlines and the acres are saved on the phone. The photos are satellite imagery. Hay Left does not use a Google account. Cutting still measures the GPS path. The outlines are only the known field size.

## Try it from another computer

The current copy is at https://hay-left.netlify.app. Open that address in the phone browser. It is a secure page, so location can be shared. Add it to the home screen the same way as a local copy.

## Desktop check

From this folder:

```
python -m http.server 8080
```

Open `http://localhost:8080`. Localhost counts as a secure page, so Chrome can share a mocked or real location.

```
node --test engine.test.js
```

## Files

- `index.html` — cab screen
- `app.js` — wake lock, GPS watch, storage, export
- `map.js` — satellite field outline
- `vendor/leaflet/` — Leaflet 1.9.4 (BSD-2-Clause)
- `engine.js` — distance, filters, rates, field area, GeoJSON, CSV
- `engine.test.js` — math and wake-lock tests
- `manifest.webmanifest`, `sw.js`, `icons/` — installable offline shell
- `keepawake.mp4`, `silence.wav` — screen keep-awake fallback
