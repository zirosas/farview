# FarView public website — GitHub Pages

English-only release website, maintained in the same repository as the app:

- `index.html`: landing page, capabilities, limitations and testing contact.
- `privacy.html`: public privacy policy identifying zirosas as operator.
- `support.html`: support and privacy contact, including Google-sign-in users.
- `delete-data.html`: partial data deletion instructions and email request path without closing the account.
- `delete-account.html` + `delete-account.js`: authenticated account deletion.
- `site.json`: public identity, canonical URL and optional Google Play test link.
- `runtime-config.example.json`: template for `runtime-config.json`, which is
  **not committed** (see `.gitignore`). Copy the example, fill in the **public**
  Supabase anon/publishable key and service URLs, then build with
  `FARVIEW_*` / `EXPO_PUBLIC_*` environment variables (GitHub Pages CI does this).
  Never put a service-role key, TURN shared secret, upload key or password here.
- `assets/`: approved brand SVGs, PNGs, self-hosted fonts and font licenses.

## Build and check

```sh
npm run site:build
node scripts/check-site.mjs
node --test tests/site-delete.test.cjs
python3 -m http.server 4173 --directory dist/site
```

Open `http://localhost:4173/`. Deploy **`dist/site/`**, not the repository root.
The build requires only Node built-ins and does not install dependencies or make
network calls. App and server secrets, local `.env` files, signing keys, and
source documentation are not copied. A missing/invalid public key or an insecure
service URL fails the build. Secret/service-role keys are explicitly rejected.

`FARVIEW_SUPABASE_URL`, `FARVIEW_SUPABASE_ANON_KEY`, `FARVIEW_SIGNALING_URL` (or the
corresponding `EXPO_PUBLIC_*` variables) optionally override the checked-in public
configuration. No Actions variables are required for the configured project.
The contact address is in `site/site.json` and the HTML; change them together.

## Enable GitHub Pages once

1. Open https://github.com/zirosas/farview/settings/pages.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Merge/push the website changes to `main`. In Actions, run **Publish FarView
   pages**, or let the path-triggered workflow run on push.
4. Verify the workflow's deployment URL and open these pages without signing in:

| Use | URL |
| --- | --- |
| Store website / landing | https://zirosas.github.io/farview/ |
| Privacy policy | https://zirosas.github.io/farview/privacy.html |
| Account deletion | https://zirosas.github.io/farview/delete-account.html |
| Data deletion (keep account) | https://zirosas.github.io/farview/delete-data.html |
| Support | https://zirosas.github.io/farview/support.html |

Subsequent website changes deploy through `.github/workflows/pages.yml`.
GitHub Pages hosts static HTML/CSS/JS, not the app's authentication, database or
signaling servers. The deletion page authenticates directly with Supabase and
calls the existing Worker `DELETE /account`, using a short-lived bearer token.
Passwords/tokens are never persisted by this page. It uses no third-party JS CDN.
A Google-sign-in-only user can request deletion by emailing the operator from
the account email. The web form and the in-app deletion path both remain available.

GitHub Pages does not apply the `_headers` file (retained for alternative static
hosts). Do not rely on it for GitHub Pages security or cache settings. The site
uses same-origin fonts and assets; GitHub's own hosting request logs are covered
in the privacy policy.

## Before submitting to Google Play

- Verify the site's live HTTPS URLs and the mailbox.
- Perform deletion end to end with a disposable account; unit tests use mocks
  and do not delete any real account. Verify backend CORS from the live origin.
- Confirm Google-sign-in account deletion requests can be handled by the operator.
- Verify provider log/backup retention and deletion behavior. The policy describes
  provider expiry without inventing a fixed 30-day guarantee.
- Add the actual opt-in URL to `site/site.json` when testing is available.
- Supply real screenshots of the current release; the landing illustration is
  not a screenshot. See `docs/brand/README.md` and `docs/store/README.md`.
