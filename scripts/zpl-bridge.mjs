/**
 * Local print bridge: receives ZPL from the web app and writes it to a network printer on port 9100.
 * Listens on 127.0.0.1 only, accepts one configured browser origin and private printer addresses.
 *
 *   ZPL_BRIDGE_ORIGIN=https://app.example node scripts/zpl-bridge.mjs
 */
import { createServer } from 'node:http';
import { connect, isIPv4 } from 'node:net';
import { pathToFileURL } from 'node:url';

export const BRIDGE_PORT = 9180;
export const PRINTER_PORT = 9100;
export const MAX_BYTES = 512 * 1024;

export function isPrivateIPv4(host) {
  if (!isIPv4(host)) return false;
  const [a, b] = host.split('.').map(Number);
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

function sendToPrinter(host, port, data) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    socket.setTimeout(8000, () => socket.destroy(new Error('timeout')));
    socket.once('error', reject);
    socket.once('connect', () => socket.end(data));
    socket.once('close', (failed) => failed || resolve());
  });
}

function readLimited(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BYTES) chunks.push(chunk);
    });
    request.on('end', () => resolve(size <= MAX_BYTES ? Buffer.concat(chunks) : null));
    request.on('error', reject);
  });
}

export function createBridge({ origin, printerPort = PRINTER_PORT }) {
  return createServer(async (request, response) => {
    const reply = (status, error) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(error ? { error } : { ok: true }));
    };
    // A foreign Host header means a rebound DNS name, not the local user.
    const host = (request.headers.host ?? '').replace(/:\d+$/, '');
    if (host !== '127.0.0.1' && host !== 'localhost') return reply(403, 'forbidden_host');
    if (request.headers.origin !== origin) return reply(403, 'forbidden_origin');
    response.setHeader('access-control-allow-origin', origin);
    response.setHeader('vary', 'origin');
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'access-control-allow-methods': 'POST',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-private-network': 'true',
      });
      return response.end();
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method !== 'POST' || url.pathname !== '/print') return reply(404, 'not_found');
    const printer = url.searchParams.get('printer') ?? '';
    if (!isPrivateIPv4(printer)) return reply(400, 'printer_not_private');
    const body = await readLimited(request);
    if (!body) return reply(413, 'too_large');
    if (!body.toString('utf8').trimStart().startsWith('^XA')) return reply(400, 'not_zpl');
    try {
      await sendToPrinter(printer, printerPort, body);
    } catch {
      return reply(502, 'printer_unreachable');
    }
    return reply(200);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const origin = process.env.ZPL_BRIDGE_ORIGIN;
  if (!origin) {
    console.error('Set ZPL_BRIDGE_ORIGIN to the address of the web app, without a trailing slash.');
    process.exit(1);
  }
  const port = Number(process.env.ZPL_BRIDGE_PORT) || BRIDGE_PORT;
  createBridge({ origin }).listen(port, '127.0.0.1', () => {
    process.stdout.write(`ZPL bridge on http://127.0.0.1:${port} for ${origin}\n`);
  });
}
