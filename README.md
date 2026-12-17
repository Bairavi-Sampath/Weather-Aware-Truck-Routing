# WeatherRoute

Weather-aware truck routing assessment app. Enter an origin, destination, departure time, load weight, and checkpoint interval; the Django API plans up to three openrouteservice HGV routes, samples checkpoint weather from Open-Meteo, calculates risk and a recommendation, and returns everything the React app displays on route cards and a Leaflet map with a 0–48 hour corridor heatmap.

## Live link

**Live app:** https://weather-aware-truck-routing-bairavi-s.vercel.app

## Features

- Search and select origin and destination places using the backend geocoding endpoint (openrouteservice/Pelias).
- Enter departure time in the browser's local timezone (converted to UTC before sending), load weight in pounds, and a checkpoint interval of 10, 25, or 50 miles.
- Three one-click example trips (`Dallas → Kansas City`, `Denver → Salt Lake City`, and `Chicago → Detroit`) fill the form with known coordinates and a future departure time. All three returned three routes (`A`, `B`, `C`) in live checks on 2026-12-16.
- Up to three driving-hgv routes: a direct route (A) plus waypoint-based left/right alternatives (B and C). Some trips may return fewer than three routes.
- Checkpoints at the selected interval plus origin and destination, with ETAs derived from openrouteservice step durations.
- Weather at each checkpoint ETA: wind speed, rain (`rain + showers`), and snowfall, using nearest-hour wind and end-of-hour precipitation.
- Five risk levels (`Low`, `Moderate`, `High`, `Severe`, `No Travel`) with wind, rain, snow, and load rules applied by Django. Missing weather is shown as **Unavailable**, never as Low or zero.
- Route metrics: time, distance, ETA, miles at each risk level, average distance-weighted risk, complete/incomplete status, and a server-calculated ranking.
- Recommendation panel explaining the winning route, a delay-departure recommendation when every complete route has No Travel miles, or a no-complete-route state.
- Interactive Leaflet map showing all route polylines with recommended-route highlighting, selectable route cards and polylines, and checkpoint markers (with larger labeled origin/destination markers) and popups for the selected route.
- Corridor heatmap built with `leaflet.heat`: points along and beside all routes, 49 hourly entries (departure + 0–48 hours), and a slider that updates the existing heat layers without API calls or rebuilding the map.
- Loading, server-waking, error, partial-weather, missing-weather, empty-result, and mobile states. The form and submit button are locked while planning, and aborted or outdated responses are ignored.
- Django gzip middleware compresses large JSON plan responses.
- No login, database, saved trips, history, or settings.

## Architecture

```text
React + TypeScript + Vite (Leaflet + leaflet.heat)
        |
        |  /api (Vite dev proxy locally; VITE_API_BASE_URL in production)
        v
Django 5.2 API (stateless, no database)
        |
        +--> openrouteservice / Pelias (geocoding, driving-hgv directions, snapping)
        +--> Open-Meteo (hourly weather forecast; optional Cloudflare Worker proxy
             via WEATHER_BASE_URL and WEATHER_PROXY_TOKEN)
```

### Backend (`backend/`)

- `config/settings.py` — environment loading, gzip middleware, CORS, LocMem caches, security settings. `DATABASES = {}`; there are no models or migrations.
- `trips/views.py` and `trips/urls.py` — HTTP endpoints and JSON error responses.
- `trips/services/ors.py` — openrouteservice client. Sends the API key in the `Authorization` header (never in URLs or error messages), handles retries/timeouts, converts `(load_lbs + 35,000 lb)` to metric tonnes for ORS HGV routing, and normalizes routes.
- `trips/services/route_generator.py` — direct route plus offset-waypoint candidate generation, batched snapping, bounded-parallel left/right candidate ORS calls within the 14-call budget, alternative validation (duration, overlap, waypoint spur), route cache, and warnings.
- `trips/services/weather.py` — Open-Meteo client with coordinate batching, per-point rounded-coordinate cache entries, per-minute rate-limit retries respecting `Retry-After` (daily limits are not retried), retries/timeouts, forecast-window checks (maximum 16 days / 384 hours), and hourly lookup rules. When `WEATHER_PROXY_TOKEN` is set, requests include the `X-Proxy-Token` header (never logged); when it is empty, no token header is sent so local development calls Open-Meteo directly.
- `trips/services/plan_sampling.py` — checkpoint placement, ETAs from ORS step durations, half-distance ownership, corridor heatmap sampling/deduplication/80-point cap, nearby weather-coordinate reuse, and batched weather fetching.
- `trips/services/risk.py` — pure risk classification and load rules; no Django, network, cache, or database access.
- `trips/services/recommendation.py` — pure route metrics, ranking, recommendation sentences, and heatmap risk application.
- `trips/services/plan.py` — request validation, orchestration, response geometry simplification (Ramer–Douglas–Peucker, 25 m tolerance, endpoints preserved), and response metadata.

