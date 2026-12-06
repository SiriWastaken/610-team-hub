"use client";

import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, inMemoryPersistence, setPersistence, type Auth } from "firebase/auth";

let auth: Auth | null = null;

/**
 * The browser SDK is used only to sign in and obtain an ID token. The server then issues its own
 * httpOnly session cookie, so nothing is persisted client-side.
 */
export async function clientAuth(): Promise<Auth> {
  if (auth) return auth;
  const app =
    getApps()[0] ??
    initializeApp({
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    });
  auth = getAuth(app);
  const emulator = process.env.NEXT_PUBLIC_AUTH_EMULATOR_URL;
  if (process.env.NODE_ENV !== "production" && emulator) connectAuthEmulator(auth, emulator, { disableWarnings: true });
  await setPersistence(auth, inMemoryPersistence);
  return auth;
}
