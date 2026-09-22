import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResendEmailNotificationProvider } from './resend-email-notification.provider.js';
afterEach(() => vi.unstubAllGlobals());
describe('Resend submission', () => {
  const provider = new ResendEmailNotificationProvider(
    'test-only-key',
    'Acceso <invite@example.test>',
  );
  it('escapes user-controlled HTML and sends an idempotency key', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'email-id' }), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);
    await provider.send({
      to: 'admin@example.test',
      templateKey: 'account_activation',
      idempotencyKey: 'activation/test',
      payload: {
        organizationName: '<img src=x onerror=alert(1)>',
        activationUrl: 'https://app.example.test/activate?token=abc',
      },
    });
    const options = fetcher.mock.calls[0]![1] as RequestInit;
    const body = JSON.parse(options.body as string);
    expect(body.html).not.toContain('<img');
    expect(body.html).toContain('&lt;img');
    expect(options.headers).toMatchObject({ 'Idempotency-Key': 'activation/test' });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });
  it('rejects provider failures without exposing their response body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('sensitive recipient details', { status: 422 })),
    );
    await expect(
      provider.send({ to: 'admin@example.test', templateKey: 'account_activation', payload: {} }),
    ).rejects.toThrow('EMAIL_SUBMISSION_FAILED');
  });
  it('does not report malformed success receipts as submitted', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));
    await expect(
      provider.send({ to: 'admin@example.test', templateKey: 'account_activation', payload: {} }),
    ).rejects.toThrow('invalid receipt');
  });
  it.each([
    [403, 'Acceso <onboarding@resend.dev>', 'EMAIL_TEST_SENDER_RESTRICTED'],
    [403, 'Acceso <invite@example.test>', 'EMAIL_PROVIDER_ACCESS_DENIED'],
    [401, 'Acceso <invite@example.test>', 'EMAIL_PROVIDER_ACCESS_DENIED'],
    [429, 'Acceso <invite@example.test>', 'EMAIL_RATE_LIMITED'],
  ])('classifies status %s without exposing the response body', async (status, from, code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('private-recipient@example.test', { status })),
    );
    const sender = new ResendEmailNotificationProvider('test-only-key', from);
    await expect(
      sender.send({ to: 'recipient@example.test', templateKey: 'account_activation', payload: {} }),
    ).rejects.toMatchObject({ message: code, code });
  });
});