Django's cache is `LocMemCache` (in-process): route results are cached for 1 hour by default and hourly weather for 30 minutes per rounded coordinate. With multiple workers or on restart, this cache is best-effort and not shared.

### Frontend (`frontend/`)

- `src/App.tsx` — responsive layout (map plus form/results sidebar), form state, example trips, API calls, loading/error states, stale-request handling, and map/result selection state.
- `src/components/PlaceSearch.tsx` — geocoding search and place selection (browser does not call ORS directly).
- `src/components/PlanResults.tsx` — recommendation panel, route cards with metrics and warnings, plain-language route notes, and a collapsible checkpoint timeline for the selected route.
- `src/components/MapBottomOverlay.tsx` — 0–48 hour heatmap slider, forecast time, risk legend, missing/partial heatmap notices, and data attribution/prompt.
- `src/components/TripMap.tsx` — Leaflet map lifecycle, selectable route polylines with recommended-route highlighting, checkpoint markers/popups for the selected route, and five risk-level heat layers.
- `src/lib/api.ts` — typed API client and error handling.
- `src/lib/planForm.ts`, `src/lib/mapDisplay.ts`, `src/lib/warnings.ts`, `src/lib/leafletHeat.ts` — form validation/departure conversion, display formatting/colors/heat helpers, plain-language warning translation, and `leaflet.heat` loading.
- React displays backend risk values and reasons using client-side display colors; it does not classify weather risk, rank routes, or choose a recommendation.

## Local setup from a fresh clone

Prerequisites:

- Python 3.12.9 (matches `backend/.python-version`; `render.yaml` also requests 3.12.9)
- Node.js and npm (verified with Node v22.19.0 and npm 11.6.2)
- An openrouteservice API key for live planning/geocoding. Open-Meteo requires no API key; local development calls it directly without a proxy token.

### Backend

From a fresh clone root:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

On macOS/Linux, activate with `source .venv/bin/activate` and copy with `cp .env.example .env`.

Edit `backend/.env` and set `ORS_API_KEY` to your openrouteservice key. Keep `DJANGO_DEBUG=1` for local development and leave `WEATHER_PROXY_TOKEN` empty to call Open-Meteo directly. No database migrations are needed.

```powershell
python manage.py check
python manage.py runserver 127.0.0.1:8000
```

### Frontend

In a second terminal from the clone root:

```powershell
cd frontend
npm ci
Copy-Item .env.example .env
npm run dev
```

On macOS/Linux use `cp .env.example .env`. The example sets `VITE_API_BASE_URL=/api`; the Vite development server proxies `/api` to `http://127.0.0.1:8000`. Open `http://localhost:5173`.

For a production build:

```powershell
npm run build
```

The static build is written to `frontend/dist`. When frontend and backend are deployed on different origins, set `VITE_API_BASE_URL` at build time to the backend's `/api` base URL and allow the frontend origin in the backend's `CORS_ALLOWED_ORIGINS`.

## Environment variables

Environment files are git-ignored; only `.env.example` files are tracked. Never commit API keys or secrets.

### Backend (`backend/.env`)

