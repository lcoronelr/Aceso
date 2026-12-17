# Mobile design

The project ships a responsive web interface and install metadata/icons. It does not
ship separate native iOS/Android apps, offline admission, or automatic gate control.
Visitors can use a browser link without installing anything.

Prefer improving the existing workflows first: quick invitation creation, readable passes,
reliable camera recovery, large guard actions, useful errors, and manual fallback.
Use real-device testing before claiming camera support.

A native client can reuse the API, but must preserve session handling, organization/gate
permissions, token confidentiality, and server-authoritative entry decisions. Offline
admission would require a separate design for revocation, replay, device trust, and audit
synchronization; caching a successful scan is not equivalent to authorization.
