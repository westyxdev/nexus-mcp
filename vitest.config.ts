import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      // v8 provider - Node's built-in coverage; produces an LCOV report that
      // SonarQube reads (sonar.javascript.lcov.reportPaths=coverage/lcov.info).
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: 'coverage',
      include: ['src/**/*.ts'],
      // Exclude only the test files themselves; everything else (incl. the
      // index.ts entrypoint) is measured so the coverage number stays honest.
      exclude: ['src/**/*.test.ts'],
    },
  },
});
