# FarView Test Plan

## 1. Purpose

Validate that FarView can provide on-demand live video between two Android phones in the required network conditions:

- Camera phone on home Wi-Fi.
- Viewer phone on 4G/5G.
- WebRTC direct connection preferred, TURN fallback available through short-lived Worker-issued credentials.
- Camera capture and transmission completely stopped when no viewer is present.
- Account sign-up, device pairing and account deletion work against the production services.

This plan covers Stages 1–3 in detail. Stage 4 background behavior is included as a device follow-up because a foreground service is not implemented.

---

## 2. Test environment

Record the following for every device run:

| Item | Camera phone | Viewer phone |
|---|---|---|
| Manufacturer / model | | |
| Android version | | |
| CPU / chipset | | |
| RAM | | |
| Camera resolutions reported | | |
| Network type | Home Wi-Fi | 4G/5G |
| Carrier / Wi-Fi AP | | |
| App build / commit | | |
| Build type (debug/release) | | |
| Worker URL | | |
| TURN provider / URL | | |
| TURN credential source (Worker or dev-only static) | | |

Also record:

- TURN URL and transport (UDP/TCP/TLS), without credentials.
- Whether Force relay was enabled.
- Battery level at start and end.
- Ambient/device temperature if available.
- Logs exported from both Diagnostics panels.

---

## 3. Preconditions

1. App TypeScript check passes (`npm run typecheck`).
2. Server TypeScript check and integration tests pass (`npm --prefix server run typecheck`, `npm run server:test`).
3. Signaling server is reachable from both phones over HTTPS/WSS.
4. The viewer has a confirmed account; the camera has been paired and approved by that account.
5. Worker `TURN_URLS` and `TURN_SHARED_SECRET` are configured and a `/turn-credentials` request succeeds for a signed-in test user.
6. Camera permission has been granted.
7. Camera phone is plugged in or has sufficient battery for the test.
8. Battery optimisation is disabled on the camera phone for consistent device testing.
9. For release verification, the AAB is installed from Play internal testing (or a locally signed release APK) and does not load JavaScript from Metro.

---

## 4. Test cases

### T01 — Account, pairing and room validation

**Steps**

1. Attempt to connect to a camera without being signed in.
2. Sign in as an account that does not have the camera in its home and select Connect.
3. Repeat with an invalid Camera ID.
4. Sign in as the owning account, pair/approve the camera, and connect.

**Expected**

- Unauthenticated requests are rejected (HTTP 401 / socket close).
- A signed-in non-member cannot join the room.
- Unknown camera IDs do not enter a streaming state.
- The owning account produces `hello-ok` and an online/offline camera indication.

**Evidence:** Diagnostics logs and server response/close reason.

---

### T02 — Camera standby with no viewer

**Steps**

1. Open Camera Mode with no viewer connected.
2. Wait for 2 minutes.
3. Observe the preview, diagnostics and camera indicator.

**Expected**

- Signaling is online.
- Session is Standby.
- No camera preview is rendered.
- No `getUserMedia` stream or outbound RTP exists.
- No video is encoded or transmitted.

**Evidence:** Camera logs and device camera indicator.

---

### T03 — Viewer-triggered capture start

**Steps**

1. Keep the camera in Standby.
2. Connect the viewer.
3. Observe both devices.

**Expected**

- Camera moves through Starting camera → Connecting → Live.
- Preview appears only after the viewer request.
- Viewer receives a live 720p-class landscape image.
- Audio is absent.

**Evidence:** Screenshots and Diagnostics on both phones.

---

### T04 — Same-Wi-Fi direct connection

**Steps**

1. Put both phones on the same Wi-Fi.
2. Disable Force relay.
3. Connect and stream for 5 minutes.

**Expected**

- PeerConnection and ICE are connected.
- Selected candidate pair is direct where the network permits it.
- Video remains visible with no repeated restart loop.
- Connection time is recorded.

**Evidence:** ICE state, candidate types, connection time, FPS and bitrate.

---

### T05 — Wi-Fi camera / cellular viewer

**Steps**

1. Keep the camera on home Wi-Fi.
2. Put the viewer on 4G/5G with Wi-Fi disabled.
3. Connect with normal ICE policy.
4. Stream for 10 minutes.

**Expected**

- Signaling succeeds from both networks.
- WebRTC connects directly or through TURN.
- Video remains usable.
- The Diagnostics path and actual network metrics are visible.

**Evidence:** Path, RTT, packet loss, FPS and bitrate on both phones.

---

### T06 — Forced TURN relay

**Steps**

