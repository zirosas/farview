# FarView

**Two phones. One connection.** FarView is a personal live camera app for Android-first React Native: turn a spare phone into a live camera and watch what matters.

## License

Copyright (C) 2026 Jiro Sasamoto and FarView contributors.

FarView's original code, documentation and artwork are licensed under the
**GNU General Public License version 3 only**, with a limited additional
permission for the Google SDKs needed by Android Google Sign-In. This covers
the app, shared code, server and website, except separately licensed materials.
See [COPYING](COPYING), the full [GPL v3 text](LICENSE), and the
[Google Sign-In linking exception](LICENSES/Google-Play-Services-exception.txt).
FarView comes with **no warranty**. You may use, modify and redistribute it,
including commercially, subject to those terms. No trademark rights are granted.

Third-party dependencies and fonts retain their own licenses; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the inventory and release
requirements. Distribute matching Corresponding Source with a compliant source
access method for each binary release. A hosted server alone does not trigger
GPL source provision requirements in the way distributing a binary does.

The app includes an offline license under **Settings → About → License & source
code**. After editing the license notices, run `npm run licenses:generate`;
`npm run licenses:check` verifies the bundled copy. Contributions are accepted
under the same terms, including the Google Sign-In additional permission;
identify any third-party material and its license when contributing.

- **Camera phone:** stays ready on home Wi-Fi. Camera capture, encoding and transmission start only when a viewer joins.
- **Viewer phone:** joins from 4G/5G and receives the live feed through WebRTC.
- **Signaling:** Cloudflare Workers + Durable Objects relay authentication, SDP and ICE candidates. Media never passes through the Worker.
- **Connectivity:** WebRTC tries host/server-reflexive candidates first and uses TURN when a direct path is unavailable.

The app ships a unified FarView brand (logo, app icon, splash screen, design tokens), a Light/Dark design system built on the FarView colour palette, camera-first navigation (Home · Cameras · Activity · Settings), device pairing, a live camera view, a local activity timeline and a long-running dark Use as Camera mode.

> **Security:** Every user has their own account; viewers authenticate with Supabase access tokens and cameras with per-device tokens. The Supabase anon key is public by design and access is enforced by row-level security. Production builds never contain a long-lived TURN password: the Worker issues short-lived coturn REST credentials after authentication. TURN is only a relay — media is DTLS-SRTP encrypted end to end between the phones.

---

## 1. Brand and design system

| Token | Value |
|---|---|
| Deep Forest | `#142D2B` |
| Teal Green | `#327D70` |
| Off White | `#F5F7F4` |
| Soft Mint | `#BCE2D4` |
| White | `#FFFFFF` |

- Product name: **FarView** · Logo text: **FarView** · Tagline: **Two phones. One connection.**
- Logo, app icon, adaptive icon and splash screen are generated from `docs/images/logo1.svg` by `node scripts/generate-assets.mjs` (Python 3 + Pillow) into `assets/`; the Android splash resources are patched by `node scripts/apply-splash.mjs` (run automatically by `npm run prebuild`).
- Colours, spacing, radii and typography live in `src/theme.tsx` as design tokens with Light and Dark palettes. **Light is the default** for new installs; saved choices persist, and Dark or system-follow can be selected in Settings → Appearance.
- Icons are a dependency-free outline set rendered from plain Views (`src/components/icons.ts`, preview via `node scripts/preview-icons.mjs`).
- UI states (online, connecting, reconnecting, offline, waiting, live, disconnected, low battery, loading, empty, error) are expressed with colour **and** an icon + label; see `src/utils/uiState.ts`. Offline cameras always show when they were last seen, and stale video is never presented as live.

The release brand guide is [`docs/brand/README.md`](docs/brand/README.md). The
English landing page, privacy, support and account deletion pages live in `site/`
and publish from this repository with GitHub Pages. See [`site/README.md`](site/README.md)
for the one-time Pages setup. Google Play assets are in `docs/store/`.

### Use as Camera

