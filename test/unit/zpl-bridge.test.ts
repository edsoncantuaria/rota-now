import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_BYTES, createBridge, isPrivateIPv4 } from '../../scripts/zpl-bridge.mjs';

const ORIGIN = 'https://app.test';
const received: string[] = [];
let printer: Server;
let bridge: ReturnType<typeof createBridge>;
let base = '';

const listen = (server: Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
  );

beforeAll(async () => {
  printer = createServer((socket) => {
    let data = '';
    socket.on('data', (chunk) => (data += chunk.toString('utf8')));
    socket.on('end', () => received.push(data));
  });
  bridge = createBridge({ origin: ORIGIN, printerPort: await listen(printer) });
  base = `http://127.0.0.1:${await listen(bridge)}`;
});

afterAll(() => {
  bridge.close();
  printer.close();
});

const print = (body: string, printerHost = '127.0.0.1', origin = ORIGIN) =>
  fetch(`${base}/print?printer=${printerHost}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'text/plain' },
    body,
  });

describe('ZPL print bridge', () => {
  it('accepts only private IPv4 printers', () => {
    for (const host of ['10.0.0.9', '172.16.4.1', '172.31.255.1', '192.168.1.50'])
      expect(isPrivateIPv4(host)).toBe(true);
    for (const host of ['8.8.8.8', '172.32.0.1', 'printer.local', '::1', ''])
      expect(isPrivateIPv4(host)).toBe(false);
  });

  it('forwards the label bytes to the printer', async () => {
    const response = await print('^XA^FO10,10^FDok^FS^XZ');
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    await expect.poll(() => received).toEqual(['^XA^FO10,10^FDok^FS^XZ']);
  });

  it('refuses other origins, public addresses and anything that is not ZPL', async () => {
    expect((await print('^XA^XZ', '127.0.0.1', 'https://other.test')).status).toBe(403);
    expect((await print('^XA^XZ', '93.184.216.34')).status).toBe(400);
    expect((await print('GET / HTTP/1.1')).status).toBe(400);
    expect((await print(`^XA${'a'.repeat(MAX_BYTES)}`)).status).toBe(413);
    expect(received).toHaveLength(1);
  });
});
