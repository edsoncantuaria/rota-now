# Rodek courier app

Flutter client for the courier: invite code, consent, one delivery at a time, location only between
pickup and delivery, and an offline queue. The wire protocol is in
[docs/protocol.md](../../docs/protocol.md) and the data rules in [docs/privacy.md](../../docs/privacy.md).

## Run against a local server

```sh
# repository root
npm ci
npm run db:migrate:local
npm run dev            # http://localhost:8861

# this folder
flutter pub get
flutter run --dart-define=RODEK_API=http://10.0.2.2:8861   # Android emulator
```

On a physical phone, replace the address with one the phone can reach. Plain HTTP is accepted only
by debug builds. The invite code comes from the dispatch panel, under Team.

## Checks

```sh
flutter analyze
flutter test           # fakes only: no GPS, no network, no map tiles
flutter build apk --debug
```

## Permissions

| Permission | Why |
| --- | --- |
| Location while in use (fine and coarse) | send the position during an accepted delivery |
| Foreground service (location) | keep that delivery tracked with the screen off, with a visible notification |
| Notifications | show the foreground service notification |

The app never asks for "Allow all the time". Stopping the share, delivering or signing out ends the
location stream. iOS declares the same use in `Info.plist`.

## Not covered

- Release signing uses the debug keys. A store release needs its own keystore.
- iOS is configured but has not been built or run on a device.
- Battery drain has not been measured on real hardware.
