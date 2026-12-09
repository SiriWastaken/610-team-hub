import { defineConfig, devices } from "@playwright/test";

process.loadEnvFile(".env.local"); // DEV_ADMIN_USERNAME / DEV_ADMIN_PASSWORD for the local testing account

// End-to-end tests run against their own emulators (ports 9199/8180, project demo-teamhub-e2e) and
// their own Next dev server on port 3100, so they never touch the data from `npm run dev`.
const PORT = 3100;
export const E2E = {
  baseURL: `http://localhost:${PORT}`,
  project: "demo-teamhub-e2e",
  authHost: "127.0.0.1:9199",
  firestoreHost: "127.0.0.1:8180",
};

// Test workers inherit these, so helpers can reach the e2e emulators with the Admin SDK.
process.env.GCLOUD_PROJECT = E2E.project;
process.env.FIREBASE_AUTH_EMULATOR_HOST = E2E.authHost;
process.env.FIRESTORE_EMULATOR_HOST = E2E.firestoreHost;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  outputDir: "test-results",
  expect: { timeout: 10_000 },
  use: { baseURL: E2E.baseURL, trace: "off", actionTimeout: 15_000, viewport: { width: 1360, height: 860 } },
  projects: [
    { name: "setup", testMatch: /global\.setup\.ts/ },
    { name: "desktop", testMatch: /.*\.spec\.ts/, testIgnore: /mobile\.spec\.ts/, dependencies: ["setup"] },
    { name: "mobile", testMatch: /mobile\.spec\.ts/, use: { ...devices["iPhone 13"], browserName: "chromium" }, dependencies: ["desktop"] },
  ],
  webServer: {
    command: `npx firebase emulators:exec --config firebase.e2e.json --project ${E2E.project} "next dev --port ${PORT}"`,
    url: `${E2E.baseURL}/login`,
    timeout: 180_000,
    reuseExistingServer: false,
    // SIGINT lets the Firebase CLI stop its Java emulator instead of orphaning it.
    gracefulShutdown: { signal: "SIGINT", timeout: 15_000 },
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      GCLOUD_PROJECT: E2E.project,
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: E2E.project,
      NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key", // the live journal signs in to Firestore from the browser
      NEXT_PUBLIC_FIREBASE_APP_ID: "demo-app",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${E2E.project}.firebaseapp.com`,
      NEXT_PUBLIC_AUTH_EMULATOR_URL: `http://${E2E.authHost}`,
      FIREBASE_AUTH_EMULATOR_HOST: E2E.authHost,
      FIRESTORE_EMULATOR_HOST: E2E.firestoreHost,
    },
  },
});
