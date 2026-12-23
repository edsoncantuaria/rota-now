<div align="center">

<img src="web/public/favicon.svg" alt="RotaNow" width="72">

# RotaNow

**Conductores, hubs y cargas en un mapa en vivo.**

[English](README.md) · [Português](README.pt-BR.md) · [Español](README.es.md)

![License MIT](https://img.shields.io/badge/license-MIT-black)

[Demo en vivo](https://rotanow.edsondev.com.br) · [APK de RotaNow Driver](https://downloads.edsondev.com.br/rotanow.apk)

</div>

![Command Center](docs/prints/02-dispatch-map-light.png)

Gestión de logística y distribución: despacho de flota sobre un mapa vectorial en vivo, rutas por calles, hubs y conductores, manifiestos con ventanas de recogida y entrega, seguimiento público, comprobante de entrega y app del conductor.

## Qué hace

- **Command Center.** Mapa MapLibre a pantalla completa con posiciones en vivo por WebSocket, paradas agrupadas, rutas por calles reales, anillos de geofence, excepciones de SLA, paleta de comandos (Ctrl/Cmd+K) y paneles a demanda.
- **Route Planner.** Pares recogida → entrega y paradas sueltas, volver a A o terminar en B, hora de disponibilidad, límite y tiempo de parada, franjas imposibles señaladas, planes guardados y enviados a la app.
- **Seguimiento público.** Un enlace por pedido: posición en vivo, ETA, paradas restantes, cronología y código de entrega. Sin inicio de sesión.
- **Comprobante de entrega.** Foto real de cámara o galería, firma, PIN de 4 dígitos, receptor, GPS y hora; se bloquea tras tres códigos erróneos.
- **Operación.** Hubs y ventanas de recogida, roles (admin, despachador, lector), importación y exportación CSV/JSON, historial, cobros con Pix y tarjeta (Mercado Pago o Stripe).
- **Idiomas y temas.** English, Português (Brasil), Español; claro y oscuro, con el mapa sincronizado.
- **Flota en movimiento.** Velocidad y rumbo por vehículo (o detenido, desconocido, sin señal) y seguimiento de un conductor en el mapa.
- **Ciclo cerrado.** Entrega fallida con motivo y reprogramación, informe de puntualidad y utilización por conductor con CSV y webhooks de salida firmados.
- **Decide el conductor.** Los cambios en una ruta en curso se proponen al conductor, que acepta o rechaza; el mapa puede mostrar un solo conductor.

## Inicio rápido

Node 22 o superior. El mapa (OpenFreeMap) y las rutas (OSRM) son servicios públicos por defecto, así que hace falta red para verlos.

```sh
npm ci
npm run db:migrate:local
npm run seed:demo
npm run dev
```

Abre <http://localhost:8861>. El seed muestra las credenciales de demostración solo en la terminal. `npm run dev:web` arranca el front con recarga en el puerto 8870, con proxy a la API.

## Rutas con riesgo, lugares y etiquetas

- **Ruta de menor riesgo y ruta más rápida** en el planificador y en cada carga: tiempo con tránsito (estimación por horario), distancia, puntaje máximo, zonas evitadas y clave de auditoría. Una parada en zona crítica genera una alerta, pide la aprobación del despachador y sugiere un punto de recogida fuera de ella. La respuesta indica la cobertura, la última lectura en vivo y los radares cercanos, y nunca llama segura a una ruta sin datos.
- **Capa de riesgo** con datos públicos (estadísticas de ISP-RJ, límites de Data.Rio), zonas dibujadas por el despachador y eventos en vivo. El puntaje es una heurística operativa, no una garantía de seguridad.
- **Desvíos del conductor** con categoría y motivo llegan a la central como alerta y alimentan las próximas rutas.
- **Recogida flexible:** tienda, depósito o punto fijo registrado, o una dirección puntual de cliente o proveedor.
- **Etiquetas Zebra** (100×150 y 100×50 mm) con vista previa, impresión por USB (WebUSB), por la impresora del sistema o por la red, hoja A4 para recortar e impresión desde la app del repartidor.

Detalles (en inglés): [API de riesgo](docs/risk-api.md), [etiquetas](docs/labels.md), [PostGIS y GraphHopper opcionales](infra/risk-postgis/README.md).

## Capturas

|                                                    |                                                                                                                                                          |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![landing](docs/prints/01-landing.png)             | ![dispatch-map-dark](docs/prints/03-dispatch-map-dark.png)                                                                                               |
| ![route-planner](docs/prints/07-route-planner.png) | ![order-pod-chat](docs/prints/04-order-pod-chat.png)                                                                                                     |
| ![rutas con riesgo](docs/prints/risk-routes.png)   | ![etiqueta con el logotipo de la empresa](docs/prints/zebra-label-logo.png)                                                                              |
| ![qr-pairing](docs/prints/05-qr-pairing.png)       | <img src="docs/prints/06-public-tracking-mobile.png" alt="tracking" width="195"> <img src="docs/prints/08-dispatch-mobile.png" alt="mobile" width="195"> |

### RotaNow Driver

|                                                                      |                                                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| ![RotaNow Driver: Lectura de etiqueta](docs/prints/app-bipar.png)    | ![RotaNow Driver: Ruta activa](docs/prints/app-route.png)                      |
| ![RotaNow Driver: Rutas con riesgo](docs/prints/app-rotas-risco.png) | ![RotaNow Driver: Categorías de desvío](docs/prints/app-desvio-categorias.png) |

## Cómo probar

Los mismos comandos que la CI. Las pruebas no usan secretos ni red: estilo y teselas del mapa, rutas, geocodificación, SMTP y pagos son dobles locales.

```sh
npm ci
npm run check
npm run format:check
npm test
npm run build
npx playwright install chromium
npm run test:e2e
cd apps/courier && flutter pub get && flutter analyze && flutter test
```

Con el servidor en marcha sobre una base recién sembrada, `npm run screenshots` regenera `docs/prints/`.

## Configuración

Copia `.dev.vars.example` a `.dev.vars` para desarrollo. En producción, los valores normales van en `[vars]` de `wrangler.toml` y los secretos con `npx wrangler secret put NOMBRE`.

| Variable                                                                                            | Para qué                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                                                                                           | Dirección pública, usada en enlaces de restablecimiento y retornos de proveedores                                                                                                                                                        |
| `MAP_STYLE_URL`, `MAP_STYLE_URL_DARK`                                                               | Estilo MapLibre claro y oscuro (admite `pmtiles://`); por defecto OpenFreeMap                                                                                                                                                            |
| `COURIER_APP_URL`                                                                                   | Enlace de descarga de la app del repartidor en la landing                                                                                                                                                                                |
| `OSRM_BASE_URL`, `VROOM_BASE_URL`                                                                   | Servicio de rutas (por defecto el servidor público de demostración de OSRM, no apto para producción) y VROOM opcional                                                                                                                    |
| `GEOCODE_PROVIDER`, `GEOCODE_URL`, `GEOCODE_TOKEN`, `GEOCODE_CONTACT`                               | Búsqueda de direcciones: `nominatim`, `photon` o `mapbox`, y el contacto que piden los proveedores públicos                                                                                                                              |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`                                     | Correo de restablecimiento de contraseña                                                                                                                                                                                                 |
| `PAYMENT_PROVIDER`                                                                                  | `mercadopago` o `stripe` con sus claves; ver `.dev.vars.example`                                                                                                                                                                         |
| `DELIVERY_FEE_CENTS`, `SUBSCRIPTION_PRICE_CENTS`, `CURRENCY`                                        | Importes en céntimos; 0 desactiva                                                                                                                                                                                                        |
| `GRAPHHOPPER_URL`, `VALHALLA_BASE_URL`, `FOGO_CRUZADO_*`, `FOGOCRUZADO_*`, `OPENROUTER_*`, `RISK_*` | Rutas con riesgo; ver [API de riesgo](docs/risk-api.md)                                                                                                                                                                                  |
| `POSITION_RETENTION_DAYS`, `AUTH_LIMITS_MAX`, `COURIER_STOPPED_MINUTES`                             | Retención de rutas, límite de intentos de acceso, minutos sin señal para abrir excepción                                                                                                                                                 |
| `SEED_DEMO`                                                                                         | `1` en la demo pública: siembra una base vacía, la recrea en la primera petición de cada nuevo día (America/Sao_Paulo), muestra el botón de demo y bloquea correo, cobros y cambios de la cuenta demo; déjalo vacío en otros despliegues |

## Despliegue

Despliegue con D1:

```sh
# 1. crea la base y pega su id en wrangler.toml
npx wrangler d1 create rotanow-db
# 2. aplica el esquema
npx wrangler d1 migrations apply rotanow-db --remote
# 3. compila el front y publica
npm run build:web && npx wrangler deploy
```

Demo pública (sin D1: el Durable Object SQLite aplica `migrations/*.sql` en el primer uso y recrea el seed en la primera petición de cada nuevo día en America/Sao_Paulo):

```sh
npm run build:web && npx wrangler deploy -c wrangler.demo.toml
```

## Estructura

|                 |                                                                          |
| --------------- | ------------------------------------------------------------------------ |
| `web/`          | App web: React, TypeScript, Vite, Tailwind, MapLibre GL JS               |
| `src/`          | Worker: rutas Hono, servicios, reglas de dominio, Durable Object LiveHub |
| `apps/courier/` | App del repartidor en Flutter                                            |
| `migrations/`   | Esquema D1                                                               |
| `test/`, `e2e/` | Vitest y Playwright                                                      |

## Límites conocidos

- El código de entrega se guarda en texto plano para mostrarlo en el seguimiento; quien tenga el enlace de un pedido abierto puede leerlo.
- La app del repartidor es Android; la versión iOS no se ha compilado ni ejecutado.
- OSRM, Nominatim y OpenFreeMap públicos tienen límites de uso; aloja o contrata el tuyo para volumen real.

## Documentación

[openapi.yaml](openapi.yaml) · [protocol](docs/protocol.md) · [privacy](docs/privacy.md) · [decisions](docs/decisions.md) · [courier app](apps/courier/README.md) · [CONTRIBUTING](CONTRIBUTING.md) · [SECURITY](SECURITY.md) · [CHANGELOG](CHANGELOG.md)

MIT. Plus Jakarta Sans, Inter y JetBrains Mono usan la SIL Open Font License; MapLibre GL JS es BSD-3-Clause; los iconos Lucide son ISC.
