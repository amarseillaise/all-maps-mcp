# all-maps-mcp

An MCP server for maps of Russia, for any agent: Yandex Maps (free APIs) and OpenStreetMap.

The server is built from modules. A module can be turned off: only its tools disappear, and the agent learns about it from the `maps_status` tool.

## Features

No keys needed:

| Tool | What it does | Module |
|---|---|---|
| `geocode` | address → coordinates; with Yandex, also a `suggest` result by its `uri` | `nominatim` or `yandex_geocoder` |
| `reverse_geocode` | coordinates → address; with Yandex, also the nearest metro station | `nominatim` or `yandex_geocoder` |
| `search_places` | places nearby by category or name: pharmacies, cafes, ATMs and 30 more categories | `nominatim` |
| `route` | route by car, on foot, or by bicycle; Valhalla also does trucks | `valhalla` or `osrm` |
| `distance_matrix` | distances and times between sets of points | `valhalla` or `osrm` |
| `route_optimize` | starts the exact optimal visiting order for up to 30 points and a depot; returns a `task_id` | `valhalla` or `osrm` |
| `maps_link` | link to Yandex Maps: a point or a search, optionally with the traffic layer | `yandex_links` |
| `route_links` | links to a route of up to 32 points in Yandex Maps, cut into parts of at most 20 points each | `yandex_links` |
| `task_status` | state and result of a calculation started by `route_optimize`; present only when a task tool is available | — |
| `maps_status` | which modules are enabled, what is unavailable, how many Yandex requests are left | — |

With free Yandex keys, also:

| Tool | What it does | Module |
|---|---|---|
| `suggest` | suggestions for inexact input and organizations by name, e.g. «вкусвилл тверская»; each has a `uri` that the Yandex geocoder turns into coordinates | `yandex_suggest` |
| `static_map` | map image with markers and a route line | `yandex_static` |

`route` has no traffic or public transport: for those, the agent gives links from `route_links`.

`route_links` returns `{ "links": [{ "url", "from_index", "to_index" }], "max_points_per_link": 20 }`. The Yandex Maps app accepts at most 20 points per link, start and end included, so a longer route is cut into consecutive parts opened one after another; each part starts at the last point of the previous one (32 points give parts 0–19 and 19–31). The limit belongs to the link module, not to the tool. A link cannot set truck mode (`rtt` has no such value): it is switched on in the app by hand.

`route_optimize` proves the exact best visit order by travel time, with the depot as both start and finish. The Valhalla module handles the public server's matrix limits; 30 points can take up to about two or three minutes, longer than proxies and MCP clients wait, so the tool does not answer with the order. It answers at once with `{ "task_id": "…", "status": "working" }`, and the caller asks `task_status` with that `task_id` every few seconds until the status is `completed` (the order is in `result`) or `failed` (the reason is in `error`). Input mistakes, such as duplicate ids, are rejected at once and start no task. Tasks live in the server's memory: a finished task is kept for one hour, and all of them are lost on restart. The calculation is deterministic, so a lost task is simply started again. If the public matrix misses a route cell, the module rebuilds it through `/route` and logs each such refill.

## Installation

