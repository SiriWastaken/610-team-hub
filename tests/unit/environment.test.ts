import { describe, expect, it } from "vitest";
import { assertSafeEnvironment } from "@/server/firebase-admin";

describe("production safety", () => {
  it("refuses to start a production server pointed at the emulators", () => {
    const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
    expect(() => assertSafeEnvironment(env({ NODE_ENV: "production", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" }))).toThrow();
    expect(() => assertSafeEnvironment(env({ NODE_ENV: "production", FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" }))).toThrow();
    expect(() => assertSafeEnvironment(env({ NODE_ENV: "production" }))).not.toThrow();
    expect(() => assertSafeEnvironment(env({ NODE_ENV: "development", FIREBASE_AUTH_EMULATOR_HOST: "x" }))).not.toThrow();
  });
});
