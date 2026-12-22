/* A tiny SMTP double for tests: records every accepted message. Speaks just enough of the
 * protocol for src/lib/smtp.ts — greeting, EHLO (no STARTTLS advertised), AUTH PLAIN, DATA. */
import { createServer, type Server, type Socket as NodeSocket } from 'node:net';

export interface ReceivedMail {
  from: string;
  to: string;
  data: string;
}

type FailMode = 'normal' | 'fail_rcpt' | 'reject_auth' | 'hangup';

/** Creates the server. `listen(port)` binds on `port` (0 picks a free one) and returns the port. */
export function createSmtpDouble(mode: FailMode = 'normal'): {
  server: Server;
  messages: ReceivedMail[];
  listen: (port?: number) => Promise<number>;
  close: () => Promise<void>;
} {
  const messages: ReceivedMail[] = [];
  let envelope = { from: '', to: [] as string[] };
  let body: string[] = [];
  let collecting = false;

  const reset = () => {
    envelope = { from: '', to: [] };
    body = [];
    collecting = false;
  };

  const server = createServer((socket: NodeSocket) => {
    let buffer = '';
    socket.write('220 smtp-double.test ESMTP ready\r\n');
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        const cut = buffer.indexOf('\r\n');
        if (cut === -1) return;
        const line = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        if (collecting) {
          if (line === '.') {
            messages.push({
              from: envelope.from,
              to: envelope.to[0] ?? '',
              data: body.join('\r\n'),
            });
            reset();
            socket.write('250 accepted\r\n');
          } else body.push(line);
          continue;
        }
        if (line.startsWith('EHLO')) {
          socket.write('250-smtp-double.test greets you\r\n250-AUTH PLAIN\r\n250 OK\r\n');
        } else if (line.startsWith('AUTH PLAIN')) {
          const ok = mode !== 'reject_auth';
          socket.write(ok ? '235 ok\r\n' : '535 bad credentials\r\n');
        } else if (line.startsWith('MAIL FROM:')) {
          envelope.from = line.slice(10).trim().replace(/[<>]/g, '');
          socket.write('250 ok\r\n');
        } else if (line.startsWith('RCPT TO:')) {
          if (mode === 'fail_rcpt') socket.write('550 no such user\r\n');
          else {
            envelope.to.push(line.slice(8).trim().replace(/[<>]/g, ''));
            socket.write('250 ok\r\n');
          }
        } else if (line === 'DATA') {
          collecting = true;
          socket.write('354 go ahead\r\n');
        } else if (line === 'QUIT') {
          socket.write('221 bye\r\n');
          socket.end();
        } else if (line === 'RSET') {
          reset();
          socket.write('250 ok\r\n');
        }
      }
    });
    socket.on('error', () => socket.destroy());
    if (mode === 'hangup') setImmediate(() => socket.destroy());
  });

  const listen = (port = 0) =>
    new Promise<number>((done) => {
      server.listen(port, '127.0.0.1', () => {
        const address = server.address();
        done(typeof address === 'object' && address ? address.port : 0);
      });
    });
  const close = () =>
    new Promise<void>((done) => {
      server.close(() => done());
    });
  return { server, messages, listen, close };
}
