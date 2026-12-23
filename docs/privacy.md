# Privacy and location data

This describes what the software does. Whoever runs an instance is the data controller (LGPD, GDPR)
and must publish their own notice, legal basis and contact.

## What is collected

| Data                                                   | Where from                                | Kept                                                                     |
| ------------------------------------------------------ | ----------------------------------------- | ------------------------------------------------------------------------ |
| Dispatcher name, e-mail, password hash (PBKDF2-SHA256) | sign-up                                   | until the account is deleted                                             |
| Courier name, phone, vehicle                           | dispatcher                                | until the account is deleted                                             |
| Consent version and time                               | courier app                               | until the account is deleted                                             |
| Positions: latitude, longitude, accuracy, time         | courier app, only from pickup to delivery | 90 days by default                                                       |
| Last seen position (the pin)                           | newest of the above                       | cleared when the courier leaves or is removed, or after the same 90 days |
| Battery percentage                                     | courier app, with positions               | latest value only                                                        |
| Customer name, phone, address, note; receiver name     | dispatcher and courier                    | until the account is deleted                                             |

No analytics, no advertising identifiers, no third-party scripts. The maps are drawn from data served
by the application itself, so no tile provider learns where anyone is.

Address searches are sent to the geocoder, as typed: Google (only with `GOOGLE_MAPS_API_KEY`), the
Esri World Geocoder, Nominatim and Photon. The customer name and phone are not sent. Answers are kept
for 30 days under the normalized address, with nothing saying who searched.

When `OPENROUTER_API_KEY` is set, comparing a route sends the neighbourhood or city name of the
destination and coordinates rounded to about 2 km to OpenRouter and its search engine. Street, house
number and customer name are not sent. Without the key nothing leaves the server.

## Consent

- The app explains the rules before anything else and the start button stays disabled until the box
  is ticked. The server refuses enrolment without `consent: true`.
- The operating system asks for location "while in use". The app never asks for "all the time".

## How to stop

| Who           | How                                               | Effect                                                      |
| ------------- | ------------------------------------------------- | ----------------------------------------------------------- |
| Courier       | sharing switch at the top, then confirm           | no more positions; dispatch sees "paused"                   |
| Courier       | menu → sign out                                   | token revoked, local queue erased, pin cleared              |
| Courier       | system settings → deny location                   | the app cannot read any position                            |
| Dispatcher    | remove the courier                                | token revoked, open orders return to the queue, pin cleared |
| Account owner | account menu → delete account (asks the password) | everything of the business is erased                        |

The switch asks for confirmation only to avoid accidental taps; it needs no password and no reason.

## Retention

A daily job deletes positions older than `POSITION_RETENTION_DAYS` (90 if unset), plus expired
sessions and reset links. Orders and their timeline are the business's delivery record and stay until
the account is deleted.

## Access and export

Each business sees only its own data; another business's identifiers answer `404`. The account menu
downloads everything as JSON (without password or token hashes), and the history exports to CSV.

## Not covered

Self-service access or erasure for a customer or a courier is not built: the account owner handles
those requests with the export and removal tools. Removing a courier keeps their name on past
receipts.
