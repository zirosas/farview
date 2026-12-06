# FarView Android release build

This document covers the reproducible build, upload-key management, versioning
and verification steps for a Google Play release. The generated `android/`
directory is gitignored; everything here is applied by `expo prebuild` through
`plugins/with-release-config.js`.

## 1. App identity

| Item | Value |
|---|---|
| Android application ID | `app.farview.mobile` |
| iOS bundle identifier | `app.farview.mobile` |
| Version name | `app.json` → `expo.version` |
| Version code | `app.json` → `expo.android.versionCode` |
| Minimum SDK | Expo/React Native default |
| Target SDK | Build Tools default (36) |

The application ID is permanent after the first Play upload. Do not reuse the old
`com.farview.poc` id for a published app.

## 2. Create the upload key (one time)

Google Play App Signing keeps the app-signing key in Google's infrastructure.
You only manage an **upload key** locally.

```bash
mkdir -p ~/.farview/keys
keytool -genkeypair \
  -v \
  -keystore ~/.farview/keys/farview-upload.jks \
  -alias farview-upload \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -storetype JKS
```

Answer the prompts. Store the keystore and passwords in a password manager and a
separate encrypted backup. Losing the upload key is recoverable through Play
Console support, but it is slow; losing the app-signing key without Play App
Signing is not recoverable.

Never commit the keystore or passwords. `android/keystore.properties` is
gitignored.

### Local configuration

Create `keystore.properties` in the **repository root** (gitignored). Keep it
outside `android/` because `expo prebuild` clears that directory; the config
plugin copies it into `android/keystore.properties` during prebuild.

```properties
storeFile=/home/you/.farview/keys/farview-upload.jks
storePassword=...
keyAlias=farview-upload
keyPassword=...
```

`storeFile` may be absolute or relative to `android/app`. Alternatively export:

```bash
export FARVIEW_UPLOAD_STORE_FILE=/home/you/.farview/keys/farview-upload.jks
export FARVIEW_UPLOAD_STORE_PASSWORD=...
export FARVIEW_UPLOAD_KEY_ALIAS=farview-upload
export FARVIEW_UPLOAD_KEY_PASSWORD=...
```

### CI configuration

Add the same four values as encrypted repository/environment secrets. Decode the
keystore from a base64 secret into a temporary file and point
`FARVIEW_UPLOAD_STORE_FILE` at it. Remove the file at the end of the job.

## 3. What the config plugin does

`plugins/with-release-config.js` runs after every `expo prebuild` and:

1. Adds a `release` signing config that reads `android/keystore.properties` or
   the `FARVIEW_UPLOAD_*` variables. A root `keystore.properties` is copied into
   the generated `android/` directory on every prebuild.
2. Removes `signingConfig signingConfigs.debug` from the release build type. If
   no upload key is present, the release build is **unsigned**; it never falls
   back to the debug key.
3. Writes `android/app/src/release/AndroidManifest.xml` with
   `android:usesCleartextTraffic="false"` and `tools:replace`, so release builds
   cannot use HTTP/WS while debug builds still can for LAN development.

`app.json` also declares blocked permissions, which removes `RECORD_AUDIO`,
storage, Bluetooth, vibration and biometric permissions from the merged manifest.

## 4. Versioning

`app.json` is the single source of truth:

```json
{
  "expo": {
    "version": "0.1.0",
    "android": {
      "versionCode": 1
    }
  }
}
```

`expo prebuild` writes both values into `android/app/build.gradle`, and the app
displays `expo.version` from `expo-constants` in Settings. For every Play upload:

1. Increment `expo.android.versionCode` by at least 1.
2. Update `expo.version` when the user-facing release changes.
3. Keep `package.json` `version` equal to `expo.version`.
4. Run `npm run release:check` before building.

```bash
npm run release:check
```

The check fails if the POC application ID is still present, versions disagree,
the config plugin is missing, or a release build still signs with the debug key.

## 5. Build

```bash
npm install
cp .env.example .env      # fill in production values
npm run release:check
npm run bundle            # AAB for Play
npm run apk:release       # APK for local device testing
```

Outputs:

```text
android/app/build/outputs/bundle/release/app-release.aab
android/app/build/outputs/apk/release/app-release.apk
```

Release builds must not include development-only TURN values. Leave
`EXPO_PUBLIC_TURN_URL`, `EXPO_PUBLIC_TURN_USERNAME` and
`EXPO_PUBLIC_TURN_CREDENTIAL` empty and configure `TURN_URLS` /
`TURN_SHARED_SECRET` on the Worker instead (see `docs/TURN.md`).

`npm run release:check` fails when:

