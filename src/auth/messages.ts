/** Human-friendly messages for Supabase auth failures. */
export function authErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Something went wrong. Please try again.';
  const message = raw.toLowerCase();

  if (message.includes('invalid login credentials')) {
    return 'Email or password is incorrect.';
  }
  if (message.includes('email not confirmed')) {
    return 'Confirm your email address first — check your inbox.';
  }
  if (message.includes('user already registered')) {
    return 'An account with this email already exists. Sign in instead.';
  }
  if (message.includes('password should be at least')) {
    return 'Use at least 8 characters for your password.';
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
