import type { AppMode } from '../settings';

/**
 * Where a freshly signed-in user belongs.
 *
 * Google is the only sign-in method and the session is required for both
 * roles, so every sign-in ends here. A previously chosen mode skips the
 * chooser; with no saved mode the user picks Viewer or Camera. An explicit
 * `next` (deep link) always wins so flows such as camera pairing can resume.
 */
export function postSignInDestination(
  mode: AppMode,
  next?: string | null,
): string {
  const target = next?.trim();
  if (target) return target;
  if (mode === 'camera') return '/camera';
  if (mode === 'viewer') return '/home';
  return '/mode';
}
