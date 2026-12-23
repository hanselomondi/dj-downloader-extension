import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    reporters: process.env.CI ? ['default', 'github-actions', 'junit'] : ['default'],
    outputFile: { junit: './junit.xml' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        // Test helpers themselves.
        'src/test/**',
        'src/**/*.test.{ts,tsx}',
        // Type-only declarations produce no runtime code.
        'src/**/*.d.ts',
      ],
      // Thin Chrome/DOM glue lives in entrypoints/ (outside `include`) and is covered by
      // Playwright E2E tests in e2e/. Everything under src/ must stay at 100%.
      thresholds: { lines: 100, branches: 100, functions: 100, statements: 100 },
      reporter: [
        'text',
        // Only files below 100%, written to a file so CI can show it in the job summary.
        ['text', { file: 'coverage-gaps.txt', skipFull: true }],
        'text-summary',
        'html',
        'json-summary',
      ],
      reportOnFailure: true,
    },
  },
});