- Fixed camera ID configuration.
- Signaling registration and heartbeat.
- Rear camera capture, local preview and landscape lock while streaming.
- Automatic capture start when a viewer joins.
- WebRTC offer creation, ICE exchange and answer handling.
- Immediate capture/encoder shutdown when the viewer leaves.
- Manual stop, signaling reconnect and ICE/session restart.
- Battery / charging status, uptime, screen saver and shareable diagnostics.
- Standalone, always-dark UI built for long-running operation (no tab bar).

### Viewer Mode

- **Accounts**: native Google sign-in only, backed by Supabase Auth. Sessions are persisted in the OS keychain and refreshed automatically.
- **Device pairing**: cameras pair with a 6-digit code (or QR); approval happens on the camera, sessions are single-use with a 5-minute expiry, codes are rate-limited and stored only as hashes (see `shared/pairing.ts`, `supabase/migrations/` and `server/src/pairing.ts`). Pairings and devices live in Supabase PostgreSQL scoped to the account's home, so they survive restarts and reinstalls. Live view checks home membership before signaling starts.
- **Devices**: every camera and viewer phone registered to the account, with online/offline status, rename and removal. Removing a camera revokes its credentials and closes open streams immediately.
- Bottom navigation: Home, Cameras, Activity, Settings.
- Camera-first Home with my cameras, add camera, use-this-phone-as-a-camera and recent activity.
- Camera list: paired cameras (with real online/offline status) plus legacy server-allowlist cameras.
- Live camera view: large video area, live indicator, fullscreen, minimal controls.
- Local activity timeline (camera presence, live-view lifecycle, failures) with filters.
- Connection, ICE and media diagnostics with shareable logs.
- Automatic fresh-stream request after signaling reconnect or WebRTC failure.
- Appearance: dark by default; light / system available in Settings.

### Pairing API (Worker)

Viewers authenticate with their Supabase access token (`Authorization: Bearer …`). Camera pairing uses the same account access token, plus `x-camera-secret` before registration or `x-camera-token` after registration. Normal camera streaming uses only the device token (`fvd_<deviceId>.<secret>`). Signing out stops this phone's camera, deletes its device registration (which closes open streams) and drops the local device token, so a signed-out phone cannot keep streaming for the previous account.

| Method | Endpoint | Description |
|---|---|---|
| POST | /pairing/open | Signed-in camera opens a session (account token + camera secret) |
| POST | /pairing/sessions | Registered camera opens a session (account + device tokens) |
| POST | /pairing/claim | Signed-in viewer claims the session by token or code |
| GET | /pairing/sessions/:id | Poll pairing status (camera or claiming viewer) |
| POST | /pairing/sessions/:id/approve | Camera approves the viewer |
| POST | /pairing/sessions/:id/reject | Camera rejects the viewer |
| DELETE | /pairing/sessions/:id | Cancel the session |
| POST | /devices/register | Register this viewer phone to the account's home |
| GET | /devices | Devices and cameras in the account's home |
| PATCH | /devices/:id | Rename a device |
| DELETE | /devices/:id | Remove a device (revokes access immediately) |
| DELETE | /account | Delete the signed-in account |
| GET/POST | /turn-credentials | Short-lived TURN credentials (authenticated) |

### Signaling server

- One Durable Object per camera ID.
- WebSocket Hibernation API and alarm-based sweeps.
- Supabase access tokens for viewers and device tokens for cameras in the first `hello` message.
- Home-membership check (`can_view` RPC) before a viewer joins a room; camera sockets must match their device row.
- Newest connection wins for deterministic reconnect.
- Viewer request, stop-stream, SDP and ICE relay.
- Client ping every 8 seconds; server timeout after 30 seconds without traffic.
- Viewer session limit of 30 minutes.
- One camera and one viewer per room.

### Video profile

| Setting | Default |
|---|---|
| Resolution | 1280×720 (720p) |
| Frame rate | 15 fps |
| Sender cap | 500 kbps |
| Audio | Off |
| Camera | Rear |
| Orientation | Landscape |

The values above are capture/encoder targets. Actual resolution, bitrate and FPS depend on the device and network and are shown in Diagnostics.

---

