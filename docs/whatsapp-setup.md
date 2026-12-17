# Optional WhatsApp notifications

WhatsApp is disabled unless configured. In-app notifications and account activation work
without it. Share buttons that open WhatsApp are separate from automated API delivery.

To enable automatic arrival notices, the installation operator supplies a Meta account,
phone number, approved utility template, and access token for the official Cloud API.
Provider availability, requirements, and charges belong to that operator; consult Meta's
current documentation before enabling delivery.

Set these privately in the API runtime environment:

- `WHATSAPP_PROVIDER=meta`
- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_PHONE_NUMBER_ID` (numeric provider ID, not a telephone number)
- `WHATSAPP_API_VERSION` (explicit supported Graph API version)
- `WHATSAPP_TEMPLATE_VISITOR_ENTERED`
- `WHATSAPP_TEMPLATE_LANGUAGE`

The arrival template uses visitor name, gate name, and time parameters. Residents must
opt in for the bound recipient number. Changing the number requires renewed consent.
Test acceptance and actual delivery to a consenting test recipient, not only a successful
HTTP response. Never commit tokens, screenshots of account dashboards, or recipient data.

Delivery attempts are claimed atomically. Retryable failures may retry; ambiguous outcomes
are marked `UNKNOWN` rather than blindly resent. Operators should inspect aggregate status
and investigate without publishing message payloads. Retention cleanup applies to WhatsApp
records, not all visitor data. Disabling the provider stops new provider delivery.

Implementation: `apps/api/src/notifications/providers/meta-whatsapp-cloud.provider.ts`
and `notifications.service.ts`. For configuration validation see `packages/config/src/env.ts`.
