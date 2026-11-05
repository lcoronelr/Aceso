# WhatsApp arrival notices: setup

Status: **implemented, disabled until configured.** The adapter, consent
flow, retries, and tests exist; no real message has been sent, because
that needs the credentials and approved template below. Until then
residents see "not available yet" and keep getting in-app notices.

Only Meta's official **WhatsApp Business Platform Cloud API** is used. No
unofficial clients, scraping, or browser automation.

## What residents get

- One message when a guard confirms their visitor's entry ("visitor
  arrived"), nothing else.
- Opt-in only, in **Notificaciones → Avisos de llegada por WhatsApp**: a
  number in international format and a consent checkbox naming the sender
  (Acceso). The API stores when they consented and which wording
  (`whatsappConsentAt`, `whatsappConsentVersion`). Turning it off stops
  pending retries immediately.
- The entry is recorded no matter what happens to the message. Sending runs
  after the guard's confirmation responds.

## Delivery behavior

|                      |                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Outbox               | One `notifications` row per arrival with `channel = WHATSAPP` (the phone number is not stored in it)                                                   |
| Duplicate protection | Only the request that recorded the entry queues it; each attempt is claimed atomically, so several workers or instances never send twice               |
| Retries              | Up to 3 attempts (30 s, then 2 min backoff) for network errors, HTTP 429/5xx; none for permanent errors (invalid number, template rejected, bad token) |
| Timeliness           | Abandoned 30 minutes after the arrival (`failureCode = EXPIRED`)                                                                                       |
| Retention            | WhatsApp rows deleted after 30 days; the in-app notice is the resident's record                                                                        |
| Logs                 | Notification id and an error code only (`META_131026`, `HTTP_429`, `NETWORK`); never the number, token, visitor name, or Meta's response body          |
| Status               | `status` / `failureCode` / `attemptCount` on each row; see "Pilot measurements" in docs/operations.md                                                  |

## Activation checklist

Requires the business owner (accounts and billing are theirs), not a
developer.

1. **Meta Business portfolio** for the operator of Acceso, verified
   (business verification in Meta Business Settings).
2. **WhatsApp Business Account (WABA)** and a **phone number** dedicated to
   it (a number already used in the WhatsApp or WhatsApp Business app must
   be migrated or a new one used). Note the **phone number ID** (numeric,
   from WhatsApp Manager → API setup), not the number itself.
3. **Payment method** on the WABA (business-initiated templates are billed;
   see costs below).
4. **Permanent access token**: create a system user in Business Settings,
   give it the WhatsApp app and the WABA with `whatsapp_business_messaging`
   permission, generate a token. Store it only in Railway's API service
   variables.
5. **Message template** (WhatsApp Manager → Message templates), category
   **Utility**, language Spanish (`es`, or the exact code you choose), for
   example name `llegada_visita`, body:

   ```
   Tu visita {{1}} ingresó por {{2}} a las {{3}}.
   ```

   `{{1}}` visitor name, `{{2}}` gate name, `{{3}}` local time; the API
   always sends exactly these three body parameters. Wait for approval.

6. **Privacy and terms text**: the resident terms (`apps/web/src/legal/`)
   do not yet mention WhatsApp delivery of arrival notices. Have counsel
   add it (processor: Meta; data: phone number, visitor name, gate, time)
   and bump the version identifiers before enabling.
7. **Railway, API service variables**, then redeploy:

   ```
   WHATSAPP_PROVIDER=meta
   WHATSAPP_ACCESS_TOKEN=<system user token>
   WHATSAPP_PHONE_NUMBER_ID=<numeric id>
   WHATSAPP_API_VERSION=<Graph API version, e.g. v23.0; check Meta's WhatsApp changelog>
   WHATSAPP_TEMPLATE_VISITOR_ENTERED=llegada_visita
   WHATSAPP_TEMPLATE_LANGUAGE=es
   ```

   The API refuses to boot if any is missing or the phone number ID is not
   numeric.

8. **Real end-to-end test** before telling residents: opt in with your own
   phone, have a guard confirm a test visitor's entry, confirm the message
   arrives, then check the row: `status = SENT`. Also try a non-WhatsApp
   number and confirm `FAILED` / `META_131026` with no retries.

Only after step 8 succeeds may the feature be described as working.

## Messaging costs (separate from Acceso subscription pricing)

Meta bills the WhatsApp Business Account directly, **per delivered
template message**, at a rate set by the recipient's country and the
message category ([Meta pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)).
Arrival notices are **Utility** templates. Nicaragua is not a standalone
rate-card market; it falls under Meta's regional Latin America rate. Check
the current rate card (it changes, with volume tiers) before quoting.

Planning formula: `monthly cost ≈ opted-in arrivals per month × utility
rate for the recipients' market`. A community with 30 arrivals a day and
half its residents opted in sends about 450 messages a month. Keep this
cost out of the per-community subscription price, or pass it through
explicitly; it scales with traffic, not with homes.

## Sources

- [Cloud API messages reference](https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages/)
- [Template fundamentals](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview)
- [Getting opt-in](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in):
  state clearly that the person is opting in, name the business, comply with law
- [Error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes)
- [Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
- [Changelog](https://developers.facebook.com/documentation/business-messaging/whatsapp/changelog) (API versions)
