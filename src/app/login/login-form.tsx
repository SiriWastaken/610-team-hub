"use client";

import { GoogleAuthProvider, signInWithPopup, signOut, type Auth } from "firebase/auth";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { clientAuth } from "@/lib/firebase-client";
import { APP_NAME } from "@/lib/brand";

const MESSAGES: Record<string, string> = {
  "no-access": "Use your crescentschool.org Google account. Other accounts need an invitation from a mentor.",
  stale: "That sign-in took too long. Try again.",
  "invalid-token": "Google sign-in could not be verified. Try again.",
  Forbidden: `The server refused this address. Open ${APP_NAME} from its usual link and try again.`,
};

/** Firebase's error codes, in words someone can act on. Anything else shows its code so it can be reported. */
function googleError(code: string): string | null {
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return null;
  if (code === "auth/network-request-failed") return "Could not reach Google. Check your connection.";
  if (code === "auth/popup-blocked") return "Your browser blocked the Google window. Allow pop-ups for this site and try again.";
  if (code === "auth/unauthorized-domain")
    return `${window.location.hostname} is not an authorized domain in Firebase. Add it under Authentication, Settings, Authorized domains.`;
  return `Google sign-in failed (${code}). Try again.`;
}

export function LoginForm({ next, devLogin }: { next: string; devLogin: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState<"google" | "dev" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const authRef = useRef<Auth | null>(null);

  // Load Firebase before the click: browsers block a popup that opens after a slow await.
  useEffect(() => {
    clientAuth().then((a) => (authRef.current = a), () => {});
  }, []);

  async function google() {
    setPending("google");
    setError(null);
    try {
      const auth = authRef.current ?? (await clientAuth());
      const cred = await signInWithPopup(auth, new GoogleAuthProvider());
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: await cred.user.getIdToken() }),
      });
      await signOut(auth);
      if (!res.ok) {
        const { error: code } = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(MESSAGES[code ?? ""] ?? `Sign-in failed (${res.status}). Try again.`);
      }
      router.replace(next);
      router.refresh();
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(code ? googleError(code) : e instanceof Error ? e.message : "Sign-in failed. Try again.");
      setPending(null);
    }
  }

  async function dev(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending("dev");
    setError(null);
    const form = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: form.get("username"), password: form.get("password") }),
    }).catch(() => null);
    if (res?.ok) {
      router.replace(next);
      router.refresh();
      return;
    }
    const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    setError(body?.error ?? "Could not reach the server.");
    setPending(null);
  }

  return (
    <div className="mt-8 flex flex-col gap-6">
      <Button variant="secondary" className="h-9 w-full justify-center" onClick={google} disabled={pending !== null}>
        <GoogleIcon />
        {pending === "google" ? "Signing in…" : "Continue with Google"}
      </Button>

      {error && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {devLogin && (
        <form onSubmit={dev} className="flex flex-col gap-3 border-t border-line pt-6" autoComplete="off">
          <div>
            <p className="text-sm font-medium">Local testing account</p>
            <p className="text-xs text-fg-3">Emulator only. This form does not exist in production.</p>
          </div>
          <Field label="Username" htmlFor="username">
            <Input id="username" name="username" required autoCapitalize="none" spellCheck={false} />
          </Field>
          <Field label="Password" htmlFor="password">
            <Input id="password" name="password" type="password" required />
          </Field>
          <Button type="submit" variant="primary" className="h-9 justify-center" disabled={pending !== null}>
            {pending === "dev" ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      )}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92a8.78 8.78 0 0 0 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.83.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}
