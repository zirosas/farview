# Google Play listing and declarations

Working copy for the Play Console. Keep it in sync with the app and
`site/privacy.html`; the policy and the Data safety form must describe the same
behaviour.

## 1. Store listing

**App name (30 chars max):** FarView - Live Camera

**Short description (80 chars max):**

> Turn a spare phone into a private live camera and watch it from anywhere.

**Full description:**

```text
FarView turns a spare Android phone into a private live camera you can watch
from another phone, wherever you are.

CAMERA PHONE
• Leave an old phone at home on Wi-Fi.
• Video capture starts when a viewer connects and stops when viewing ends.
• Keep Camera Mode open and the screen on. Background and screen-off streaming
  are not supported in this release.

VIEWER PHONE
• Sign in, pair a camera once, then watch from Wi-Fi or mobile data.
• Direct peer-to-peer video when the network allows it; encrypted TURN relay
  when it does not.
• Live status, connection diagnostics and a local activity timeline.

PRIVACY
• No cloud recording, snapshots or AI analysis.
• Live video is end-to-end encrypted between your phones (DTLS-SRTP).
• Only account, device, pairing and connection state are stored in the cloud.
• Delete your account in the app or from the web at any time.

FarView is a personal live-viewing tool for looking in on a space from another
phone. Connections can be interrupted. It is not a certified security, medical
or safety monitoring system.

Audio capture is disabled in this release. You need two Android phones to use
FarView, and both phones need an internet connection.
```

**Category:** House & Home (alternative: Lifestyle)

**Contact email:** zirosas@gmail.com (operator: zirosas)

**Privacy policy URL:** https://zirosas.github.io/farview/privacy.html

**Account deletion URL:** https://zirosas.github.io/farview/delete-account.html

**Website:** https://zirosas.github.io/farview/

## 2. Graphics checklist

| Asset | Requirement | Status |
|---|---|---|
| App icon | 512×512 PNG, 32-bit | Ready: `docs/store/icon-512.png` |
| Feature graphic | 1024×500 PNG/JPEG | Ready: `docs/store/feature-graphic.png` |
| Phone screenshots | At least 2; follow Console dimensions; use real release captures | Capture from a release build |
| Tablet screenshots | Optional | — |
| Short video | Optional YouTube link | — |

Suggested screenshot set: Home with a connected camera, live viewer, camera
standby screen, pairing approval, Settings privacy section, Diagnostics.

Do not show real personal data or unlicensed content. Use `zirosas@gmail.com` for the support/privacy contact and `zirosas` as operator.
The brand specification and generated asset sources are in `docs/brand/README.md`.

## 3. App access for reviewers

Provide a test account and a two-phone flow in **App access**:

1. Viewer credentials: `reviewer+<id>@example.com` / a strong temporary password
   (create a dedicated account; do not reuse a personal one).
2. The reviewer installs FarView on two Android devices or one device plus an
   emulator with a camera.
3. On device A choose **Use this phone as a camera** and keep the pairing code
   visible.
4. On device B sign in, add a camera with the code, approve on device A.
5. Return to device B, open the camera and press **Connect**.
6. Force relay is available under Settings → ICE / TURN in development builds;
   production hides developer controls. Reviewers can still verify normal
   streaming.

If review must work without a second physical phone, provide a short screen
recording plus a demo camera account. Note that audio is intentionally disabled
and no recording feature exists.

## 4. Data safety form

Map the form to actual flows. The table below is a starting point; re-check every
release.

| Play category | Collected? | Shared? | Purpose | Notes |
|---|---|---|---|---|
| Personal info → Email address | Yes | Assess service-provider exemption | Account management, authentication | Supabase Auth; optional Google sign-in returns email |
| Personal info → Name | Optional | Assess service-provider exemption | Display name from Google sign-in | Only if Google sign-in is used |
| App activity → Other actions | No | — | — | No analytics or advertising SDK |
| App info and performance → Crash logs | No, unless Play vitals is counted | No | — | FarView has no crash SDK; Play collects vitals at platform level |
| App info and performance → Diagnostics | No | — | — | Diagnostics stay on-device and are shared only manually |
| Device or other IDs → Device or other IDs | Yes | Assess service-provider exemption | Device registration, pairing, online status | Per-install ID; camera device token stored hashed |
| Location | No | — | — | No location permission or collection |
| Photos and videos | Assess ephemeral processing | Assess user-initiated transfer | Live viewing | Live media is transmitted directly or via TURN; no cloud recording. Assess the ephemeral processing and sharing rules; do not infer “not collected” from no storage alone. |
| Audio | No | — | — | Audio capture disabled |
| Messages | No | — | — | — |
| Contacts / Calendar / Files | No | — | — | Storage permissions removed in release |
| Network / IP address | Yes (transient) | Assess service-provider exemption | Security, rate limiting, signaling, relay | Processed by Cloudflare/Supabase/TURN as necessary metadata |

Other answers:

- **Is all data encrypted in transit?** Yes — HTTPS/WSS and DTLS-SRTP.
- **Can users request data deletion?** Yes — in-app and web page.
- **Data deletion URL:** the account-deletion URL above.
- **Is data shared with third parties?** Assess the service-provider and user-initiated transfer exemptions; providers include (Supabase,
  Cloudflare, TURN host, Google for optional sign-in) acting on FarView's behalf.
  No advertising, analytics or data sale.
- **Family policy:** not directed to children under 13.
- **Advertising:** no ads, no ad SDK.
- **In-app purchases:** none.
- **Government app:** no.
- **Financial features:** no.
- **Health features:** no.

If you add analytics, crash reporting, push notifications, recording or AI
detection later, update both the policy and this form before shipping.

## 5. Content rating questionnaire

Expect a Everyone / 3+ style rating:

- No violence, sexual content, profanity, gambling, drugs or user-generated
  public content.
- Users can share live video only with devices they explicitly pair.
- No public social features or user-to-user chat.
- No location sharing.
- Digital purchases: none.

Answer truthfully; the questionnaire result depends on the current Play rules.

## 6. Testing and rollout

1. Internal testing: install and update on at least one physical device; run
   `docs/TEST_PLAN.md` T20–T22.
2. Closed testing: if the account is a new personal developer account, check the
   current 12-testers / 14-day requirement before applying for production
   access.
3. Production: follow the Console options for the initial publication. Use staged
   rollout on subsequent updates where supported, watching Android vitals and
   crash/ANR reports.
4. Keep the previous AAB and a rollback plan (`docs/OPERATIONS.md`).

## 7. Pre-submit checklist

- [ ] App name and descriptions final, no unimplemented features claimed.
- [ ] Icon, feature graphic and screenshots from a release build.
- [ ] Privacy policy and deletion URLs load over HTTPS.
- [ ] Data safety answers match the policy and the release permissions.
- [ ] Reviewer account and pairing steps tested by someone else.
- [ ] Target API, 64-bit and 16 KB page requirements verified.
- [ ] `npm run release:check`, `npm run typecheck`, `npm run server:test` pass.
- [ ] No secrets, keystores or long-lived TURN credentials in the repo or AAB.
