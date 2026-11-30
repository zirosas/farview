# FarView

FarView is an Android-first React Native app for on-demand live video between two phones:

- **Camera phone:** stays in STANDBY on home Wi-Fi. Camera capture, encoding and transmission start only when a viewer joins.
- **Viewer phone:** joins from 4G/5G and receives the live feed through WebRTC.
- **Signaling:** Cloudflare Workers + Durable Objects relay authentication, SDP and ICE candidates. Media never passes through the Worker.
- **Connectivity:** WebRTC tries host/server-reflexive candidates first and uses TURN when a direct path is unavailable.

The app includes Camera Mode, Viewer Mode, fullscreen viewing, reconnect logic, connection diagnostics and shareable logs.

> **Security:** FarView uses one shared token for signaling. The token and any TURN credentials supplied through `EXPO_PUBLIC_*` are embedded in the app bundle. Treat a distributed APK as readable by its recipients. This setup is intended for a trusted, small-scale deployment; it does not provide user accounts or per-viewer access control.

---

## 1. What is implemented

### Camera Mode

- Fixed camera ID configuration.
- Signaling registration and heartbeat.
- Rear camera capture, local preview and landscape lock while streaming.
- Automatic capture start when a viewer joins.
- WebRTC offer creation, ICE exchange and answer handling.
- Immediate capture/encoder shutdown when the viewer leaves.
- Manual stop, signaling reconnect and ICE/session restart.
- Connection, ICE, bitrate, FPS, packet loss, RTT, battery and log display.

### Viewer Mode

- Camera ID selection from the Worker allowlist plus manual entry.
- Camera online/offline indication.
- Connect/disconnect and reconnect.
- WebRTC answer creation and ICE exchange.
- Live `RTCView`, fullscreen and landscape mode.
- Inbound media diagnostics and shareable logs.
- Automatic fresh-stream request after signaling reconnect or WebRTC failure.

### Signaling server

- One Durable Object per camera ID.
- WebSocket Hibernation API and alarm-based sweeps.
- Fixed-token authentication in the first `hello` message.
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
│   ├── _layout.tsx
│   ├── index.tsx                # Settings and mode selection
│   ├── camera.tsx               # Camera Mode
│   └── viewer.tsx               # Viewer Mode
├── src/
│   ├── components/              # Shared UI
│   ├── hooks/                   # Controllers, stats, battery, logs
│   ├── signaling/               # Reconnecting WebSocket client
│   ├── settings.tsx             # AsyncStorage-backed settings
│   ├── utils/
│   └── webrtc/                  # ICE config and camera/viewer sessions
├── shared/
│   └── protocol.ts              # Message types and runtime validation
├── server/
│   ├── src/
│   │   ├── index.ts             # Worker routing
│   │   ├── room.ts              # Room Durable Object
│   │   └── env.ts
│   ├── test/signaling.test.ts
│   ├── wrangler.jsonc
│   └── package.json
├── app.json
├── .env.example
└── docs/
    └── TEST_PLAN.md
```

`shared/protocol.ts` is imported by both the app and the Worker. Metro is configured to exclude `server/` from the app bundle.

---

## 3. Architecture

```text
Camera phone                                 Viewer phone
┌─────────────────────┐                      ┌─────────────────────┐
│ Camera Mode         │                      │ Viewer Mode         │
│ standby / capture    │                      │ camera ID input     │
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
- A TURN service for realistic 4G/5G → home Wi-Fi testing. STUN alone does not work through every NAT/firewall combination.

### TURN options

Use a standards-compatible TURN service. The app accepts `turn:` and `turns:` URLs with a username and credential.

A temporary “Force relay” switch is available under **ICE / TURN** on the home screen. It is useful for proving the TURN path independently of candidate selection.

---

## 5. Install and configure the app

From the repository root:

```bash
npm install
cp .env.example .env
```

Edit `.env`:

```dotenv
EXPO_PUBLIC_SIGNALING_URL=https://farview-signaling.<account>.workers.dev
EXPO_PUBLIC_CAMERA_ID=camera-01
EXPO_PUBLIC_AUTH_TOKEN=replace-with-a-long-random-token

EXPO_PUBLIC_STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302

EXPO_PUBLIC_TURN_URL=turn:turn.example.com:3478?transport=udp
EXPO_PUBLIC_TURN_USERNAME=your-turn-user
EXPO_PUBLIC_TURN_CREDENTIAL=your-turn-credential
EXPO_PUBLIC_FORCE_RELAY=false
```

