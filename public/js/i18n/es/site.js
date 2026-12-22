export default {
  'notfound.title': 'Ruta inexistente — Rodek',
  'notfound.h1': 'Desvío: esta ruta no existe',
  'notfound.p': 'Esta calle no está en el mapa. Vuelve al inicio o entra en el panel.',
  'notfound.board': 'Abrir el panel',
  'notfound.home': 'Ir al inicio',
  'land.title': 'Rodek — el turno de entregas en un solo tablero',
  'land.navMain': 'Principal',
  'land.navBoard': 'Panel',
  'land.navApp': 'App',
  'land.navPrivacy': 'Privacidad',
  'land.navLogin': 'Entrar',
  'land.navFooter': 'Pie de página',
  'land.k': 'Despacho de última milla',
  'land.h1a': 'El turno de entregas completo,',
  'land.h1b': 'en un solo tablero.',
  'land.lead':
    'El panel muestra la fila y a cada repartidor en el mapa, en vivo. La app del repartidor confirma la recolección, sigue la ruta y cierra la entrega con el código de 4 dígitos del cliente. Hecho para operaciones pequeñas.',
  'land.ctaBoard': 'Abrir el panel',
  'land.ctaApp': 'Ver la app del repartidor',
  'land.provaAlt':
    'Panel de Rodek con la fila de pedidos, el mapa claro y el detalle de la entrega',
  'land.provaCap': 'Panel en vivo: fila, mapa y detalle en tres zonas.',
  'land.dk': 'La regla real',
  'land.dh': 'La entrega solo se cierra con el código correcto.',
  'land.dp':
    'Prueba interactiva de la regla del dominio: asignación, ruta con ETA y el código de 4 dígitos que se bloquea al tercer intento errado.',
  'land.dSteps': 'Pasos de la entrega de demostración',
  'land.dS1': 'Crear la entrega',
  'land.dS2': 'Asignar el repartidor',
  'land.dS3': 'Recolección confirmada, ruta abierta',
  'land.dS4': 'Código de 4 dígitos en la puerta',
  'land.dS5': 'Entregado, con recibo',
  'land.dE1':
    'El pedido R-2042 entra en la fila con cliente, dirección geocodificada y ventana de 30 minutos.',
  'land.dE2':
    'El repartidor más cercano recibe el pedido; reasignar a última hora avisa el conflicto.',
  'land.dE3':
    'La app confirma la recolección manteniendo el botón. La posición empieza a enviarse solo ahora.',
  'land.dE4':
    'El cliente pasa el código de 4 dígitos. Un código errado cuenta intento; al tercero, el pedido se bloquea.',
  'land.dE5':
    'Código verificado, entrega cerrada. La tarifa se vuelve cobro real y recibo en el historial.',
  'land.dNext': 'Siguiente paso',
  'land.dStart': 'Empezar la demo',
  'land.dReset': 'Reiniciar la demo',
  'land.dCodeLabel': 'Código del cliente (se muestra una vez)',
  'land.dTryLabel': 'Código dado por el cliente',
  'land.dTryBtn': 'Verificar código',
  'land.dErr': 'Código errado. Intento {n} de 3.',
  'land.dLocked':
    'Código bloqueado tras 3 intentos. En el panel, el despacho decide: llamar al cliente, reasignar o cancelar.',
  'land.dDone':
    'Entregado. El recibo queda en el historial con el valor pagado y el tiempo de ruta.',
  'land.dNote':
    'Demostración con la regla real de bloqueo, en la ciudad ficticia de Rota Horizonte.',
  'land.s1k': 'Dos puntas',
  'land.s1h': 'Quien despacha y quien entrega ven la misma entrega.',
  'land.c1k': 'Despacho',
  'land.c1h': 'Panel en vivo',
  'land.c1p':
    'Cuadrícula de tres zonas: fila colapsable a la izquierda, mapa claro al centro y detalle de la entrega bajo demanda a la derecha. Un WebSocket actualiza sin recargar.',
  'land.c1a': 'Abrir el panel',
  'land.c2k': 'Entrega',
  'land.c2h': 'App del repartidor',
  'land.c2p':
    'Una entrega por vez. Ubicación solo entre recolección y entrega, fila sin conexión que no duplica posición y objetivos de toque de 44px.',
  'land.c2a': 'Abrir la app',
  'land.c3k': 'Contrato',
  'land.c3h': 'API y eventos',
  'land.c3p':
    'OpenAPI y WebSocket entre las dos puntas, con posición idempotente y reglas claras para cuando la red cae.',
  'land.c3a': 'Ver la OpenAPI',
  'land.lk': 'Límites honestos',
  'land.lh': 'Lo que Rodek no hace.',
  'land.l1h': 'Sin optimización de ruta',
  'land.l1p': 'La ruta es la línea simple entre recolección y entrega; el mapa dibuja la calle.',
  'land.l2h': 'Un despachante por empresa',
  'land.l2p': 'Una cuenta de despacho, sin roles ni equipos.',
  'land.l3h': 'Proveedores por configuración',
  'land.l3p':
    'Tiles, geocodificación y pago dependen del proveedor que cada instalación configure por variable de entorno.',
  'land.l4h': 'iOS y batería sin números',
  'land.l4p':
    'La compilación de iOS no se ha probado en un dispositivo y el consumo de batería no se ha medido; nada se promete al respecto.',
  'land.pk': 'Privacidad (LGPD)',
  'land.ph': 'Quien entrega sabe cuándo está siendo seguido.',
  'land.p1h': 'Solo durante la ruta',
  'land.p1p': 'Sin pedido en mano, no se envía nada.',
  'land.p2h': 'Aviso siempre visible',
  'land.p2p': 'La app muestra, arriba, que la posición se está compartiendo.',
  'land.p3h': 'Parar sin dar motivo',
  'land.p3p': 'Un toque pausa el envío; el despacho ve la pausa en el equipo.',
  'land.p4h': 'Retención definida por ti',
  'land.p4p': 'El operador elige por cuánto tiempo se guarda el trayecto.',
  'land.pn':
    'La precisión es la del GPS del aparato; Rodek no promete rastreo exacto. La posición no se vende ni se comparte con terceros.',
  'land.fk': 'Preguntas',
  'land.fqh': 'Lo que se suele preguntar.',
  'land.fq1q': '¿Qué mapa usa el panel?',
  'land.fq1a':
    'Tiles raster compatibles con OpenStreetMap, de la fuente configurada en la instalación, con atribución visible. Sin configuración, el panel dibuja una ciudad propia para desarrollo sin conexión.',
  'land.fq2q': '¿Se rastrea al repartidor todo el día?',
  'land.fq2a':
    'No. La posición solo se envía entre la confirmación de la recolección y la entrega, con el uso compartido activado; sin red, la fila del aparato la envía después, sin duplicar.',
  'land.fq3q': '¿Cómo funciona el cobro?',
  'land.fq3a':
    'Mercado Pago o Stripe, configurados por variable de entorno: Pix, tarjeta en hasta 12 cuotas y pago parcial de la tarifa. Sin proveedor configurado, el cobro no aparece.',
  'land.fq4q': '¿Y si el cliente se equivoca en el código?',
  'land.fq4a':
    'Los intentos se cuentan; al tercero, el pedido se bloquea y el despacho decide: llamar al cliente, reasignar o cancelar.',
  'land.fh': 'Abre la fila de hoy.',
  'land.fp': 'Crea la cuenta de tu operación, invita al equipo y despacha el primer pedido.',
  'land.fa': 'Abrir el panel',
  'land.fb': 'Crear cuenta',
  'land.footer':
    'El mapa dibuja los tiles que configures y respeta la política de uso del proveedor; las escenas de esta página son ilustrativas.',
};
