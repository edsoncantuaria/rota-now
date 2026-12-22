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
