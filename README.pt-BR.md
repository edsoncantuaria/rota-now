<div align="center">

<img src="web/public/favicon.svg" alt="RotaNow" width="72">

# RotaNow

**Motoristas, hubs e cargas em um mapa ao vivo.**

[English](README.md) · [Português](README.pt-BR.md) · [Español](README.es.md)

![License MIT](https://img.shields.io/badge/license-MIT-black)

[Demonstração ao vivo](https://rotanow.edsondev.com.br) · [APK do RotaNow Driver](https://downloads.edsondev.com.br/rotanow.apk)

</div>

![Command Center](docs/prints/02-dispatch-map-light.png)

Gestão de logística e distribuição: despacho de frota em mapa vetorial ao vivo, rotas por ruas, hubs e motoristas, manifestos com janelas de coleta e entrega, rastreio público, comprovante de entrega e app do motorista.

## O que faz

- **Command Center.** Mapa MapLibre em tela cheia com posições ao vivo por WebSocket, paradas agrupadas, rotas por ruas reais, anéis de geofence, exceções de SLA, paleta de comandos (Ctrl/Cmd+K) e gavetas sob demanda.
- **Route Planner.** Pares coleta → entrega e paradas avulsas, voltar para A ou terminar em B, horário de liberação, prazo e tempo de parada, janelas inviáveis apontadas, planos salvos e enviados ao app.
- **Rastreio público.** Um link por pedido: posição ao vivo, ETA, paradas restantes, linha do tempo e código de entrega. Sem login.
- **Comprovante de entrega.** Foto real da câmera ou da galeria, assinatura, PIN de 4 dígitos, recebedor, GPS e horário; bloqueia após três códigos errados.
- **Operação.** Hubs e janelas de coleta, papéis (admin, despachante, leitor), importação e exportação CSV/JSON, histórico, cobrança por Pix e cartão (Mercado Pago ou Stripe).
- **Idiomas e temas.** English, Português (Brasil), Español; claro e escuro, com o mapa sincronizado.
- **Frota em movimento.** Velocidade e rumo por veículo (ou parado, desconhecido, sem sinal) e acompanhamento de um motorista no mapa.
- **Ciclo fechado.** Falha de entrega com motivo e reagendamento, relatório de pontualidade e utilização por motorista com CSV e webhooks de saída assinados.
- **Quem decide é o motorista.** Mudança em rota já em execução vira proposta, que o motorista aceita ou recusa; o mapa pode mostrar um motorista só.

## Início rápido

Node 22 ou mais novo. Mapa (OpenFreeMap) e rotas (OSRM) são serviços públicos por padrão, então é preciso rede para vê-los.

```sh
npm ci
npm run db:migrate:local
npm run seed:demo
npm run dev
```

Abra <http://localhost:8861>. O seed mostra as credenciais de demonstração só no terminal. `npm run dev:web` sobe o front com recarga automática na porta 8870, com proxy para a API.

## Rotas com risco, locais e etiquetas

- **Rota de menor risco e rota mais rápida** no planejador e em cada carga: tempo com trânsito (estimativa por horário), distância, maior pontuação, zonas evitadas e chave de auditoria. Parada dentro de zona crítica gera alerta, pede aprovação do despachante e sugere um ponto de coleta fora dela. A resposta informa a cobertura, a última leitura ao vivo e os radares próximos, e nunca chama de segura uma rota sem dados.
- **Camada de risco** com dados públicos (estatísticas do ISP-RJ, limites do Data.Rio), zonas desenhadas pelo despachante e eventos ao vivo. A pontuação é uma heurística operacional, não uma garantia de segurança.
- **Desvios do motorista** com categoria e motivo chegam à central como alerta e alimentam as próximas rotas.
- **Coleta flexível:** loja, depósito ou ponto fixo cadastrado, ou endereço avulso de cliente ou fornecedor.
- **Etiquetas Zebra** (100×150 e 100×50 mm) com pré-visualização, impressão por USB (WebUSB), pela impressora do sistema ou pela rede, folha A4 para recortar e impressão pelo app do entregador.

Detalhes (em inglês): [API de risco](docs/risk-api.md), [etiquetas](docs/labels.md), [PostGIS e GraphHopper opcionais](infra/risk-postgis/README.md).

## Capturas

|                                                    |                                                                                                                                                          |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![landing](docs/prints/01-landing.png)             | ![dispatch-map-dark](docs/prints/03-dispatch-map-dark.png)                                                                                               |
| ![route-planner](docs/prints/07-route-planner.png) | ![order-pod-chat](docs/prints/04-order-pod-chat.png)                                                                                                     |
| ![rotas com risco](docs/prints/risk-routes.png)    | ![etiqueta com a logo da empresa](docs/prints/zebra-label-logo.png)                                                                                      |
| ![qr-pairing](docs/prints/05-qr-pairing.png)       | <img src="docs/prints/06-public-tracking-mobile.png" alt="tracking" width="195"> <img src="docs/prints/08-dispatch-mobile.png" alt="mobile" width="195"> |

### RotaNow Driver

|                                                                     |                                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| ![RotaNow Driver: Leitura de etiqueta](docs/prints/app-bipar.png)   | ![RotaNow Driver: Rota ativa](docs/prints/app-route.png)                       |
| ![RotaNow Driver: Rotas com risco](docs/prints/app-rotas-risco.png) | ![RotaNow Driver: Categorias de desvio](docs/prints/app-desvio-categorias.png) |

## Como testar

Os mesmos comandos da CI. Os testes não usam segredo nem rede: estilo e tiles do mapa, roteirização, geocodificação, SMTP e pagamentos são dublês locais.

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

Com o servidor rodando sobre um banco recém-semeado, `npm run screenshots` regrava `docs/prints/`.

## Configuração

Copie `.dev.vars.example` para `.dev.vars` no desenvolvimento. Em produção, valores comuns vão em `[vars]` do `wrangler.toml` e segredos via `npx wrangler secret put NOME`.

| Variável                                                                                            | Para quê                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                                                                                           | Endereço público, usado nos links de redefinição e retornos dos provedores                                                                                                                                                             |
| `MAP_STYLE_URL`, `MAP_STYLE_URL_DARK`                                                               | Estilo MapLibre claro e escuro (aceita `pmtiles://`); padrão OpenFreeMap                                                                                                                                                               |
| `COURIER_APP_URL`                                                                                   | Link de download do app do entregador exibido na landing                                                                                                                                                                               |
| `OSRM_BASE_URL`, `VROOM_BASE_URL`                                                                   | Serviço de rotas (padrão: servidor público de demonstração do OSRM, não dimensionado para produção) e VROOM opcional                                                                                                                   |
| `GEOCODE_PROVIDER`, `GEOCODE_URL`, `GEOCODE_TOKEN`, `GEOCODE_CONTACT`                               | Busca de endereço: `nominatim`, `photon` ou `mapbox`, e o contato exigido pelos provedores públicos                                                                                                                                    |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`                                     | E-mail de redefinição de senha                                                                                                                                                                                                         |
| `PAYMENT_PROVIDER`                                                                                  | `mercadopago` ou `stripe` com as chaves; ver `.dev.vars.example`                                                                                                                                                                       |
| `DELIVERY_FEE_CENTS`, `SUBSCRIPTION_PRICE_CENTS`, `CURRENCY`                                        | Valores em centavos; 0 desativa                                                                                                                                                                                                        |
| `GRAPHHOPPER_URL`, `VALHALLA_BASE_URL`, `FOGO_CRUZADO_*`, `FOGOCRUZADO_*`, `OPENROUTER_*`, `RISK_*` | Rotas com risco; ver [API de risco](docs/risk-api.md)                                                                                                                                                                                  |
| `POSITION_RETENTION_DAYS`, `AUTH_LIMITS_MAX`, `COURIER_STOPPED_MINUTES`                             | Retenção das rotas, limite de tentativas de login, minutos sem sinal para abrir exceção                                                                                                                                                |
| `SEED_DEMO`                                                                                         | `1` na demo pública: semeia o banco vazio, recria os dados na primeira requisição de cada novo dia (America/Sao_Paulo), mostra o botão de demonstração e bloqueia e-mail, cobranças e alterações da conta demo; deixe vazio nas demais |

## Publicação

Implantação com D1:

```sh
# 1. crie o banco e cole o id no wrangler.toml
npx wrangler d1 create rotanow-db
# 2. aplique o esquema
npx wrangler d1 migrations apply rotanow-db --remote
# 3. gere o front e publique
npm run build:web && npx wrangler deploy
```

Demo pública (sem D1: o Durable Object SQLite aplica `migrations/*.sql` no primeiro uso e recria o seed na primeira requisição de cada novo dia em America/Sao_Paulo):

```sh
npm run build:web && npx wrangler deploy -c wrangler.demo.toml
```

## Estrutura

|                 |                                                                         |
| --------------- | ----------------------------------------------------------------------- |
| `web/`          | App web: React, TypeScript, Vite, Tailwind, MapLibre GL JS              |
| `src/`          | Worker: rotas Hono, serviços, regras de domínio, Durable Object LiveHub |
| `apps/courier/` | App do entregador em Flutter                                            |
| `migrations/`   | Esquema D1                                                              |
| `test/`, `e2e/` | Vitest e Playwright                                                     |

## Limites conhecidos

- O código de entrega fica em texto puro no banco para aparecer no rastreio; quem tiver o link de um pedido aberto consegue lê-lo.
- O app do entregador é Android; a versão iOS não foi compilada nem executada.
- OSRM, Nominatim e OpenFreeMap públicos têm limites de uso; hospede ou contrate o seu para volume real.

## Documentação

[openapi.yaml](openapi.yaml) · [protocol](docs/protocol.md) · [privacy](docs/privacy.md) · [decisions](docs/decisions.md) · [courier app](apps/courier/README.md) · [CONTRIBUTING](CONTRIBUTING.md) · [SECURITY](SECURITY.md) · [CHANGELOG](CHANGELOG.md)

MIT. Plus Jakarta Sans, Inter e JetBrains Mono usam a SIL Open Font License; MapLibre GL JS é BSD-3-Clause; ícones Lucide são ISC.
