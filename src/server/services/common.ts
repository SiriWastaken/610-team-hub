import "server-only";
import { FieldValue, type Transaction, type WriteBatch } from "firebase-admin/firestore";
import type { Actor } from "@/lib/domain";
import { col } from "../collections";

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} was not found. It may have been deleted.`);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

/** Append an audit entry inside the same batch or transaction as the change it records. */
export function audit(
  writer: WriteBatch | Transaction,
  actor: Actor,
  action: string,
  targetType: string,
  targetId: string,
  summary: string,
): void {
  const ref = col("auditLogs").doc();
  const entry = {
    action,
    actorId: actor.uid,
    actorName: actor.displayName,
    targetType,
    targetId,
    summary,
    createdAt: FieldValue.serverTimestamp(),
  };
  // Both writers share this overload; TypeScript cannot call a union of overloaded methods directly.
  (writer as WriteBatch).set(ref, entry);
}

export const now = () => FieldValue.serverTimestamp();

/** Firestore batches cap at 500 writes; split large fan-out updates. */
export function chunk<T>(items: T[], size = 400): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