| Variable | Default / example | Purpose |
| --- | --- | --- |
| `DJANGO_SECRET_KEY` | required when `DJANGO_DEBUG=0` | Django secret key. The example value is only for local development. |
| `DJANGO_DEBUG` | `0` (`1` in `.env.example`) | Enables debug/development behavior. |
| `DJANGO_ALLOWED_HOSTS` | `127.0.0.1,localhost` | Comma-separated allowed hosts. `RENDER_EXTERNAL_HOSTNAME` is also appended when set. |
| `ORS_API_KEY` | empty in example | Required openrouteservice API key; sent in the `Authorization` header. |
| `ORS_BASE_URL` | `https://api.heigit.org` | openrouteservice base URL. |
| `ORS_TIMEOUT_SECONDS` | `15` | Per-request ORS timeout. |
| `ORS_MAX_ATTEMPTS` | `3` | ORS request attempt limit for retryable failures. |
| `ORS_MAX_CONCURRENCY` | `2` | Maximum parallel ORS candidate-direction requests within the per-plan call limit. |
| `ROUTE_CACHE_TTL_SECONDS` | `3600` | Route cache TTL in seconds. |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed frontend origins. |
| `CORS_ALLOWED_ORIGIN_REGEXES` | empty (`render.yaml` sets `^https://.*\.vercel\.app$`) | Regex origin allow-list for CORS. |
| `CSRF_TRUSTED_ORIGINS` | empty | Comma-separated trusted origins for Django CSRF. |
| `DJANGO_SECURE_SSL_REDIRECT` | `0` | Redirect HTTP to HTTPS when enabled. |
| `DJANGO_HSTS_SECONDS` | `0` when debug, `31536000` otherwise | HSTS max-age. |
| `WEATHER_BASE_URL` | `https://api.open-meteo.com/v1/forecast` | Open-Meteo forecast endpoint, or a deployed weather proxy URL (for example a Cloudflare Worker). |
| `WEATHER_PROXY_TOKEN` | empty | Optional shared secret for the weather proxy. When set, sent as the `X-Proxy-Token` header and never logged. Leave empty locally to call Open-Meteo directly. |
| `WEATHER_TIMEOUT_SECONDS` | `15` | Per-request weather timeout. |
| `WEATHER_MAX_ATTEMPTS` | `3` | Weather request attempt limit for retryable failures. |
| `WEATHER_CACHE_TTL_SECONDS` | `1800` | Weather cache TTL in seconds. |
| `WEATHER_CURRENT_CACHE_TTL_SECONDS` | `600` | Cache TTL in seconds for current-location weather responses. |
| `WEATHER_MAX_COORDINATES_PER_REQUEST` | `50` | Coordinates batched per Open-Meteo request. |
| `WEATHER_DEFAULT_FORECAST_HOURS` | `48` | Default forecast hours when no explicit window is given. |
| `WEATHER_COORDINATE_DECIMALS` | `2` | Decimal places used for per-coordinate weather cache keys and requests. |
| `WEATHER_MAX_RETRY_WAIT_SECONDS` | `15` | Total wait budget for brief per-minute rate-limit retries; longer waits return 429 with `Retry-After`. |
| `WEATHER_REUSE_RADIUS_MILES` | `5` | Distance within which checkpoints/heatmap points reuse an already-registered weather coordinate. |
| `DJANGO_LOG_LEVEL` | `INFO` | Root logging level. |

`PYTHON_VERSION=3.12.9` is also set in `render.yaml`.

### Frontend (`frontend/.env`)

