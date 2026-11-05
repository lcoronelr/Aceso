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

describe('MetaWhatsAppCloudProvider', () => {
  it('sends an approved template to the Cloud API messages endpoint', async () => {
    const { provider: whatsapp, fetchImpl } = provider(
      new Response(JSON.stringify({ messages: [{ id: 'wamid.x' }] }), { status: 200 }),
    );

    await whatsapp.send(message);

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

  it('classifies a recipient that cannot receive messages as permanent', async () => {
    const error = await failure(
      new Response(JSON.stringify({ error: { code: 131026, message: 'Undeliverable +505...' } }), {
        status: 400,
      }),
    );
    expect(error).toMatchObject({ code: 'META_131026', retryable: false });
  });

  it('treats rate limits, server errors, and network failures as retryable', async () => {
    expect(await failure(new Response('{}', { status: 429 }))).toMatchObject({
      code: 'HTTP_429',
      retryable: true,
    });
    expect(await failure(new Response('oops', { status: 503 }))).toMatchObject({
      code: 'HTTP_503',
      retryable: true,
    });
    expect(await failure(new TypeError('fetch failed'))).toMatchObject({
      code: 'NETWORK',
      retryable: true,
    });
  });

  it('does not retry an invalid or expired access token', async () => {
    const error = await failure(
      new Response(JSON.stringify({ error: { code: 190 } }), { status: 401 }),
    );
    expect(error).toMatchObject({ code: 'META_190', retryable: false });
  });

  it('never puts the token, number, or provider message in the error', async () => {
    const error = await failure(
      new Response(
        JSON.stringify({ error: { code: 131026, message: `bad ${TOKEN} 50588881234` } }),
        {
          status: 400,
        },
      ),
    );
    expect(`${error.message} ${error.code} ${error.stack}`).not.toMatch(
      /test-access-token|5058888/,
    );
  });
});
