<a id="readme-top"></a>

<div align="center">

<img src="public/logo.svg" alt="Rodek logo" width="160">

<h1>Rodek</h1>

**Despacha en el mapa, entrega en la puerta.**

Panel de despacho en vivo y app del repartidor para operaciones pequeñas: una persona despachando y unos pocos repartidores.

[Inicio rápido](#quickstart) · [Qué es](#what) · [Cómo probar](#tests) · [Licencia](LICENSE)

[English](README.md) · [Português](README.pt-BR.md) · [Español](README.es.md)

[![CI](https://github.com/edsoncantuaria/rodek/actions/workflows/ci.yml/badge.svg)](.github/workflows/ci.yml)
![License MIT](https://img.shields.io/badge/license-MIT-black)

</div>

> [!IMPORTANT]
> Producto en producción. Las escenas de las imágenes son ilustrativas: los datos de ejemplo son ficticios.

<p align="center"><img src="docs/assets/preview.gif" alt="Asignación de un repartidor en el panel en vivo y el historial de entregas" width="760"></p>

Documentación (en inglés): [openapi.yaml](openapi.yaml) · [protocol](docs/protocol.md) · [privacy](docs/privacy.md) · [decisions](docs/decisions.md) · [product](docs/produto.md) · [courier app](apps/courier/README.md)

<a id="what"></a>

## Qué es

El despacho ve la cola y a cada repartidor en un mapa MapLibre, asigna pedidos y los sigue por WebSocket. El repartidor acepta reglas claras de ubicación, confirma la recogida y cierra la entrega con el código de 4 dígitos del cliente. Las posiciones registradas sin señal esperan en una cola en el teléfono y se envían después, sin duplicados.

La entrega se cobra de verdad con Mercado Pago o Stripe (Pix o tarjeta en hasta 12 cuotas, total o parcial), el mapa dibuja mosaicos raster compatibles con OpenStreetMap de la fuente que configures, y la dirección de la entrega se busca con un proveedor de geocodificación (Nominatim por defecto).

El backend es un Cloudflare Worker (Hono) con D1 y un Durable Object por negocio. La app del repartidor está hecha en Flutter, con una versión en el navegador en `/app.html` para probarla.

## Qué no es

- Sin optimización de rutas: el trayecto planeado es la línea en L entre recogida y entrega.
- Un usuario de despacho por negocio, sin roles.
- La versión iOS no se ha compilado ni probado en un dispositivo; el consumo de batería no se ha medido.

<a id="quickstart"></a>

## Inicio rápido

Requiere Node 22 o posterior. No hace falta cuenta, clave ni red salvo para instalar los paquetes.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Abre <http://localhost:8861> y crea la cuenta de tu operación en la pantalla de entrada. Opcional, para una mirada guiada: `npm run seed:demo` (con el dev detenido) llena la base local con un negocio ficticio; el comando imprime las credenciales solo en tu terminal.

## Funciones

| Puedes comprobar                   | Cómo                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------ |
| El panel se actualiza sin recargar | confirma una recogida en la app y mira cómo cambia el pedido             |
| Cola sin conexión                  | apaga la red en la pestaña del repartidor, muévete y vuelve a encenderla |
| Entrega confirmada con código      | falla el código: los intentos cuentan y el tercero bloquea               |
| Portabilidad                       | menú de la cuenta → exportar; historial → CSV                            |
| Interfaz en EN, PT-BR y ES         | menú de la cuenta en el panel                                            |

## Qué valida

| Regla                                                                                                                                             | Prueba                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Campos de registro, contraseña de 8+ caracteres, enlace de un solo uso, límite de inicio de sesión                                                | [auth.test.ts](test/integration/auth.test.ts)         |
| Campos del pedido y teléfono brasileño, conflicto de reasignación, 3 intentos de código, puntos fuera de la ventana recogida–entrega y duplicados | [delivery.test.ts](test/integration/delivery.test.ts) |
| Aislamiento por negocio, inyección de fórmulas en CSV, exportación sin hashes, contraseña para borrar, retención                                  | [account.test.ts](test/integration/account.test.ts)   |
| Estados del pedido, hora estimada, orden de candidatos                                                                                            | [domain.test.ts](test/unit/domain.test.ts)            |
| Cola y geometría en el cliente                                                                                                                    | [client.test.ts](test/unit/client.test.ts)            |
| Recorrido completo en un navegador real                                                                                                           | [delivery.spec.ts](e2e/delivery.spec.ts)              |
| Recuperación de contraseña por correo y borrado de cuenta                                                                                         | [account.spec.ts](e2e/account.spec.ts)                |
| Sin desbordamiento ni fallos graves de accesibilidad a 390, 768, 1366 y 1440 px                                                                   | [quality.spec.ts](e2e/quality.spec.ts)                |
| Todas las rutas documentadas en OpenAPI                                                                                                           | [contract.test.ts](test/integration/contract.test.ts) |

## Capturas

|         | English                                                              | Português                                                                  | Español                                                              |
| ------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Landing | ![Landing page, English](docs/assets/landing-en.png)                 | ![Landing page, Portuguese](docs/assets/landing-pt-BR.png)                 | ![Landing page, Spanish](docs/assets/landing-es.png)                 |
| Board   | ![Live dispatch board, English](docs/assets/board-en.png)            | ![Live dispatch board, Portuguese](docs/assets/board-pt-BR.png)            | ![Live dispatch board, Spanish](docs/assets/board-es.png)            |
| History | ![Delivery history and receipt, English](docs/assets/history-en.png) | ![Delivery history and receipt, Portuguese](docs/assets/history-pt-BR.png) | ![Delivery history and receipt, Spanish](docs/assets/history-es.png) |
| Courier | ![Courier app on the way, English](docs/assets/courier-en.png)       | ![Courier app on the way, Portuguese](docs/assets/courier-pt-BR.png)       | ![Courier app on the way, Spanish](docs/assets/courier-es.png)       |

<a id="tests"></a>

## Cómo probar

Los mismos comandos que el [CI](.github/workflows/ci.yml). No se necesita ningún secreto: el correo, la geocodificación, los mosaicos y los proveedores de pago son dobles locales que solo existen en las pruebas.

```sh
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:e2e
cd apps/courier && flutter pub get && flutter analyze && flutter test
```

`npm run screenshots` guarda todas las pantallas en los cuatro anchos en `capturas/`. `npm run media` regenera las imágenes de arriba (requiere ffmpeg).

## Configuración

Copia `.dev.vars.example` a `.dev.vars` para `wrangler dev` (fuera de git). En producción, los valores sin secreto van en `[vars]` del `wrangler.toml` y los secretos en `wrangler secret put <NOMBRE>`. Solo los nombres de las variables están en el repositorio. La tabla completa de variables y cómo obtener cada credencial está en el [README en inglês](README.md#configuration) y en el [README em português](README.pt-BR.md#configuracao); los nombres están en `.dev.vars.example`.

## Despliegue

```sh
# 1. crea la base D1 y pega el database_id devuelto en el wrangler.toml
npx wrangler d1 create ronda-db

# 2. aplica el esquema
npx wrangler d1 migrations apply ronda-db --remote

# 3. define APP_URL (y las demás variables sin secreto) en [vars] del wrangler.toml

# 4. secretos (repite wrangler secret put para cada uno que uses)
npx wrangler secret put SMTP_HOST
npx wrangler secret put SMTP_PORT
npx wrangler secret put SMTP_USER
npx wrangler secret put SMTP_PASS
npx wrangler secret put SMTP_FROM
npx wrangler secret put MERCADOPAGO_ACCESS_TOKEN
npx wrangler secret put MERCADOPAGO_WEBHOOK_SECRET
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET

# 5. publica
npx wrangler deploy
```

Tras el primer despliegue, registra los webhooks en los proveedores (URLs en la tabla del README) — son ellos los que mantienen panel, comprobantes y suscripción al día.

## Estructura

| Carpeta         | Contenido                                                              |
| --------------- | ---------------------------------------------------------------------- |
| `src/`          | Worker: rutas, servicios, reglas de dominio, Durable Object, retención |
| `public/`       | Panel, app web del repartidor, página de inicio                        |
| `apps/courier/` | App Flutter del repartidor                                             |
| `migrations/`   | Esquema D1                                                             |
| `test/`, `e2e/` | Vitest y Playwright                                                    |

## Preguntas

**¿Por qué no usar mosaicos de OpenStreetMap por defecto?** La [política de uso de mosaicos](https://operations.osmfoundation.org/policies/tiles/) pide que el tráfico de producción use self-host o un proveedor que lo permita. `MAP_TILE_URL` apunta el panel al tuyo; sin él el panel dibuja su propia ciudad, como corren el demo local y las pruebas.

**¿La app rastrea todo el día?** No. Solo entre la recogida y la entrega, con el compartir activado.

**El puerto 8861 está ocupado.** Usa `npx wrangler dev --local --port <otro>`.

## Hoja de ruta

- [x] Panel, historial, equipo y comprobantes
- [x] App del repartidor (Flutter y navegador) con cola sin conexión
- [x] EN, PT-BR, ES
- [x] Fuente de mosaicos real y búsqueda de direcciones
- [x] Tarifa de entrega y suscripción (Mercado Pago o Stripe)
- [ ] Gestión de tiendas y más de un usuario de despacho
- [ ] Compilación iOS y medición de batería

## Contribuir

[CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [CHANGELOG.md](CHANGELOG.md)

MIT. Las fuentes Geologica y Golos Text usan la SIL Open Font License; los íconos vienen del paquete lucide-static (ISC); MapLibre GL JS es BSD-3-Clause.

<div align="center">

[Edson Cantuaria](https://edsondev.com.br) · [↑](#readme-top)

</div>