1. Enable Force relay in app settings.
2. Reconnect both sessions.
3. Confirm the app requested short-lived credentials from `POST /turn-credentials`.
4. Stream for 5 minutes.
5. Check the selected candidate pair.

**Expected**

- All ICE traffic uses relay candidates.
- Diagnostics reports relay.
- Video streams successfully through TURN.
- No direct candidate is selected.
- The TURN username includes an expiry timestamp and the credential is not a value from `.env`.

**Evidence:** ICE path and logs from both phones.

---

### T07 — Viewer disconnect releases camera resources

**Steps**

1. Establish a live stream.
2. Select Disconnect on the viewer.
3. Immediately observe the camera.
4. Reconnect once and repeat by force-closing the viewer app.

**Expected**

- Camera receives `viewer-left` or socket close.
- Local camera tracks are stopped.
- Preview disappears.
- PeerConnection is closed.
- Camera returns to Standby and sends no outbound RTP.

**Evidence:** Camera logs and camera indicator.

---

### T08 — Camera manually stops streaming

**Steps**

1. Establish a live stream.
2. Select Stop stream on the camera.

**Expected**

- Viewer receives `stream-stopped` and disconnects.
- Camera stops capture immediately.
- Both sides return to an idle/standby state.
- A later viewer connection can start a new session.

**Evidence:** Logs from both phones.

---

### T09 — Signaling reconnect

**Steps**

1. Establish a stream.
2. Disable Wi-Fi on the viewer for 10 seconds.
3. Re-enable it.
4. Repeat on the camera.

**Expected**

- Signalling client reconnects with backoff.
- New connection replaces stale socket.
- Viewer requests a fresh stream after reconnect.
- Live video resumes without manual app restart.

**Evidence:** Timestamped logs and any gap duration.

---

### T10 — ICE failure and restart

**Steps**

1. Establish a stream.
2. Change networks or temporarily block TURN/STUN access.
3. Observe failure and recovery.

**Expected**

- Failed/disconnected state is detected.
- PeerConnection is torn down.
- Camera restarts capture after backoff if the viewer remains.
- If connectivity is restored, live video resumes.

**Evidence:** ICE state transitions and restart logs.

---

### T11 — Heartbeat timeout

**Steps**

1. Suspend the network path long enough for no WebSocket traffic to reach the server, or use a controlled test proxy.
2. Wait longer than 30 seconds.

**Expected**

- Server closes the socket with heartbeat timeout code.
- Clients reconnect rather than remaining stuck online.
- Session resources are cleaned up and recovered.

**Evidence:** Close code, reason and client reconnect log.

---

### T12 — Viewer session timeout

**Steps**

1. Temporarily set `SESSION_MAX_MS` to 60000 for a controlled test.
2. Keep a viewer connected for more than 60 seconds.
3. Restore 1800000 afterward.

**Expected**

- Server sends session-timeout and closes with code 4002.
- Viewer stops instead of reconnecting automatically.
- Camera stops capture and returns to Standby.

**Evidence:** Logs and server alarm behavior.

---

### T13 — New connection replaces stale connection

**Steps**

1. Connect a camera and viewer.
2. Force-stop the camera app without a clean disconnect.
3. Reopen Camera Mode on the same phone.
4. Repeat from the viewer side.

**Expected**

- New socket replaces the stale socket.
- Old connection is closed with code 4003.
- New session starts and becomes live.

**Evidence:** Close code and `hello-ok` logs.

---

### T14 — Permission denied

**Steps**

1. Revoke camera permission in Android settings.
2. Open Camera Mode and request a stream.

**Expected**

- Permission failure is visible.
- No crash occurs.
- Session enters Failed with a useful message.
- Granting permission allows retry.

**Evidence:** Error log and UI state.

---

### T15 — Fullscreen and orientation

**Steps**

1. Establish a stream.
2. Enter fullscreen on the viewer.
3. Rotate the device and exit fullscreen.

**Expected**

- Video fills the screen without distortion.
- Fullscreen uses landscape orientation.
- Exit restores normal navigation and portrait orientation.
- Streaming continues throughout.

**Evidence:** Screenshot or short video.

---

### T16 — Metrics sanity

**Steps**

1. Stream for 5 minutes on each network path.
2. Compare both devices' diagnostics.

**Expected**

- Bitrate is nonzero and normally below the configured cap after startup.
- FPS is nonzero and near 15, subject to device/network conditions.
- Bytes sent/received increase monotonically.
- Packet loss and RTT are finite.
- Camera reports outbound metrics; viewer reports inbound metrics.
- Direct/relay classification matches the selected candidate pair.

**Evidence:** Diagnostic screenshots or exported logs.

---

### T17 — No TURN under restrictive NAT

