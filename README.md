# FloodRoute Bengaluru

Interactive Bengaluru city map with live GPS tracking, Open-Meteo locality weather & `0.05°` grid hotspot rainfall (with 3-hour lookback and 2-hour forecast), sourced historical waterlogging hotspots (`schema_version: "1.0"`), flood-aware route delay scoring, en-route alerts, and crowd-sourced stop reports.

## Features

- **Live GPS Map (`BengaluruMap`)**: OpenStreetMap + Leaflet map centered on Bengaluru (`12.9716, 77.5946`) with continuous `navigator.geolocation.watchPosition` tracking, accuracy circle, and auto-follow.
- **0.05° Grid Hotspot Rainfall (`useHotspotRain`)**: Snaps all validated hotspots (`src/data/waterlogging_register.json`) to unique `0.05°` cells (~5.5 km) fetched in a **single** Open-Meteo request (`past_days=1&forecast_days=2&timezone=Asia/Kolkata`), refreshing every 30 minutes while the tab is visible.
- **Waterlogging Hotspots (`HotspotLayer`)**: Renders grey dots when inactive, blue dashed rings when rain is expected (`watch`), soft yellow dots for `low`, and pulsing amber/orange/red circles for `moderate`/`high`/`severe` — plus dashed uncertainty circles for approximate locations. Popups show risk reasons, rain totals, flood history, source links, and last update time.
- **Flood-Aware Route Scoring & Risky Stretches (`RouteLayer`, `RoutePanel`)**: Highlights road stretches passing active geocoded/corridor hotspots in `riskPane` (`zIndex: 382`), computes a `0–100` flood score (`Low`/`Moderate`/`High`/`Severe`), `+X–Y min` delay range, adjusted ETA, and **Best now** route recommendation (auto-selected when any route has active exposure). Clicking any hotspot in the route list flies the map to it.
- **En-Route Toast & Demo Rain Simulation**: Shows a transient toast (`"Rain at <Name> ahead — expect <range>"`) once per trip if a hotspot ahead newly turns active. In development builds or when `?demo=1` is in the URL, a **Simulate rain** control lets you test `Off / Light / Moderate / Heavy` across all hotspots or within `3 km` of a map click behind a persistent red `"SIMULATED RAIN — not real data"` banner.
- **Interactive Trip Stop Detection & Local Road Reports**: Prompts after ~2 minutes stationary on-route, saves active road reports locally in `localStorage` with `stoppedForMs` and `nearestHotspotId` (within `300 m`), and lets active waterlogging reports raise nearby hotspot risk by +1 tier (minimum `high`).

## Important Caveats

- **Rule-Based Estimates**: Delay ranges, speed drops, and flood scores come from deterministic rules in `src/config/floodRiskConfig.ts`, not live traffic or flood sensors. OSRM routes cannot dynamically avoid waterlogged areas. Expand **"How is this estimated?"** in the route panel for full parameter details.
- **Foreground-Only GPS**: Stop detection and en-route alerts run only while the app is in the foreground because browsers pause background `watchPosition` and timers.
- **Dataset Upgrade Path**: Replace or expand `src/data/waterlogging_register.json` with official BBMP/KSNDMC open datasets listed in `open_data_to_add_next`.

## Scripts

```bash
npm run dev      # Start local dev server on port 3000
npm test         # Run unit tests (node:test via tsx)
npm run lint     # Type-check with tsc --noEmit
npm run build    # Production bundle
```
