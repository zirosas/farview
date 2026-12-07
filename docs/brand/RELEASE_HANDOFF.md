# Branding and public pages release handoff

## Prepared in this repository

- English landing, privacy, support and account-deletion pages in `site/`.
- Operator `zirosas`, contact/privacy email `zirosas@gmail.com`.
- Approved two-device identity and forest/teal/mint palette in app and web assets.
- Play icon and feature graphic in `docs/store/`.
- Self-hosted web fonts with SIL OFL licenses; deterministic image export sources.
- Pages workflow with a clean `dist/site` artifact and public config validation.
- Android versionCode 2 for the branded release (versionCode 1 used old branding).

## Verified locally

- `npm run site:build` and `npm run site:check`.
- `npm run typecheck` and `npm test`.
- Account deletion tests cover authentication ordering, failed credentials,
  confirmation, missing config, deletion failure and browser-session-only logout.
- Site build tests reject secret/service-role keys and HTTP endpoints.
- Supabase authentication settings: HTTP 200.
- Signaling `/health`: HTTP 200 via curl.
- Account deletion CORS preflight from `https://zirosas.github.io`: HTTP 204.

The initial Python HTTP probe received 403, while curl received the successful
responses above. This is not evidence of a service outage. Real browser access
and authenticated operations still need verification on the published origin.

## Publication remaining

The branch is `release/branding-and-pages`. Push succeeded. PR creation failed
with the connected GitHub integration (403) and the CLI (`must be a collaborator`).
No PR was created, no merge was performed and no Pages deployment is claimed.
The CLI also could not read/create Pages configuration with its current access.

1. Open https://github.com/zirosas/farview/compare/main...release/branding-and-pages
   to review, create a PR and merge it.
2. In https://github.com/zirosas/farview/settings/pages choose **GitHub Actions**
   as the publishing source. Run **Publish FarView pages** if needed.
3. Verify `/`, `/privacy.html`, `/support.html` and `/delete-account.html` at
   `https://zirosas.github.io/farview/` without needing GitHub sign-in.
4. Verify account deletion end to end with a disposable account. No real account
   was deleted during implementation. Check email-based deletion handling too.
5. Confirm provider log/backup retention against the privacy policy.
6. Set the Play opt-in link in `site/site.json`, when available; currently the
   working call to action emails the operator about testing.
7. Capture real screenshots of versionCode 2 or later for the Play listing.

Browser visual verification was unavailable because the browser access host was
unavailable. The generated Play icon and feature graphic were visually inspected;
the website was checked structurally but still needs desktop/mobile browser QA.

## Signed branded Android artifact

Built and verified locally on 8 December 2026:

- Path: `android/app/build/outputs/bundle/release/app-release.aab` (gitignored).
- App ID: `app.farview.mobile`; version `0.1.0`; versionCode **2**; target SDK 36.
- Size: 88,340,720 bytes.
- SHA-256: `5c8d88e4378238e4c06f2f62edbdafe7b523861ef28175e6e36725031cf3470d`.
- JAR signature verified with `CN=FarView Upload, OU=FarView` (same upload key as
  versionCode 1); bundletool structure validation passed.
- All 46 packaged 64-bit native libraries have at least 16KB ELF LOAD alignment.
- Final manifest has cleartext traffic disabled and is not debuggable.
- Packaged JS includes the new contact address and excludes the configured static
  TURN username/password. No upload keystore or signing properties are packaged.

The build used production overrides to exclude development static TURN values
without changing the developer's `.env`. It was not installed on phones, uploaded
to Play or tested with real camera/viewer sessions during this branding task.