Notes:

- `EXPO_PUBLIC_*` values are embedded in the JavaScript bundle and APK.
- Settings are persisted in AsyncStorage and can also be changed on the home screen.
- For local Worker development from a phone on the same LAN, use `http://<computer-LAN-IP>:8787`.
- The Android build permits cleartext HTTP for LAN development. Use HTTPS/WSS for a deployed Worker.
- Restart the Expo bundler after changing `.env`.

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

Open FarView on both phones. Enter the same Worker URL and auth token on each device. The Viewer can select a configured Camera ID; the Camera phone must use one of the IDs allowed by the Worker.

---

## 6. Run the signaling server locally

Cloudflare Wrangler is installed in `server/node_modules`; no global installation is required.

```bash
cd server
npm install
cp .dev.vars.example .dev.vars
```

Set `.dev.vars` to match the app:

```dotenv
AUTH_TOKEN=replace-with-a-long-random-token
# ALLOW_ANY_CAMERA_ID=true
```

Leave `ALLOW_ANY_CAMERA_ID` disabled unless you are deliberately testing other IDs. A deployed Worker accepts the IDs listed in `CAMERA_ID` and `CAMERA_IDS` in `wrangler.jsonc`.

Start Wrangler:

```bash
npm run dev
```

Wrangler prints a local URL, normally `http://127.0.0.1:8787`. For a phone on the same LAN, enter the computer's LAN IP instead of `127.0.0.1`.

Health check:

```bash
curl http://127.0.0.1:8787/health
```

Expected response shape:

```json
{
  "ok": true,
  "service": "farview-signaling",
  "protocol": 1,
  "time": "..."
}
```

### Server checks

```bash
cd server
npm run typecheck
npm test
```

The test suite covers authentication, room registration, viewer/camera presence, SDP/ICE relay, stop-stream, ping response, heartbeat timeout, session timeout and newest-connection replacement.

---

## 7. Deploy to Cloudflare

1. Authenticate Wrangler:

   ```bash
   cd server
   npx wrangler login
   ```

2. Confirm the Worker name, camera ID and limits in `server/wrangler.jsonc`.
3. Set the authentication secret:

   ```bash
   npx wrangler secret put AUTH_TOKEN
   ```

   Use the same value as `EXPO_PUBLIC_AUTH_TOKEN` in the app. Do not use the example token for a shared test.

4. Deploy:

   ```bash
   npm run deploy
   ```

5. Copy the deployed `https://...workers.dev` URL into the app.

The Durable Object migration is already declared in `wrangler.jsonc`. The first deployment creates the `Room` SQLite-backed Durable Object class.

### Optional environment overrides

In `server/wrangler.jsonc`:

```jsonc
"vars": {
  "CAMERA_ID": "camera-01",
  "CAMERA_IDS": "camera-01,camera-02",
  "HEARTBEAT_TIMEOUT_MS": "30000",
  "SESSION_MAX_MS": "1800000"
}
```

`CAMERA_ID` is kept for backwards compatibility. `CAMERA_IDS` is a comma-separated allowlist of camera IDs. The Viewer fetches this list from the authenticated `/cameras` endpoint.

`SESSION_MAX_MS = 0` disables the viewer session limit. The default is 30 minutes.

---

## 8. Configure STUN/TURN

The defaults use Google's public STUN servers. TURN credentials are provider-specific.

### App configuration

Use the home screen **ICE / TURN** section or `.env`:

```dotenv
EXPO_PUBLIC_TURN_URL=turn:turn.example.com:3478?transport=udp
EXPO_PUBLIC_TURN_USERNAME=...
EXPO_PUBLIC_TURN_CREDENTIAL=...
```

For TLS TURN, use `turns:` and the provider's port, for example:

```dotenv
EXPO_PUBLIC_TURN_URL=turns:turn.example.com:5349?transport=tcp
```

### Verification procedure

