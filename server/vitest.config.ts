import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          AUTH_TOKEN: 'test-token',
          // Use unique camera IDs per test so each test gets a fresh Room DO.
          ALLOW_ANY_CAMERA_ID: 'true',
        },
      },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 15_000,
  },
});