- `EXPO_PUBLIC_APP_ENV=development` is set,
- any `EXPO_PUBLIC_TURN_*` credential is present, or
- the signaling URL uses cleartext `http://`.

This keeps long-lived TURN credentials out of the distributed bundle.

## 6. Verify the artifact

Install Android Build Tools (for example 36.0.0) and use `aapt2` / `apksigner`:

```bash
BT=$ANDROID_HOME/build-tools/36.0.0
AAB=android/app/build/outputs/bundle/release/app-release.aab
APK=android/app/build/outputs/apk/release/app-release.apk

# Signing certificate must NOT be CN=Android Debug
$BT/apksigner verify --print-certs "$APK"

# Package id, versions, SDK levels and native ABIs
$BT/aapt2 dump badging "$APK" | head -30

# Permissions in the merged release manifest
$BT/aapt2 dump permissions "$APK"

# 16 KB page-size compatibility of packaged .so files
unzip -l "$APK" | grep 'lib/'
```

For 16 KB page support, the 64-bit ABIs (`arm64-v8a`, `x86_64`) must have a
program header `LOAD` alignment of `0x4000` (16 KB). 32-bit ABIs
(`armeabi-v7a`, `x86`) run with 4 KB pages and normally keep `0x1000`. The
shipped APK/AAB must contain `arm64-v8a`. Check with:

```bash
unzip -o "$APK" 'lib/*/*.so' -d /tmp/farview-libs
for so in /tmp/farview-libs/lib/arm64-v8a/*.so \
          /tmp/farview-libs/lib/x86_64/*.so; do
  echo "$so"
  readelf -lW "$so" | grep LOAD
done
```

For the AAB, `bundletool` can generate an APK set and the same checks apply:

```bash
bundletool build-apks --bundle="$AAB" --output=/tmp/farview.apks \
  --mode=universal
unzip -p /tmp/farview.apks universal.apk > /tmp/farview-universal.apk
```

`bundletool` signs the generated APK set with a debug key by default; use the
same checks above on `universal.apk` for manifest, ABI and page-size inspection.

### Release checklist

- [ ] `app.farview.mobile` in `aapt2 dump badging`.
- [ ] `versionCode` higher than the currently published build.
- [ ] `versionName` matches `app.json` / Settings.
- [ ] Signer is the upload key, not `CN=Android Debug`.
- [ ] `targetSdkVersion` meets the current Play requirement.
- [ ] `arm64-v8a` native libraries are present.
- [ ] All 64-bit (`arm64-v8a`, `x86_64`) `.so` `LOAD` segments are 16 KB aligned.
- [ ] Permissions are only `CAMERA`, `INTERNET`, `ACCESS_NETWORK_STATE`,
      `CHANGE_NETWORK_STATE`, `MODIFY_AUDIO_SETTINGS`, `WAKE_LOCK`.
- [ ] `usesCleartextTraffic="false"` in the release manifest.
- [ ] No service-role key, keystore, long-lived TURN password or access token in
      the bundle or repository.

## 7. Play App Signing and upload

1. In Play Console, opt in to Play App Signing when creating the app.
2. Upload the AAB to internal testing first.
3. Confirm the SHA-1/SHA-256 fingerprints shown by Play match the upload key.
4. If Google Sign-In or other OAuth is used, add the Play App Signing SHA-1 to
   the Google Cloud OAuth client for Android.
5. Test install and update from internal testing on a physical device without
   Metro (see `docs/TEST_PLAN.md`, T22).

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Release build is unsigned | No `keystore.properties` and no `FARVIEW_UPLOAD_*` variables. |
| `SigningConfig "release" is missing` | Run `npm run prebuild` so the plugin applies. |
| Cleartext still allowed | Check `android/app/src/release/AndroidManifest.xml` and rebuild; `processReleaseMainManifest` must show `false`. |
| Wrong version code | Edit `app.json` and re-run `npm run prebuild`. |
| Old package id | `app.json` → `expo.android.package`; then `npm run prebuild` and reinstall (uninstall the old app first). |
| Lost upload key | Use Play Console → App integrity → upload key reset. |

## 9. Secrets hygiene

- `.env`, `server/.dev.vars`, `android/keystore.properties`, `site/config.js` and
  `*.jks` are gitignored. Keep it that way.
- `.env.example` contains placeholders only.
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` is public; `SUPABASE_SERVICE_ROLE_KEY`,
  `PAIRING_SECRET` and `TURN_SHARED_SECRET` are server-only.
- Rotate `TURN_SHARED_SECRET` if it is ever exposed; old credentials expire on
  their own, but new requests will fail until the Worker and coturn agree.
