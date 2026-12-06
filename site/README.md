# FarView public pages

Static pages used by the Google Play listing and by the app's Settings screen:

- `privacy.html` — public privacy policy.
- `delete-account.html` — account deletion from a web browser. It signs in to
  Supabase with the user's email/password and calls the Worker
  `DELETE /account` endpoint, so deletion uses the same authorization path as
  the app.
- `config.js` — deployment-specific public configuration (Supabase URL, anon
  key, signaling URL). It is generated and gitignored.

## Build

```bash
npm run site:build
```

This reads `.env` (or the `FARVIEW_*` environment variables below) and writes
`site/config.js`. Only public values are copied: never add a service role key or
TURN secret.

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` / `FARVIEW_SUPABASE_URL` | Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` / `FARVIEW_SUPABASE_ANON_KEY` | Public anon key |
| `EXPO_PUBLIC_SIGNALING_URL` / `FARVIEW_SIGNALING_URL` | Worker base URL |
| `EXPO_PUBLIC_SUPPORT_EMAIL` / `FARVIEW_SUPPORT_EMAIL` | Contact address |

## Deploy

### GitHub Pages

The repository includes `.github/workflows/pages.yml`. Add these repository
variables under **Settings → Secrets and variables → Actions → Variables**:

- `FARVIEW_SUPABASE_URL`
- `FARVIEW_SUPABASE_ANON_KEY`
- `FARVIEW_SIGNALING_URL`
- `FARVIEW_SUPPORT_EMAIL` (optional)

Then enable **Settings → Pages → Source: GitHub Actions** and run the workflow.
The default app URLs are:

- `https://zirosas.github.io/farview/privacy.html`
- `https://zirosas.github.io/farview/delete-account.html`

Set `EXPO_PUBLIC_PRIVACY_URL` and `EXPO_PUBLIC_DELETE_ACCOUNT_URL` in `.env` if
you use a custom domain, then rebuild the app.

### Cloudflare Pages / any static host

Upload the `site/` directory after running `npm run site:build`. No server-side
runtime is required; the deletion page calls Supabase and the Worker directly.

## Production checklist

- Replace `support@farview.app` with a monitored mailbox.
- Confirm the policy matches the actual Supabase, Cloudflare and TURN regions
  and retention settings.
- Add the site origin to Supabase **Authentication → URL Configuration**
  (allowed origins) if email links are used from the web page.
- Open the deletion page and verify a test account can be deleted end to end.
