import { test as setup } from "@playwright/test";
import { resetAndSeed } from "./helpers";

setup("reset e2e emulators and create test accounts", async () => {
  await resetAndSeed();
});
