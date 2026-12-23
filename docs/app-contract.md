# Driver app contract: credentials, GPS evidence and vehicle types

All requests use `Authorization: Bearer <device token>`, the `x-device-id` header and JSON bodies.
Full schemas are in `openapi.yaml`.

## Credentials

The app is public and gives no access by itself. A company invites each driver and hands over a
single-use activation code with an expiry. One credential is one company: the app keeps a token,
a local database and a queue per credential, and shows only the selected company.

### Looking up and activating a code

`GET /api/pair/{code}` returns `business` and `courierName` for a valid code, or 404 with
`invalid_pairing`, `expired_pairing` or `used_pairing`.

`POST /api/courier/enroll` is the only unauthenticated driver route:

```json
{
  "invite": "AB12CD34",
  "consent": true,
  "consentVersion": "version of the accepted text",
  "deviceId": "random id of the installation, 8 to 64 characters",
  "deviceName": "Moto G54"
}
```

It answers `201` with `token`, `courierId`, `courierName`, `business` and `state`, or `400` with
`invalid_invite`, `expired_invite` or `used_invite`. Both routes answer `429 too_many_attempts`
when the attempts from an address exceed the limit.

`state` is `pending` when the driver already had a different phone: the company has to approve the
new one before anything is visible.

### Device and standing

The token only works with the `deviceId` it was issued to. Every authenticated request can answer:

| Status | `error`            | App behavior                                                 |
| ------ | ------------------ | ------------------------------------------------------------ |
| 401    | `revoked`          | Drop this credential; the others stay.                       |
| 401    | `device_mismatch`  | Ask for a new activation code.                               |
| 401    | `unauthenticated`  | Ask for a new activation code.                               |
| 403    | `suspended`        | Keep the credential and queued actions; show the suspension. |
| 403    | `pending_approval` | Keep the credential; wait for the company.                   |

The driver socket receives `{"type":"credential","courierId":"...","state":"..."}` when the company
decides, and is closed with code 4001 when the state is no longer `active`. `POST /api/courier/leave`
removes the credential from the company side.

## Evidence fields

Optional everywhere they appear; the app should always send them.

| Field       | Type                        | Meaning                                                              |
| ----------- | --------------------------- | -------------------------------------------------------------------- |
| `isMocked`  | boolean                     | The platform marks the fix as simulated (Android `Location.isMock`). |
| `accuracyM` | number, 0 to 100000         | Horizontal accuracy in meters.                                       |
| `provider`  | string, up to 20 characters | Location source, such as `gps`, `network` or `fused`.                |

## Positions: `POST /api/courier/positions`

```json
{
  "points": [
    {
      "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      "lat": -22.9068,
      "lng": -43.1729,
      "at": 1798000000000,
      "accuracy": 8,
      "speedMps": 9.4,
      "heading": 182,
      "isMocked": false,
      "accuracyM": 8,
      "provider": "fused"
    }
  ],
  "battery": 80,
  "clientMutationId": "optional, up to 100 characters"
}
```

`at` is the device time of the fix in epoch milliseconds. Queued points must keep it: speed is
judged by it, not by the arrival time. 1 to 200 points per request.

`speedMps` (0 to 150) and `heading` (0 to 360, clockwise from north) are the receiver's own
readings. Omit them when the receiver does not know: dispatch then shows no speed instead of a
number. A reported speed above 180 km/h raises `impossible_speed` and is not displayed. While
tracking, the app reports at least every 30 s even when stopped; after 2 minutes without a
position dispatch shows the driver as out of signal.

## Failed delivery: `POST /api/courier/orders/{id}/fail`

`{ "reason": "text shown to dispatch", "code": "absent" }`. `code` is optional and one of
`absent`, `address`, `no_code`, `refused`, `damaged`, `delayed`, `other`.

## Check-ins

`POST /api/courier/orders/{id}/pickup`, `/en-route-pickup`, `/en-route-dropoff` and `/arrive`
accept an optional body. `lat` and `lng` go together.

```json
{
  "lat": -22.9068,
  "lng": -43.1729,
  "capturedAt": 1798000000000,
  "isMocked": false,
  "accuracyM": 8,
  "provider": "gps"
}
```

## Delivery confirmation

`POST /api/courier/orders/{id}/deliver` (`code`, `receivedBy`) and `/pod` (`pin`, `receivedBy`,
`photo`, `signature`, `lat`, `lng`, `capturedAt`) accept the three evidence fields.

Both answer `409 {"error":"mock_gps"}` while the location is simulated: either the request says
`isMocked: true` or the last position of the driver was mocked. The app should ask for the mock
location app to be turned off, send a fresh position with `isMocked: false` and retry.

## Signals raised on the server

