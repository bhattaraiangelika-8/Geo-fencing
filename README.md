# Herd Watch: Livestock Geo-Fence

Django + PostgreSQL backend and a Vite + React dashboard (OpenStreetMap) for the GPS geo-fencing project.

**Feature walkthrough with screenshots of the real field-test data: [docs/FEATURES.md](docs/FEATURES.md).**

## How it works: frontend, backend, database

```
 Cattle unit (GPS + LoRa)
        │  "C1,lat,lon"
        ▼
 ESP32 receiver ──POST /api/readings (X-API-Key)──►  Django backend  ◄──JSON /api/*──►  React frontend
 (firmware/receiver)                                 (tracker/views.py)   every 3 s      (frontend/src)
                                                            │
                                                            ▼
                                                 PostgreSQL / SQLite
                                           Fence · Animal · Reading · Alert
```

**1. Data comes in (hardware → backend).** The ESP32 receiver gets a LoRa packet from a cattle unit and POSTs it to `/api/readings`. `ingest()` in `tracker/views.py`:
- checks the `X-API-Key` against `STATION_API_KEY`;
- validates `lat`/`lon` and works out the receive time (`age_ms` for packets that were queued offline);
- looks up the `Animal` by its tag;
- calls `Animal.record()`.

**2. The backend decides (backend → database).** `Animal.record()` in `tracker/models.py`:
- measures the point against the animal's `Fence` (the drawn boundary, or the circle);
- saves a `Reading` row: lat/lon, distance, inside, RSSI, SNR, time;
- opens an `Alert` after `BREACH_CONFIRM_READINGS` consecutive outside readings, and closes it after the same number of inside readings.

The station gets back `OK IN` or `OK OUT`.

**3. The dashboard reads (frontend ↔ backend).** The React app signs in with a Django session (`/api/login`). Every 3 s, `useLive` in `frontend/src/lib/useLive.js` polls these endpoints:
- `/api/latest`
- `/api/alerts`
- `/api/fences`

It then redraws the map, the colours on the ear tags and the breach banner. Other pages call the backend on demand:
- **Replay** calls `/api/replay` for a time window.
- **Fences** and **Animals** POST, PATCH or DELETE through the `/api/fences` and `/api/animals` endpoints. These writes need the CSRF token.
- **Simulation** calls `/api/sim/tick` to make fake readings that go through the same `record()` path.

**4. Database tables** (`tracker/models.py`)

