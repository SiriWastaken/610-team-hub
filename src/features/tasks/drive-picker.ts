"use client";

/**
 * Google Drive Picker. Runs only when the three public keys below are set; otherwise the card keeps
 * plain link pasting. The drive.file scope lets Team Hub see only the files someone picks, nothing else.
 * Setup: docs/DEVELOPMENT.md, "Google Drive picker".
 */
const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_API_KEY;
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
const APP_ID = process.env.NEXT_PUBLIC_GOOGLE_APP_ID; // the Cloud project number

export const drivePickerEnabled = Boolean(API_KEY && CLIENT_ID && APP_ID);

export type PickedFile = { url: string; name: string };

// ponytail: the Google libraries ship no types worth installing for three calls.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const g = () => window as unknown as { gapi: Any; google: Any };

const loaded = new Map<string, Promise<void>>();
function load(src: string): Promise<void> {
  if (!loaded.has(src))
    loaded.set(
      src,
      new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => {
          loaded.delete(src);
          reject(new Error("Could not load Google Drive. Check your connection."));
        };
        document.head.append(s);
      }),
    );
  return loaded.get(src)!;
}

let token: { value: string; expires: number } | null = null;

function accessToken(email: string): Promise<string> {
  if (token && token.expires > Date.now() + 60_000) return Promise.resolve(token.value);
  return new Promise((resolve, reject) => {
    const client = g().google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: "https://www.googleapis.com/auth/drive.file",
      login_hint: email,
      callback: (r: { access_token?: string; expires_in?: number; error?: string }) => {
        if (!r.access_token) return reject(new Error(r.error === "access_denied" ? "" : "Google Drive sign-in failed."));
        token = { value: r.access_token, expires: Date.now() + (r.expires_in ?? 3000) * 1000 };
        resolve(r.access_token);
      },
      error_callback: () => reject(new Error("")), // popup closed
    });
    client.requestAccessToken({ prompt: "" });
  });
}

let ready: Promise<void> | null = null;
/** Load early (when a card opens): the sign-in popup must open within a moment of the click or browsers block it. */
export function preloadDrivePicker(): Promise<void> {
  ready ??= Promise.all([load("https://apis.google.com/js/api.js"), load("https://accounts.google.com/gsi/client")])
    .then(() => new Promise<void>((resolve) => g().gapi.load("picker", resolve)))
    .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}

/** Opens the picker and resolves with the chosen files (empty if the person cancels). */
export async function pickDriveFiles(email: string): Promise<PickedFile[]> {
  await preloadDrivePicker();
  const oauth = await accessToken(email);
  const { picker } = g().google;
  return new Promise((resolve) => {
    new picker.PickerBuilder()
      .addView(new picker.DocsView().setIncludeFolders(true).setSelectFolderEnabled(true))
      // The team's shared drives get their own tab.
      .addView(new picker.DocsView().setEnableDrives(true).setIncludeFolders(true).setSelectFolderEnabled(true))
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(oauth)
      .setDeveloperKey(API_KEY)
      .setAppId(APP_ID)
      .setCallback((data: { action: string; docs?: { url: string; name: string }[] }) => {
        if (data.action === picker.Action.PICKED) resolve((data.docs ?? []).map((d) => ({ url: d.url, name: d.name })));
        else if (data.action === picker.Action.CANCEL) resolve([]);
      })
      .build()
      .setVisible(true);
  });
}
