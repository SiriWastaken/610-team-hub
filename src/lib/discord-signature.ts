import { createPublicKey, verify } from "node:crypto";

/** The fixed prefix that wraps a raw 32-byte Ed25519 public key as SPKI DER, which Node can import. */
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** Discord signs `timestamp + body` with the app's Ed25519 key; every interaction must pass this check. */
export function verifyDiscordSignature(publicKeyHex: string, signatureHex: string, timestamp: string, body: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(publicKeyHex, "hex")]), format: "der", type: "spki" });
    return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signatureHex, "hex"));
  } catch {
    return false;
  }
}
