/** Human-friendly messages for Supabase and native auth failures. */
export function authErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Something went wrong. Please try again.';
  const message = raw.toLowerCase();

  if (message.includes('invalid id token') || message.includes('id_token')) {
    return 'Google sign-in could not be verified. Try again.';
  }
  if (message.includes('nonce')) {
    return 'Google sign-in could not be verified. Try again.';
  }
  if (message.includes('rate limit') || message.includes('too many')) {
    return 'Too many attempts. Wait a moment and try again.';
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'Could not reach the server. Check your connection.';
  }
  if (message.includes('supabase is not configured')) {
    return 'This build is missing its Supabase configuration.';
  }
  return raw;
}
