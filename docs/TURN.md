# FarView TURN

FarView relays WebRTC media only when a direct path fails. The app never ships a
long-lived TURN password. Instead, an authenticated client asks the Worker for
short-lived coturn REST credentials.

## 1. How credentials work

FarView supports two issuance backends:

1. **Cloudflare Realtime TURN** (recommended when you do not run coturn):
   the Worker calls Cloudflare's credential API with a server-only TURN key.
2. **coturn** with `use-auth-secret`: the Worker signs credentials locally.

The app never ships a long-lived TURN password. Instead, an authenticated
client asks the Worker for short-lived credentials.

### Cloudflare Realtime TURN

Create a TURN key in the Cloudflare dashboard (Realtime > TURN Server) or with
`npx cf realtime turn keys create --name production`. Save the key id and
secret, then store them on the Worker:

```bash
cd server
npx wrangler secret put TURN_KEY_ID
npx wrangler secret put TURN_KEY_API_TOKEN
npx wrangler deploy
```

`TURN_API_TOKEN` is accepted as an alias for `TURN_KEY_API_TOKEN`.

When both are set, the Worker calls
`POST https://rtc.live.cloudflare.com/v1/turn/keys/<key>/credentials/generate-ice-servers`
and returns only the credentialed TURN entry (STUN-only and port 53 URLs are
dropped). `TURN_URLS` / `TURN_SHARED_SECRET` are then ignored. No client-side
changes are needed: the app already requests `/turn-credentials` on every
session rebuild.

Verify:

```bash
curl -i https://<worker>/turn-credentials
# 401/503 without a valid token; with a signed-in token:
# {"iceServers":[{"urls":["turn:turn.cloudflare.com:3478?transport=udp", ...],
#                 "username":"...","credential":"..."}],"expiresAt":...}
```

### coturn

`server/src/turn.ts` implements the coturn `use-auth-secret` scheme:

```text
username   = "<unix-expiry>:<random-id>"
credential = base64(HMAC-SHA1(static-auth-secret, username))
```

- TTL defaults to 600 seconds and is clamped to 60–3600 seconds.
- `GET` and `POST /turn-credentials` both return:

```json
{
  "iceServers": [
    {
      "urls": ["turn:turn.example.com:3478?transport=udp"],
      "username": "1800000600:AbCdEfGhIjKlMnOp",
      "credential": "base64-hmac"
    }
  ],
  "expiresAt": 1800000600000
}
```

- Authentication uses the normal FarView auth context: a Supabase access token
  for viewers or a device token for cameras.
- Rate limit: 120 requests per hour per account/devices with the existing
  `bump_rate_limit` RPC. Exceeding it returns HTTP 429.
- Missing configuration returns 503 `turn-unavailable`.
- The app caches credentials until 60 seconds before `expiresAt` and refreshes
  them while camera mode is running.

## 2. coturn configuration

Install coturn on a host with a public IP and open these ports:

| Port | Protocol | Purpose |
|---|---|---|
| 3478 | UDP/TCP | STUN/TURN |
| 5349 | TCP/TLS | TURN over TLS |
| 49152–65535 | UDP | relay allocation range |

`/etc/turnserver.conf`:

```ini
listening-port=3478
tls-listening-port=5349
fingerprint
lt-cred-mech
use-auth-secret
static-auth-secret=CHANGE_ME_LONG_RANDOM_SECRET

realm=turn.example.com
server-name=turn.example.com

# Public IP of the relay
external-ip=203.0.113.10

# TLS (recommended for restrictive networks)
cert=/etc/letsencrypt/live/turn.example.com/fullchain.pem
pkey=/etc/letsencrypt/live/turn.example.com/privkey.pem

# Keep logs free of credentials
no-cli
no-tlsv1
no-tlsv1_1
log-file=/var/log/turnserver/turnserver.log
simple-log

# Optional: limit abuse
max-bps=1000000
user-quota=12
total-quota=1200
```

Use the same secret in the Worker:

```bash
cd server
npx wrangler secret put TURN_SHARED_SECRET
# paste the value of static-auth-secret
```

`TURN_URLS` and `TURN_TTL_SECONDS` can be normal vars in `server/wrangler.jsonc`
or set with `wrangler secret`/dashboard. Example:

```jsonc
"vars": {
  "TURN_URLS": "turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp",
  "TURN_TTL_SECONDS": "600"
}
```

Deploy:

```bash
cd server
npx wrangler deploy
```

## 3. Verify

### Endpoint

```bash
# Unauthenticated requests must fail
curl -i https://farview-signaling.example.workers.dev/turn-credentials

# Authenticated request (use a short-lived Supabase access token)
curl -s -X POST \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  https://farview-signaling.example.workers.dev/turn-credentials | jq
```

Check that:

- `username` starts with a Unix timestamp about `now + TTL` followed by `:`.
- `credential` is base64 and changes on every request.
- `expiresAt` matches the username prefix × 1000.

### TURN server

```bash
turnutils_uclient -u "$USERNAME" -w "$CREDENTIAL" \
  -p 3478 -n 4 -m 1 -y turn.example.com
```

Or use the app: Settings → ICE / TURN → **Force relay**, connect, and confirm
Diagnostics shows `relay`.

### Expiry

Set `TURN_TTL_SECONDS=60` on staging, connect with Force relay, wait one minute,
disconnect and reconnect. The reconnect must fetch fresh credentials and
succeed. Restore the production TTL afterwards.

## 4. Operations

- Monitor relay bandwidth and egress in the TURN provider/host. Set budget
  alerts based on expected viewer-minutes.
- Keep `total-quota` / `user-quota` set so a single account cannot exhaust the
  relay.
- TURN sees connection metadata (IPs, ports, timing, volume) but not decrypted
  media; mention this in the privacy policy (already included).
- Prefer `turns:` on 5349 for networks that block UDP; include both URLs in
  `TURN_URLS` so ICE can choose.
- Rotate `static-auth-secret` by updating coturn and the Worker together.
  Existing credentials remain valid until their TTL expires.
- If the Worker cannot reach Supabase, `/turn-credentials` returns 503 and the
  app falls back to STUN only. Direct connections still work; restrictive NATs
  will fail with a visible warning.
