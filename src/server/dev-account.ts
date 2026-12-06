/** Synthetic email for emulator-only username logins. The .test TLD can never resolve to a real mailbox. */
export const devEmail = (username: string) => `${username.toLowerCase()}@teamhub-dev.test`;
