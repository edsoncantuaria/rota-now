<a id="readme-top"></a>

<div align="center">

<img src="public/logo.svg" alt="Rodek logo" width="160">

<h1>Rodek</h1>

**Despache no mapa, entregue na porta.**

Painel de despacho ao vivo e app do entregador para pequenas operações: uma pessoa despachando e alguns entregadores.

[Começo rápido](#quickstart) · [O que é](#what) · [Como testar](#tests) · [Licença](LICENSE)

[English](README.md) · [Português](README.pt-BR.md) · [Español](README.es.md)

[![CI](https://github.com/edsoncantuaria/rodek/actions/workflows/ci.yml/badge.svg)](.github/workflows/ci.yml)
![License MIT](https://img.shields.io/badge/license-MIT-black)

</div>

> [!IMPORTANT]
> Produto em produção. As cenas das imagens abaixo são ilustrativas: dados de exemplo são fictícios.

<p align="center"><img src="docs/assets/preview.gif" alt="Atribuição de um entregador no painel ao vivo e o histórico de entregas" width="760"></p>

Documentação (em inglês): [openapi.yaml](openapi.yaml) · [protocol](docs/protocol.md) · [privacy](docs/privacy.md) · [decisions](docs/decisions.md) · [product](docs/produto.md) · [courier app](apps/courier/README.md)

<a id="what"></a>

## O que é

O despacho vê a fila e cada entregador num mapa MapLibre, atribui pedidos e acompanha por WebSocket. O entregador aceita regras claras de localização, confirma a coleta e fecha a entrega com o código de 4 dígitos do cliente. Posições registradas sem sinal esperam numa fila no celular e são enviadas depois, sem duplicar.

A entrega é cobrada de verdade por Mercado Pago ou Stripe (Pix ou cartão em até 12x, total ou parcial), o mapa desenha tiles raster compatíveis com OpenStreetMap da fonte que você configurar, e o endereço da entrega é buscado por um provedor de geocodificação (Nominatim por padrão).

O backend é um Cloudflare Worker (Hono) com D1 e um Durable Object por negócio. O app do entregador é em Flutter, com uma versão no navegador em `/app.html` para experimentar.

## O que não é

- Sem otimização de rota: o trajeto planejado é a linha em L entre coleta e entrega.
- Um usuário de despacho por negócio, sem perfis.
- A versão iOS não foi compilada nem rodada em aparelho; o consumo de bateria não foi medido.

<a id="quickstart"></a>

## Começo rápido

Precisa de Node 22 ou mais novo. Nenhuma conta, chave ou rede além da instalação dos pacotes.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Abra <http://localhost:8861> e crie a conta da sua operação na tela de entrada. Opcional, para uma olhada guiada: `npm run seed:demo` (com o dev parado) enche o banco local com um negócio fictício; o comando imprime as credenciais só no seu terminal.

## Recursos

| Você pode conferir               | Como                                                      |
| -------------------------------- | --------------------------------------------------------- |
| O painel atualiza sem recarregar | confirme uma coleta no app e veja o pedido mudar          |
| Fila offline                     | desligue a rede na aba do entregador, ande, religue       |
| Entrega confirmada por código    | erre o código: as tentativas contam e a terceira bloqueia |
| Portabilidade                    | menu da conta → exportar; histórico → CSV                 |
| Interface em EN, PT-BR e ES      | menu da conta no painel                                   |

## O que ele valida

| Regra                                                                                                                                       | Teste                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Campos do cadastro, senha de 8+ caracteres, link de redefinição de uso único, limite de login                                               | [auth.test.ts](test/integration/auth.test.ts)         |
| E-mail de redefinição por SMTP, e nunca um token na resposta                                                                                | [mail.test.ts](test/integration/mail.test.ts)         |
| Campos do pedido e telefone brasileiro, conflito de reatribuição, 3 tentativas de código, pontos fora da janela coleta–entrega e duplicados | [delivery.test.ts](test/integration/delivery.test.ts) |
| Destino pela busca de endereço, dialetos dos provedores, falha visível do provedor                                                          | [geocode.test.ts](test/integration/geocode.test.ts)   |
| Cobrança por Pix e cartão, pagamento parcial, webhooks assinados (Mercado Pago e Stripe), assinatura                                        | [payments.test.ts](test/integration/payments.test.ts) |
| Isolamento por negócio, injeção de fórmula no CSV, exportação sem hashes, senha para excluir, retenção                                      | [account.test.ts](test/integration/account.test.ts)   |
| Estados do pedido, previsão de chegada, ordenação de candidatos                                                                             | [domain.test.ts](test/unit/domain.test.ts)            |
| Fila, geometria no cliente e o estilo do mapa com e sem tiles                                                                               | [client.test.ts](test/unit/client.test.ts)            |
| Jornada completa em navegador real                                                                                                          | [delivery.spec.ts](e2e/delivery.spec.ts)              |
| Recuperação de senha por e-mail e exclusão de conta                                                                                         | [account.spec.ts](e2e/account.spec.ts)                |
| Cadastro, pedidos, rodada do entregador e cobrança em 390–1440 px                                                                           | [widths.spec.ts](e2e/widths.spec.ts)                  |
| Tiles reais com atribuição no painel                                                                                                        | [tiles.spec.ts](e2e/tiles.spec.ts)                    |
| Sem estouro horizontal nem falha grave de acessibilidade em 390, 768, 1366 e 1440 px                                                        | [quality.spec.ts](e2e/quality.spec.ts)                |
| Toda rota documentada no OpenAPI                                                                                                            | [contract.test.ts](test/integration/contract.test.ts) |

## Telas

|         | English                                                              | Português                                                                  | Español                                                              |
| ------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Landing | ![Landing page, English](docs/assets/landing-en.png)                 | ![Landing page, Portuguese](docs/assets/landing-pt-BR.png)                 | ![Landing page, Spanish](docs/assets/landing-es.png)                 |
| Board   | ![Live dispatch board, English](docs/assets/board-en.png)            | ![Live dispatch board, Portuguese](docs/assets/board-pt-BR.png)            | ![Live dispatch board, Spanish](docs/assets/board-es.png)            |
| History | ![Delivery history and receipt, English](docs/assets/history-en.png) | ![Delivery history and receipt, Portuguese](docs/assets/history-pt-BR.png) | ![Delivery history and receipt, Spanish](docs/assets/history-es.png) |
| Courier | ![Courier app on the way, English](docs/assets/courier-en.png)       | ![Courier app on the way, Portuguese](docs/assets/courier-pt-BR.png)       | ![Courier app on the way, Spanish](docs/assets/courier-es.png)       |

<a id="tests"></a>

## Como testar

Os mesmos comandos do [CI](.github/workflows/ci.yml). Nada precisa de segredo: e-mail, geocodificação, tiles de mapa e provedores de pagamento são dublês locais que só existem nos testes.

```sh
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:e2e
cd apps/courier && flutter pub get && flutter analyze && flutter test
```

`npm run screenshots` grava todas as telas nas quatro larguras em `capturas/`. `npm run media` refaz as imagens acima (precisa de ffmpeg).

<a id="configuracao"></a>

## Configuração

Copie `.dev.vars.example` para `.dev.vars` no `wrangler dev` (fora do git). Em produção, valores sem segredo vão na seção `[vars]` do `wrangler.toml` e segredos em `wrangler secret put <NOME>`. Só os nomes das variáveis ficam no repositório.

| Variável                       | O que faz                                                                                                                    | Como obter                                                                                                                                                                                                                                                                                                  |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                      | Endereço público, usado nos links de redefinição, sitemap e back-urls dos provedores                                         | URL do seu deploy, ex. `https://rodek.example.com`                                                                                                                                                                                                                                                          |
| `POSITION_RETENTION_DAYS`      | Dias que uma rota fica guardada (90)                                                                                         | Decisão de privacidade                                                                                                                                                                                                                                                                                      |
| `AUTH_LIMITS_MAX`              | Tentativas por janela em login/cadastro/recuperação (5). Aumente atrás de NAT compartilhado                                  | Decisão de operação                                                                                                                                                                                                                                                                                         |
| `MAP_TILE_URL`                 | Tiles raster sob os pinos, template `{z}/{x}/{y}`. Sem ele o painel desenha a própria cidade (dev offline)                   | A [política de uso dos tiles do OSM](https://operations.osmfoundation.org/policies/tiles/) proíbe tráfego pesado de produção em tile.openstreetmap.org: self-host (ex. [PMTiles](https://protomaps.com/pages/pmtiles) ou um tile server) ou um provedor pago que permita seu tráfego; ponha aqui o template |
| `MAP_TILE_ATTRIBUTION`         | Atribuição mostrada com os tiles (padrão `© OpenStreetMap contributors`)                                                     | O que os termos do seu provedor exigirem                                                                                                                                                                                                                                                                    |
| `GEOCODE_PROVIDER`             | `nominatim` (padrão), `photon` ou `mapbox`                                                                                   | Sua escolha; para volume de produção self-host Nominatim ou Photon                                                                                                                                                                                                                                          |
| `GEOCODE_URL`                  | Endpoint do provedor (padrão: o público do provedor escolhido)                                                               | URL base do seu provedor                                                                                                                                                                                                                                                                                    |
| `GEOCODE_TOKEN`                | Token de acesso (só Mapbox)                                                                                                  | Console do Mapbox → Create access token (escopo de geocoding)                                                                                                                                                                                                                                               |
| `GEOCODE_CONTACT`              | Identifica seu deploy junto ao provedor (a [política do OSM](https://operations.osmfoundation.org/policies/nominatim/) pede) | Um e-mail ou URL para contato                                                                                                                                                                                                                                                                               |
| `SMTP_HOST` / `SMTP_PORT`      | E-mail de redefinição de senha (587 com STARTTLS, 465 TLS direto)                                                            | Provedor de e-mail transacional (SES, Brevo, Mailgun…) ou servidor próprio; a porta que ele documenta                                                                                                                                                                                                       |
| `SMTP_USER` / `SMTP_PASS`      | Credenciais SMTP                                                                                                             | Credenciais SMTP do provedor (guarde como segredos)                                                                                                                                                                                                                                                         |
| `SMTP_FROM`                    | Endereço de envio, ex. `Rodek <no-reply@seudominio.com.br>`                                                                  | Um remetente verificado no seu provedor para seu domínio                                                                                                                                                                                                                                                    |
| `PAYMENT_PROVIDER`             | `mercadopago` ou `stripe` (ausente = cobrança desligada)                                                                     | Seu provedor                                                                                                                                                                                                                                                                                                |
| `DELIVERY_FEE_CENTS`           | Taxa cobrada por entrega, em centavos (ex. `900` = R$ 9,00). 0 desliga a cobrança                                            | Seu preço                                                                                                                                                                                                                                                                                                   |
| `CURRENCY`                     | Código ISO da moeda (padrão `BRL`)                                                                                           | Seu mercado                                                                                                                                                                                                                                                                                                 |
| `SUBSCRIPTION_PRICE_CENTS`     | Plano mensal oferecido no menu da conta. 0 desliga                                                                           | Seu preço                                                                                                                                                                                                                                                                                                   |
| `MERCADOPAGO_ACCESS_TOKEN`     | Token da API do Mercado Pago (segredo)                                                                                       | [developers.mercadopago.com](https://www.mercadopago.com.br/developers/panel/app) → Suas integrações → seu app → Credenciais → token de produção                                                                                                                                                            |
| `MERCADOPAGO_WEBHOOK_SECRET`   | Segredo para verificar o `x-signature` dos webhooks (segredo)                                                                | Mesmo painel → Webhooks → Configurar notificações → assinatura secreta; aponte os eventos de pagamento/assinatura para `https://<seu-app>/api/webhooks/mercadopago`                                                                                                                                         |
| `MERCADOPAGO_API_URL`          | Avançado: base alternativa da API (padrão `https://api.mercadopago.com`)                                                     | Deixe sem valor, salvo se fizer proxy próprio                                                                                                                                                                                                                                                               |
| `STRIPE_SECRET_KEY`            | Chave da API do Stripe (segredo)                                                                                             | [dashboard.stripe.com](https://dashboard.stripe.com/apikeys) → Secret key                                                                                                                                                                                                                                   |
| `STRIPE_WEBHOOK_SECRET`        | Segredo do endpoint de webhook (segredo)                                                                                     | Painel do Stripe → Developers → Webhooks → add endpoint `https://<seu-app>/api/webhooks/stripe` → signing secret                                                                                                                                                                                            |
| `STRIPE_SUBSCRIPTION_PRICE_ID` | Preço recorrente para o modo assinatura (`price_…`)                                                                          | Painel do Stripe → Product catalog → crie um preço mensal recorrente → copie o id. Só quando `SUBSCRIPTION_PRICE_CENTS` > 0 e `PAYMENT_PROVIDER=stripe`                                                                                                                                                     |
| `STRIPE_API_URL`               | Avançado: base alternativa da API (padrão `https://api.stripe.com`)                                                          | Deixe sem valor, salvo se fizer proxy próprio                                                                                                                                                                                                                                                               |

Pix e parcelamento dependem da conta do provedor: o Mercado Pago oferece Pix nativo e o Checkout Pro parcela em até 12x; o Stripe oferece Pix para contas brasileiras e deixa o cliente escolher parcelas quando a conta permite (o Rodek envia `payment_method_options[card][installments][enabled]`).

<a id="publicando"></a>

## Publicando

```sh
# 1. crie o banco D1 e cole o database_id devolvido no wrangler.toml
npx wrangler d1 create ronda-db

# 2. aplique o esquema nele
npx wrangler d1 migrations apply ronda-db --remote

# 3. defina APP_URL (e demais vars sem segredo) na seção [vars] do wrangler.toml

# 4. segredos (repita wrangler secret put para cada um que usar)
npx wrangler secret put SMTP_HOST
npx wrangler secret put SMTP_PORT
npx wrangler secret put SMTP_USER
npx wrangler secret put SMTP_PASS
npx wrangler secret put SMTP_FROM
npx wrangler secret put MERCADOPAGO_ACCESS_TOKEN
npx wrangler secret put MERCADOPAGO_WEBHOOK_SECRET
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET

# 5. publique
npx wrangler deploy
```

Depois do primeiro deploy, cadastre os webhooks nos provedores (URLs na tabela acima) — são eles que mantêm painel, comprovantes e assinatura em dia.

## Estrutura

| Pasta           | Conteúdo                                                             |
| --------------- | -------------------------------------------------------------------- |
| `src/`          | Worker: rotas, serviços, regras de domínio, Durable Object, retenção |
| `public/`       | Painel, app web do entregador, landing                               |
| `apps/courier/` | App Flutter do entregador                                            |
| `migrations/`   | Esquema D1                                                           |
| `test/`, `e2e/` | Vitest e Playwright                                                  |

## Perguntas

**Por que não tiles do OpenStreetMap por padrão?** A [política de uso dos tiles](https://operations.osmfoundation.org/policies/tiles/) pede que o tráfego de produção use self-host ou um provedor que permita. `MAP_TILE_URL` aponta o painel para o seu; sem ele o painel desenha a própria cidade, como o demo local e os testes rodam offline.

**O app rastreia o dia todo?** Não. Só entre a coleta e a entrega, com o compartilhamento ligado.

**A porta 8861 está ocupada.** Use `npx wrangler dev --local --port <outra>`.

## Próximos passos

- [x] Painel, histórico, equipe e comprovantes
- [x] App do entregador (Flutter e navegador) com fila offline
- [x] EN, PT-BR, ES
- [x] Fonte de tiles real e busca de endereço
- [x] Taxa de entrega e assinatura (Mercado Pago ou Stripe)
- [ ] Gestão de lojas e mais de um usuário de despacho
- [ ] Build iOS e medição de bateria

## Contribuição

[CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [CHANGELOG.md](CHANGELOG.md)

MIT. As fontes Geologica e Golos Text usam a SIL Open Font License; os ícones vêm do pacote lucide-static (ISC); o MapLibre GL JS é BSD-3-Clause.

<div align="center">

[Edson Cantuaria](https://edsondev.com.br) · [↑](#readme-top)

</div>
