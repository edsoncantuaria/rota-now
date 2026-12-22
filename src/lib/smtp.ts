/* Minimal SMTP client for one plain-text message per connection, over outbound TCP
 * (cloudflare:sockets). Speaks EHLO, STARTTLS when the server offers it (port 465 opens
 * straight into TLS), AUTH PLAIN when credentials are set, then MAIL FROM/RCPT TO/DATA. */
import { connect } from 'cloudflare:sockets';

const COMMAND_TIMEOUT_MS = 15_000;

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

interface Reply {
  code: number;
  lines: string[];
}

/** Reads replies off the stream. The final line of a reply has a space after the 3-digit code. */
class Replies {
  private buffer = '';

  constructor(
    private reader: ReadableStreamDefaultReader<Uint8Array>,
    private socket: Socket,
  ) {}

  private async fill(deadline: number): Promise<void> {
    const next = await withDeadline(this.reader.read(), deadline, this.socket);
    if (next.done) throw new Error('connection closed by the SMTP server');
    this.buffer += new TextDecoder().decode(next.value);
  }

  async read(deadline: number): Promise<Reply> {
    const lines: string[] = [];
    for (;;) {
      let cut = this.buffer.indexOf('\r\n');
      while (cut === -1) {
        await this.fill(deadline);
        cut = this.buffer.indexOf('\r\n');
      }
      const line = this.buffer.slice(0, cut);
      this.buffer = this.buffer.slice(cut + 2);
      if (/^\d{3} /.test(line)) {
        lines.push(line.slice(4));
        return { code: Number(line.slice(0, 3)), lines };
      }
      if (!/^\d{3}-/.test(line)) throw new Error(`unexpected SMTP reply: ${line}`);
      lines.push(line.slice(4));
    }
  }
}

class Writer {
  constructor(private socket: Socket) {}

  async write(text: string): Promise<void> {
    const writer = this.socket.writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(text));
    } finally {
      writer.releaseLock();
    }
  }
}

function withDeadline<T>(job: Promise<T>, at: number, socket: Socket): Promise<T> {
  const left = at - Date.now();
  if (left <= 0) {
    socket.close();
    return Promise.reject(new Error('SMTP timed out'));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<never>((_, stop) => {
    timer = setTimeout(() => {
      socket.close();
      stop(new Error('SMTP timed out'));
    }, left);
  });
  return Promise.race([job, guard]).finally(() => clearTimeout(timer));
}

function ehloName(from: string): string {
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from;
  return address.split('@')[1] ?? 'rotanow.local';
}

function capabilities(reply: Reply): Set<string> {
  const words = new Set<string>();
  for (const line of reply.lines)
    for (const word of line.toUpperCase().split(/\s+/)) words.add(word);
  return words;
}

/** Sends one message. Throws with the reason when the exchange fails or the server refuses it. */
export async function sendOverSmtp(config: SmtpConfig, to: string, message: string): Promise<void> {
  const secure = config.port === 465;
  let socket = connect(
    { hostname: config.host, port: config.port },
    { secureTransport: secure ? 'on' : 'starttls', allowHalfOpen: false },
  );
  const deadline = Date.now() + COMMAND_TIMEOUT_MS;
  let replies = new Replies(socket.readable.getReader(), socket);
  let writer = new Writer(socket);

  const command = async (line: string, expect: number[]): Promise<Reply> => {
    await withDeadline(writer.write(`${line}\r\n`), deadline, socket);
    const reply = await replies.read(deadline);
    if (!expect.includes(reply.code))
      throw new Error(`SMTP ${reply.code} after ${line.split(' ')[0]}`);
    return reply;
  };

  const close = () => socket.close();
  try {
    const greeting = await replies.read(deadline);
    if (greeting.code !== 220) throw new Error(`SMTP ${greeting.code} on greeting`);
    const name = ehloName(config.from);
    const hello = await command(`EHLO ${name}`, [250]);
    const caps = capabilities(hello);
    if (!secure && caps.has('STARTTLS')) {
      await command('STARTTLS', [220]);
      socket = socket.startTls({ expectedServerHostname: config.host });
      replies = new Replies(socket.readable.getReader(), socket);
      writer = new Writer(socket);
      await command(`EHLO ${name}`, [250]);
    }
    if (config.user) {
      const proof = btoa(`\0${config.user}\0${config.pass}`);
      await command(`AUTH PLAIN ${proof}`, [235]);
    }
    const from = /<([^>]+)>/.exec(config.from)?.[1] ?? config.from;
    await command(`MAIL FROM:<${from}>`, [250]);
    await command(`RCPT TO:<${to}>`, [250]);
    await command('DATA', [354]);
    const stuffed = message
      .split('\r\n')
      .map((line) => (line.startsWith('.') ? `.${line}` : line))
      .join('\r\n');
    await withDeadline(writer.write(`${stuffed}\r\n.`), deadline, socket);
    await command('', [250]);
    await command('QUIT', [221]);
  } catch (error) {
    close();
    throw error;
  }
  close();
}
