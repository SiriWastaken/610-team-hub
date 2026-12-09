import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/ui/icons";
import { APP_VERSION } from "@/lib/version";
import { isEmulatorMode } from "@/server/firebase-admin";
import { getSessionUser } from "@/server/session";
import { LoginForm } from "./login-form";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getSessionUser()) redirect("/");
  const { next } = await searchParams;
  const safeNext = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return (
    <main className="grid min-h-full place-items-center px-6 py-16">
      <div className="w-full max-w-[340px]">
        <Logo className="h-7" />
        <h1 className="mt-6 text-xl font-semibold tracking-tight">Sign in to {APP_NAME}</h1>
        <p className="mt-1.5 text-sm text-fg-2">Team 610 Crescent Coyotes. Use your crescentschool.org Google account.</p>
        <LoginForm next={safeNext} devLogin={isEmulatorMode()} />
        <p className="tabular mt-10 text-2xs text-fg-3">{APP_NAME} {APP_VERSION}</p>
      </div>
    </main>
  );
}
