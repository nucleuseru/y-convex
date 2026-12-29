import * as Y from "yjs";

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
