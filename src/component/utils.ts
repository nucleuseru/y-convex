import * as Y from "yjs";

export const DEFAULT_COMPACTION_THRESHOLD = 100;
export const DEFAULT_MAX_UPDATE_BYTES = 512 * 1024;
export const DEFAULT_MAX_LARGE_UPDATE_BYTES = 16 * 1024 * 1024;
export const DEFAULT_INLINE_UPDATE_THRESHOLD = 512 * 1024;
export const TEMP_STORAGE_TTL_MS = 5 * 60 * 1000;
export const COMPACTION_LOCK_TTL_MS = 60 * 1000;
export const MAX_PULL_BATCH = 200;
export const DEFAULT_AWARENESS_TTL_MS = 30 * 1000;
export const DEFAULT_STORE_DEBOUNCE_MS = 2_000;
export const DEFAULT_STORE_MAX_WAIT_MS = 10_000;

export type UpdateEncoding = "v1" | "v2";

let cachedEmptyV1: Uint8Array | undefined;
let cachedEmptyV2: Uint8Array | undefined;

export function getEmptyUpdateV1(): Uint8Array {
  if (!cachedEmptyV1) {
    cachedEmptyV1 = Y.encodeStateAsUpdate(new Y.Doc());
  }
  return cachedEmptyV1;
}

export function getEmptyUpdateV2(): Uint8Array {
  if (!cachedEmptyV2) {
    cachedEmptyV2 = Y.encodeStateAsUpdateV2(new Y.Doc());
  }
  return cachedEmptyV2;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Returns true if the V1 Yjs update contains any structs OR any delete-set entries.
 * Pure deletion transactions have `structs.length === 0` and non-empty `ds.clients`.
 */
export function hasUpdateContent(update: Uint8Array): boolean {
  if (update.byteLength === 0) return false;
  const decoded = Y.decodeUpdate(update);
  if (decoded.structs.length > 0) return true;
  for (const items of decoded.ds.clients.values()) {
    if (items.length > 0) return true;
  }
  return false;
}

/**
 * Returns true if the V2 Yjs update contains any structs OR any delete-set entries.
 */
export function hasUpdateContentV2(updateV2: Uint8Array): boolean {
  if (updateV2.byteLength === 0) return false;
  const decoded = Y.decodeUpdateV2(updateV2);
  if (decoded.structs.length > 0) return true;
  for (const items of decoded.ds.clients.values()) {
    if (items.length > 0) return true;
  }
  return false;
}

export function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export function isEmptyStateVector(stateVector: Uint8Array): boolean {
  return stateVector.byteLength === 0 || (stateVector.byteLength === 1 && stateVector[0] === 0);
}

export function mergeUpdatesV1(updates: Uint8Array[]): Uint8Array {
  const nonEmpty = updates.filter((u) => u.byteLength > 0);
  if (nonEmpty.length === 0) {
    return getEmptyUpdateV1();
  }
  if (nonEmpty.length === 1) {
    return nonEmpty[0];
  }
  return Y.mergeUpdates(nonEmpty);
}

export function mergeSnapshotsAndUpdatesToV2(
  v2Snapshots: Uint8Array[],
  v1Updates: Uint8Array[],
): Uint8Array {
  const v2List: Uint8Array[] = [];
  for (const snap of v2Snapshots) {
    if (snap.byteLength > 0) {
      v2List.push(snap);
    }
  }
  for (const update of v1Updates) {
    if (update.byteLength > 0) {
      v2List.push(Y.convertUpdateFormatV1ToV2(update));
    }
  }
  if (v2List.length === 0) {
    return getEmptyUpdateV2();
  }
  if (v2List.length === 1) {
    return v2List[0];
  }
  return Y.mergeUpdatesV2(v2List);
}

export function diffV2ForClientV1(mergedV2: Uint8Array, clientStateVector: Uint8Array): Uint8Array {
  const sv = clientStateVector.byteLength === 0 ? new Uint8Array([0]) : clientStateVector;
  const diffV2 = Y.diffUpdateV2(mergedV2, sv);
  return Y.convertUpdateFormatV2ToV1(diffV2);
}

export function encodeStateVectorFromV2(mergedV2: Uint8Array): Uint8Array {
  return Y.encodeStateVectorFromUpdateV2(mergedV2);
}

export function isCompactionLockActive(compactingSince: number | undefined, now: number): boolean {
  return compactingSince !== undefined && now - compactingSince <= COMPACTION_LOCK_TTL_MS;
}
