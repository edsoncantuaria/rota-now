# Protocol

How the dispatch board, the courier apps and the Worker talk. Request and response shapes are in
[openapi.yaml](../openapi.yaml); this file covers identity, events, offline behaviour and limits.

## Parts

| Part                                               | Talks to the Worker with                                |
| -------------------------------------------------- | ------------------------------------------------------- |
| Dispatch board (`/painel`)                         | session cookie (HttpOnly, SameSite=Lax) and a WebSocket |
| Courier app (Flutter, or `/app.html` in a browser) | device token (`Authorization: Bearer`)                  |

The Worker is the only writer. D1 stores the state; one `LiveHub` Durable Object per business fans
changes out to that business's boards.

## Authentication

- **Dispatcher.** E-mail and password. The session lasts 14 days. Reset links are single-use and
  expire after one hour.
- **Courier.** Dispatch creates the courier and gets an 8-character invite, valid for 7 days and
  usable once. The app sends it with `consent: true` and `consentVersion` and receives a device token.
  The server keeps only SHA-256 hashes of invites, tokens, sessions and reset links.
- Removing a courier, or the courier signing out, revokes the token. Coming back needs a new invite.

## Identifiers

| Thing                                 | Identifier                                      |
| ------------------------------------- | ----------------------------------------------- |
| Business, user, courier, order, store | UUID made by the server                         |
| Order label                           | `R-<number>`, sequential per business           |
| Position                              | UUID made **by the device**, unique per courier |

Timestamps are epoch milliseconds. "Today" follows `America/Sao_Paulo`.

## Order life cycle

```
pending ──assign──> assigned ──pickup──> picked_up ──code──> delivered
   │                    │                    │
   └────────────────────┴──────cancel────────┴──────────> canceled
```

- `late` is not stored: an assigned or picked-up order past its promised time is shown as late.
- The promise is 30 minutes from creation. A courier carries at most 3 orders.
- Reassigning sends `expectedCourierId`; if someone else changed it first the answer is `409 conflict`.
- Delivery needs the customer's 4-digit code. After 3 wrong attempts the order is locked and the
  dispatcher decides (call, reassign or cancel).
- Every change is recorded in the order timeline: `created`, `assigned`, `reassigned`, `unassigned`,
  `picked_up`, `delivered`, `canceled`, `issue`, `locked`.

## Live events

`GET /api/live` upgrades to a WebSocket (hibernation API). Messages are JSON, server to board only:

| `type`     | Fields                                                 | Board reaction                      |
| ---------- | ------------------------------------------------------ | ----------------------------------- |
| `hello`    |                                                        | marks the connection as live        |
| `order`    | `orderId`                                              | refetches the queue and the order   |
| `courier`  | `courierId`                                            | refetches the queue and the team    |
| `position` | `courierId`, `orderIds`, `lat`, `lng`, `at`, `battery` | moves the pin and extends the trail |

The board sends the text `ping` every 25 s and gets `pong`. When the socket closes it shows the
disconnected state and retries after 1, 2, 4, 8 and then every 15 s. Events are not replayed: the
board refetches, so a missed event cannot leave it wrong. A failed broadcast never fails a write.

Courier apps do not hold a socket. They poll `GET /api/courier/me` every 8 s.

## Positions and offline behaviour

- The app reads positions only while an order is **picked up** and sharing is **on**.
- A fix is kept when it is at least 15 m from the previous one, or 30 s have passed.
- Kept fixes go to a queue on the device and are sent every 10 s in batches of 50 (the server accepts
  up to 200).
- Without network the queue grows up to 1000 points; after that the oldest are dropped.
- A batch leaves the queue only after the server confirms it. Sending it again is harmless: the
  `(courier, point id)` key ignores duplicates, and the answer reports them.
- The server stores a point only if its time falls between pickup and delivery of one of the
  courier's orders. Late flushes are accepted up to 6 h after delivery; device clocks may be up to
  2 minutes ahead. Everything else is counted as `ignored` and discarded.
- While sharing is paused the server answers `409 sharing_paused`.

Pickup and delivery confirmations need network. Only positions are queued.

## Rate limits

| Route                     | Limit                                   |
| ------------------------- | --------------------------------------- |
| login                     | 5 failures per 15 min per IP and e-mail |
| register, forgot password | 5 per hour per IP                       |
| account deletion          | 5 per 15 min per user                   |
| courier enrolment         | 10 per 15 min per IP                    |
| positions                 | 60 requests per minute per courier      |

## Limits of tracking

- **Browser courier app:** positions flow only while the page is open and the phone lets the browser
  run. Locking the screen can stop them.
- **Flutter app:** an Android foreground service (or the iOS location background mode) keeps the
  stream going with the screen off. Aggressive battery managers on some phones may still stop it.
- **Battery:** the app uses high-accuracy location during a route. Its battery cost has **not been
  measured**; no number is claimed.
- GPS accuracy varies; the stored point keeps the accuracy reported by the device.
