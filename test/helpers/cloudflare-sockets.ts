/* Stand-in for the `cloudflare:sockets` module on Node: node:net for plain TCP and
 * node:tls for startTls, shaped like the Workers socket (readable/writable streams). */
import { connect as netConnect, type Socket as NodeSocket } from 'node:net';
import { connect as tlsConnect, type TLSSocket } from 'node:tls';

type Stream = { readable: ReadableStream; writable: WritableStream };

/** Same contract as the Workers `opened`: settles when the TCP connection does. */
function opened(socket: NodeSocket | TLSSocket): Promise<void> {
  const state = new Promise<void>((done, fail) => {
    socket.once('connect', () => done());
    socket.once('error', fail);
  });
  state.catch(() => undefined);
  return state;
}

function streams(socket: NodeSocket | TLSSocket): Stream {
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      socket.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
      socket.on('end', () => controller.close());
      socket.on('error', (error) => controller.error(error));
      socket.on('close', () => {
        try {
          controller.close();
        } catch {
          // already closed by end or error
        }
      });
    },
  });
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      return new Promise<void>((done, fail) =>
        socket.write(chunk, (error) => (error ? fail(error) : done())),
      );
    },
    close() {
      return new Promise<void>((done) => socket.end(done));
    },
  });
  return { readable, writable };
}

/** Workers-like socket: `startTls()` upgrades in place, exactly like the real one returns a socket. */
export function connect(
  address: { hostname: string; port: number },
  options: { secureTransport?: 'on' | 'off' | 'starttls'; allowHalfOpen?: boolean } = {},
): Socket & Stream {
  if (options.secureTransport === 'on') {
    const tls = tlsConnect({
      host: address.hostname,
      port: address.port,
      servername: address.hostname,
    });
    return wrap(tls, address.hostname) as Socket & Stream;
  }
  const raw = netConnect({
    host: address.hostname,
    port: address.port,
    allowHalfOpen: options.allowHalfOpen,
  });
  return wrap(raw, address.hostname) as Socket & Stream;
}

function wrap(socket: NodeSocket | TLSSocket, hostname: string): unknown {
  const up = () => {
    const tls = tlsConnect({ socket, servername: hostname });
    tls.once('error', () => socket.destroy());
    return { ...streams(tls), startTls: () => up(), close: async () => void socket.destroy() };
  };
  return {
    ...streams(socket),
    opened: opened(socket),
    startTls: () => up(),
    close: async () => void socket.destroy(),
  };
}