| Variable | Default / example | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api` | API base URL. Local dev uses the Vite proxy; production builds bake in this value. |

## API endpoints

All endpoints are under `/api/`. JSON errors use:

```json
{"error": {"code": "error_code", "message": "Plain-language message."}}
```

Some errors include a `Retry-After` response header. Trailing-slash aliases are registered for `/api/geocode`, `/api/directions`, `/api/routes`, `/api/trips/plan`, and `/api/weather/current`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health/` | Health check: `{"status":"ok","service":"weatherroute-api","time":"..."}`. |
| `GET` | `/api/geocode?q=<query>&limit=5` | Proxies ORS Pelias geocoding. `q` is required (max 200 characters); `limit` is 1–10. Returns `{"query":"...","results":[...]}`. |
| `POST` | `/api/directions/` | Single HGV directions request with `{"origin":{"lat":...,"lon":...},"destination":{"lat":...,"lon":...},"load_lbs":20000}`. Returns `{"route": ...}`. |
| `POST` | `/api/routes/` | Generates up to three validated routes for `{"origin":{"lat":...,"lon":...},"destination":{"lat":...,"lon":...},"load_lbs":20000}`. Returns `routes`, `warnings`, `ors_calls_used`, `max_ors_calls`, `cache_hit`, timestamps, and attempt details. |
| `POST` | `/api/trips/plan/` | Full trip plan; request and response described below. Stateless and CSRF-exempt. |
| `GET` | `/api/weather/current/?latitude=<lat>&longitude=<lon>` | Current weather conditions at one coordinate, reusing the configured weather base URL/proxy token. Returns `location`, `observed_at`, `fetched_at`, `timezone`, `timezone_abbreviation`, `units`, and `weather` (temperature, feels-like, humidity, precipitation/rain/showers/rainfall, snowfall, cloud cover, wind speed/direction/label, WMO code, condition, icon). Cached briefly per rounded coordinate. |

### `POST /api/trips/plan/`

Request:

```json
{
  "origin": {"lat": 32.7767, "lon": -96.797, "label": "Dallas, TX, USA"},
  "destination": {"lat": 39.0997, "lon": -94.5786, "label": "Kansas City, MO, USA"},
  "departure": "2026-12-19T13:00:00Z",
  "load_lbs": 30000,
  "interval_miles": 50
}
```

- `origin` and `destination` may be place-name strings (geocoded with limit 1) or objects with numeric `lat`/`lon` and an optional `label`. They must differ.
- `departure` must be ISO 8601 with a timezone offset; it must be in the future and within the forecast horizon.
- `load_lbs` must be a finite number greater than 0.
- `interval_miles` must be `10`, `25`, or `50` (the view also accepts `"interval"` if `"interval_miles"` is omitted).

Response fields include:

- `origin`, `destination`, `departure_utc`, `load_lbs`, `checkpoint_interval_miles`
- `forecast_window` (`start_utc`, `end_utc`, `hours`, `last_route_eta_utc`)
- `routes`: each with `id`/`route_id`, `label`, distance and duration, `last_eta_utc`, `complete`, `metrics`, simplified `geometry` with `[latitude, longitude]` coordinates, and `checkpoints` (ETA, weather values, owned miles, risk result and reason)
- `metrics` per route: `complete`, checkpoint counts, `low_miles`, `moderate_miles`, `high_miles`, `severe_miles`, `no_travel_miles`, `average_risk`, duration, and owned miles total
- `ranking` (ordered complete route IDs), `recommendation` (`action` is `recommend_route`, `delay_departure`, or `no_complete_route`; includes `reason`, `ranked_route_ids`, `incomplete_route_ids`), and `recommended_route_id`
- `heatmap_points`: each with coordinates, `route_ids`, and 49 `hourly` entries (`offset_hours`, `time_utc`, `risk_level`, `risk_reason`, `available`). Raw weather values are only included on route `checkpoints`, not in `heatmap_points`.
- `warnings`, `geometry_simplification`, `generated_at`, timing metadata (`elapsed_ms`, `timings_ms`), `route_cache_hit`, `ors_calls_used`, and `response_size_bytes` (uncompressed compact JSON length; gzip middleware compresses the HTTP body)

## Risk and ranking rules

All risk classification and ranking are calculated by Django.

### Weather risk bands

The component risk is the highest of wind, rain, and snow.

| Level | Wind (mph) | Rain (in/hr, rounded sum) | Snowfall (in/hr) |
| --- | --- | --- | --- |
| Low | < 25 | < 0.10 | < 0.5 |
| Moderate | 25 to < 35 | 0.10 to < 0.25 | 0.5 to < 1.0 |
| High | 35 to < 45 | 0.25 to < 0.50 | 1.0 to < 2.0 |
| Severe | 45 to < 55 | 0.50 to 1.00 | 2.0 to 3.0 |
| No Travel | >= 55 | > 1.00 | > 3.0 |

