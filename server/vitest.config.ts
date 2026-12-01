import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        // No Supabase credentials: tests cover routing and input validation.
        // The pairing/device integration suite runs against a configured
        // deployment (see README → Testing).
        bindings: {},
      },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 15_000,
  },
});
