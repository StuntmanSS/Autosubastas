import crypto from 'node:crypto';
import {
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { HttpError } from '../errors.ts';
import {
  isFirestoreTimestamp,
  isRecord,
  isValidIdempotencyKey,
} from '../validators/utf16Validators.ts';

export type IdempotencyOperation =
  | 'create_draft'
  | 'update_draft'
  | 'create_submit'
  | 'update_submit'
  | 'moderate_approve'
  | 'moderate_reject'
  | 'moderate_cancel';

export interface IdempotencyRecordDoc {
  keyHash: string;
  actorUid: string;
  operation: IdempotencyOperation;
  requestHash: string;
  statusCode: number;
  responseBody: Record<string, unknown>;
  auctionId: string;
  createdAt: Timestamp;
  expiresAt: Timestamp;
}

export interface IdempotencyReplayResult<T extends Record<string, unknown>> {
  replayed: true;
  statusCode: number;
  body: T;
}

export type IdempotencyWriteMode = 'create_new' | 'overwrite_expired';

export type IdempotencyResolution<T extends Record<string, unknown>> =
  | ({ kind: 'replay' } & IdempotencyReplayResult<T>)
  | { kind: 'create_new' }
  | { kind: 'overwrite_expired' };

export interface ServiceMutationResult<T extends Record<string, unknown>> {
  replayed: boolean;
  statusCode: number;
  body: T;
}

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    if (obj[key] !== undefined) {
      sorted[key] = canonicalizeValue(obj[key]);
    }
  }
  return sorted;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function computeRequestHash(operation: IdempotencyOperation, payload: unknown): string {
  return sha256Hex(`${operation}:${canonicalJsonStringify(payload)}`);
}

export function parseOptionalIdempotencyKeyHeader(rawHeader: unknown): string | null {
  if (rawHeader === undefined || rawHeader === null || rawHeader === '') {
    return null;
  }
  if (typeof rawHeader !== 'string') {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'La cabecera Idempotency-Key debe ser una cadena válida.',
      retryable: false,
    });
  }
  const trimmed = rawHeader.trim();
  if (!trimmed) return null;
  if (!isValidIdempotencyKey(trimmed)) {
    throw new HttpError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message:
        'La cabecera Idempotency-Key solo admite caracteres alfanuméricos, guiones y guiones bajos (1..128).',
      retryable: false,
    });
  }
  return trimmed;
}

export function getIdempotencyDocRef(
  db: Firestore,
  actorUid: string,
  idempotencyKey: string
): { ref: DocumentReference; keyHash: string } {
  const keyHash = sha256Hex(idempotencyKey);
  const docId = `${actorUid}_${keyHash}`;
  return {
    ref: db.collection('apiIdempotency').doc(docId),
    keyHash,
  };
}

/**
 * Resuelve el estado lógico de una clave de idempotencia dentro de la misma transacción Firestore:
 * - Inexistente -> `create_new` (se escribirá con `tx.create()`).
 * - Caducado (`expiresAt <= now`, o legacy sin `expiresAt` con `createdAt + 24h <= now`) -> `overwrite_expired` (`tx.set()`).
 * - Corrupto (no es registro, `expiresAt` no-Timestamp, o ausentes tanto `expiresAt` como `createdAt` Timestamp) -> fail-closed 409.
 * - Vigente -> `replay` si coinciden actorUid/operation/requestHash y la respuesta es válida; 409 en caso contrario.
 */
export function resolveIdempotencyReplay<T extends Record<string, unknown>>(
  snap: DocumentSnapshot | null,
  expected: {
    actorUid: string;
    operation: IdempotencyOperation;
    requestHash: string;
    now: Timestamp;
  }
): IdempotencyResolution<T> {
  if (!snap || !snap.exists) {
    return { kind: 'create_new' };
  }

  const data = snap.data();
  if (!isRecord(data)) {
    throw new HttpError({
      statusCode: 409,
      code: 'IDEMPOTENCY_KEY_CONFLICT',
      message: 'La clave de idempotencia ya existe con un estado corrupto o incompatible.',
      retryable: false,
    });
  }

  const nowMs = expected.now.toMillis();
  const hasExpiresAtKey = 'expiresAt' in data && data.expiresAt !== undefined;

  let effectiveExpiresAtMs: number;
  if (hasExpiresAtKey) {
    if (!isFirestoreTimestamp(data.expiresAt)) {
      throw new HttpError({
        statusCode: 409,
        code: 'IDEMPOTENCY_KEY_CONFLICT',
        message: 'La clave de idempotencia contiene una fecha de caducidad corrupta.',
        retryable: false,
      });
    }
    effectiveExpiresAtMs = data.expiresAt.toMillis();
  } else if (isFirestoreTimestamp(data.createdAt)) {
    // Registro legacy sin campo expiresAt: caducidad lógica a 24h desde createdAt
    effectiveExpiresAtMs = data.createdAt.toMillis() + IDEMPOTENCY_TTL_MS;
  } else {
    throw new HttpError({
      statusCode: 409,
      code: 'IDEMPOTENCY_KEY_CONFLICT',
      message: 'La clave de idempotencia carece de marcas temporales válidas y no puede reutilizarse.',
      retryable: false,
    });
  }

  if (effectiveExpiresAtMs <= nowMs) {
    return { kind: 'overwrite_expired' };
  }

  if (
    data.actorUid !== expected.actorUid ||
    data.operation !== expected.operation ||
    data.requestHash !== expected.requestHash ||
    typeof data.statusCode !== 'number' ||
    !Number.isInteger(data.statusCode) ||
    data.statusCode < 200 ||
    data.statusCode >= 300 ||
    !isRecord(data.responseBody)
  ) {
    throw new HttpError({
      statusCode: 409,
      code: 'IDEMPOTENCY_KEY_CONFLICT',
      message:
        'La cabecera Idempotency-Key ya fue utilizada para una operación o payload distinto.',
      retryable: false,
    });
  }

  return {
    kind: 'replay',
    replayed: true,
    statusCode: data.statusCode,
    body: data.responseBody as T,
  };
}

export function writeIdempotencyRecord(
  tx: Transaction,
  ref: DocumentReference,
  params: {
    keyHash: string;
    actorUid: string;
    operation: IdempotencyOperation;
    requestHash: string;
    statusCode: number;
    responseBody: Record<string, unknown>;
    auctionId: string;
    serverNow: Timestamp;
    writeMode: IdempotencyWriteMode;
  }
): void {
  const doc: IdempotencyRecordDoc = {
    keyHash: params.keyHash,
    actorUid: params.actorUid,
    operation: params.operation,
    requestHash: params.requestHash,
    statusCode: params.statusCode,
    responseBody: params.responseBody,
    auctionId: params.auctionId,
    createdAt: params.serverNow,
    expiresAt: Timestamp.fromMillis(params.serverNow.toMillis() + IDEMPOTENCY_TTL_MS),
  };
  if (params.writeMode === 'overwrite_expired') {
    tx.set(ref, doc);
  } else {
    tx.create(ref, doc);
  }
}

export function generateServerSafeId(prefix: string): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(6).toString('hex');
  return `${prefix}_${ts}_${rand}`;
}