Requires [bun](https://bun.sh) 1.4 or newer.

```bash
git clone https://github.com/amarseillaise/all-maps-mcp.git && cd all-maps-mcp
bun install
cp .env.example .env
bun run check          # which modules and tools are enabled
```

## Connecting to an agent

The server runs over stdio. Start command:

```bash
bun --no-env-file /absolute/path/all-maps-mcp/src/index.ts
```

| Client | How to connect |
|---|---|
| Claude Code | `claude mcp add maps -- bun --no-env-file "$PWD/src/index.ts"` |
| Codex | `codex mcp add maps -- bun --no-env-file "$PWD/src/index.ts"` |
| Clients with a JSON config (Cursor, Claude Desktop, and others) | `{"mcpServers": {"maps": {"command": "bun", "args": ["--no-env-file", "/absolute/path/all-maps-mcp/src/index.ts"]}}}` |

- **`--no-env-file` is required.** Without it, bun picks up the `.env` from the folder the client started the server in, and that file overrides the server's settings.
- **If the client cannot find `bun`**, use the full path from `which bun`. GUI clients often do not see the shell's `PATH`.

## HTTP mode

HTTP mode serves the REST API and MCP from one local process. Set `MAPS_MCP_HTTP_TOKEN` in `.env` to a random secret of at least 32 characters (for example, `openssl rand -hex 32`), then start it:

```bash
bun run serve
```

The server listens on `127.0.0.1:8787` by default. Set `MAPS_MCP_HTTP_PORT` to change the port and `MAPS_MCP_HTTP_HOST` to listen on another address. Every route requires `Authorization: Bearer <token>`.

| Method and path | Result |
|---|---|
| `POST /v1/<tool name>` | Tool result as JSON; `static_map` returns a PNG image; `route_optimize` answers `202` with a `task_id` |
| `POST /v1/task_status` | Body `{ "task_id": "…" }`; answers `200` with the task state (see below) |
| `GET /v1/status` | Module and tool availability, plus quota status |
| `GET /openapi.json` | OpenAPI 3.1 document for available tools |
| `/mcp` | MCP over Streamable HTTP |

`route_optimize` runs as a task, so it answers at once with `202`:

```json
{ "task_id": "0b6f2c1e-8d4a-4f3b-9a57-2d1c6e9b7a10", "status": "working" }
```

`POST /v1/task_status` answers `200` in every case where the task is known, including a task that failed:

```json
{ "task_id": "…", "status": "working" }
{ "task_id": "…", "status": "completed", "result": { "order": ["p2", "p1"], "legs": [], "total": {}, "optimal": true, "source": "valhalla", "attribution": "…" } }
{ "task_id": "…", "status": "failed", "error": { "code": "no_route", "message": "…", "module": "valhalla", "hint": "…", "point_ids": ["p51"] } }
```

`result` is exactly what the tool returned before it became a task, and `error` has the shape of the error body below. A `task_id` that never existed, or whose task finished more than an hour ago, gives `404` with `not_found`. `task_status` is served over REST, MCP and OpenAPI only while at least one task tool is available. Tasks are shared by REST and MCP: one started over REST can be read through `/mcp` and back.

Errors use `{ "error": { "code": "...", "message": "...", "module": "...", "hint": "..." } }`; `module` and `hint` are included when present. Statuses are 400 for invalid input, 401 for a missing or wrong token, 422 for `no_route` and `too_far`, 429 for `quota_exhausted`, 502 for provider and Yandex authentication failures, 503 for unavailable tools, 404 for `not_found`, and 500 for internal errors. Unknown paths also return 404 and unsupported methods return 405.

For example, `maps_link` builds a link locally and needs no network:

```bash
curl http://127.0.0.1:8787/v1/maps_link \
  -H "Authorization: Bearer $MAPS_MCP_HTTP_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"action":"point","point":{"lat":55.7539,"lon":37.6208}}'
```

Connect Claude Code to its MCP endpoint:

```bash
claude mcp add --transport http maps http://127.0.0.1:8787/mcp --header "Authorization: Bearer $MAPS_MCP_HTTP_TOKEN"
```

## Docker

The image runs HTTP mode. Keys and the token are passed from `.env` at run time; the image itself holds no secrets.

```bash
docker build -t all-maps-mcp .
docker run -d --name all-maps --restart unless-stopped \
  --env-file .env -p 127.0.0.1:8787:8787 -v all-maps-data:/data all-maps-mcp
```

- `-p 127.0.0.1:8787:8787` publishes the port on the host's loopback only. Agents on the host connect to `http://127.0.0.1:8787/mcp` as shown above.
- **Keep the `/data` volume.** It holds the daily request counters of the Yandex modules. Without it the counters reset whenever the container is recreated, and the budget no longer protects the keys from being blocked.
- Do not set `MAPS_MCP_HTTP_HOST` or `MAPS_MCP_STATE_DIR` in the `.env` you pass: `--env-file` overrides the image's values (`0.0.0.0` and `/data`).
- A service in the same Compose project reaches the server as `http://all-maps:8787` without publishing a port:

```yaml
services:
  all-maps:
    build: ../all-maps-mcp
    env_file: ../all-maps-mcp/.env
    volumes: [all-maps-data:/data]
    restart: unless-stopped
volumes:
  all-maps-data:
```

## Configuration

Settings live in `.env` next to `package.json`; each one is described in [.env.example](.env.example). Environment variables from the client config take precedence over `.env`.

- `MAPS_MCP_GEOCODER` — `yandex_geocoder` (more precise, needs a key) or `nominatim` (no key). Without this setting there is no geocoder.
- `MAPS_MCP_ROUTER` — `valhalla` (has trucks, routes up to 1500 km) or `osrm` (no distance limit). Without this setting there are no routes.
- `YANDEX_GEOCODER_API_KEY`, `YANDEX_SUGGEST_API_KEY`, `YANDEX_STATIC_API_KEY` — free keys from the [developer console](https://developer.tech.yandex.ru/services), one key per product. A new key may only start working after an hour. The server keeps the daily budget below Yandex's limits: regular overuse gets the key blocked permanently.
- `MAPS_MCP_DISABLE` — modules to disable, comma-separated, e.g. `osrm`.
- A typo in a module name — the server does not start and says what is wrong.

## Development

```bash
bun test               # tests
bun run typecheck      # type checking
bun run check          # report on modules and tools
bun run smoke          # whole server against live services; bun run smoke osrm yandex_geocoder — with OSRM and the Yandex geocoder
bun run fixtures       # re-record the service responses used by the tests
```

## License

[MIT](LICENSE). Map data has its own terms: OpenStreetMap data is © OpenStreetMap contributors under the ODbL, and Yandex services are used under Yandex's terms. Every answer carries the attribution of its source.
