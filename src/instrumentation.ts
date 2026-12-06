// Fail at boot, not on first request, if a production server is pointed at the emulators.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertSafeEnvironment } = await import("@/server/firebase-admin");
  assertSafeEnvironment(process.env);
}