## 2. Repository layout

```text
FarView/
├── app/                         # Expo Router screens
│   ├── _layout.tsx              # Providers + root stack
│   ├── index.tsx                # Welcome / onboarding
│   ├── mode.tsx                 # Mode selection (Viewer / Camera)
│   ├── pair.tsx                 # QR deep link + signaling URL setup
│   ├── camera.tsx               # Use as Camera (standalone, dark)
│   ├── camera-pair.tsx          # Camera QR/code session + approval
│   ├── auth/                    # Sign up, sign in, reset, callbacks
│   └── (viewer)/                # Viewer Mode tab shell
│       ├── _layout.tsx          # Auth gate + custom tab bar
│       ├── home.tsx             # Dashboard (monitor, arm/disarm)
│       ├── cameras.tsx          # Camera list
│       ├── live.tsx             # Live camera view + fullscreen
│       ├── events.tsx           # Activity timeline
│       ├── devices.tsx          # All devices, rename/remove
│       ├── account.tsx          # Account settings, deletion
│       └── settings.tsx         # Settings
├── assets/                      # Generated brand assets (icon, splash, logo mark)
├── scripts/                     # Asset generators and preview tooling
├── src/
│   ├── auth/                    # Supabase client, session provider
│   ├── components/              # Shared UI (tokens-aware, incl. icon set)
│   ├── pairing/                 # Pairing API client, camera credentials, claim flow
│   ├── state/                   # Viewer-wide state + event timeline
│   ├── hooks/                   # Controllers, stats, battery, logs
│   ├── signaling/               # Reconnecting WebSocket client
│   ├── settings.tsx             # AsyncStorage-backed settings
│   ├── theme.tsx                # Design tokens + light/dark palettes
│   ├── utils/
│   └── webrtc/                  # ICE config and camera/viewer sessions
├── shared/
│   ├── protocol.ts              # Message types and runtime validation
│   └── pairing.ts               # Pairing/device protocol + validators
├── supabase/
│   └── migrations/              # Tables, RLS, pairing functions
├── server/
│   ├── src/
│   │   ├── index.ts             # Worker routing
│   │   ├── pairing.ts           # Device/pairing API (Supabase service role)
│   │   ├── supabase.ts           # Supabase REST/RPC + JWT verification
│   │   ├── turn.ts               # Short-lived coturn credentials
│   │   ├── room.ts              # Room Durable Object
│   │   └── env.ts
│   ├── test/signaling.test.ts
│   ├── wrangler.jsonc
│   └── package.json
├── site/                        # Public privacy policy + account deletion pages
├── plugins/                     # Expo config plugins (release signing/manifest)
├── app.json
├── .env.example
└── docs/
    ├── RELEASE_BUILD.md
    ├── RELEASE_TASKS.md
    ├── OPERATIONS.md
    ├── STORE_LISTING.md
    ├── TURN.md
    ├── TEST_PLAN.md
    ├── demo.jpeg                # Visual design reference
    └── farview.png              # Logo reference
```

`shared/protocol.ts` is imported by both the app and the Worker. Metro is configured to exclude `server/` from the app bundle.

---

## 3. Architecture

```text
Camera phone                                 Viewer phone
┌─────────────────────┐                      ┌─────────────────────┐
│ Use as Camera       │                      │ Home / Cameras      │
│ device token        │                      │ Supabase session    │
│ RTCPeerConnection   │                      │ RTCPeerConnection   │
└──────────┬──────────┘                      └──────────┬──────────┘
           │ WebSocket signaling                        │
           │ hello / SDP / ICE / heartbeat               │
           └──────────────────────┬─────────────────────┘
                                  ▼
                     Cloudflare Worker /ws
                                  │
                     one Durable Object
                        per camera ID

        Accounts, homes, devices, pairing state: Supabase
        (JWT verification + service-role API in the Worker)

           WebRTC media: Camera ═══════════════▶ Viewer
                         direct first, TURN fallback
```

The camera is always the offerer. The viewer is always the answerer. A new viewer replaces the previous viewer; multiple viewers are intentionally out of scope.