| Signal             | Rule                                                                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mock_gps`         | `isMocked` is true.                                                                                                                                                |
| `ip_mismatch`      | The connection's country differs, or it is more than 150 km away (600 km on mobile carriers). Skipped without IP geolocation and for points older than 10 minutes. |
| `impossible_speed` | More than 180 km/h between points over 2 km apart, by device time.                                                                                                 |

Each episode raises one `gps_fraud` alert. The dispatch board shows the open signals per driver
(`gpsFlags` on the courier).

## Vehicle types

`truck`, `van`, `car`, `moto`. `bike` only exists in older records: the app must still read it.

## Route changes on a route in execution

Dispatch does not change the route of a driver who is already out: it proposes, the driver decides.

**When a route is in execution** (any of):

- an open load of the driver is in `en_route_pickup`, `picked_up`, `en_route_dropoff` or `arrived`;
- the driver has open loads and already delivered or failed one since the earliest open assignment (between two stops, 24 h window);
- the last route sent to the driver was acknowledged and is not finished (a route made only of free stops counts for 12 h).

Otherwise the change is applied at once, as before. It covers assigning or moving a load, canceling, returning to the queue, recording a failure, sending a planned route and reordering stops. The dispatch call answers `202 {pending: true, proposal}` when a proposal was created.

**Proposal.** `GET /api/courier/route` answers `{plan, proposal}`; `proposal` is `null` or the pending one: `id`, `kind` (`add_order`, `remove_order`, `plan`, `reorder`), `status`, `createdAt`, `expiresAt`, `proposedByName` and `summary` (`orderLabel`, `outcome`, `stops[].{kind,label,change}`, `removed[]`, `distanceDeltaM`, `durationDeltaS`, `estimate` as `streets`, `straight` or `null` when not computable). The live channel sends `{type: 'route_proposal'}` when it changes; the app also reads it on every refresh. There is no push notification: the app has to be open or refresh.

**Answer.**

- `POST /api/courier/route/proposals/{id}/accept`
- `POST /api/courier/route/proposals/{id}/decline` with optional `{reason, note}`; `reason` is `too_far`, `no_capacity`, `unsafe`, `shift_end` or `other`; `note` up to 140 characters.

The app sends the answer directly, never through the offline queue. `409 proposal_closed`: it expired, was withdrawn or replaced. `409 proposal_stale`: the route changed since the proposal, so nothing was applied. Repeating the same answer is accepted and applies nothing again.

**States.** `pending` → `accepted`, `declined`, `expired`, `canceled` (withdrawn by dispatch), `replaced` (a newer proposal) or `stale`. Without an answer in 10 minutes it expires and the route stays. A driver has at most one pending proposal. Moving a load between two drivers on route asks the current one first and then the new one.

Who proposed, who answered, when, the result and the reason are kept per company and listed by `GET /api/proposals`.

In `plan.stops`, `completed` marks stops already done; stops added on the road have no `eta`.

## Load size

Each order of the home screen carries `weightKg` and `volumeM3` (numbers or `null`). Additive and
informative: an app that ignores them keeps working. Capacity limits are a dispatch concern and are
not enforced on the driver side.

## Labels

`GET /api/courier/orders/{id}/label?size=100x150|100x50&lang=en|pt-BR|es` → `{labels:[{orderLabel, code, size, width, height, elements, zpl}]}`; `404 not_found` for a load this driver does not carry.

## Addresses

Orders, planned stops and planner places carry, besides the composed `address` / `label`, the
optional fields `cep`, `street`, `houseNumber`, `complement`, `district`, `city`, `uf` and
`reference`. `reference` is for the driver and the central only.

- `GET /api/courier/cep?cep=21745680` → `{cep, street, district, city, uf}`; `404 cep_not_found`,
  `502 cep_unavailable`; 60 requests per minute.
- `GET /api/courier/geocode/reverse?lat=&lng=` → `{results}`; 30 requests per minute.

## Chat by day, voice messages and history

- Chat keeps a sliding window of 7 days. Listings, unread counts and recordings older than that are never returned; they are deleted by the daily purge and whenever a conversation is read or written, together with their audio and the copy of their text on the order timeline.
- `POST /api/courier/messages` and `POST /api/courier/orders/{id}/messages` take `{body}` or `{audio, durationMs}`. `audio` is a data URL (`audio/mp4`, `audio/aac`, `audio/webm` or `audio/ogg`), at most 1 MB and 181 s. The bytes decide the type. Errors: `invalid_audio` (415), `audio_too_large` (413).
- Listed messages carry `kind` (`text` or `audio`), `durationMs` and `audioType`. `GET /api/courier/messages/{messageId}/audio` returns the bytes to the driver of that conversation; `GET /api/chat/messages/{id}/audio` to the company.
- `POST /api/courier/orders/{id}/pickup` accepts `offSite` with `distanceM`, or `locationUnavailable`, when the driver confirmed away from the pickup point. It never blocks the collection; the order timeline gets a `pickup_offsite` event.
- `GET /api/courier/history?from=&to=&status=all|pickup|delivered|failed&cursor=&limit=` returns `{business, items, nextCursor, totals, company}`. `items` are the driver's own pickups, deliveries and failures, newest first; `totals` counts the driver's and `company` the whole company's in the period.
