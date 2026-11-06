import { describe, expect, it, vi } from 'vitest';
import { MetaWhatsAppCloudProvider } from './meta-whatsapp-cloud.provider.js';
import { WhatsAppDeliveryError } from './whatsapp-notification-provider.interface.js';

const TOKEN = 'test-access-token-value';

function provider(response: Response | Error) {
  const fetchImpl = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  return {
    fetchImpl,
    provider: new MetaWhatsAppCloudProvider({
      accessToken: TOKEN,
      phoneNumberId: '123456789',
      apiVersion: 'v23.0',
      templates: { visitor_entered: 'llegada_visita' },
      language: 'es',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  };
}

const message = {
  toPhoneE164: '+50588881234',
  templateKey: 'visitor_entered' as const,
  parameters: ['Ana', 'Entrada Principal', '3:15 p. m.'],
};

async function failure(response: Response | Error): Promise<WhatsAppDeliveryError> {
  const error = await provider(response)
    .provider.send(message)
    .catch((e: unknown) => e);
  expect(error).toBeInstanceOf(WhatsAppDeliveryError);
  return error as WhatsAppDeliveryError;
}

const metaError = (code: number, status = 400) =>
  new Response(JSON.stringify({ error: { code, message: 'details' } }), { status });

function networkError(name: string, code?: string) {
  const error = new TypeError('fetch failed') as TypeError & { cause?: unknown };
  error.name = name;
  if (code) error.cause = { code };
  return error;
}

describe('MetaWhatsAppCloudProvider', () => {
  it('sends an approved template and returns the accepted message id', async () => {
    const { provider: whatsapp, fetchImpl } = provider(
      new Response(
        JSON.stringify({ messages: [{ id: 'wamid.abc', message_status: 'accepted' }] }),
        { status: 200 },
      ),
    );

    await expect(whatsapp.send(message)).resolves.toEqual({ providerMessageId: 'wamid.abc' });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v23.0/123456789/messages');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(init.body as string)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '50588881234',
      type: 'template',
      template: {
        name: 'llegada_visita',
        language: { code: 'es' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Ana' },
              { type: 'text', text: 'Entrada Principal' },
              { type: 'text', text: '3:15 p. m.' },
            ],
          },
        ],
      },
    });
  });

  it('treats an accepted response without an id as accepted, not as a failure', async () => {
    await expect(
      provider(new Response('{}', { status: 200 })).provider.send(message),
    ).resolves.toEqual({ providerMessageId: null });
  });

  it('classifies Meta rate-limit and service errors as retryable rejections', async () => {
    for (const code of [130429, 131056, 131000, 131016, 133004, 4, 80007]) {
      expect(await failure(metaError(code))).toMatchObject({
        code: `META_${code}`,
        kind: 'retryable',
      });
    }
  });

  it('classifies recipient, template, permission, and token errors as permanent', async () => {
    for (const [code, status] of [
      [131026, 400],
      [132001, 404],
      [100, 400],
      [190, 401],
      [10, 403],
      [368, 400],
    ] as const) {
      expect(await failure(metaError(code, status))).toMatchObject({ kind: 'permanent' });
    }
  });

  it('treats a 429 without a Meta body as a retryable rejection', async () => {
    expect(await failure(new Response('slow down', { status: 429 }))).toMatchObject({
      code: 'HTTP_429',
      kind: 'retryable',
    });
  });

  it('treats a gateway 5xx without a Meta error as ambiguous: it may have been accepted', async () => {
    expect(await failure(new Response('<html>504</html>', { status: 504 }))).toMatchObject({
      code: 'HTTP_504',
      kind: 'ambiguous',
    });
  });

  it('treats a timeout or a dropped connection as ambiguous', async () => {
    expect(await failure(networkError('TimeoutError'))).toMatchObject({
      code: 'TIMEOUT',
      kind: 'ambiguous',
    });
    expect(await failure(networkError('TypeError', 'ECONNRESET'))).toMatchObject({
      code: 'CONNECTION_LOST',
      kind: 'ambiguous',
    });
  });

  it('retries failures that happen before the request leaves (refused, DNS)', async () => {
    expect(await failure(networkError('TypeError', 'ECONNREFUSED'))).toMatchObject({
      code: 'NETWORK_ECONNREFUSED',
      kind: 'retryable',
    });
    expect(await failure(networkError('TypeError', 'ENOTFOUND'))).toMatchObject({
      kind: 'retryable',
    });
  });

  it('never puts the token, number, or provider message in the error', async () => {
    const error = await failure(
      new Response(
        JSON.stringify({ error: { code: 131026, message: `bad ${TOKEN} 50588881234` } }),
        { status: 400 },
      ),
    );
    expect(`${error.message} ${error.code} ${error.stack}`).not.toMatch(
      /test-access-token|5058888/,
    );
  });
});
