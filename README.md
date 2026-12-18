# Weather Aware Truck Routing

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=000)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=fff)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=fff)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=fff)
![Django](https://img.shields.io/badge/Django-5.2-092E20?logo=django&logoColor=fff)
![Leaflet](https://img.shields.io/badge/Leaflet-1.9-199900?logo=leaflet&logoColor=fff)
![Vitest](https://img.shields.io/badge/Vitest-4.1-6E9F18?logo=vitest&logoColor=fff)

A weather-aware truck routing and dispatch safety platform that evaluates heavy-goods-vehicle (HGV) routes using ETA-matched hourly weather forecasts, cargo-weight risk rules, and an interactive corridor risk map.

Built as part of the **Spotter AI Engineering Assessment**.

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Key Features](#key-features)
3. [Application Screenshots](#application-screenshots)
4. [System Architecture](#system-architecture)
5. [Technology Stack](#technology-stack)
6. [How It Works](#how-it-works)
7. [Project Folder Structure](#project-folder-structure)
8. [Installation and Setup](#installation-and-setup)
9. [Environment Variables](#environment-variables)
10. [API Documentation](#api-documentation)
11. [Weather Analysis and Route Recommendation](#weather-analysis-and-route-recommendation)
12. [Testing](#testing)
13. [Deployment](#deployment)
14. [Limitations and Future Improvements](#limitations-and-future-improvements)
15. [Engineering Assessment](#engineering-assessment)
16. [Author](#author)

---

## Project Overview

Standard navigation apps optimize primarily for distance or travel time and rarely account for how weather evolves **along the corridor while a truck is actually moving**. For heavy goods vehicles (HGVs), crosswinds, heavy rain, and snowfall—especially when combined with high cargo weights—can turn a fast route into a safety hazard.

**Weather Aware Truck Routing** (UI brand: **WeatherRoute**) helps dispatchers and drivers make safer, more informed routing decisions by:

- Generating up to three alternative HGV routes using real road networks.
- Sampling checkpoints at configurable distance intervals (`10`, `25`, or `50` miles).
- Matching each checkpoint to its **estimated arrival time (ETA)** and retrieving hourly wind, rain, and snowfall forecasts.
- Applying deterministic weather risk thresholds and **cargo-weight load rules**.
- Recommending the safest complete route while keeping missing weather data explicitly marked as `Unavailable` (never silently treated as `Low` risk).

---

## Key Features

### Trip Planning & Dispatch Dashboard (`#/`)
- **Origin & Destination Search:** Place autocomplete backed by the Django `/api/geocode` endpoint (openrouteservice).
- **Quick Example Trips:** One-click Indian freight corridors (`Mumbai → Pune`, `New Delhi → Jaipur`, `Bengaluru → Chennai`) for fast testing.
- **Trip Parameters:** Local departure date/time (converted to UTC), cargo load weight (`lb`), and checkpoint interval (`10`, `25`, or `50` mi).
- **Route Comparison Cards:** Side-by-side comparison of available routes with rank, distance, duration, average risk, checkpoint count, ETA, and risk-by-mile bar.
- **Driving & Safety Instructions:** Checkpoint-by-checkpoint safety guidance showing place labels, distance, ETA, risk badge, backend risk reason, load-rule effects, and weather availability (explicitly distinguished from turn-by-turn navigation).
- **Upcoming Checkpoint Weather Summary:** Compact summary of wind speed (mph), rain rate (in/hr), snowfall rate (in/hr), weather risk, availability, and `Temperature: Unavailable` (not provided by the planning API).
- **Copy Trip Summary:** One-click plain-text summary copy with clipboard error feedback.

### Interactive Map & 48-Hour Heatmap
- **Leaflet Map:** Renders all candidate routes, highlights the selected route with risk-colored segments, and displays origin, destination, and checkpoint markers with detailed popups.
- **48-Hour Forecast Heatmap:** Uses `leaflet.heat` with constant-color, layered risk bands (`Low` → `Moderate` → `High` → `Severe` → `No Travel`) so overlapping points never escalate risk severity.
- **Time Slider:** Scrub hour-by-hour (`+0 h` to `+48 h`) to inspect corridor weather changes without making extra API calls.

### Live Route Tracking (GPS + Simulation)
- Clicking the **Recommended** route card or **Start live tracking** opens the live tracking panel.
- **Live GPS Mode:** Uses `navigator.geolocation.watchPosition` to track real device coordinates.
- **Simulate Drive Mode:** Interactive fallback (with Pause, Resume, and Reset) that advances a marker along the route geometry, computing route progress, off-route distance, and the next checkpoint's weather risk.
- **Map Marker & Follow Toggle:** Renders an amber live location marker on the map with optional auto-panning.

### Weather Details (`#/weather`)
- Synchronized with the Dashboard via shared `TripContext` state (`selectedRouteId`).
- **Route Weather Highlights:** Highest reported wind, rain, and snowfall with checkpoint mile and ETA.
- **Worst Checkpoints:** Lists the highest-risk checkpoints for the selected route.
- **Risk-by-Distance Chart:** Visualizes checkpoint risk levels across route mileage.
- **Wind-Speed Chart:** Plots wind speed against backend safety threshold lines.
- **Full Checkpoint Table:** Displays all checkpoint ETAs, weather values, risk badges, and backend reasons.

### Routing Guide (`#/guide`) & Theme Support
- **Routing Guide:** Transparent in-app reference documenting route generation, risk thresholds, load rules, ranking order, and data sources.
- **Earth + Amber Dual Theme:** **Morning Mist** (light), **Monsoon Night** (dark), and **System appearance**, persisted in `localStorage` with flicker-free initialization.
- **Responsive Layout:** Desktop sidebar, tablet layout, and accessible mobile navigation drawer (`390×844` verified).

---

## Application Screenshots

> Replace the placeholders below with actual screenshots captured from the running app before final submission.

| View | Screenshot Placeholder |
| :--- | :--- |
| **Dashboard (Light — Morning Mist)** | `![Dashboard Light Mode](docs/screenshots/dashboard-light.png)` |
| **Dashboard (Dark — Monsoon Night)** | `![Dashboard Dark Mode](docs/screenshots/dashboard-dark.png)` |
| **Live Route Tracking** | `![Live Route Tracking](docs/screenshots/live-tracking.png)` |
| **Weather Details & Charts** | `![Weather Details](docs/screenshots/weather-details.png)` |

---

## System Architecture

The application uses a stateless **Django** backend (no relational database required; in-memory `LocMemCache` is used for route caching) paired with a **React + TypeScript** single-page frontend.

```mermaid
flowchart LR
    User["User (Browser)"] --> FE["React + TypeScript Frontend<br/>(Vite, Tailwind CSS, Leaflet)"]
    FE -- "HTTP JSON (/api/*)" --> BE["Django Backend<br/>(trips app)"]

    BE -- "Geocode & HGV Routes" --> ORS["openrouteservice API<br/>(driving-hgv profile)"]
    BE -- "Hourly Forecasts<br/>(Wind, Rain, Snow)" --> Weather["Weather Provider<br/>(Open-Meteo / Weather Proxy)"]

    BE --> Cache["Django LocMemCache<br/>(Route Caching)"]
    BE --> Engine["Risk & Recommendation Engine<br/>(risk.py, recommendation.py)"]
    Engine -- "Evaluated Routes, Checkpoints,<br/>Risk Metrics & 48h Heatmap" --> BE
    BE -- "JSON Response" --> FE
```

### Request & Response Flow
1. **Frontend** calls `/api/geocode` for place search and `/api/trips/plan/` with origin, destination, UTC departure time, `load_lbs`, and `checkpoint_interval_miles`.
2. **Backend** fetches up to 3 HGV routes from openrouteservice (caching route responses in `LocMemCache`).
3. **Sampling & Weather:** Checkpoints are sampled along each route, ETAs are computed, and hourly weather forecasts are fetched for the corridor.
4. **Evaluation:** `risk.py` classifies each checkpoint and applies load rules; `recommendation.py` computes distance-weighted average risk, ranks complete routes, and builds the 48-hour heatmap payload.
5. **Frontend** stores the response in `TripContext` and renders the map, route cards, instructions, weather summary, live tracking, and Weather Details without recalculating risk in the browser.

---

## Technology Stack

| Category | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 5.7, Vite 6, Tailwind CSS 4, Lucide React |
| **Backend** | Django 5.2, django-cors-headers, python-dotenv, requests, Gunicorn |
| **Languages** | TypeScript, Python 3.12, HTML, CSS |
| **APIs & External Services** | openrouteservice (`driving-hgv` routing & geocoding), Open-Meteo (via configurable `WEATHER_BASE_URL`) |
| **Database & Caching** | Stateless backend (`DATABASES = {}`); Django `LocMemCache` for route caching |
| **Mapping & Visualisation** | Leaflet 1.9, `react-leaflet` 5, `leaflet.heat`, OpenStreetMap tiles, custom SVG charts |
| **Testing** | Vitest 4.1 + jsdom (Frontend), Django `unittest` test suite (Backend) |
| **Deployment Config** | Render (`render.yaml`) for backend API, Vercel (`frontend/vercel.json`) for frontend SPA |

---

## How It Works

1. **Enter Trip Details:** The user selects an origin and destination (or an example trip), departure time, cargo load weight (`lb`), and checkpoint interval (`10`, `25`, or `50` mi).
2. **Send Plan Request:** The frontend validates inputs, converts the local departure time to UTC, and sends `POST /api/trips/plan/`.
3. **Generate HGV Routes:** The backend calls openrouteservice with the `driving-hgv` profile, adding a `35,000 lb` base truck weight to the entered load weight.
4. **Sample Checkpoints & Compute ETAs:** Each route is divided into owned-distance segments with checkpoint coordinates and elapsed-time ETAs.
5. **Retrieve Weather Forecasts:** Hourly wind speed (mph), rain (in/hr), and snowfall (in/hr) are retrieved for each checkpoint and heatmap point.
6. **Evaluate Risk & Load Rules:** Each checkpoint is scored using the worst of wind, rain, or snow, escalated by wind + cargo-weight rules if applicable.
7. **Compare & Rank Routes:** Complete routes are ranked deterministically; routes with any unavailable checkpoint are marked incomplete and excluded from recommendation.
8. **Display & Track:** The Dashboard renders the recommended route, comparison cards, interactive map, 48-hour heatmap, safety guidance, weather summary, and optional live GPS/simulated tracking.

---

## Project Folder Structure

```text
WeatherRouteApp/
├── backend/
│   ├── config/                # Django settings, WSGI, root URL routing (/api/)
│   ├── trips/
│   │   ├── services/
│   │   │   ├── ors.py             # openrouteservice client (geocode & HGV routing)
│   │   │   ├── route_generator.py # Multi-route generation
│   │   │   ├── plan.py            # Trip planning orchestration
│   │   │   ├── plan_sampling.py   # Checkpoint & heatmap sampling
│   │   │   ├── weather.py         # Weather provider client
│   │   │   ├── current_weather.py # Current weather endpoint service
│   │   │   ├── risk.py            # Pure weather thresholds & load-rule logic
│   │   │   └── recommendation.py  # Route metrics, ranking & recommendation
│   │   ├── tests/             # Backend unit & endpoint tests
│   │   ├── urls.py            # API route definitions
│   │   └── views.py           # Django HTTP views
│   ├── .env.example           # Backend environment variable template
│   ├── manage.py
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/        # Map, sidebar, form, route cards, charts, live tracker
│   │   ├── lib/               # API client, theme, map helpers, live tracking, guidance
│   │   ├── pages/             # DashboardPage, WeatherDetailsPage, RoutingGuidePage
│   │   ├── state/             # TripContext (shared trip & selected-route state)
│   │   ├── App.tsx            # Application shell & hash router
│   │   └── index.css          # Earth + Amber theme CSS variables & Tailwind setup
│   ├── .env.example           # Frontend environment variable template
│   ├── package.json
│   ├── vercel.json            # Vercel build configuration
│   └── vite.config.ts         # Dev server proxy (/api -> http://127.0.0.1:8000)
├── render.yaml                # Render deployment blueprint for backend API
└── README.md
```

---

## Installation and Setup

### Prerequisites
- **Python 3.12+**
- **Node.js 18+** and **npm**
- An **openrouteservice API key** (`ORS_API_KEY`) for geocoding and HGV routing

### 1. Clone the Repository
```bash
git clone <your-repository-url>
cd WeatherRouteApp
```

### 2. Backend Setup (Django)

**Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env and add your ORS_API_KEY and required tokens
python manage.py runserver 127.0.0.1:8000
```

**macOS / Linux:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env and add your ORS_API_KEY and required tokens
python manage.py runserver 127.0.0.1:8000
```

### 3. Frontend Setup (React + Vite)

Open a **second terminal**:
```bash
cd frontend
npm install
```
Copy `frontend/.env.example` to `frontend/.env`:
- **Windows (PowerShell):** `Copy-Item .env.example .env`
- **macOS / Linux:** `cp .env.example .env`

Start the development server:
```bash
npm run dev
```

Open `http://127.0.0.1:5173` in your browser. Vite proxies `/api` requests to `http://127.0.0.1:8000` (configured in `frontend/vite.config.ts`).

---

## Environment Variables

### Backend (`backend/.env.example`)
> Replace placeholder values with your own secrets. **Never commit real credentials or `.env` files.**

```env
DJANGO_SECRET_KEY=replace-with-a-long-random-string
DJANGO_DEBUG=1
DJANGO_ALLOWED_HOSTS=127.0.0.1,localhost
ORS_API_KEY=your-openrouteservice-api-key
ORS_BASE_URL=https://api.heigit.org
ORS_TIMEOUT_SECONDS=15
ORS_MAX_ATTEMPTS=3
ROUTE_CACHE_TTL_SECONDS=3600
WEATHER_BASE_URL=https://your-weather-proxy-or-open-meteo-url
WEATHER_PROXY_TOKEN=replace-with-weather-proxy-token
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
CORS_ALLOWED_ORIGIN_REGEXES=
CSRF_TRUSTED_ORIGINS=
DJANGO_SECURE_SSL_REDIRECT=0
DJANGO_HSTS_SECONDS=0
```

| Variable | Purpose |
| :--- | :--- |
| `DJANGO_SECRET_KEY` | Django cryptographic signing key. |
| `DJANGO_DEBUG` | Enables debug mode (`1` for local dev, `0` for production). |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated allowed hostnames. |
| `ORS_API_KEY` | API key for openrouteservice geocoding and routing. |
| `ORS_BASE_URL` | Base URL for openrouteservice requests. |
| `ORS_TIMEOUT_SECONDS` | Request timeout for openrouteservice calls. |
| `ORS_MAX_ATTEMPTS` | Maximum retry attempts for openrouteservice calls. |
| `ROUTE_CACHE_TTL_SECONDS` | TTL (seconds) for route caching in `LocMemCache`. |
| `WEATHER_BASE_URL` | Base URL for hourly weather forecast requests. |
| `WEATHER_PROXY_TOKEN` | Optional bearer/auth token if using a weather proxy worker. |
| `CORS_ALLOWED_ORIGINS` | Allowed frontend origins for CORS. |
| `CORS_ALLOWED_ORIGIN_REGEXES` | Optional regex allowlist (e.g. Vercel preview URLs). |
| `CSRF_TRUSTED_ORIGINS` | Trusted origins for CSRF checks. |
| `DJANGO_SECURE_SSL_REDIRECT` | Redirect HTTP to HTTPS in production (`0` locally). |
| `DJANGO_HSTS_SECONDS` | HTTP Strict Transport Security max-age (`0` locally). |

### Frontend (`frontend/.env.example`)
```env
VITE_API_BASE_URL=/api
```

| Variable | Purpose |
| :--- | :--- |
| `VITE_API_BASE_URL` | Base URL for backend API calls (`/api` uses the Vite proxy locally). |

---

## API Documentation

All endpoints are mounted under `/api/` (`backend/config/urls.py` → `backend/trips/urls.py`).

| Method | Endpoint | Purpose | Key Parameters | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health/` | Health check | None | Service health status JSON |
| `GET` | `/api/geocode` | Place autocomplete search | `q` (query string), `limit` | Matching place results with coordinates & labels |
| `GET` / `POST` | `/api/directions/` | Point-to-point directions | Origin, destination, profile options | Route directions from openrouteservice |
| `GET` / `POST` | `/api/routes/` | Candidate route generation | Origin, destination, load weight | Up to 3 generated HGV routes |
| `POST` | `/api/trips/plan/` | Full weather-aware trip plan | `origin`, `destination`, `departure_utc`, `load_lbs`, `checkpoint_interval_miles` | Evaluated routes, checkpoints, weather, risk metrics, ranking, recommendation, and 48-hour heatmap |
| `GET` | `/api/weather/current/` | Current weather lookup | Latitude / longitude query params | Current weather snapshot |

> Both trailing-slash and non-trailing-slash variants are registered for `geocode`, `directions`, `routes`, `trips/plan`, and `weather/current`.

---

## Weather Analysis and Route Recommendation

All weather risk classification and route ranking live exclusively in the Django backend (`backend/trips/services/risk.py` and `backend/trips/services/recommendation.py`).

### 1. Missing or Invalid Data
Each checkpoint requires finite, non-negative values for **wind speed (mph)**, **rain (in/hr)**, and **snowfall (in/hr)**. If any value is missing or invalid, the checkpoint is classified as **`Unavailable`** (`level: None`, `available: false`)—never defaulted to `Low` or `0`.

### 2. Base Weather Risk Thresholds
Each metric is classified independently (`Low = 0`, `Moderate = 1`, `High = 2`, `Severe = 3`, `No Travel = 4`):

| Risk Level | Wind (mph) | Rain (in/hr) | Snowfall (in/hr) |
| :--- | :--- | :--- | :--- |
| **Low** | `< 25` | `< 0.10` | `< 0.5` |
| **Moderate** | `25 to < 35` | `0.10 to < 0.25` | `0.5 to < 1.0` |
| **High** | `35 to < 45` | `0.25 to < 0.50` | `1.0 to < 2.0` |
| **Severe** | `45 to < 55` | `0.50 to 1.00` | `2.0 to 3.0` |
| **No Travel** | `≥ 55` | `> 1.00` | `> 3.0` |

The checkpoint's **base risk** is the highest of the three classifications.

### 3. Cargo Load Rules
Wind risk is escalated based on cargo weight (never lowered):
- **Wind `35 to < 45 mph` + Load `> 40,000 lb`** → escalated to at least **Severe**
- **Wind `45 to < 55 mph` + Load `> 30,000 lb`** → escalated to **No Travel**
- **Wind `≥ 55 mph`** → always **No Travel**

### 4. Route Average Risk & Recommendation
- Each checkpoint owns a portion of the route (`owned_miles`).
- **Average risk** is the distance-weighted average across checkpoints:
  `sum(owned_miles * RISK_WEIGHTS[level]) / total_owned_miles`
- Routes with any unavailable checkpoint are marked **incomplete** (`average_risk: null`) and cannot be recommended.

---

## Testing

### Frontend Tests (Vitest)
```bash
cd frontend
npm test
```
Latest verified run: **15 test files, 100 tests passed** (covering API client, plan form validation, map display helpers, live tracking helpers, theme persistence, route guidance, weather insights, `TripMap`, and full page/state synchronization).

### Frontend TypeScript & Production Build
```bash
cd frontend
npm run build
```
Runs `tsc -b && vite build` with `strict`, `noUnusedLocals`, and `noUnusedParameters` enabled.

### Backend Tests (Django)
Activate your virtual environment first:
```bash
cd backend
python manage.py test
```
Test suites in `backend/trips/tests/` cover health, ORS client/views, route generation, plan sampling, plan endpoint, weather client, current weather, and risk/recommendation rules. *(Verify inside `backend/.venv` after installing `backend/requirements.txt`.)*

---

## Deployment

The repository includes deployment configuration files (no live production URL is claimed here):

- **Backend (`render.yaml`):** Configured as a Render Python web service (`rootDir: backend`, `gunicorn config.wsgi:application`, health check `/api/health/`, Python `3.12.9`).
- **Frontend (`frontend/vercel.json`):** Configured for Vercel (`framework: vite`, `buildCommand: npm run build`, `outputDirectory: dist`). Set `VITE_API_BASE_URL` in Vercel to your deployed backend API URL.

---

## Limitations and Future Improvements

### Current Limitations
- **Temperature Data:** Checkpoint temperature is not returned by the planning API and is explicitly displayed as `Unavailable`.
- **In-Memory Caching:** Route caching uses Django `LocMemCache`, which is local to each worker process and resets on restart.
- **No Persistent Trip History:** The backend is stateless (`DATABASES = {}`); planned trips are held in frontend React state for the current session.
- **No Turn-by-Turn Navigation:** Driving & safety instructions provide checkpoint-level weather guidance, not lane/turn directions.
- **Live GPS Testing:** On desktop browsers without GPS or away from the corridor, live tracking uses the built-in route simulation mode.

### Future Improvements
- Add checkpoint temperature and visibility metrics to the weather pipeline.
- Replace `LocMemCache` with a shared cache (e.g., Redis) for multi-worker deployments.
- Add optional persistent trip history and saved fleet profiles.
- Add automatic code-splitting for the frontend bundle (currently `~534 kB` minified).

---

## Engineering Assessment

This project demonstrates:
- **Full-Stack Architecture:** Clean separation between a deterministic Django API and a React + TypeScript SPA.
- **External API Integration:** openrouteservice HGV routing/geocoding and hourly weather forecast consumption with caching and error handling.
- **Domain-Driven Decision Logic:** ETA-matched checkpoint sampling, wind/rain/snow risk thresholds, and cargo-weight load rules.
- **Data Integrity:** Explicit `Unavailable` handling for missing weather and incomplete routes rather than silent defaults.
- **State Synchronization & UX:** Shared `TripContext` across Dashboard, Leaflet map, live tracking, and Weather Details, with Earth + Amber dual theming and responsive layouts.
- **Automated Testing:** 100 passing Vitest tests and a dedicated Django backend test suite.

---

## Author

- **Name:** [Your Name]
- **GitHub:** [https://github.com/your-username](https://github.com/your-username)
- **LinkedIn:** [https://linkedin.com/in/your-profile](https://linkedin.com/in/your-profile)
