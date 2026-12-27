import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Playwright specs live in tests/e2e and have their own runner.
    include: ['tests/unit/**/*.test.ts'],
  },
});
