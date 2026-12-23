# Route proposal notifications

## What works today

The driver app raises a **local** Android notification when a route proposal arrives while the app
is in the background. It needs no external account. Limits:

- the app process must be alive (location sharing on a route normally keeps it so; Android or a
  battery saver may still freeze or end it);
- a force-stopped or closed app receives nothing until it is opened;
- without the notification permission the proposal is only shown inside the app.

Code: `apps/courier/lib/notify/`.

## What real push (FCM) still needs

Nothing below exists in this repository, and no credential is stubbed.

1. A Firebase project and an Android app registered as `br.com.edsondev.rotanow_courier`.
2. Its `google-services.json` in `apps/courier/android/app/` (kept out of Git), the Google services
   Gradle plugin, and `firebase_core` + `firebase_messaging` in the app.
3. A service account for the FCM HTTP v1 API, stored as a Worker secret.
4. Backend: a column for each device's FCM token, a route for the app to register and clear it, and a
   send step next to `announce` in `src/services/proposals.ts`.
5. Privacy notes (`docs/privacy.md`) updated: the token and the notification go through Google.

A data-only message with the proposal id is enough: the app already fetches the proposal and shows
the notification itself.
