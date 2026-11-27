# FloodRoute Bengaluru

Interactive Bengaluru city map with live GPS tracking, locality-level rainfall & weather overlays, live-location-to-destination routing, and interactive crowd-sourced road condition reports during active trips.

## Features

- **Live GPS Map (`BengaluruMap`)**: OpenStreetMap + Leaflet map centered on Bengaluru (`12.9716, 77.5946`) with continuous `navigator.geolocation.watchPosition` tracking, accuracy circle, and Google Maps-style auto-following.
- **Locality Weather Layer**: Fetches current weather and 3-hour precipitation forecasts from Open-Meteo for 28 Bengaluru localities in a single batched request.
- **Route Planner**: Searches destinations in Bengaluru via Nominatim (on explicit search submit) or map tap, and computes driving routes + alternatives via OSRM.
- **Interactive Trip Stop Detection & Road Reports**:
  - Start a trip from any selected route to monitor prolonged stops (~2 minutes stationary on-route).
  - Prompts safely with 6 options (`Personal stop`, `Waterlogging`, `Heavy traffic`, `Accident`, `VIP movement`, `Bad road condition`) and auto-dismisses after 60 seconds.
  - `Personal stop` is private and never saved; road issue reports are saved locally in `localStorage` with reason-specific expiry times and displayed on the map.

## Important Limitation: Foreground-Only GPS

Stop detection only works while the app is open in the **foreground**, because mobile and desktop browsers pause or throttle `navigator.geolocation.watchPosition` and timers for background tabs and locked screens.

## Scripts

```bash
npm run dev      # Start local dev server on port 3000
npm test         # Run unit tests (node:test via tsx)
npm run lint     # Type-check with tsc --noEmit
npm run build    # Production bundle
```
