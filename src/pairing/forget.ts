import { createPairingClient } from './api';
import { clearCameraCredentials, peekCameraCredentials } from './device';

/**
 * Remove this phone's camera registration as part of signing out.
 *
 * A registered camera normally keeps streaming with its device token while
 * nobody is signed in. That is deliberate for an always-on camera, but it
 * means the token must not outlive an explicit sign-out: otherwise a phone
 * that is sold, repaired or shared would keep feeding the previous account.
 *
 * Server first (so a removed camera closes its open streams), then local
 * credentials. Local deletion always runs, even when the server is
 * unreachable — an offline phone must not keep its token just because it could
 * not reach the API.
 */

export interface ForgetCameraResult {
  /** This phone had a camera registration stored locally. */
  hadRegistration: boolean;
  /** The server registration was deleted (or there was nothing to delete). */
  removed: boolean;
  /** Why the server deletion failed; local credentials are gone regardless. */
  error: string | null;
}

export async function forgetCameraRegistration(options: {
  signalingUrl: string;
  getAccessToken: () => Promise<string | null>;
  /** Registration id cached in settings, used when SecureStore is already empty. */
  knownDeviceId?: string | null;
}): Promise<ForgetCameraResult> {
  const stored = await peekCameraCredentials();
  const deviceId = stored.deviceId ?? options.knownDeviceId?.trim() ?? null;
  const hadRegistration = Boolean(deviceId);

  let removed = !deviceId;
  let error: string | null = null;

  if (deviceId) {
    try {
      const accessToken = await options.getAccessToken();
      if (!accessToken) throw new Error('You must be signed in.');
      const client = createPairingClient({
        signalingUrl: options.signalingUrl.trim(),
        token: accessToken,
        cameraToken: stored.token ?? undefined,
        cameraSecret: stored.secret ?? undefined,
      });
      await client.removeDevice(deviceId);
      removed = true;
    } catch (caught) {
      error =
        caught instanceof Error
          ? caught.message
          : 'Could not remove this camera from your account.';
    }
  }

  await clearCameraCredentials();
  return { hadRegistration, removed, error };
}
