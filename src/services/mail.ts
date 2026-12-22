import { isDemo } from '../demo';
import type { Env } from '../env';
import { sendOverSmtp, type SmtpConfig } from '../lib/smtp';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** The SMTP settings from the environment; null when the e-mail is not configured. */
export function smtpConfig(env: Env): SmtpConfig | null {
  if (isDemo(env)) return null;
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
  return {
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT ?? 587),
    user: env.SMTP_USER ?? '',
    pass: env.SMTP_PASS ?? '',
    from: env.SMTP_FROM,
  };
}

const ASCII = /^[\x20-\x7e]*$/;

/** RFC 2047 encoded-words, so accented subjects survive servers that only take ASCII headers. */
function subjectValue(subject: string): string {
  if (ASCII.test(subject)) return subject;
  return `=?utf-8?Q?${Array.from(subject)
    .map((c) => {
      if (c === ' ') return '_';
      if (ASCII.test(c) && c !== '?' && c !== '=') return c;
      return Array.from(
        new TextEncoder().encode(c),
        (byte) => `=${byte.toString(16).toUpperCase().padStart(2, '0')}`,
      ).join('');
    })
    .join('')}?=`;
}

/** RFC 5322 message: ASCII-safe headers and a UTF-8 plain-text body with CRLF line endings. */
export function buildMessage(config: SmtpConfig, mail: Mail): string {
  const address = /<([^>]+)>/.exec(config.from)?.[1] ?? config.from;
  const host = address.split('@')[1] ?? 'rotanow.local';
  const headers = [
    `From: ${config.from}`,
    `To: ${mail.to}`,
    `Subject: ${subjectValue(mail.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${host}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${mail.text.replace(/\r?\n/g, '\r\n')}`;
}

/** Sends through SMTP. False when it is not configured or the server does not accept the message. */
export async function sendMail(env: Env, mail: Mail): Promise<boolean> {
  const config = smtpConfig(env);
  if (!config) return false;
  try {
    await sendOverSmtp(config, mail.to, buildMessage(config, mail));
    return true;
  } catch (error) {
    console.error('smtp delivery failed:', error instanceof Error ? error.message : error);
    return false;
  }
}
