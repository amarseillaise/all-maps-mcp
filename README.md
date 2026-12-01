# all-maps-mcp

An MCP server for maps of Russia, for any agent: Yandex Maps (free APIs) and OpenStreetMap.

The server is built from modules. A module can be turned off: only its tools disappear, and the agent learns about it from the `maps_status` tool.

## Features

No keys needed:

| Tool | What it does | Module |
|---|---|---|
| `geocode` | address → coordinates | `nominatim` or `yandex_geocoder` |
| `reverse_geocode` | coordinates → address; with Yandex, also the nearest metro station | `nominatim` or `yandex_geocoder` |
| `search_places` | places nearby by category or name: pharmacies, cafes, ATMs and 30 more categories | `nominatim` |
| `route` | route by car, on foot, or by bicycle; Valhalla also does trucks | `valhalla` or `osrm` |
| `distance_matrix` | distances and times between sets of points | `valhalla` or `osrm` |
| `route_optimize` | exact optimal visiting order for up to 30 points and a depot | `valhalla` or `osrm` |
| `maps_link` | link to Yandex Maps: a point, a search, a route — including traffic and public transport | `yandex_links` |
| `maps_status` | which modules are enabled, what is unavailable, how many Yandex requests are left | — |

With free Yandex keys, also:

| Tool | What it does | Module |
|---|---|---|
| `suggest` | suggestions for inexact input and organizations by name, e.g. «вкусвилл тверская» | `yandex_suggest` |
| `static_map` | map image with markers and a route line | `yandex_static` |

`route` has no traffic or public transport: for those, the agent gives a link from `maps_link`.

`route_optimize` proves the exact best visit order by travel time, with the depot as both start and finish. The Valhalla module handles the public server's matrix limits; 30 points can take up to about two minutes. If the public matrix misses a route cell, the module rebuilds it through `/route` and logs each such refill.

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

The server listens on `127.0.0.1:8787` by default. Set `MAPS_MCP_HTTP_PORT` to change the port. Every route requires `Authorization: Bearer <token>`.

| Method and path | Result |
|---|---|
| `POST /v1/<tool name>` | Tool result as JSON; `static_map` returns a PNG image |
| `GET /v1/status` | Module and tool availability, plus quota status |
| `GET /openapi.json` | OpenAPI 3.1 document for available tools |
| `/mcp` | MCP over Streamable HTTP |

Errors use `{ "error": { "code": "...", "message": "...", "module": "...", "hint": "..." } }`; `module` and `hint` are included when present. Statuses are 400 for invalid input, 401 for a missing or wrong token, 422 for `no_route` and `too_far`, 429 for `quota_exhausted`, 502 for provider and Yandex authentication failures, 503 for unavailable tools, and 500 for internal errors. Unknown paths return 404 and unsupported methods return 405.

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
