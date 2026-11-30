let counter = 0;

/**
 * Short, collision-resistant ID for a single app launch. The server only
 * needs it to distinguish a reconnect from a second device, so Math.random is
 * sufficient here.
 */
export function createClientId(prefix: string): string {
  counter += 1;
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${counter}-${random}`;
}
