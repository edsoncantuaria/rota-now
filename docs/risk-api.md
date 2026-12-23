# Risk API

Full request shapes are in `openapi.yaml`. Coordinates in GeoJSON are `[lng, lat]`; timestamps
are epoch milliseconds.

## Score

```
base  = min(0.85, 0.45 × structural + 0.55 × historical)
final = 1 − (1 − base) × (1 − dynamic)
```

| Score       | Band        | Cost multiplier |
| ----------- | ----------- | --------------- |
| up to 0.30  | `free`      | 1               |
| 0.31 – 0.60 | `attention` | 2.5 – 5         |
| 0.61 – 0.85 | `high`      | 10 – 20         |
| above 0.85  | `critical`  | blocked         |

`dynamic` comes from events that decay and expire. Structural and historical data alone never
block: blocking needs a manual block or a confirmed live event.

The score is an operating heuristic over public statistics and reports. It is not a safety
guarantee.

## Courier app

All three use the device token.

### `GET /api/courier/me`

Each order carries `labelCode` (see `labels.md`).

### `POST /api/courier/routes/risk`

```json
{
  "vehicle": "moto",
  "stops": [
    { "lat": -22.91, "lng": -43.18 },
    { "lat": -22.93, "lng": -43.17 }
  ]
}
```

2 to 25 stops, 20 requests per minute. Answer:

```json
{
  "audit_key": "ra_…",
  "engine": "graphhopper",
  "degraded": false,
  "safe": {
    "geometry": { "type": "LineString", "coordinates": [] },
    "distance_m": 3100,
    "duration_s": 800,
    "duration_traffic_s": 960,
    "eta": 0,
    "risk_score_max": 0.44,
    "risk_exposure_m": 315
  },
  "fast": {},
  "delta": { "distance_m": 1100, "duration_s": 420 },
  "traffic": { "source": "hourly_model", "factor": 1.2, "label": "estimate by time of day" },
  "zones": [
    {
      "id": "…",
      "name": "…",
      "source": "isp",
      "kind": "cisp",
      "score": 0.44,
      "band": "attention",
      "multiplier": 3.6,
      "blocked": false,
      "demo": false,
      "geometry": { "type": "MultiPolygon", "coordinates": [] },
      "crossed_by": ["safe", "fast"]
    }
  ],
  "destino_em_zona_critica": false,
  "requires_approval": false,
  "safe_pickup_suggestion": null,
  "stops_in_critical": [],
  "warnings": []
}
```

`fast` has the shape of `safe`. Draw `fast.geometry` and `safe.geometry` as the two options and
`zones[].geometry` by `band`. `502 routing_unavailable` means no engine answered: there is no
straight-line stand-in.

| Warning                                 | Meaning                                               |
| --------------------------------------- | ----------------------------------------------------- |
| `engine_failed_<id>`                    | that engine did not answer; another one was used      |
| `engine_alternatives_only`              | light mode: best of the street alternatives           |
| `engine_blocks_only`                    | the engine only avoids blocked areas                  |
| `zones_over_engine_limit`               | some blocked areas did not fit the engine limit       |
| `safe_route_crosses_critical` / `_high` | the safe route still crosses such a zone              |
| `no_safer_alternative`                  | the safe route is no less exposed than the fastest    |
| `stop_access_through_risk`              | a stop is only reachable through a critical area      |
| `traffic_provider_unsupported`          | the configured provider is ignored; hourly model used |
| `demo_data`                             | demonstration events are part of the result           |

### `GET /api/risk/audit/{key}/verify` (dispatch session)

Checks one record of the company without returning its content or echoing the key:
`{valid: true, company, issued_at, issued_by, approved_at, approved_by}`, or
`{valid: false, reason: "not_found" | "altered"}`. Another company's record reads as
`not_found`. `altered` means the stored content no longer matches its SHA-256. 30 checks per
minute per user.

`audit_key` locates a record and grants nothing by itself: every audit route needs a signed-in
user of the company that asked for the route. The screens show it masked (`ra_••••••` plus the
last four characters).

On screen, `traffic`, `degraded`, `engine` and the engine warnings are not printed: they open
from the info button next to "Estimated traffic". Warnings that change the decision stay visible.

### `GET /api/courier/risk/zones?bbox=minLng,minLat,maxLng,maxLat`

`{generatedAt, zones}`: every non-free zone of the box (at most 2 degrees per side), for the
map layer. Refresh it when a `{type:"risk"}` event arrives on the live channel.

### `POST /api/courier/detours`

```json
{
  "clientId": "device-generated id",
  "category": "danger",
  "reason": "barricade",
  "note": "optional",
  "lat": -22.91,
  "lng": -43.18,
  "accuracy": 8,
  "orderId": "optional",
  "routeId": "optional",
  "at": 0
}
```

`201 {ok, id, eventId, duplicate, confirmed}`; repeating a `clientId` answers `200` with
`duplicate: true`, so the offline queue may resend safely. 30 reports per 10 minutes.

| `category`   | `reason`                                                               |
| ------------ | ---------------------------------------------------------------------- |
| `traffic`    | `congestion`, `accident`, `roadwork_closure`, `flooding`               |
| `danger`     | `barricade`, `shooting_police`, `robbery_risk`, `isolated_unlit`       |
| `restricted` | `height_weight_limit`, `narrow_dead_end`, `gate_hours`, `private_area` |
| `other`      | `free_note` (requires `note`)                                          |

Reasons with an event default (all of `danger`, plus `flooding`, `accident` and
`roadwork_closure`) open a live event around the point. It stays capped until a second driver
reports the same thing nearby or a dispatcher confirms it.

## Configuration

| Variable                                                                                   | Effect                                                                   |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `GRAPHHOPPER_URL`, `GRAPHHOPPER_PROFILE`, `GRAPHHOPPER_API_KEY`                            | first engine choice; applies the whole cost scale                        |
| `VALHALLA_BASE_URL`                                                                        | second choice; excludes blocked areas only                               |
| `OSRM_BASE_URL`                                                                            | light mode, ranking street alternatives                                  |
| `FOGO_CRUZADO_EMAIL`, `FOGO_CRUZADO_PASSWORD`, `FOGOCRUZADO_BASE_URL`, `FOGOCRUZADO_STATE` | enable the Fogo Cruzado events                                           |
| `ISP_CSV_URL`, `DATARIO_FAVELAS_URL`                                                       | override the public data addresses                                       |
| `RISK_SYNC`, `RISK_BASELINE`                                                               | `off` disables the scheduled sync or the bundled snapshot                |
| `RISK_STRUCTURAL_FAVELA`                                                                   | structural weight of favela limits (default 0.6, an operating parameter) |
| `TRAFFIC_PROVIDER`, `TRAFFIC_API_KEY`                                                      | reserved; no provider adapter ships, the hourly model is used            |

## Data sources

| Source                              | Content                                | Update in the Worker                                     |
| ----------------------------------- | -------------------------------------- | -------------------------------------------------------- |
| ISP-RJ                              | monthly statistics per police district | statistics only; limits via `scripts/risk/build-seed.ts` |
| Data.Rio (Instituto Pereira Passos) | favela limits of the city of Rio       | limits                                                   |
| Fogo Cruzado                        | shootings, with account credentials    | events                                                   |

Sources, licenses and collection date of the bundled snapshot are inside
`src/risk/seed/rio-baseline.json` and shown in the risk panel.
