/*
 * Raw TCP to a label printer (port 9100). Only two things ever come back from here: whether the
 * printer took the bytes, and the model name of a Zebra that answers the `~HI` identification.
 */
import { connect } from 'cloudflare:sockets';
import type { PrinterAddress } from '../domain/printer-address';

export const CONNECT_TIMEOUT_MS = 5_000;
const IDENTIFY_TIMEOUT_MS = 1_500;
const REPLY_LIMIT = 256;

function within<T>(job: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([job, guard]).finally(() => clearTimeout(timer));
}

const drop = (socket: Socket): void => {
  void socket.close().catch(() => undefined);
};

async function open({ host, port }: PrinterAddress): Promise<Socket> {
  const socket = connect({ hostname: host, port });
  // Never leaves a rejection unhandled when the connection is dropped on purpose.
  socket.closed?.catch(() => undefined);
  try {
    await within(Promise.resolve(socket.opened), CONNECT_TIMEOUT_MS);
  } catch (error) {
    drop(socket);
    throw error;
  }
  return socket;
}

async function write(socket: Socket, text: string): Promise<void> {
  const writer = socket.writable.getWriter();
  try {
    await writer.write(new TextEncoder().encode(text));
  } finally {
    writer.releaseLock();
  }
}

/** Resolves once the printer took every byte and the connection was closed cleanly. */
export async function sendToPrinter(target: PrinterAddress, zpl: string): Promise<void> {
  const socket = await open(target);
  try {
    await within(
      write(socket, zpl).then(() => socket.writable.close()),
      CONNECT_TIMEOUT_MS,
    );
  } finally {
    drop(socket);
  }
}

/** `~HI` answers `<STX>model,firmware,dpmm,memory<ETX>`; anything else is not a Zebra. */
export function zebraModel(reply: string): string | null {
  // eslint-disable-next-line no-control-regex
  const fields = /\u0002?([^\u0002\u0003\r\n]+)/.exec(reply)?.[1]?.split(',');
  const model = fields?.[0]?.trim() ?? '';
  return fields && fields.length >= 4 && /^[A-Za-z0-9 ._+-]{2,40}$/.test(model) ? model : null;
}

async function readReply(socket: Socket): Promise<string> {
  const reader = socket.readable.getReader();
  const decoder = new TextDecoder();
  const deadline = Date.now() + IDENTIFY_TIMEOUT_MS;
  let reply = '';
  try {
    while (reply.length < REPLY_LIMIT && !reply.includes('\u0003')) {
      const next = await within(reader.read(), Math.max(1, deadline - Date.now()));
      if (next.done) break;
      reply += decoder.decode(next.value as Uint8Array, { stream: true });
    }
  } catch {
    // Silent printers are fine: connected is what was asked.
  } finally {
    reader.releaseLock();
  }
  return reply.slice(0, REPLY_LIMIT);
}

/** Connects and asks who is there. Throws when the address cannot be reached. */
export async function identifyPrinter(target: PrinterAddress): Promise<string | null> {
  const socket = await open(target);
  try {
    await write(socket, '~HI\r\n');
    return zebraModel(await readReply(socket));
  } finally {
    drop(socket);
  }
}
