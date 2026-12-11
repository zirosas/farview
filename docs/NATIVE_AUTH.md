# Native Google Sign-In (Android)

FarView signs users in with **native Google Sign-In** on Android and keeps
**Supabase Auth** as the only authentication backend. The app invokes Google's
native account chooser (Android Credential Manager), receives an ID token, and
exchanges it with `supabase.auth.signInWithIdToken()`. The flow does **not**
open an external browser.

Expo Go is **no longer supported** for testing the app — native Google Sign-In
requires an Expo **development build**.

---

## 1. Library selection

| Library | Verdict |
| --- | --- |
| **`react-native-nitro-google-signin` 2.3.1** + **`react-native-nitro-modules` 0.37.2** | **Selected.** MIT license, Android Credential Manager (`GetSignInWithGoogleOption`), Google ID token retrieval, per-request nonce support, Expo config plugin, iOS Google Sign-In SDK backend for the future. |
| `@react-native-google-signin/google-signin` | **Rejected.** The free/public npm package is built on the deprecated legacy Android Google Sign-In SDK; the Credential Manager version ("Universal Sign In") is a paid, private-registry license — unsuitable for this open-source project and deprecated APIs are not acceptable as the default. |

### Known compatibility caveat

`react-native-nitro-google-signin`'s compatibility matrix lists React Native up
to **0.87**, while FarView is on **0.88.1**. Its foundation
`react-native-nitro-modules@0.37.2` is developed and tested against RN 0.88 /
Expo SDK 58, and Android autolinking resolves the module. Compatibility is
therefore **verified by building and running the development build**, not by
the library's own matrix. If a future build fails inside the library, report
upstream (`react-native-nitro-google-sign-in/google-signin`) before changing
the app's React Native version.

The library's `scripts/validate-compatibility.js` does not flag RN 0.88 — treat
the documented matrix as advisory, not as a gate.

### Why the "explicit sign-in" flow