---

## 4. Prerequisites

### For app development

- Node.js 22 and npm.
- JDK 17.
- Android Studio or Android SDK command-line tools.
- Android SDK Platform 37 and Build Tools 37.0.0.
- Android NDK 27.1.12297006 (required by the generated native build).
- An Android phone with WebRTC-capable hardware.
- USB debugging enabled for direct installation, or the Expo development build installed on each phone.

### For signaling

- A Cloudflare account and Wrangler authentication.
- A Supabase project (free tier is enough) for Auth + Postgres.
- A TURN service for realistic 4G/5G → home Wi-Fi testing. STUN alone does not work through every NAT/firewall combination.

### TURN options

Use a standards-compatible TURN service. The app accepts `turn:` and `turns:` URLs with a username and credential.

A temporary “Force relay” switch is available under **ICE / TURN** in Viewer Settings. It is useful for proving the TURN path independently of candidate selection.

---

## 5. Set up Supabase

1. Create a project at <https://supabase.com/dashboard>.
2. Open **Project Settings → API** and copy:
   - **Project URL** → `EXPO_PUBLIC_SUPABASE_URL` (app) and `SUPABASE_URL` (Worker)
   - **anon public key** → `EXPO_PUBLIC_SUPABASE_ANON_KEY` (app)
   - **service_role key** → `SUPABASE_SERVICE_ROLE_KEY` (Worker only — never ship it in the app)
3. Apply the schema. In **SQL Editor**, paste and run
   [`supabase/migrations/20261201000100_farview_auth_devices.sql`](supabase/migrations/20261201000100_farview_auth_devices.sql).
   This creates `homes`, `home_members`, `devices`, `pairing_sessions`,
   `pairing_attempts`, `rate_limits`, the default-home trigger and the
   service-role RPCs.
4. In **Authentication → URL Configuration**:
   - Site URL: `farview://`
   - Redirect URLs: `farview://auth/callback`, `farview://auth/recovery-callback`
   - A redirect to `localhost:3000` means Supabase is falling back to its
     default Site URL. Check that the two app URLs above are saved exactly.
5. In **Authentication → Sign In / Up → Email**:
   - Keep the provider enabled for the website's account-deletion page, but
     turn **“Allow new users to sign up” OFF** — Google is the only way to
     create new accounts.
6. To enable **Continue with Google** (native Google Sign-In on Android),
   configure the OAuth clients:
   - In Google Cloud Console, create a **Web application** OAuth client. Add
     `https://<project>.supabase.co/auth/v1/callback` as an authorized redirect
     URI. Configure the OAuth consent screen and test users if the app is still
     in testing mode.
   - Create **Android** OAuth clients for `app.farview.mobile` with the
     fingerprints of each signing certificate that ships the app: the debug
     keystore (development builds), the upload key (directly installed release
     builds) and the Google Play **App signing key** certificate (Play
     distributed builds).
   - In **Supabase → Authentication → Providers → Google**, enable Google and
     enter the Web client's ID and secret. Keep "Skip nonce check" disabled.
     The secret stays in Supabase; it does not belong in the app's `.env`.
   - Set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in `.env` to the Web client's ID.
   - Full details, the client table and a troubleshooting guide:
     [`docs/NATIVE_AUTH.md`](docs/NATIVE_AUTH.md).
   - The app opens Google's native account chooser (Credential Manager) — no
     external browser. Testing requires an Expo development build; Expo Go
     cannot load the native sign-in module.
7. Optionally disable other unused providers (Apple, …).

The app only reads homes/devices through the Worker or RLS-protected tables.
All pairing mutations run through the Worker with the service role.

---

## 6. Install and configure the app

From the repository root:

```bash
npm install
cp .env.example .env
```

Edit `.env`:

```dotenv
# production (default for release builds) hides developer controls
EXPO_PUBLIC_APP_ENV=production

EXPO_PUBLIC_SIGNALING_URL=https://farview-signaling.<account>.workers.dev
EXPO_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-key>

EXPO_PUBLIC_STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302
EXPO_PUBLIC_FORCE_RELAY=false

# Native Google Sign-In (public Web OAuth client ID — never a secret)
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<web-client-id>.apps.googleusercontent.com
```

