# Shipping labels

## Load code

```
RN1-<load number>-<first 8 hex digits of the order id, upper case>
RN1-2043-C3FE9ACB
```

- `RN1` is the format version.
- The code derives only from the order, so a reprint is identical.
- The Code 128 barcode (subset B) and the QR (error correction Q) carry exactly this text:
  no URL, no personal data, no line break.

## Checking a label in the courier app

Each order of `GET /api/courier/me` brings `labelCode`. After reading either symbol:

1. trim the text and convert it to upper case;
2. it matches when it equals the `labelCode` of the load being handled;
3. a text matching another assigned load means the wrong parcel was picked;
4. anything that does not start with `RN1-` is not a RotaNow label.

The check works offline.

## Sizes

ZPL II for 203 dpi printers, `^CI28` (UTF-8).

| Size         | Dots (`^PW` × `^LL`) |
| ------------ | -------------------- |
| `100x150` mm | 799 × 1199           |
| `100x50` mm  | 799 × 400            |

`^`, `~`, `\` and control characters are removed from every value before it reaches the ZPL.

## Endpoints

| Method and path                              | Answer                                         |
| -------------------------------------------- | ---------------------------------------------- |
| `GET /api/orders/{id}/label?size=&lang=`     | `{labels:[{code, elements, zpl, ...}]}`        |
| `GET /api/orders/{id}/label.zpl?size=&lang=` | ZPL file                                       |
| `POST /api/labels/batch` and `/batch.zpl`    | `{orderIds}` or `{courierId}`, up to 100       |
| `GET /api/settings/label-branding`           | `{branding: {companyName, includeLogo, logo}}` |
| `PUT /api/settings/label-branding`           | Changes the fields sent                        |
| `DELETE /api/settings/label-branding`        | Removes logo and name                          |
| `POST /api/labels/test-printer`              | `{ok, model}` (network printer)                |
| `POST /api/labels/print-network`             | `{ok, count}`                                  |
| `GET /api/courier/orders/{id}/label`         | `{labels}` of a load the driver carries        |

`lang` is `en`, `pt-BR` or `es`. The on-screen preview draws the same `elements`, in printer
dots, that generate the ZPL. Text metrics of the printer font differ slightly from the preview.

## Company logo

The label header can carry the company logo and a name of up to 30 characters (empty prints
`RotaNow`). Without a saved logo or name the ZPL is the standard one, byte for byte.

| Size         | Logo box (dots) | Position                                  |
| ------------ | --------------- | ----------------------------------------- |
| `100x150` mm | 180 × 64        | Top left at x 40; the name moves below it |
| `100x50` mm  | 160 × 56        | Right column under the QR, above the name |

**Conversion** (`web/src/lib/zplLogo.ts`, in the browser): PNG, JPG, SVG or WebP up to 2 MB is
drawn over white (transparency stays paper), scaled into each box keeping its proportion, turned
into 1-bit with Otsu's threshold (near-white never prints) and encoded as
`^GFA,<bytes>,<bytes>,<bytes per row>,<HEX>`, with rows padded to whole bytes. The preview and
the browser print draw the dots of that same field.

**Saving:** `logoDataUrl` (PNG, JPEG or WebP preview, at most 150 KB as a data URL),
`logoZpl100x150` and `logoZpl100x50` travel together; `companyName` and `includeLogo` may be sent
alone. Admins and dispatchers change them, viewers only read. Data is per business, included in
the account export and erased with the account. `includeLogo` on the label routes (query or body)
overrides the saved preference for one print.

**Security:** the graphic is the only ZPL a client can supply. It must match
`^\^GFA,\d+,\d+,\d+,[0-9A-F]+$`, with equal byte counts, whole rows, hex length of twice the
bytes and dimensions inside the box of its size; anything else answers 400. It is checked again
before being written into a label. The image must be base64 whose bytes match the declared type.

A batch of 100 labels with a full logo stays under 512 KB.

## Printing

The dispatch print dialog offers two destinations side by side: **Zebra** and **A4 to cut out**.

### Zebra from the browser

1. **USB** ("Find a Zebra on this computer"): WebUSB with the Zebra vendor id `0x0A5F`. The
   browser's device chooser is the request; the permission is remembered and the printer is picked
   up again on the next visit. The ZPL goes by bulk transfer to the printer-class interface (or the
   first interface with a bulk OUT endpoint).
2. **System printer:** the browser print dialog, one label per page at the label size, for a Zebra
   installed on the operating system.
3. **Network Zebra** (under Advanced): IP and port, "Test connection", saved in the browser only
   after the server reached it. The ZPL file and the clipboard copy are also under Advanced.

### A4 to cut out

`@page` A4 with vector sheets: a dashed cutting line and crop marks around every label.

| Labels    | Layout                                                           |
| --------- | ---------------------------------------------------------------- |
| One       | Centred at its real size                                         |
| `100x150` | 2 × 2 per sheet, each about 92 × 138 mm                          |
| `100x50`  | 2 × 5 per sheet, each 95 × 47.5 mm (2 × 6 would shrink the bars) |

Margins are 8 mm. Print at 100% scale.

### Driver app

- **Account → Label printer:** searches the phone's Wi-Fi (/24 of each local address, port 9100,
  batches of 32, cancellable) and names Zebras that answer `~HI`. Mobile data and VPN interfaces
  are never probed. Advanced takes an IP and port and tests them before saving.
- **Load → Print label:** fetches `GET /api/courier/orders/{id}/label` (only loads the driver
  carries) and writes the ZPL to the saved printer over TCP.
- **Print on A4:** draws the same elements into a PDF, one label at real size with the same guides,
  and opens the system print dialog (`pdf` and `printing` packages).

## Network printing through the server

`POST /api/labels/test-printer` `{host, port}` and `POST /api/labels/print-network`
`{host, port, orderIds | courierId, size, lang, includeLogo?}`. Dispatcher session; viewers cannot.

The server connects to an address a user typed, so the endpoints are restricted against SSRF:

- the ZPL is always built on the server from loads of the business; a client never sends ZPL;
- `host` must be an IPv4 literal (no names, so nothing to resolve or rebind) and `port` 9100–9109;
- loopback, `0.0.0.0/8`, link-local (including `169.254.169.254`), multicast, reserved and Azure's
  `168.63.129.16` are always refused;
- private ranges (`10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `198.18/15`) are refused unless
  the installation sets `PRINTER_ALLOW_PRIVATE=1`. Set it only where the server shares a network
  with the printers **and every account is trusted**: it lets any signed-in dispatcher reach ports
  9100–9109 of that network, container networks included;
- 5 s timeout, one generic `printer_unreachable` error, and nothing of the reply is returned except
  the model name of a well-formed Zebra identification;
- 20 calls per minute per business; the public demo never prints to the internet.

What is left: a signed-in user can still learn whether a public IPv4 answers on ports 9100–9109.

## Limits

- WebUSB exists in Chrome and Edge only; other browsers show the system printer, A4 and Advanced.
- On Windows the Zebra driver usually holds the USB port, and on Linux `usblp` or missing udev
  permissions can do the same; the dialog then points to the system printer or A4.
- A server in the cloud cannot reach `192.168.x` addresses on the user's network. The network
  option works when the server reaches the printer (own installation with
  `PRINTER_ALLOW_PRIVATE=1`, VPN, or a public address). The driver app prints directly on Wi-Fi.
- **Not yet tested on a physical Zebra:** USB transfer, `~HI` identification, printed output and
  the app's network search were only exercised against test doubles and a local TCP server.

The former local bridge script (`scripts/zpl-bridge.mjs`) was removed: nothing calls it anymore.