The **Sign in with Google** button calls `presentExplicitSignIn()`, which
always shows the Google account chooser (all device accounts + "add another
account"). This keeps the flow predictable, supports account switching, and
matches the product requirement that sign-in normally completes without an
external browser.

The button artwork is Google's pre-approved **Sign in with Google** asset
(`assets/google-signin/`, light and dark variants) so the UI stays within the
[Google Identity branding guidelines](https://developers.google.com/identity/branding-guidelines).
Do not recolour it or rebuild it from app text; scale it proportionally only.

---

## 2. Architecture

```text
src/
  auth/
    AuthProvider.tsx        session state, auth context, deep-link handling
    auth.service.ts         native provider ⇄ Supabase seam (token exchange)
    auth.types.ts           AuthProvider / AuthError / credentials types
    nonce.ts                per-attempt nonce + SHA-256 digest (expo-crypto)
    providers/
      google.ts             native Google SDK (Credential Manager)
    supabase.ts             Supabase client, SecureStore session storage
    messages.ts             user-facing error messages
```

Flow:

1. User taps **Sign in with Google**.
2. `auth.service.signInWithProvider('google')` → `providers/google.ts`.
3. `nonce.ts` generates a fresh nonce: `raw` + SHA-256 hex `digest`.
4. Google SDK is configured with the **digest**; the account chooser opens.
5. Google returns an **ID token** (its `nonce` claim is the digest).
6. Supabase `signInWithIdToken({ provider: 'google', token, nonce: raw })`.
7. Supabase hashes `raw` and validates it against the token's `nonce` claim.
8. The existing Supabase session lifecycle takes over (persistence, refresh).

UI components never call the native Google SDK or Supabase directly. A real
picker dismissal (`AuthError` with `code: 'cancelled'`) is treated as a normal
outcome and is not shown as an error. `noSavedCredentialFound` is different: it
means the Google account request produced no usable account (typically a
package/SHA-1 mismatch) and is surfaced as `code: 'no-credentials'`.

Google is the only entry point to the app. Viewer, Camera and camera pairing all
require a live session; unauthenticated screens redirect to `/auth/sign-in`
instead of offering a second sign-in button. After signing in,
`src/auth/landing.ts` picks the destination: a saved `camera` mode opens
`/camera`, a saved `viewer` mode opens `/home`, and no saved mode opens the
Viewer/Camera chooser at `/mode`. An explicit deep-link `next` wins so flows
such as camera pairing can resume.

On logout, both the Supabase session and the native Google credential state are
cleared (`providers/google.ts → signOut()`), so the next sign-in always shows
the full account chooser (account switching). Sign-out also stops this phone's
camera, deletes its camera registration from the account (`DELETE /devices/:id`)
and removes the local `fvd_…` device token (`src/pairing/forget.ts`). A camera
therefore never keeps streaming for the previous account after an explicit
sign-out.

Future iOS: add the Apple provider behind the same seam
(`providers/apple.ts` + `AuthError` normalization); `AuthProvider` and the
Supabase client are untouched.

---

## 3. Environment variables

```env
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<web client id>.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=<ios client id>.apps.googleusercontent.com   # future iOS
```

- Only public OAuth client IDs belong here. **Never** a client secret, never
  the Supabase service role key.
- Android client IDs are never read by the app; the native SDK resolves them
  from the package name + SHA-1 fingerprint of the signing certificate.
- A missing `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` produces a clear
  "not configured" error at sign-in time.

---

## 4. Google Cloud configuration (manual, project owner)

All clients live in the existing Google Cloud project
(`667368180236-…`). API → **Credentials**:

| OAuth client | Purpose | Notes |
| --- | --- | --- |
| **Web application** | Audience of the ID token; configured in Supabase | Exists: `667368180236-9f9s58hflgi4imi8mm5q2an9kp8mthj3`. Keep its client secret in Supabase only. |
| **Android (development)** | Development builds | Package `app.farview.mobile` + **debug keystore** SHA-1. |
| **Android (upload key)** | Directly installed release builds | Package `app.farview.mobile` + **upload key** SHA-1 (from `secret/farview-upload.jks`). |
| **Android (Play App Signing)** | Google Play distributed builds | Package `app.farview.mobile` + the **App signing key certificate** SHA-1 from Play Console (Setup → App signing). **Not** the upload key certificate. |
| **iOS** | Future iOS support | Exists: `667368180236-7au8o7017opsc9gi40cf7d5gt7946gat` (scheme already wired in `app.json`). |

Get the SHA-1 of a keystore:

```bash
keytool -list -v -keystore <path-to-keystore> -alias farview-upload
```

Debug keystore (development builds): `android/debug.keystore` with the default
Android debug password (`android`, alias `androiddebugkey`).

> Do not confuse the Play **App signing key** certificate (what Google Play
> actually signs released bundles with) with the **upload key** certificate
> (what signs bundles before upload). The Play-distributed build needs the
> App signing key SHA-1 registered, or Google Sign-In silently misbehaves.

Do **not** remove the Web client's authorized redirect
`https://<project>.supabase.co/auth/v1/callback` — the Supabase Google
provider configuration still relies on it.

---

## 5. Supabase configuration

Dashboard → **Authentication → Providers → Google**:

- Google provider **enabled** (unchanged).
- Client ID = the **Web application** client ID from section 4; keep the
  existing client secret.
- **"Skip nonce check" must stay disabled** — FarView always signs in through
  the nonce flow.
- Keep the existing redirect configuration
  (`farview://auth/callback`, `farview://auth/recovery-callback`): the
  email-confirmation, password-reset and email link flows still use it.
- Existing Google users keep their `auth.users.id`; `signInWithIdToken()`
  matches by the Google account, so existing profiles, devices, pairings and
  RLS-owned data are untouched.

---

## 6. Development build (replaces Expo Go)

```bash
npm install
cp .env.example .env          # fill in, incl. EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID

# Local development build on a connected device:
npm run prebuild              # expo prebuild --platform android + splash
npm run android               # expo run:android (builds dev client, installs)

# Or an EAS internal-distribution build:
eas build --profile development --platform android
npx expo start --dev-client
```

- Expo Go cannot load `react-native-nitro-google-signin` — always use a
  development build.
- Rebuild the dev client after native dependency changes; Metro refresh alone
  is not enough.
- `eas.json` defines `development` (dev client, internal distribution, APK),
  `preview` (internal APK) and `production` (AAB) profiles. EAS builds need the
  `EXPO_PUBLIC_*` values set (EAS secrets or a committed-free `.env` upload via
  `eas secrets` / EAS "environment variables").

---

## 7. Google Play release testing checklist

1. `npm run release:check` passes.
2. Bump `versionCode` in `app.json` (expo.android.versionCode).
3. `npm run bundle` → produces `android/app/build/outputs/bundle/release/`.
4. Upload the AAB to **Closed testing**.
5. Before first release of this build, confirm the **App signing key
   certificate SHA-1** is registered on the Play-distributed **Android OAuth
   client** (section 4).
6. Install from the testing track on two physical Android devices.
7. Verify on device 1 (fresh install):
   - Sign in with Google opens the native account chooser (no browser),
   - sign-in completes and lands on the authenticated Home,
   - sign out, sign in with a **different** Google account works,
   - kill and reopen the app → session restored without sign-in.
8. Verify on device 2 (existing user):
   - signing in with the original Google account lands on the **same**
     Supabase account — previously paired cameras, viewers and pairings are
     still visible and accessible,
   - live streaming still works after the auth migration.
9. Offline: with airplane mode, sign-in fails with a network error and the
   picker is retryable; app restart still restores the previous session.
10. Session gate: with a saved Camera mode, sign out and relaunch — the app must
    stop at sign-in, not start capture. Signed-out visits to `/camera`,
    `/camera-pair`, `/mode` and `/pair?token=…` redirect to sign-in.
11. Sign-out boundary: after signing out, this phone is no longer a camera for
    the previous account, the device row is gone, and the local `fvd_…` token is
    cleared even if the network is offline.
12. Regression: QR pairing, pairing code, camera/viewer roles, unauthorized
    users cannot access paired devices (use two devices, `docs/TEST_PLAN.md`).

---

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Account chooser appears then closes instantly, no error | SHA-1 / package name mismatch on the Android OAuth client (often surfaces as a "cancelled" response) | Register the right SHA-1 for the build type being run (debug / upload / Play App Signing) |
| `DEVELOPER_ERROR` | Wrong OAuth client configuration | Re-check package name + SHA-1 + Web client ID |
| "Google Play Services is unavailable" | Device lacks/has outdated Play Services | Update Play Services; retry |
| Supabase error mentioning `nonce` | Nonce mismatch (e.g. "Skip nonce check" flipped on with stale tokens, or a reused nonce) | Keep "Skip nonce check" disabled; sign in again (nonces are generated per attempt) |
| Sign-in works in one build type, not another | Each build type needs its SHA-1 registered | Section 4 table covers debug, upload and Play App Signing certificates |
| Google sign-in misconfigured message | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` missing from the build env | Rebuild with the variable set |
| Session lost after restart | SecureStore chunked storage failure | Re-sign in; if it persists, check device keychain access |

When the picker closes and the app returns to the login screen with no error,
the native module has already logged the real reason. Read it with:

```bash
adb logcat -d -s GoogleSignInController:*
```

and compare the certificate actually used by the installed APK against the
Android OAuth client in the same Google Cloud project as
`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`:

```bash
adb shell pm path app.farview.mobile       # base.apk path
adb pull /data/app/.../base.apk /tmp/farview.apk
"$ANDROID_HOME/build-tools/<version>/apksigner" verify --print-certs /tmp/farview.apk
```

Register that exact SHA-1 (debug keystore, upload key, or Play App Signing key —
whichever signed the installed build) on an **Android** OAuth client whose
package name is `app.farview.mobile`. A Play-distributed build is signed with
the Play App Signing key, not the upload key, so both may need entries.

Raw tokens (ID / access / refresh) are never logged and never shown in the UI;
error messages are normalized in `src/auth/messages.ts` and
`src/auth/auth.types.ts`.