Notes:

- `EXPO_PUBLIC_*` values are embedded in the JavaScript bundle and APK. The
  anon key is public by design; the service role key is not.
- Sessions and camera device tokens live in the OS keychain (`expo-secure-store`).
  Both Viewer and Camera run only with a signed-in session; the camera device
  token is an additional credential, never a way to bypass sign-in.
  Non-secret settings live in AsyncStorage.
- The signaling URL can also be changed in Viewer Settings → Connection in
  development builds. Production builds always use the baked-in URL and hide
  the developer controls.
- For local Worker development from a phone on the same LAN, use `http://<computer-LAN-IP>:8787`
  with `EXPO_PUBLIC_APP_ENV=development`.
- Debug builds permit cleartext HTTP for LAN development. Release builds set
  `android:usesCleartextTraffic="false"` and reject `http://` / `ws://`.
- Restart the Expo bundler after changing `.env`.
- `.env.example` leaves `EXPO_PUBLIC_APP_ENV` unset: release bundles default to
  production hardening while Metro/dev builds default to development. Set it
  explicitly only when you need to force a mode.
- TURN credentials are requested from the Worker at session time; see
  [`docs/TURN.md`](docs/TURN.md). Development builds may use static
  `EXPO_PUBLIC_TURN_*` values as a fallback, but `npm run release:check` fails
  if any are present in a release environment.

TypeScript and project health checks:

```bash
npm run typecheck
npx expo-doctor
```

Start the development client:

```bash
npm start
```

For a USB-connected phone with Android Studio configured:

```bash
npm run android
```

Launch the app:

- Sign in with Google first. Google is the only sign-in method; without a
  session neither role is usable and screens redirect to sign-in.
- **Viewer**: pick Viewer Mode, then add a camera by scanning its QR code or
  entering the 6-digit code.
- **Camera**: pick Camera Mode, show the QR/code, and approve the viewer's
  request. Pairing never asks for Google a second time — it uses the session
  you already have.
- The chosen mode is remembered, so later launches go straight to it. Signing
  out clears the saved mode and this phone's camera registration, and stops
  both roles until you sign in again.

---

## 7. Run the signaling Worker locally

Cloudflare Wrangler is installed in `server/node_modules`; no global
installation is required.

```bash
cd server
npm install
cp .env.example .env
```

Set `server/.env` (Wrangler reads it automatically):

```dotenv
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
SUPABASE_ANON_KEY=<anon-key>
# Optional: HS256 projects only
# SUPABASE_JWT_SECRET=<jwt-secret>
# Optional: dedicated HMAC key for pairing codes
# PAIRING_SECRET=<random-64-char-string>
```

Start Wrangler:

```bash
npm run dev
```

Wrangler prints a local URL, normally `http://127.0.0.1:8787`. For a phone on
the same LAN, enter the computer's LAN IP instead of `127.0.0.1`.

Health check:

```bash
curl http://127.0.0.1:8787/health
```

Expected response shape:

```json
{
  "ok": true,
  "service": "farview-signaling",
  "protocol": 2,
  "pairing": true,
  "auth": "supabase",
  "time": "..."
}
```

### Server checks

```bash
cd server
npm run typecheck
npm test
```

The tests cover Worker routing, CORS, input validation, pairing protocol
validators and device-token parsing. Pairing/device integration tests require
a configured Supabase project and run against a deployment.

---

## 8. Deploy to Cloudflare

1. Authenticate Wrangler:

   ```bash
   cd server
   npx wrangler login
   ```

2. Confirm the Worker name and limits in `server/wrangler.jsonc`.
3. Set the Worker secrets:

   ```bash
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler secret put SUPABASE_ANON_KEY
   # Optional (recommended) dedicated pairing-code key:
   npx wrangler secret put PAIRING_SECRET
   ```

   `SUPABASE_SERVICE_ROLE_KEY` is only stored in the Worker. Never put it in
   `.env` at the repository root or in the app bundle.