- Rain is `rain + showers`. The summed value is rounded to 3 decimal places before threshold comparison. If either component is missing, rain is unavailable.
- Load rules can only raise risk:
  - Wind >= 55 mph: No Travel.
  - Wind 45 to < 55 mph with provided load > 30,000 lb: No Travel.
  - Wind 35 to < 45 mph with provided load > 40,000 lb: Severe.
- Load rules use the user-provided `load_lbs` only. ORS vehicle weight separately uses `(load_lbs + 35,000 lb)` converted to metric tonnes.
- Missing, invalid, or out-of-range weather values produce an unavailable result (`risk_level: null`, `available: false`), never Low or zero. A route with any unavailable checkpoint is incomplete and cannot be ranked or recommended.

### Weather timing and forecast window

- Wind uses the nearest hour, rounding half up (30 minutes or more rounds up).
- Rain and snowfall use the hourly timestamp at the end of the ETA's hour: a time partway through an hour selects the next whole hour, while an exact hour selects that hour. This matches Open-Meteo's preceding-hour totals. No interpolation is performed.
- The forecast window starts at the current UTC hour, floored, and ends at the hour containing `max(last route ETA, departure + 48 hours)`, inclusive.
- Open-Meteo provides at most 16 days / 384 hours; requests needing more are rejected with a 400 error.
- Past departures and naive timestamps are rejected.

### Checkpoints and heatmap sampling

- Checkpoints are placed every 10, 25, or 50 miles along the route plus start and destination. ETAs use ORS step durations (falling back to legs or linear distance if steps/legs are unavailable).
- Each checkpoint owns half the distance to each neighbor; the first and last checkpoints own half the distance to their only neighbor. Owned miles sum to the route distance.
- Route metrics round risk-level miles to whole miles and average risk to 2 decimal places before ranking.
- Heatmap points are sampled along each route at 25-mile spacing with lateral bands at 0, ±12.5, and ±25 miles, deduplicated at about 2 miles, and deterministically capped at 80 points. Each point appears once with the route IDs that hit it.
- Checkpoints and heatmap points share one weather coordinate registry: a coordinate within 5 miles of an already-registered point reuses that weather lookup. Open-Meteo requests and cache entries are keyed by rounded coordinates (2 decimals by default), so repeated or nearby plans reuse cached points.
- A per-minute Open-Meteo 429 is retried briefly only when its `Retry-After` / reset delay fits the wait budget; a daily (or hourly) limit is not retried and is returned immediately as `weather_rate_limited`.
- Every heatmap point has 49 hourly entries (departure + 0 through +48 hours); the same risk function and load rules apply to every entry before the HTTP response omits raw weather values and returns `risk_level`, `risk_reason`, and `available`. The frontend maps each point once per hour so overlapping route bands do not multiply risk.

### Ranking and recommendation

Only complete routes are ranked. Sorting order is:

1. Fewest whole `No Travel` miles
2. Fewest whole `Severe` miles
3. Fewest whole `High` miles
4. Lowest distance-weighted average risk (Low=0, Moderate=1, High=2, Severe=3, No Travel=4), rounded to 2 decimals
5. Shortest duration in seconds
6. Route ID as a deterministic tie-breaker

Recommendation behavior:

- If no route is complete: `action: "no_complete_route"`, no recommended route.
- If every complete route has No Travel miles: `action: "delay_departure"`, no safe route is named.
- Otherwise: `action: "recommend_route"` with a one-sentence reason comparing the winner with the runner-up on the first differing ranking criterion, or naming the only complete route.

## Tests

### Backend

Run from `backend/` with the virtual environment active:

```powershell
python manage.py test -v 1
python manage.py check
python -m pip check
```

The backend suite uses mocked ORS/Open-Meteo clients for deterministic unit and endpoint tests; it does not require live network access or a database. It covers the ORS client, weather client/timing (including optional `X-Proxy-Token` proxy authentication and token redaction from errors/logs), route generation, risk/load rules, ranking/recommendation, sampling/ownership, plan endpoint, gzip, and error handling.

