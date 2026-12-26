# 0003. One origin behind Caddy

**Status:** accepted, 2026-12-26

The web app, the API, its WebSocket and LiveKit signalling are served from one address by Caddy.

- One port to remember, one certificate, issued automatically in production.
- Session cookies are first-party. No CORS.
- `localhost` is a secure context, so the microphone works in development without a certificate.

Audio does not go through Caddy: browsers send it straight to LiveKit over UDP.
