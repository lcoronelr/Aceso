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
    ).rejects.toThrow('Resend API responded with 422');
  });
  it('does not report malformed success receipts as submitted', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));
    await expect(
      provider.send({ to: 'admin@example.test', templateKey: 'account_activation', payload: {} }),
    ).rejects.toThrow('invalid receipt');
  });
});