4. Deploy:

   ```bash
   npm run deploy
   ```

5. Copy the deployed `https://...workers.dev` URL into the app.

### Optional environment overrides

In `server/wrangler.jsonc`:

```jsonc
"vars": {
  "HEARTBEAT_TIMEOUT_MS": "30000",
  "SESSION_MAX_MS": "1800000"
}
```

`SESSION_MAX_MS = 0` disables the viewer session limit. The default is 30 minutes.

---

## 9. Configure STUN/TURN

The defaults use Google's public STUN servers. Production uses short-lived TURN
credentials issued by the Worker after authentication, so the app bundle never
contains a reusable TURN password.

### Worker configuration

Set these in `server/wrangler.jsonc` / `wrangler secret`:

```bash
cd server
npx wrangler secret put TURN_SHARED_SECRET
# TURN_URLS and TURN_TTL_SECONDS can be vars (see wrangler.jsonc)
npx wrangler deploy
```

`TURN_URLS` is a comma-separated list, for example:

```text
turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp
```

The TURN server must be coturn configured with `use-auth-secret` and the same
`static-auth-secret`. Full coturn and verification instructions are in
[`docs/TURN.md`](docs/TURN.md).

### Development fallback

Development builds only may use static credentials for quick LAN testing:

```dotenv
EXPO_PUBLIC_TURN_URL=turn:turn.example.com:3478?transport=udp
EXPO_PUBLIC_TURN_USERNAME=...
EXPO_PUBLIC_TURN_CREDENTIAL=...
```

Production ignores these unless `EXPO_PUBLIC_ALLOW_STATIC_TURN=true` is set
explicitly for a controlled deployment.

### Verification procedure

1. Connect with TURN disabled on the same Wi-Fi. A direct candidate pair should succeed.
2. Put the viewer on cellular data with normal ICE policy. Direct may work, or TURN may be selected.
3. Enable **Force relay** and reconnect. The Diagnostics path must show `relay`.
4. Wait past the credential TTL (default 10 minutes), reconnect, and confirm a
   fresh `/turn-credentials` request succeeds.
5. Disable **Force relay** again before the final Wi-Fi/cellular test.

If direct fails and no TURN server is configured, the app will retry but cannot bypass a restrictive NAT. This is expected behavior, not a signaling failure.

---

## 10. Build an Android development APK

### Prerequisites

Set one of these before Gradle runs:

```bash
export ANDROID_HOME=/path/to/Android/Sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
```

Install the Android SDK Platform and Build Tools requested by the project. JDK 17 is required for this project.

### One-command build

From the repository root:

```bash
npm run apk
```

This performs Expo prebuild and then runs `assembleDebug`.

Equivalent manual steps:

```bash
npx expo prebuild --platform android
cd android
./gradlew assembleDebug
```

Output:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Install on a connected phone:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The debug APK is a development build and can load the JavaScript bundle from Metro. To build a release APK or Play upload bundle with the JavaScript bundle included:

```bash
npm run apk:release   # APK for local testing
npm run bundle        # AAB for Play Console
```

Release builds read the upload key from `keystore.properties` in the repository
root (gitignored) or the `FARVIEW_UPLOAD_*` environment variables. If no key is
configured the release build is **unsigned** — it never falls back to the debug
key. See [`docs/RELEASE_BUILD.md`](docs/RELEASE_BUILD.md) for key creation, Play
App Signing, versioning and artifact verification.

```text
android/app/build/outputs/apk/release/app-release.apk
android/app/build/outputs/bundle/release/app-release.aab
```

### Android permissions

The release manifest requests only:

- `CAMERA`
- `INTERNET`
- `ACCESS_NETWORK_STATE`
- `CHANGE_NETWORK_STATE`
- `MODIFY_AUDIO_SETTINGS`
- `WAKE_LOCK`

`RECORD_AUDIO`, storage, Bluetooth, vibration, biometric and other development
permissions are removed with `blockedPermissions` in `app.json`. Verify the
merged release manifest after building; see `docs/RELEASE_BUILD.md`.