1. Connect with TURN disabled on the same Wi-Fi. A direct candidate pair should succeed.
2. Put the viewer on cellular data with normal ICE policy. Direct may work, or TURN may be selected.
3. Enable **Force relay** and reconnect. The Diagnostics path must show `relay`.
4. Disable **Force relay** again before the final Wi-Fi/cellular test.

If direct fails and no TURN server is configured, the app will retry but cannot bypass a restrictive NAT. This is expected behavior, not a signaling failure.

---

## 9. Build an Android development APK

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

The debug APK is a development build and can load the JavaScript bundle from Metro. To build an APK with the JavaScript bundle included, use:

```bash
cd android
./gradlew assembleRelease
```

The generated Android project currently signs the release variant with a debug key. Configure a release signing key before distributing the APK. The build produces:

```text
android/app/build/outputs/apk/release/app-release.apk
```

### Android permissions

`expo prebuild` generates an Android manifest that includes:

- `CAMERA`
- `INTERNET`
- `ACCESS_NETWORK_STATE`
- `CHANGE_NETWORK_STATE`
- `MODIFY_AUDIO_SETTINGS`
- `WAKE_LOCK`

The WebRTC config plugin's `RECORD_AUDIO` permission and Bluetooth permissions are explicitly removed. The Expo development menu may merge `SYSTEM_ALERT_WINDOW` and local-network permissions into debug APKs; these are development-only and are not used by FarView's streaming code.

### iOS note

Common TypeScript code is cross-platform and iOS camera usage text is configured in `app.json`. The iOS build and device behavior have not been verified.

---

## 10. Two-phone smoke test

1. Deploy or start the signaling server.
2. Configure a TURN server on both phones.
3. Open **Camera** on phone A and confirm **Signaling online / Standby**.
4. Confirm there is no camera preview while no viewer is present.
5. Open **Viewer** on phone B and enter the same Camera ID.
6. Select **Connect**.
7. Confirm the camera preview appears only after the viewer joins.
8. Confirm the viewer receives live video and Diagnostics shows a connected ICE state.
9. Record the direct/relay path, connection time, bitrate, FPS and RTT.
10. Select **Disconnect** on the viewer.
11. Confirm the camera immediately returns to Standby and stops capture.
12. Reconnect from cellular data and repeat.
13. Enable **Force relay**, reconnect, and confirm the path changes to relay.

Use the Share action in Diagnostics to export logs for a failed case.

The full matrix and pass criteria are in [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md).

---

## 11. Operational behavior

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

`expo-keep-awake` prevents the screen from sleeping only while an active camera stream is present, allowing the phone to sleep normally in Standby. Android may stop media when the app is backgrounded or the screen turns off. A foreground service is not implemented; test this behavior on the target devices.

---

## 12. Troubleshooting

### “Signaling error” or repeated reconnect

- Check the Worker URL, including `https://` or a LAN `http://` URL.
- Check that Camera ID and token exactly match the Worker configuration.
- Confirm the camera phone can reach the Worker.
- For local development, do not use `localhost` or `127.0.0.1` on the phone.
- Check Cloudflare Worker logs.

### Camera remains in Standby

- Confirm the viewer is in the same room and the server reports the camera online.
- Confirm camera permission is granted.
- Check the camera log for `getUserMedia` or encoder errors.
- Stop and restart the stream once to clear a stale session.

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

## 13. Security & privacy

FarView uses a shared-token security model. Review these properties before deploying it:

- A shared token is embedded in the client and validated during signaling.
- Media is not recorded or stored.
- Signaling state is ephemeral.
- Diagnostics stay on-device unless shared manually.
- TURN relays encrypted media only when direct WebRTC is unavailable.
- The Android build permits cleartext traffic; use HTTPS/WSS outside LAN development.
- Do not commit `.env`, `.dev.vars`, tokens, TURN credentials, private endpoints, or device logs.

## 14. Known limitations

- A small camera-ID allowlist and one viewer at a time per camera.
- Shared fixed token embedded in the client.
- No user accounts, database, QR pairing, recording, push or multi-viewer support.
- No foreground service; background/screen-off behavior requires device testing.
- Device-level encoder behavior, thermal throttling and battery drain vary by handset.
- Physical two-phone Wi-Fi/4G validation has not been completed.

See [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) for the remaining device tests.
