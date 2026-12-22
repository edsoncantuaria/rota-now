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

A batch of 100 labels with a full logo stays under the 512 KB limit of the print bridge.

## Printing

- **Browser:** one label per page, page size set to the label.
- **File:** download or copy the ZPL.
- **Zebra on the local network:** the hosted application cannot reach a printer in the LAN, so a
  small bridge runs on the dispatcher's computer:

  ```sh
  ZPL_BRIDGE_ORIGIN=https://your-app.example node scripts/zpl-bridge.mjs
  ```

  It listens on `127.0.0.1:9180` only (`ZPL_BRIDGE_PORT` changes it), accepts that single
  browser origin, forwards only to private IPv4 addresses on port 9100 and only bodies starting
  with `^XA`. Some browsers ask for permission before a public page may call a local address.