**Steps**

1. Unset `TURN_URLS` / `TURN_SHARED_SECRET` on a staging Worker (or block TURN ports).
2. Test from a network where direct WebRTC is blocked.
3. Restore TURN and repeat.

**Expected**

- Without TURN, connection fails/retries rather than falsely reporting Live, and Diagnostics shows a TURN-unavailable warning.
- With valid TURN, connection succeeds and reports relay.

**Evidence:** ICE logs, path classification and the revealed TURN warning.

---

### T18 — Stage 4 screen-off/background behavior

**Steps**

1. Start a live stream on the camera.
2. Turn the screen off.
3. Repeat with the app backgrounded.
4. Observe for 10 minutes.

**Expected**

- While Camera Mode is running, the screen stays on and standby/screen-timeout does not make the camera go offline.
- If the screen is turned off manually or the app is backgrounded, media may still be interrupted because no foreground service is implemented.
- Behavior is recorded per device and does not crash.
- Foreground service is added only if uninterrupted background streaming is required.

**Evidence:** Duration, device model, logs and restart behavior.

---

### T19 — Soak and battery/thermal check

**Steps**

1. Run a 30-minute session, matching the server limit.
2. Keep the camera and viewer powered consistently.
3. Record start/end battery and any thermal warnings.
4. Note reconnects and picture freezes.

**Expected**

- Session reaches the configured limit or is intentionally stopped.
- No unbounded restart loop or memory/log leak is observed.
- Battery and thermal behavior are acceptable for the target hardware.

**Evidence:** Battery readings, logs and device temperature.

---

### T20 — Short-lived TURN credential expiry and refresh

**Steps**

1. Set `TURN_TTL_SECONDS=60` on a staging Worker.
2. Connect a viewer with Force relay and keep it connected past 60 seconds.
3. Disconnect and reconnect after the credentials have expired.
4. Restore `TURN_TTL_SECONDS` afterward.

**Expected**

- An unauthenticated `GET /turn-credentials` returns 401.
- An authenticated request returns `iceServers`, a `<expiry>:<id>` username and an `expiresAt` in the near future.
- Streaming still succeeds on reconnect with freshly issued credentials.
- Rate limiting returns 429 after the configured number of requests in the window.

**Evidence:** Worker logs, response bodies with credentials redacted, and Diagnostics.

---

### T21 — Account deletion (in-app and web)

**Steps**

1. Create a test account, pair a camera and start a live stream.
2. Delete the account from Settings → Account while the stream is live.
3. Repeat with a second test account using `site/delete-account.html` in a browser.
4. Try to sign in again and try to reconnect the camera with its old credentials.

**Expected**

- The live stream closes.
- Account, homes, devices, pairings and camera credentials are gone.
- Sign-in fails and the old camera token cannot join.
- The web page reports success and the app's in-app deletion shows the same result.

**Evidence:** Before/after database rows (counts only), Worker logs, and UI screenshots.

---

### T22 — Release build install and update

**Steps**

1. Install the previous internal-testing build, create an account and pair a camera.
2. Upload a new AAB with an incremented `versionCode` to internal testing.
3. Update through Play and relaunch without Metro.
4. Verify version name/code in Settings and confirm the account and pairing persist.

**Expected**

- The app launches with the bundled JavaScript (no development server).
- The version shown in Settings matches `app.json`.
- Account session and pairing survive the update.
- The released build requests only the expected permissions and uses HTTPS/WSS.

**Evidence:** Play Console version, Settings screenshot, `adb shell dumpsys package` / `aapt dump permissions`.

---

## 5. Exit criteria

FarView is considered functionally successful when:

- T01–T03, T07–T09 and T14–T16 pass on physical devices.
- T04 passes on the same Wi-Fi.
- T05 and T06 pass with Wi-Fi camera and cellular viewer, including a verified TURN relay path.
- T20 passes for credential expiry and refresh.
- T21 passes for both in-app and web account deletion.
- T22 passes for a Play-delivered release build and update.
- Capture is proven off in Standby and after disconnect.
- No unhandled crash or permanent stuck state occurs during a 30-minute session.

Stage 4 tests T18–T19 are measured and documented. A foreground service is a follow-up if screen-off/background continuity is mandatory.

---

## 6. Result recording template

| Test | Date | Build | Result | Evidence / notes |
|---|---|---|---|---|
| T01 | | | | |
| T02 | | | | |
| T03 | | | | |
| ... | | | | |
| T20 | | | | |
| T21 | | | | |
| T22 | | | | |

Use **Pass**, **Fail**, **Blocked**, or **Not run**. Attach exported Diagnostics logs for every failure.
