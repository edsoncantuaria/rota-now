/* Password recovery over real SMTP: the Worker talks to a local SMTP double (tests only). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createTestApp, ORIGIN, signUp, type TestApp } from '../helpers/app';
import { createSmtpDouble } from '../helpers/smtp-double';

const SMTP_FROM = 'RotaNow <no-reply@rotanow.test>';

describe('password recovery by SMTP', () => {
  let t: TestApp;
  let port: number;
  let messages: { to: string; data: string }[];

  beforeAll(async () => {
    const double = createSmtpDouble('normal');
    port = await double.listen();
    messages = double.messages;
    t = await createTestApp({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(port),
      SMTP_USER: 'rotanow',
      SMTP_PASS: 'smtp-pass',
      SMTP_FROM,
    });
  });
  afterAll(() => t.dispose());

  it('says e-mail is unavailable when SMTP is not configured', async () => {
    const app = await createTestApp();
    try {
      const account = await signUp(app);
      const res = await call(app, 'POST', '/api/auth/forgot', {
        body: { email: account.email },
        ip: '10.7.0.1',
      });
      expect(res.status).toBe(503);
      expect(res.json).toMatchObject({ error: 'email_unavailable' });
    } finally {
      await app.dispose();
    }
  });

  it('mails a single-use link, never exposing the token to the browser', async () => {
    const account = await signUp(t);
    const res = await call(t, 'POST', '/api/auth/forgot', {
      body: { email: account.email },
      ip: '10.7.1.1',
    });
    expect(res.status).toBe(200);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.to).toBe(account.email);
    expect(messages[0]?.data).toContain(`From: ${SMTP_FROM}`);
    expect(messages[0]?.data).toContain('Content-Type: text/plain; charset=utf-8');
    const body = res.text;
    expect(body).not.toContain('login?reset=');
    const mail = messages[0]?.data ?? '';
    const token = mail.split(`${ORIGIN}/login?reset=`)[1]?.trim() ?? '';
    expect(token).not.toBe('');

    const reset = () =>
      call(t, 'POST', '/api/auth/reset', { body: { token, password: 'brand-new-password' } });
    expect((await reset()).status).toBe(200);
    expect((await reset()).status).toBe(400);
    expect((await call(t, 'GET', '/api/orders', { cookie: account.cookie })).status).toBe(401);
    expect(
      (
        await call(t, 'POST', '/api/auth/login', {
          body: { email: account.email, password: 'brand-new-password' },
          ip: '10.7.1.2',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(t, 'POST', '/api/auth/login', {
          body: { email: account.email, password: 'a-good-password' },
          ip: '10.7.1.3',
        })
      ).status,
    ).toBe(401);
  });

  it('answers ok for an unknown account without sending anything', async () => {
    const res = await call(t, 'POST', '/api/auth/forgot', {
      body: { email: 'nobody@example.com' },
      ip: '10.7.2.1',
    });
    expect(res.status).toBe(200);
    expect(messages).toHaveLength(1);
  });

  it('fails visibly when the SMTP server refuses the message', async () => {
    const failing = createSmtpDouble('fail_rcpt');
    const failingPort = await failing.listen();
    const app = await createTestApp({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(failingPort),
      SMTP_USER: 'rotanow',
      SMTP_PASS: 'smtp-pass',
      SMTP_FROM,
    });
    try {
      const account = await signUp(app);
      const res = await call(app, 'POST', '/api/auth/forgot', {
        body: { email: account.email },
        ip: '10.7.3.1',
      });
      expect(res.status).toBe(503);
      expect(res.json).toMatchObject({ error: 'email_unavailable' });
    } finally {
      await app.dispose();
      failing.server.close();
    }
  });
});

describe('SMTP client against the double', () => {
  it('sends the envelope and the message body', async () => {
    const double = createSmtpDouble('normal');
    const port = await double.listen();
    const { sendOverSmtp } = await import('../../src/lib/smtp');
    try {
      await sendOverSmtp(
        { host: '127.0.0.1', port, user: 'rotanow', pass: 'x', from: SMTP_FROM },
        'ana@example.com',
        'From: ' +
          SMTP_FROM +
          '\r\nTo: ana@example.com\r\nSubject: hi\r\n\r\nline one\r\n.line two\r\n',
      );
      expect(double.messages).toHaveLength(1);
      expect(double.messages[0]?.from).toBe('no-reply@rotanow.test');
      expect(double.messages[0]?.to).toBe('ana@example.com');
      expect(double.messages[0]?.data).toContain('..line two');
    } finally {
      await double.close();
    }
  });

  it('propagates the rejection when authentication fails', async () => {
    const double = createSmtpDouble('reject_auth');
    const port = await double.listen();
    const { sendOverSmtp } = await import('../../src/lib/smtp');
    try {
      await expect(
        sendOverSmtp(
          { host: '127.0.0.1', port, user: 'rotanow', pass: 'wrong', from: SMTP_FROM },
          'ana@example.com',
          'Subject: hi\r\n\r\nhello',
        ),
      ).rejects.toThrow(/SMTP 535/);
    } finally {
      await double.close();
    }
  });
});
