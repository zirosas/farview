# FarView operations

Runbook for the Cloudflare Worker, Supabase project, TURN relay and public
pages. Record the actual project IDs, regions and owners in your private ops
notes; do not commit secrets here.

## 1. Production topology

| Component | Purpose | Configuration |
|---|---|---|
| Cloudflare Worker `farview-signaling` | WebSocket signaling, pairing/device API, account deletion, TURN credentials | `server/wrangler.jsonc` + `wrangler secret` |
| Durable Object per camera ID | Room state, heartbeat, session limit | `server/src/room.ts` |
| Supabase project | Auth + Postgres + RLS | `supabase/migrations/` |
| coturn | Media relay | `docs/TURN.md` |
| `site/` static pages | Privacy policy + web account deletion | `site/README.md` |
| Google Play | Distribution, crash/ANR reports | Play Console |

## 2. Deploy checklist

### Supabase

- [ ] Apply every migration in `supabase/migrations/` in order.
- [ ] Confirm RLS is enabled on all app tables and policies match the app flows.
- [ ] Set the Auth site URL and allowed redirect URLs for the production domain.
- [ ] Configure custom SMTP (or accept Supabase's low-volume defaults) and verify
      confirmation/reset emails.
- [ ] Enable leaked-password protection and a sensible minimum password length.
- [ ] Copy the project URL, anon key and service role key into the Worker secrets.

### Worker

```bash
cd server
npm ci
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put SUPABASE_ANON_KEY
# optional: SUPABASE_JWT_SECRET, PAIRING_SECRET
# TURN: prefer Cloudflare Realtime (see docs/TURN.md)
npx wrangler secret put TURN_KEY_ID
npx wrangler secret put TURN_KEY_API_TOKEN
# TURN_API_TOKEN is accepted as an alias for TURN_KEY_API_TOKEN.
# ...or self-hosted coturn instead:
# npx wrangler secret put TURN_SHARED_SECRET
npx wrangler deploy
```

- [ ] `TURN_TTL_SECONDS` is set in `wrangler.jsonc` (coturn also needs `TURN_URLS`).
- [ ] `SESSION_MAX_MS` and `HEARTBEAT_TIMEOUT_MS` match the product decision.
- [ ] A signed-in test user gets `200` from `/turn-credentials`.
- [ ] An unauthenticated request gets `401`.
- [ ] `DELETE /account` deletes a throwaway account and closes its room.

### TURN

See `docs/TURN.md`. Confirm the relay is reachable on UDP 3478 and TCP 5349 and
that Force relay produces a `relay` candidate pair.

### Public pages

```bash
npm run site:build
```

Deploy `site/` to GitHub Pages (`.github/workflows/pages.yml`) or any static
host. Verify:

- [ ] Privacy policy URL loads over HTTPS.
- [ ] Account-deletion page signs in and deletes a test account.
- [ ] `site/config.js` contains only the Supabase URL, anon key, Worker URL and
      support email.

### App

- [ ] `npm run release:check`
- [ ] `npm run bundle`
- [ ] Upload the AAB to internal testing.
- [ ] Run the release tests in `docs/TEST_PLAN.md` (T20–T22 at minimum, plus the
      device matrix).

## 3. Monitoring and alerts

### Cloudflare

- Workers → `farview-signaling` → Metrics: watch requests, errors (5xx), CPU time
  and Durable Object errors.
- Enable Workers Logs / Logpush and keep retention short (for example 7–14 days).
- Alert on:
  - 5xx rate above 1–2% for 5 minutes,
  - Worker error count spike,
  - Durable Object exceptions,
  - unusual request volume (possible pairing/token abuse).

### Supabase

- Database → Logs: watch connection errors, slow queries and auth errors.
- Auth → Logs: sign-in failures, email delivery failures, unusual sign-up spikes.
- Set a project spend cap and a billing alert.
- Review `bump_rate_limit` counters for pairing, auth and TURN endpoints.

### TURN

- Track active allocations, relay egress and peak concurrent sessions.
- Alert on egress above the expected monthly budget or on allocation failures.
- Keep `user-quota` / `total-quota` low enough to contain abuse.

### Play Console

- Enable email notifications for crashes, ANRs, pre-launch reports and policy
  warnings.
- Review Android vitals weekly during staged rollout.

## 4. Rate limits and abuse controls

| Surface | Control |
|---|---|
| Pairing claim | Hashed codes, attempt limits, 5-minute expiry |
| Sign-in / sign-up | Supabase Auth limits + Worker rate limits |
| TURN credentials | Bearer auth, 120 requests/hour/account, TTL ≤ 1 hour |
| Signaling | Auth before join, one camera + one viewer per room |
| Account deletion | Requires a valid access token |

Tune limits in `server/src/pairing.ts` and `server/src/turn.ts`. Record changes in
the release notes because they affect support load.

## 5. Logging and data handling

- Never log Supabase service keys, device tokens, pairing codes, TURN
  credentials or full access tokens.
- Pairing codes and device tokens are stored as hashes; logs should include only
  IDs and outcomes.
- Client diagnostics stay on the phone; users may share them manually. Treat
  shared logs as personal data and delete them after resolving the ticket.
- Keep Worker/provider logs for 7–14 days unless an incident requires longer.
- Backups: enable Supabase daily backups (or PITR on a paid plan) and record the
  restore procedure. Test a restore into a staging project at least quarterly.
- Deleted-account data may persist in encrypted backups until backup rotation
  (state up to 30 days in the privacy policy).

## 6. Incident response

1. **Classify:** outage, security/privacy, abuse, or billing.
2. **Contain:**
   - Outage: roll back the Worker (`npx wrangler rollback`), disable a bad
     feature flag, or scale TURN.
   - Credential leak: rotate `TURN_SHARED_SECRET`, `PAIRING_SECRET` and Supabase
     keys as applicable; old TURN credentials expire within the TTL.
   - Abuse: lower rate limits, block the account/source, tighten TURN quotas.
3. **Communicate:** status note to affected users and, for privacy incidents,
   follow the applicable breach-notification timeline.
4. **Recover:** deploy the fix, verify `/turn-credentials`, pairing and a live
   stream on two phones.
5. **Review:** write a short post-incident note with timeline, impact, root cause
   and follow-up owners.

## 7. Release and rollback

- Use staged rollout in Play Console (for example 5% → 20% → 50% → 100%).
- Pause the rollout if crash/ANR rates or the pre-launch report regress.
- Keep the previous AAB and its version code available.
- A server-only fix can ship independently through `wrangler deploy`; the app
  must tolerate both old and new Worker versions during rollout.
- Never change the application ID or upload key during an incident.

## 8. Routine maintenance

| Cadence | Task |
|---|---|
| Weekly | Review crash/ANR, Worker 5xx, Supabase auth errors, TURN egress |
| Monthly | Check dependency updates, rotate logs, review rate-limit counters |
| Quarterly | Test backup restore, review RLS policies, verify deletion flow |
| Before each release | `release:check`, server tests, release device tests, Play pre-launch report |