### iOS note

Common TypeScript code is cross-platform and iOS camera usage text is configured in `app.json`. The iOS build and device behavior have not been verified.

---

## 11. Two-phone smoke test

1. Deploy or start the signaling Worker and apply the Supabase migration.
2. Configure TURN in the Worker (`TURN_URLS`, `TURN_SHARED_SECRET`); see `docs/TURN.md`.
3. On phone B, sign in with Google.
4. On phone A, choose “Use this phone as a camera”, sign in with the same
   Google account as phone B, and leave the pairing screen open.
5. On phone B, add a camera by scanning phone A's QR (or entering the
   6-digit code) and approve the request on phone A.
6. Confirm phone A shows **Use as Camera**, a camera-on / ready state and
   no preview while no viewer is present.
7. On phone B, open the camera and select **Connect**.
8. Confirm the camera preview appears only after the viewer joins.
9. Confirm the viewer receives live video and Diagnostics shows a connected ICE state.
10. Record the direct/relay path, connection time, bitrate, FPS and RTT.
11. Select **Disconnect** on the viewer.
12. Confirm the camera immediately returns to a ready, no-viewer state and stops capture.
13. Restart both apps and confirm the pairing and account session persist.
14. Reconnect from cellular data and repeat.
15. Enable **Force relay**, reconnect, and confirm the path changes to relay.
16. Remove the camera in Devices and confirm live access is revoked.

Use the Share action in Diagnostics to export logs for a failed case.

The full matrix and pass criteria are in [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md).

---

## 12. Operational behavior

### On-demand capture

`CameraSession` does not call `getUserMedia` until the server sends `viewer-joined` or `stream-requested`. When the viewer leaves, streaming stops, ICE fails permanently, the screen closes or the session is disposed, every local track is stopped and the peer connection is closed.

### Reconnect

- Signaling: exponential backoff from 1 second to 10 seconds.
- Fatal server close codes stop automatic reconnect.
- Heartbeat/watchdog failures reconnect.
- The viewer requests a fresh offer after signaling reconnect.
- ICE failure tears down the peer connection and restarts after 1.2 seconds.
- Camera capture is reacquired only if the viewer is still present.

### Session limits

- Heartbeat every 8 seconds.
- Server heartbeat timeout: 30 seconds.
- Viewer session maximum: 30 minutes.
- Newest camera/viewer connection replaces the stale socket for that role.

### Foreground/screen-off behavior

`expo-keep-awake` keeps the screen on for as long as Camera Mode is running, including when no viewer is connected, so the phone does not sleep and drop its signaling connection in standby. The lock is released when the camera service is stopped or the camera screen is closed, allowing the device to sleep normally. If the user turns the screen off manually or backgrounds the app, Android may still stop media because a foreground service is not implemented; test this behavior on the target devices.

---

## 13. Troubleshooting

### “Signaling error” or repeated reconnect

