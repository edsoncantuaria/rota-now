# RotaNow Driver

App Flutter do motorista da frota RotaNow (`rotanow_courier`, nome exibido **RotaNow Driver**).

## Recursos

- Pareamento por QR Code (`mobile_scanner`) ou código de 8 caracteres, com termo de consentimento de localização e token do aparelho no armazenamento seguro.
- Mapa vetorial do OpenFreeMap (os mesmos estilos claro e escuro do web, sem chave) sobre o `flutter_map`, com cache em disco (cerca de 160 MB, 30 dias) e tiles raster do OpenStreetMap como reserva se o vetorial falhar; polyline da rota por ruas, paradas numeradas, geofence e posição do motorista interpolada. Cache de tiles em disco do próprio `flutter_map` (cerca de 160 MB, validade de 30 dias).
- WebSocket no canal `courier` do LiveHub com reconexão por backoff exponencial (1 s → 30 s), ping periódico e fallback de polling a cada 8 s.
- Fila offline em SQLite (`sqflite`) idempotente por `clientMutationId` para posições GPS e todas as ações (transições, POD, ocorrência, chat, ack de rota, compartilhamento), com sincronização automática e indicador de pendências.
- Fluxo de entrega com paradas na ordem otimizada, mapa em tela cheia, navegação externa (Google Maps/Waze), geofence local com aviso e eventos, e regras de privacidade do GPS (só envia com rota ativa e compartilhamento ligado; pausar descarta posições na fila).
- Rota enviada pelo despacho com cartão "Novo manifesto recebido", aceite e início.
- Route Planner integrado ao mapa (ponto A, retorno ao A ou ponto B, pares coleta → entrega e paradas avulsas por endereço ou no mapa, modo simples e janelas de horário) chamando `POST /api/courier/route/plan`, com timeline (ETA, espera, margem, inviabilidade) e navegação parada a parada.
- POD em quatro etapas (conferência, foto, recebedor e assinatura, revisão): foto real da câmera ou da galeria (`image_picker`, convertida para JPEG dentro do limite, com recuperação de perda de estado no Android), assinatura com o dedo (`CustomPainter` → PNG), PIN de 4 dígitos, recebedor e carimbo de GPS/hora; falha de entrega com ocorrência.
- Chat em tempo real com o despacho (por dia e por pedido), separado por dia e guardado por 7 dias, com mensagem de voz (até 3 minutos, player com progresso, fila offline) e ocorrências com motivo, nota e foto.
- Primeira abertura com boas-vindas e escolha de idioma.
- Várias empresas no mesmo aparelho: trocar deixa o motorista offline na que saiu e online na que entrou, sem sair de nenhuma.
- Coleta a mais de 150 m do hub, ou sem posição confiável, exige confirmação explícita e fica registrada no pedido.
- Aba **Histórico** com coletas, entregas e falhas por período e situação, da empresa atual ou de todas, e os totais da empresa.
- Botão **Desvio** sobre o mapa da rota ativa: categoria e motivo em dois toques, com GPS e horário do momento, pela fila offline (`clientId` idempotente). Sem posição de GPS nada é enviado. O relato leva a posição mesmo com o compartilhamento contínuo pausado, por ser um envio pedido pelo motorista.
- **Rota segura x Mais rápida** com as áreas de risco por faixa, tempo, distância e risco de cada opção e aviso de destino em área crítica; sem conexão, mostra o último resultado com a hora.
- **Bipar etiqueta** (Code 128 ou QR, ou código digitado) na coleta e na entrega, conferindo offline se é a carga certa (formato em `docs/labels.md`).
- Tema claro e escuro com os tokens do RotaNow Web; fontes Plus Jakarta Sans, Inter e JetBrains Mono empacotadas; EN (padrão), pt-BR e es com seletor.

## Rodar contra um servidor local

```sh
# na raiz do repositório
npm ci
npm run db:migrate:local
npm run dev            # http://localhost:8861

# em apps/courier
flutter pub get
flutter run --dart-define=ROTANOW_API=http://10.0.2.2:8861   # emulador Android
```

Em aparelho físico, use um endereço acessível pelo aparelho. O endereço do servidor também pode ser alterado na tela de pareamento e vem no QR gerado pelo despacho (`rotanow://pair?code=...&server=...`). HTTP sem TLS é aceito apenas em builds de debug.

## Verificação

```sh
flutter analyze
flutter test          # fakes de API, mapa, câmera, GPS e armazenamento
flutter build apk --release --no-tree-shake-icons
```

O APK local de release usa a assinatura debug do template. Uma publicação em loja exige keystore próprio.

## Permissões Android

| Permissão | Uso |
| --- | --- |
| Internet | API e WebSocket |
| Localização precisa/aproximada | posição durante rota ativa e geofence |
| Câmera | leitura do QR de pareamento, das etiquetas e fotos de POD/ocorrência |
| Microfone | mensagens de voz no chat, pedida só ao gravar |
| Serviço em primeiro plano (localização) | manter a rota rastreada com a tela desligada, com notificação visível |
| Notificações | notificação do serviço em primeiro plano |
