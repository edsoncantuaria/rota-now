import { createServer, type IncomingMessage, type Server } from 'node:http';
import { MP_PORT } from '../playwright.config';

/** Local Mercado Pago double (tests only): payments API, hosted checkout, preapproval.
 * The Worker is pointed at it by MP_PORT (see playwright.config). */
export function startMercadoPagoDouble() {
  const state = {
    status: 'pending',
    amount: 0,
    method: 'pix',
    installments: 1,
    reference: '',
    checkoutUrl: '',
  };
  const server: Server = createServer((request: IncomingMessage, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (c: Buffer) => chunks.push(c));
    request.on('end', () => {
      const body = chunks.length
        ? (JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>)
        : {};
      const json = (data: unknown) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(data));
      };
      if (request.url === '/v1/payments') {
        state.reference = String(body.external_reference ?? '');
        state.amount = Math.round(Number(body.transaction_amount ?? 0) * 100);
        state.method = 'pix';
        state.installments = 1;
        return json({
          id: 'mp-e2e-1',
          status: 'pending',
          point_of_interaction: { transaction_data: { qr_code: '000201E2EPIXRODEK' } },
        });
      }
      if (request.url === '/checkout/preferences') {
        state.reference = String(body.external_reference ?? '');
        state.checkoutUrl = 'https://mp.test/checkout/pref-1';
        return json({ id: 'pref-1', init_point: state.checkoutUrl });
      }
      if (request.url === '/preapproval') {
        state.reference = String(body.external_reference ?? '');
        state.checkoutUrl = 'https://mp.test/subscription/pre-1';
        return json({ id: 'pre-1', init_point: state.checkoutUrl });
      }
      if (request.url === '/v1/payments/mp-e2e-1')
        return json({
          id: 'mp-e2e-1',
          status: state.status,
          external_reference: state.reference,
          transaction_amount: state.amount / 100,
          payment_method_id: state.method === 'pix' ? 'pix' : 'master',
          installments: state.installments,
        });
      response.writeHead(404).end();
    });
  });
  const start = () => new Promise<void>((done) => server.listen(MP_PORT, '127.0.0.1', done));
  const stop = () => new Promise<void>((done) => server.close(() => done()));
  return { state, server, start, stop };
}