- Check the Worker URL, including `https://` or a LAN `http://` URL.
- Confirm the Worker has `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set.
- Confirm the camera phone can reach the Worker.
- If viewers are rejected, sign out and back in to refresh the session.
- For local development, do not use `localhost` or `127.0.0.1` on the phone.
- Check Cloudflare Worker logs.

### Camera has no viewer

- Confirm the camera belongs to the signed-in account's home (Devices screen).
- Confirm the viewer is in the same room and the server reports the camera online.
- Confirm camera permission is granted.
- Check the camera log for `getUserMedia` or encoder errors.
- Stop and restart the stream once to clear a stale session.

### Camera registration returns “unauthorized”

- The app requires the account-aware pairing Worker. If registration fails with
  `unauthorized` while signed in, the deployed Worker is older than the app:
  apply `supabase/migrations/20261209000100_pairing_same_account.sql`, then run
  `cd server && npx wrangler deploy`, and reopen the app.
- Deploying the Worker before the migration makes pairing fail the other way
  (`pairing_open` no longer matches), so keep that order.

### Connecting but no video

- Inspect PeerConnection and ICE state.
- Check whether the selected pair is direct or relay.
- Confirm TURN URL, port and credentials when cellular data is involved.
- Enable **Force relay** to isolate TURN connectivity.
- Confirm the receiving phone is not on a VPN that blocks WebRTC.

### Audio is unexpectedly active

FarView requests `audio: false` and removes `RECORD_AUDIO` from the manifest. Verify the generated manifest if native permissions were customized.

### Gradle cannot find the SDK

Set `ANDROID_HOME` and `ANDROID_SDK_ROOT`, accept SDK licenses, and install the required platform/build-tools. Wrangler and Expo bundling do not require the Android SDK; native builds do.

---

## 14. Security & privacy

FarView uses Supabase accounts plus device-scoped camera credentials:

- Viewers sign in with Supabase Auth; access tokens are short-lived and
  refreshed automatically. Sessions live in the OS keychain.
- Camera phones must also be signed in with the same Google account as their
  Viewer — the session is required for startup and reconnection, not just
  registration. They receive a device token at first pairing
  (`fvd_<deviceId>.<secret>`); only the SHA-256 hash of the secret is stored
  server-side. Signing out stops the camera, deletes its registration and drops
  the local token; removing the camera invalidates it immediately.
- Pairing codes are single-use, expire after 5 minutes, are rate-limited and
  are stored only as HMAC hashes. Camera sessions require approval on the
  camera phone.
- Row Level Security restricts reads to homes the signed-in user belongs to.
  All pairing mutations run in the Worker with the service role.
- The Worker verifies membership and the viewer's registered device ID before
  a viewer joins a room. Removed viewer IDs cannot register again, and open
  viewer sockets are closed on removal. Camera tokens are checked before a
  camera joins; revoked cameras cannot reconnect.
- Live video is sent only to the paired viewer and is never recorded or
  uploaded. Audio capture is disabled in this release. Account, home, device,
  pairing and connection state are stored in the cloud.
- Android backup is disabled (`allowBackup: false`) so local credentials are
  excluded from OS cloud backup.
- Signaling state is ephemeral; diagnostics stay on-device unless shared.
- TURN relays encrypted media only when direct WebRTC is unavailable. Production
  uses short-lived credentials issued by the Worker.
- Release builds reject cleartext HTTP/WS and set
  `android:usesCleartextTraffic="false"`; debug builds may use cleartext for LAN
  development only.
- Do not commit `.env`, `server/.env`, `.dev.vars`, service role keys, TURN
  credentials, keystores, private endpoints, or device logs.

## 15. Known limitations

- One home per account and no family sharing UI.
- One viewer at a time per camera.
- No recording, push notifications, cloud events or AI detection.
- No foreground service; manually turning the screen off or backgrounding the app can still interrupt media and requires device testing.
- Device-level encoder behavior, thermal throttling and battery drain vary by handset.
- Physical two-phone Wi-Fi/4G validation has not been completed.

See [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) for the remaining device tests.

### Camera registration account check

Both phones must sign in to the same Google account when pairing. The Worker
binds the code to the camera's verified account ID; the database rejects claims
from any other account. Camera approval also requires its local secret or saved
device credential. The approval screen identifies the account receiving access.
Once registered, normal camera startup and reconnection still require a
signed-in session and use the saved device token as the camera credential.
Signing out on either phone ends that phone's role: the camera stops, its
registration is deleted, and the local token is cleared. To transfer a camera,
sign out on the camera phone (or remove it from the account), then sign in and
pair again with the new account. Family invitations are not part of this flow.

Rollout order: apply `supabase/migrations/20261209000100_pairing_same_account.sql`,
then deploy the Worker and updated app. Old pending codes are cancelled. Existing
camera credentials keep working for streaming; re-pairing needs account sign-in.
Database regression checks are in `server/test/sql/pairing-same-account.sql`; run
them after both migrations against a disposable Supabase database with
`psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f server/test/sql/pairing-same-account.sql`.

Legacy camera ownership is recovered from its first completed pairing where
available. Cameras without an identifiable owner must be removed and registered
again. Older apps cannot create or approve new pairing sessions after this rollout.
