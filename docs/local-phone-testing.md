# Test on your phone

Complete local setup first. A phone's `localhost` is the phone itself, so it cannot use
the computer's loopback API URL. On a trusted local network, configure `APP_URL`, `API_URL`,
and `NEXT_PUBLIC_API_URL` for origins reachable from the phone, then restart development.
Allow only the required web/API ports through your firewall; database/cache ports stay private.

Browser camera access requires a secure context. Plain HTTP on a LAN address usually
will not provide it. Use an HTTPS development proxy/tunnel you control or an isolated
HTTPS staging instance. Set the actual origins in CORS configuration and verify that
links and cookies work from the phone. Do not publish databases or private outbox paths.

Use synthetic accounts and visitors. A tunnel makes the app reachable beyond your local
machine; keep its URL private and shut it down when finished. For UI-only checks without
a camera, use manual token entry. See [device testing](device-testing.md).