### Frontend

Run from `frontend/`:

```powershell
npm test
npm run build
```

Frontend tests use Vitest (node environment by default, with `jsdom` enabled in `App.test.tsx` and `TripMap.test.tsx`) and mocked `fetch`/Leaflet behavior. They cover form validation, example trips, API errors, stale responses, missing-weather display, map/heatmap lifecycle, warning translation, and UI states. `npm run build` runs the TypeScript build and Vite production build.

## Assumptions and limitations

- **Route count:** the app aims for three routes (direct A plus left/right alternatives B/C), but some trips legitimately produce only two or one after snapping, duration, overlap, and waypoint-spur rejection (for example, `Dallas → Denver` returned only 2 routes in live testing). The API includes a warning and the UI explains reduced route options. Route generation is limited to 12 candidate directions and 14 ORS calls per uncached request; first-pass alternatives must be at most 1.4x direct duration, and second-pass longer alternatives at most 1.8x.
- **Caching:** route and per-point rounded-coordinate weather caches are in-process LocMemCache, not shared across processes. With Render's two gunicorn workers, cache hits are best-effort, and restarts or cold starts clear cached data.
- **Forecast limit:** Open-Meteo's 16-day / 384-hour horizon limits how far ahead a departure and its full trip can be planned. The heatmap itself only covers departure + 0–48 hours.
- **Truck model:** ORS routing assumes the `driving-hgv` profile with `(load + 35,000 lb)` as the vehicle weight. Risk load rules use only the entered load. Height, width, axle limits, hazmat, tolls, live traffic, turn-by-turn navigation, and road-level restrictions are not modeled.
- **No driver rest breaks:** ETAs are continuous driving durations from ORS; hours-of-service/rest breaks are not included.
- **Upstream services and latency:** live planning requires openrouteservice and Open-Meteo availability and the configured ORS key. Free-tier rate limits (including Open-Meteo's per-minute coordinate-cost limit), ORS latency, and Render free-tier cold starts can make requests slow. Independent left/right ORS candidate routes are requested in bounded parallel batches, Open-Meteo weather is cached and reused, and the API briefly retries per-minute weather limits within a wait budget; daily weather limits and longer waits return 429 immediately. The UI explains that the server may be waking up. Requests are synchronous.
- **Hosted deployment:** The frontend is hosted on Vercel at https://weather-aware-truck-routing-bairavi-s.vercel.app and the Django API is hosted on Render (https://weatherroute-api-8iu4.onrender.com). `frontend/vercel.json` configures a static Vite build and does not itself include an `/api` rewrite; a split deployment must set `VITE_API_BASE_URL` to the backend `/api` URL and configure CORS on the backend. To avoid Open-Meteo's shared-IP daily limit on Render, deploy a Cloudflare Worker proxy and set `WEATHER_BASE_URL` to that Worker URL and `WEATHER_PROXY_TOKEN` to the same shared secret the Worker expects in `X-Proxy-Token`. Keep `WEATHER_PROXY_TOKEN` unset locally.
- **Weather fidelity:** Open-Meteo grid forecast data is used at checkpoint/heatmap coordinates with the documented timing rules. No interpolation, historical data, radar nowcasting, or synthetic weather fallback is implemented.
- **Map tiles:** Leaflet loads public OpenStreetMap tiles over the internet; an offline or blocked tile server leaves the basemap blank even if routes are present.
- **Stateless scope:** no login, database, saved trips, history, settings, or server-side persistence. Risk levels and displayed values are always taken from the Django API response.

## Data attribution

- Map data and tiles © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- Geocoding, routing, and snapping by [openrouteservice](https://openrouteservice.org/) (HeiGIT), using the `driving-hgv` profile and Pelias geocoding.
- Weather data by [Open-Meteo](https://open-meteo.com/).

These attributions appear in the map attribution control and in the map overlay's data line once a trip plan is loaded. The app also uses Leaflet and `leaflet.heat` for map rendering and heatmap visualization.