| Table | Holds | Links |
|---|---|---|
| `Fence` | Pasture: polygon or centre + radius | one fence → many animals |
| `Animal` | Tag (e.g. `C1`), name, `simulated` flag | belongs to one fence (can't delete a fence that is in use) |
| `Reading` | One GPS fix: lat, lon, distance, inside, sats, RSSI, SNR, time | belongs to an animal; indexed by (animal, time) for replay |
| `Alert` | One breach: start, end (empty while the animal is still outside), position | belongs to an animal |

In development, Vite (:5173) forwards `/api` and `/admin` to Django (:8001). In production, run `npm run build`: Django then serves `frontend/dist` at `/`, so one server handles everything.

## Setup on a new machine

### 1. Install the prerequisites

| Tool | Version | Needed for |
|---|---|---|
| [Git](https://git-scm.com/) | any | cloning the repo |
| [Python](https://www.python.org/downloads/) | 3.12+ (Django 6.1 requires it) | backend |
| [Node.js](https://nodejs.org/) | 22 LTS | frontend |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | optional | PostgreSQL, or running everything in containers |
| `make` | optional | the shortcuts in `Makefile` (Git Bash on Windows: `winget install GnuWin32.Make`) |

On Windows, run the commands below in **Git Bash**. On Linux/macOS, replace `.venv/Scripts/` with `.venv/bin/`.

### 2. Clone the repo and create `.env`

```sh
git clone <repo-url> Geo_fencing
cd Geo_fencing
cp .env.example .env      # .env is git-ignored; edit the values if needed
```

`.env` holds the database settings, the station API key and the dev admin login (`admin` / `change-me-dev-only`).

### 3a. Quickest: everything in Docker

You only need Docker for this option.

```sh
docker compose --profile app up -d          # or: make up
docker compose exec backend python manage.py createsuperuser --noinput
```

Open http://localhost:5173 and sign in with the admin from `.env`. Stop everything with `docker compose --profile app down`.

### 3b. Local Python + Node, SQLite (no Docker)

```sh
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
cd frontend && npm install && cd ..

.venv/Scripts/python manage.py migrate
.venv/Scripts/python manage.py createsuperuser        # choose your username/password
.venv/Scripts/python manage.py runserver 127.0.0.1:8001
```

In a second terminal:

```sh
cd frontend
npm run dev                                           # http://localhost:5173
```

Django reads environment variables only, not `.env`. With no `POSTGRES_DB` set, it uses `db.sqlite3`.

### 3c. Local Python + Node, PostgreSQL in Docker

```sh
make setup        # venv + pip install + npm install
make dev          # starts Postgres (:5433), migrates, runs Django (:8001) + Vite (:5173)
```

The first time, create the admin in another terminal:

```sh
set -a; . ./.env; set +a
.venv/Scripts/python manage.py createsuperuser --noinput
```

### Optional: load the field-test data

`tracker/fixtures/field_data.json` holds the recorded data: 4 fences, 7 cattle (C1–C10), 1,530 readings and 15 alerts. Load it after `migrate`, on an empty database:

```sh
docker compose exec backend python manage.py loaddata field_data   # 3a (Docker)
make seed                                                           # 3b / 3c (local venv)
```

To refresh the file from your own database: `python manage.py dumpdata tracker --indent 1 -o tracker/fixtures/field_data.json`.

### 4. Check that it works

```sh
.venv/Scripts/python manage.py test tracker     # backend tests
make e2e                                        # full HTTP flow; needs the server from 3c running
```

### 5. First use

1. Open http://localhost:5173 and sign in with your superuser. The Django admin is at http://localhost:8001/admin/.
2. On **Fences**, draw the pasture boundary or place a circle. On **Animals**, register each animal with the tag its cattle unit sends (e.g. `C1`).
3. Optionally run `.venv/Scripts/python simulate.py --lat <fence lat> --lon <fence lon>` to send fake *station* readings for a real animal.

Run the tests with `.venv/Scripts/python manage.py test tracker`.

Without `POSTGRES_DB` set, the app uses SQLite, which is fine for development.

## Deploy online (Neon + Render, free)

The database runs on [Neon](https://neon.tech) and the app (Django + built React, one Docker service) on [Render](https://render.com). The `Dockerfile` and `render.yaml` in this repo set it up.

1. **Neon:** the project `geo-fencing` (Singapore) was created with `neon init`, which wrote `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` into `.env`. When `DATABASE_URL` is set, Django uses it instead of the `POSTGRES_*` variables. Delete that line from `.env` to go back to local Postgres.
2. **Data:** the local Postgres was copied to Neon once. Run both tools inside the container so their versions match:
   ```sh
   export U="<DATABASE_URL_UNPOOLED from .env>"
   docker exec -e U geo_fencing-db-1 sh -c 'pg_dump -U geofence --no-owner --no-privileges geofence | psql "$U" -v ON_ERROR_STOP=1 --single-transaction'
   ```
   On an empty Neon branch, `migrate` + `loaddata field_data` also works.
3. **Render:** *New → Blueprint*, pick this GitHub repo, and paste `DATABASE_URL` from `.env` when asked. The first build takes a few minutes; the app is then at `https://<service>.onrender.com`.
4. **Receiver firmware:** set `SERVER_URL` to `https://<service>.onrender.com/api/readings` and `STATION_KEY` to the `STATION_API_KEY` that Render generated (Render dashboard → *Environment*).

The free Render plan sleeps after 15 minutes with no requests and takes about a minute to wake up. The receiver keeps unsent packets in its queue and retries, so readings arrive late rather than getting lost.

## Frontend (`frontend/`, Vite + React + react-leaflet)

```sh
cd frontend
npm install
npm run dev        # http://localhost:5173; proxies /api and /admin to Django
npm run build      # writes frontend/dist; Django then serves the app at /
```

The dev proxy targets `http://127.0.0.1:8001` by default. Set `BACKEND_URL=http://127.0.0.1:8000 npm run dev` if Django runs on a different port.

The app has a side rail with these pages. Each page has its own link (`#/fences`, `#/replay?tags=C1`, …), so the browser's back button and bookmarks work.

- **Live map**: where each animal is now.
  - Animals are shown as ear tags in green (inside), red (outside, pulsing) or grey (no packet for 60 s).
  - A banner lists every animal that is outside, each with a **Locate** button.
  - Click an animal to see its position, signal and 6-hour track.
- **Replay**: plays back stored readings by device and time window.
  - The trail is coloured by inside/outside, with distance and RSSI charts and a summary card.
  - **Download CSV** exports the loaded readings.
- **Fences**: manage pasture boundaries.
  - **Draw boundary**: click each corner on the map.
  - **Place circle**: click the centre, then click the edge. You can also type the radius in metres.
  - Each fence shows its area, perimeter and assigned animals.
  - You can switch a fence between circle and drawn boundary.
  - Delete is refused while animals use the fence.
- **Animals**: the herd register.
  - Register a tag; rename an animal; move it to another fence.
  - Open an animal in Live map or Replay.
  - Delete an animal along with its readings (asks twice).
- **Alerts**: every fence breach, filterable by animal and by state (still outside / returned). **Replay** opens the 10 minutes around a breach.
- **Simulation**: three virtual cows around a 50 m test pasture.
  - `SIM-1` wanders far out, `SIM-2` stays inside, `SIM-3` grazes near the edge.
  - They go through the same fence and alert code as real data but are stored separately (`simulated=True`).
  - The browser drives the steps, so the simulation stops when you leave the page.

Every map has these controls:

- **Locate cattle**: zoom to the animals, or to the selected one.
- **Whole field**: zoom to every fence.
- **Satellite / Map**: switch the base map. Satellite imagery is from Esri; the street map is from OpenStreetMap.
- **Highlight field**: dim everything outside the fences, so the pasture stands out.

Fence rules:

- A fence with a drawn boundary uses that boundary for inside/outside, and a reading's distance is measured to the nearest **edge**.
- A circle fence measures distance from its **centre**.
- A new shape applies from the next packet on.
- Saving a boundary also stores an enclosing circle (centre + radius) that the cattle unit can use as a rough on-board check.

Run `node frontend/src/lib/geo.check.mjs` to check the area/perimeter helpers.

## Hardware → database → replay

Every reading is stored in the `Reading` table: device tag, time, lat/lon, distance, inside/outside, RSSI, SNR. It is indexed by (animal, time) for replay.

**Live, from the receiver.** Flash `firmware/receiver/receiver.ino` to the ESP32 receiver after setting `WIFI_SSID`, `WIFI_PASS`, `SERVER_URL` and `STATION_KEY` at the top. Run Django on the LAN with `manage.py runserver 0.0.0.0:8001`. The receiver:

- keeps the LCD and Serial output it had before;
- POSTs each packet to `/api/readings`;
- queues up to 300 packets in RAM while WiFi is down, then sends them with `age_ms` so the server stores the time each packet was actually received.

Packets can be `C1,lat,lon` (send this from each cattle unit when you have more than one) or plain `lat,lon`, which is stored as `DEFAULT_TAG`.

**From a saved Serial log.** The Serial log has no clock, so timestamps are rebuilt from a start time and the send interval:

```sh
.venv/Scripts/python manage.py import_serial_log "geo fence.txt" --tag C1 --start "2026-11-20 14:00:00" --interval 1
```

The tag must already exist in admin. The command refuses to import twice into the same time window (`--replace` overwrites it). It also warns if the server's fence disagrees with the receiver's INSIDE/OUTSIDE. For the field-test log, use a 50 m circle centred at **27.724076, 85.544278**, which was fitted from the logged distances with 0 disagreements.

**Replay.** The dashboard's **Replay** mode does the following:

- picks devices and a From/To window, defaulting to the newest 6 hours that have data;
- plays the tracks back at 1×, 10× or 60×, skipping quiet gaps;
- lets you scrub to any moment to see each animal's status, distance, RSSI and SNR at that time.

The API behind it is `GET /api/replay?tags=C1,C2&from=ISO&to=ISO`.

## With PostgreSQL (Docker)

```sh
docker compose up -d --wait                # Postgres 17 on localhost:5433
set -a; . ./.env.example; set +a           # load DB + dev admin env vars (Git Bash)
.venv/Scripts/python manage.py migrate
.venv/Scripts/python manage.py createsuperuser --noinput
.venv/Scripts/python manage.py runserver 127.0.0.1:8001
.venv/Scripts/python e2e_test.py           # full flow over HTTP, in another shell with the same env
```

`e2e_test.py` does the following over real HTTP:
1. Logs in to admin.
2. Registers a fence and two animals through the admin forms.
3. Forwards cattle-unit LoRa packets (`C1,lat,lon,status,sats,seq`) the way the station will.
4. Checks rejected input, jitter handling, alert open/close, the movement history and the dashboard page.

## Environment variables

| Variable | Default | Notes |
|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT` | unset (SQLite) | Set `POSTGRES_DB` to use PostgreSQL |
| `STATION_API_KEY` | `dev-station-key` | **Change in production.** Must match the station firmware |
| `DJANGO_SECRET_KEY` | dev key | **Change in production** |
| `DJANGO_DEBUG` | `1` | Set to `0` in production |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated; add your server's domain/IP |
| `BREACH_CONFIRM_READINGS` | `3` | Consecutive outside (or inside) readings needed to open (or close) an alert |

## Station → server contract

```
POST /api/readings
X-API-Key: <STATION_API_KEY>
Content-Type: application/x-www-form-urlencoded

id=C1&lat=27.671239&lon=85.440312&sats=7&rssi=-92&seq=41
```

Only `id`, `lat` and `lon` are required. The response is plain text:

| Response | Meaning |
|---|---|
| `OK IN` / `OK OUT` | Reading stored. The server works out inside/outside itself from the fence in the database |
| `ERR key` (401) | Missing or wrong API key |
| `ERR bad fields` / `ERR bad coords` (400) | Missing or invalid fields, or coordinates out of range / 0,0 |
| `ERR unknown id` (404) | No animal with that tag; register it in admin |

SIM808 sketch:

```
AT+HTTPINIT
AT+HTTPPARA="CID",1
AT+HTTPPARA="URL","http://<server>/api/readings"
AT+HTTPPARA="CONTENT","application/x-www-form-urlencoded"
AT+HTTPPARA="USERDATA","X-API-Key: <key>"
AT+HTTPDATA=<len>,5000   -> send body
AT+HTTPACTION=1
AT+HTTPREAD
```

The SIM808 can't do modern TLS reliably, so this uses plain HTTP. The API key can be read off the network, so if the station has Wi-Fi, use HTTPS over the ESP32's Wi-Fi instead.

## Frontend API

Session auth. Signed-out requests get 401 JSON. POSTs need the `X-CSRFToken` header (read from the `csrftoken` cookie that `/api/me` sets).

| Method | Path | Returns |
|---|---|---|
| GET | `/api/me` | `{user}` (`null` when signed out); sets the CSRF cookie |
| POST | `/api/login`, `/api/logout` | JSON `{username, password}` / nothing |
| GET | `/api/latest?mode=live\|sim` | Each animal's fence, latest reading and whether an alert is open |
| GET | `/api/track/<tag>?hours=6` | `[lat, lon]` points |
| GET | `/api/alerts?mode=live\|sim&tag=C1&limit=100` | Newest alerts (limit up to 500) |
| GET | `/api/replay?tags=C1,C2&from=ISO&to=ISO` | Readings per device, oldest first: `[epoch_ms, lat, lon, inside, distance_m, rssi, snr]` |
| GET | `/api/fences?mode=live\|sim` | Fences with `polygon` (`[[lat, lon], ...]` or `null` for a circle) and animal count |
| POST | `/api/fences` | JSON `{name, polygon}` (3–500 points) or `{name, center_lat, center_lon, radius_m}` (5–5000 m) |
| PATCH / DELETE | `/api/fences/<id>` | Same fields, all optional; sending a centre/radius turns a boundary back into a circle / delete (400 while animals use it) |
| GET / POST | `/api/animals` | Live herd with reading count, last packet and status / JSON `{tag, name, fence}` registers one |
| PATCH / DELETE | `/api/animals/<tag>` | JSON `{name?, fence?}` / delete with its readings and alerts |
| POST | `/api/sim/tick` | Advance every simulated animal one step (creates the sim herd on first call) |
| POST | `/api/sim/reset` | Delete simulated readings and alerts |
