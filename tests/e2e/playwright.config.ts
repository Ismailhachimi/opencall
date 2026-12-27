import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  // Every test has its own workspace and phone number, so they run side by side.
  fullyParallel: true,
  workers: process.env.CI ? 3 : 8,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Needs the real speech service: docs/runbooks/development.md
  grepInvert: process.env.SPEECH ? undefined : /@speech/,
  forbidOnly: !!process.env.CI,
  // On GitHub, a failure is also written on the page of the run, where anybody can read it.
  reporter: [['list'], ['html', { open: 'never' }], ...(process.env.CI ? [['github'] as const] : [])],
  // Breaks services on purpose, so it runs alone, after everything else.
  projects: [
    { name: 'calls', testIgnore: 'resilience.spec.ts' },
    { name: 'resilience', testMatch: 'resilience.spec.ts', dependencies: ['calls'], fullyParallel: false },
  ],
  use: {
    baseURL: 'http://localhost:8180',
    locale: 'en-US',
    viewport: { width: 1400, height: 860 },
    permissions: ['microphone'],
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        // The agent "speaks" at 1000 Hz, in bursts: noise suppression would remove a steady tone.
        // The person on the phone speaks at 440 Hz. Tests tell them apart.
        `--use-file-for-fake-audio-capture=${fileURLToPath(new URL('./fixtures/agent-1000hz.wav', import.meta.url))}`,
      ],
    },
  },
});
