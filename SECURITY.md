# Security

## Report a vulnerability

Email the maintainer privately (do not file a public issue for a working exploit). We will acknowledge the report and ship a fix before any disclosure.

## What this build already does

- Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` when the public URL is HTTPS.
- Login POSTs are rate-limited (10 / 15 minutes / IP).
- Cookie-backed dashboard and `/api/eunlor` mutations require a trusted `Origin` (or a loopback client).
- Personal access tokens and invites are stored as SHA-256 hashes; only a display prefix is kept in metadata.
- Twilio `/twiml`, `/twilio/status`, and `/media-stream` check `X-Twilio-Signature` when `TWILIO_AUTH_TOKEN` is set. Unsigned hooks are accepted only from loopback.
- Scenario ids and media paths must be single safe segments. Transcripts are HTML-escaped.

Auth is required when the process binds a non-loopback address.
