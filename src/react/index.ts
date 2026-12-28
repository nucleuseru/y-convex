import { useConvex } from "convex/react";
import { getFunctionName } from "convex/server";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import {
  ConvexProvider,
  type ConnectionStatus,
  type ConvexProviderOptions,
  type YConvexSyncApi,
} from "../provider/index";

export {
  Awareness,
  ConvexProvider,
  type ConnectionStatus,
  type ConvexProviderClient,
  type ConvexProviderEvents,
  type ConvexProviderOptions,
  type YConvexAwarenessRow,
  type YConvexInitResult,
  type YConvexPullResult,
  type YConvexPushResult,
  type YConvexSyncApi,
} from "../provider/index";

export interface UseYConvexProviderOptions extends Omit<ConvexProviderOptions, "connect"> {
  /** Whether to connect and sync (default: true). */
  enabled?: boolean;
}

export interface UseYConvexProviderResult {
  provider: ConvexProvider | null;
  awareness: Awareness | null;
  isSynced: boolean;
  status: ConnectionStatus;
  unsyncedChanges: number;
  hasUnsyncedChanges: boolean;
  error: Error | null;
  reconnect: () => Promise<void>;
  flush: () => Promise<void>;
}

/**
 * React hook (compatible with React 18 and React 19) that manages a `ConvexProvider`
 * instance for synchronizing a `Y.Doc` and optional `Awareness` state with Convex.
 */
export function useYConvexProvider(
  api: YConvexSyncApi,
  docId: string,
  doc: Y.Doc,
  options?: UseYConvexProviderOptions,
): UseYConvexProviderResult {
  const convex = useConvex();
  const [provider, setProvider] = useState<ConvexProvider | null>(null);
  const [isSynced, setIsSynced] = useState(false);
  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [unsyncedChanges, setUnsyncedChanges] = useState(0);
  const [error, setError] = useState<Error | null>(null);

  const apiRef = useRef(api);
  apiRef.current = api;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Convex's generated `api.*` is a Proxy that returns a new object reference on every
  // property access; key the effect by stable function names instead of `api` identity.
  const apiKey = [
    getFunctionName(api.init),
    getFunctionName(api.push),
    api.generateUploadUrl ? getFunctionName(api.generateUploadUrl) : "",
    api.pushLarge ? getFunctionName(api.pushLarge) : "",
    getFunctionName(api.pull),
    api.pushAwareness ? getFunctionName(api.pushAwareness) : "",
    api.pullAwareness ? getFunctionName(api.pullAwareness) : "",
    api.removeAwareness ? getFunctionName(api.removeAwareness) : "",
  ].join("|");

  const enabled = options?.enabled ?? true;
  const readOnly = options?.readOnly ?? false;
  const disableBc = options?.disableBc ?? false;
  const subdocs = options?.subdocs ?? true;
  const awarenessOption = options?.awareness;

  useEffect(() => {
    if (!enabled) {
      setProvider(null);
      setIsSynced(false);
      setStatus("disconnected");
      setUnsyncedChanges(0);
      return undefined;
    }

    const opts = optionsRef.current;
    const instance = new ConvexProvider(convex, apiRef.current, docId, doc, {
      ...opts,
      connect: false,
      readOnly,
      disableBc,
      subdocs,
      awareness: awarenessOption,
    });

    setProvider(instance);
    setError(null);
    setIsSynced(instance.synced);
    setStatus(instance.status);
    setUnsyncedChanges(instance.unsyncedChanges);

    const onSync = (synced: boolean) => {
      setIsSynced(synced);
      if (synced) {
        setError(null);
      }
    };
    const onStatus = (event: { status: ConnectionStatus }) => {
      setStatus(event.status);
    };
    const onUnsyncedChanges = (event: { count: number; hasUnsyncedChanges: boolean }) => {
      setUnsyncedChanges(event.count);
    };
    const onError = (err: Error) => {
      setError(err);
    };

    instance.on("sync", onSync);
    instance.on("status", onStatus);
    instance.on("unsyncedChanges", onUnsyncedChanges);
    instance.on("connection-error", onError);

    instance.connect();

    return () => {
      instance.off("sync", onSync);
      instance.off("status", onStatus);
      instance.off("unsyncedChanges", onUnsyncedChanges);
      instance.off("connection-error", onError);
      instance.destroy();
      setProvider(null);
      setIsSynced(false);
      setStatus("disconnected");
      setUnsyncedChanges(0);
    };
  }, [convex, apiKey, docId, doc, enabled, readOnly, disableBc, subdocs, awarenessOption]);

  const reconnect = useCallback(async () => {
    if (provider) {
      setError(null);
      await provider.resync();
    }
  }, [provider]);

  const flush = useCallback(async () => {
    if (provider) {
      await provider.flush();
    }
  }, [provider]);

  return {
    provider,
    awareness: provider?.awareness ?? null,
    isSynced,
    status,
    unsyncedChanges,
    hasUnsyncedChanges: unsyncedChanges > 0,
    error,
    reconnect,
    flush,
  };
}

export interface AwarenessPeer<TState extends Record<string, unknown>> {
  clientId: number;
  state: TState;
}

export interface UseYConvexAwarenessResult<TState extends Record<string, unknown>> {
  states: Map<number, TState>;
  peers: Array<AwarenessPeer<TState>>;
  localState: TState | null;
  setLocalState: (state: TState | null) => void;
  setLocalStateField: <K extends keyof TState>(key: K, value: TState[K]) => void;
}

function snapshotAwarenessStates<TState extends Record<string, unknown>>(
  awareness: Awareness | null | undefined,
): Map<number, TState> {
  const result = new Map<number, TState>();
  if (!awareness) return result;
  for (const [clientId, state] of awareness.getStates().entries()) {
    // y-protocols types Awareness states as `{ [x: string]: any }`; caller narrows via TState
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    result.set(clientId, state as TState);
  }
  return result;
}

/**
 * React hook for subscribing to a Yjs `Awareness` instance (from `useYConvexProvider`
 * or `<YConvexProvider>`). When `awareness` is omitted, reads from `<YConvexProvider>` if mounted.
 */
export function useYConvexAwareness<
  TState extends Record<string, unknown> = Record<string, unknown>,
>(awareness?: Awareness | null): UseYConvexAwarenessResult<TState> {
  const context = useContext(YConvexContext);
  const resolvedAwareness = awareness === undefined ? (context?.awareness ?? null) : awareness;

  const [states, setStates] = useState<Map<number, TState>>(() =>
    snapshotAwarenessStates<TState>(resolvedAwareness),
  );

  useEffect(() => {
    if (!resolvedAwareness) {
      setStates(new Map());
      return undefined;
    }

    const sync = () => {
      setStates(snapshotAwarenessStates<TState>(resolvedAwareness));
    };

    sync();
    resolvedAwareness.on("change", sync);
    return () => {
      resolvedAwareness.off("change", sync);
    };
  }, [resolvedAwareness]);

  const setLocalState = useCallback(
    (state: TState | null) => {
      resolvedAwareness?.setLocalState(state);
    },
    [resolvedAwareness],
  );

  const setLocalStateField = useCallback(
    <K extends keyof TState>(key: K, value: TState[K]) => {
      resolvedAwareness?.setLocalStateField(String(key), value);
    },
    [resolvedAwareness],
  );

  const localClientId = resolvedAwareness?.clientID;
  const localState = localClientId !== undefined ? (states.get(localClientId) ?? null) : null;

  const peers: Array<AwarenessPeer<TState>> = [];
  for (const [clientId, state] of states.entries()) {
    if (clientId !== localClientId) {
      peers.push({ clientId, state });
    }
  }

  return {
    states,
    peers,
    localState,
    setLocalState,
    setLocalStateField,
  };
}

export interface YConvexContextValue extends UseYConvexProviderResult {
  docId: string;
  doc: Y.Doc;
}

const YConvexContext = createContext<YConvexContextValue | null>(null);

export interface YConvexProviderProps extends UseYConvexProviderOptions {
  api: YConvexSyncApi;
  docId: string;
  /**
   * Optional externally managed `Y.Doc`.
   * When omitted, `<YConvexProvider>` auto-creates a `Y.Doc` per `docId` and destroys it on unmount.
   */
  doc?: Y.Doc;
  /** Optional constructor options when `<YConvexProvider>` auto-creates a `Y.Doc`. */
  docOptions?: { gc?: boolean };
  children?: ReactNode;
}

/**
 * React Context provider managing a `ConvexProvider` and (optionally) a `Y.Doc` for a document.
 * Descendants can access sync state via `useYConvex()`, the document via `useYDoc()`,
 * and reactive shared types via `useYText`, `useYMap`, `useYArray`, `useYXmlFragment`, and `useYUndoManager`.
 */
export function YConvexProvider({
  api,
  docId,
  doc: externalDoc,
  docOptions,
  children,
  ...providerOptions
}: YConvexProviderProps) {
  const gc = docOptions?.gc ?? true;
  const ownedEntryRef = useRef<{ docId: string; gc: boolean; doc: Y.Doc } | null>(null);
  const pendingDestroyTimersRef = useRef<Map<Y.Doc, ReturnType<typeof setTimeout>>>(new Map());

  let activeDoc: Y.Doc;
  if (externalDoc) {
    activeDoc = externalDoc;
  } else {
    if (
      !ownedEntryRef.current ||
      ownedEntryRef.current.docId !== docId ||
      ownedEntryRef.current.gc !== gc ||
      ownedEntryRef.current.doc.isDestroyed
    ) {
      ownedEntryRef.current = { docId, gc, doc: new Y.Doc({ gc }) };
    }
    activeDoc = ownedEntryRef.current.doc;
  }

  // Defer auto-created doc destruction across one macrotask so React StrictMode's
  // synchronous unmount/remount cancels destruction instead of tearing down an active doc.
  useEffect(() => {
    if (externalDoc) return undefined;
    const ownedDoc = activeDoc;
    const timers = pendingDestroyTimersRef.current;
    const pendingTimer = timers.get(ownedDoc);
    if (pendingTimer !== undefined) {
      clearTimeout(pendingTimer);
      timers.delete(ownedDoc);
    }

    return () => {
      const timer = setTimeout(() => {
        timers.delete(ownedDoc);
        if (!ownedDoc.isDestroyed) {
          ownedDoc.destroy();
        }
      }, 0);
      timers.set(ownedDoc, timer);
    };
  }, [externalDoc, activeDoc]);

  const syncState = useYConvexProvider(api, docId, activeDoc, providerOptions);

  const contextValue = useMemo<YConvexContextValue>(
    () => ({
      ...syncState,
      docId,
      doc: activeDoc,
    }),
    [syncState, docId, activeDoc],
  );

  return createElement(YConvexContext.Provider, { value: contextValue }, children);
}

/**
 * Returns the nearest `<YConvexProvider>` state (`doc`, `docId`, `provider`, `awareness`,
 * `isSynced`, `status`, `unsyncedChanges`, `hasUnsyncedChanges`, `error`, `reconnect`, `flush`).
 */
export function useYConvex(): YConvexContextValue {
  const ctx = useContext(YConvexContext);
  if (!ctx) {
    throw new Error("useYConvex must be used within a <YConvexProvider>");
  }
  return ctx;
}

/**
 * Returns the `Y.Doc` from the nearest `<YConvexProvider>`.
 */
export function useYDoc(): Y.Doc {
  return useYConvex().doc;
}

export interface ObservableYType {
  observeDeep: (fn: () => void) => void;
  unobserveDeep: (fn: () => void) => void;
  toJSON: () => unknown;
}

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  const aEntries = Object.entries(a);
  const bKeys = Object.keys(b);
  if (aEntries.length !== bKeys.length) return false;
  for (const [key, value] of aEntries) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(value, Reflect.get(b, key))) {
      return false;
    }
  }
  return true;
}

/**
 * Generic React 18 & 19 hook (via `useSyncExternalStore`) subscribing deeply to any Yjs shared type.
 * Defaults to returning `sharedType.toJSON()`, or applies an optional `selector`.
 */
export function useY<TType extends ObservableYType, TSnapshot = ReturnType<TType["toJSON"]>>(
  sharedType: TType,
  selector?: (type: TType) => TSnapshot,
): TSnapshot {
  const versionRef = useRef(0);
  const cacheRef = useRef<{
    type: TType;
    version: number;
    selector: ((type: TType) => TSnapshot) | undefined;
    snapshot: TSnapshot;
  } | null>(null);

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const handler = () => {
        versionRef.current += 1;
        onStoreChange();
      };
      sharedType.observeDeep(handler);
      return () => {
        sharedType.unobserveDeep(handler);
      };
    },
    [sharedType],
  );

  const getSnapshot = useCallback((): TSnapshot => {
    const cached = cacheRef.current;
    if (cached && cached.type === sharedType && cached.version === versionRef.current) {
      if (cached.selector === selector) {
        return cached.snapshot;
      }
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const next = selector ? selector(sharedType) : (sharedType.toJSON() as TSnapshot);
      if (shallowEqual(cached.snapshot, next)) {
        cached.selector = selector;
        return cached.snapshot;
      }
      cacheRef.current = {
        type: sharedType,
        version: versionRef.current,
        selector,
        snapshot: next,
      };
      return next;
    }

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const next = selector ? selector(sharedType) : (sharedType.toJSON() as TSnapshot);
    cacheRef.current = {
      type: sharedType,
      version: versionRef.current,
      selector,
      snapshot: next,
    };
    return next;
  }, [sharedType, selector]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function resolveContextTarget<T>(
  hookName: string,
  target: string | T,
  contextDoc: Y.Doc | null,
  getter: (doc: Y.Doc, key: string) => T,
): T {
  if (typeof target !== "string") {
    return target;
  }
  if (!contextDoc) {
    throw new Error(
      `${hookName}("...") requires a <YConvexProvider> ancestor (or pass a Yjs type instance directly)`,
    );
  }
  return getter(contextDoc, target);
}

const selectYText = (yText: Y.Text): string => yText.toString();
const selectYXmlFragment = (yXmlFragment: Y.XmlFragment): string => yXmlFragment.toJSON();

function selectYMap<T>(yMap: Y.Map<T>): Record<string, T> {
  const result: Record<string, T> = {};
  yMap.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

function selectYArray<T>(yArray: Y.Array<T>): T[] {
  return yArray.toArray();
}

export interface UseYTextResult {
  text: string;
  yText: Y.Text;
}

/**
 * Reactive hook for a `Y.Text` shared type.
 * Accepts either a root field name (resolved from `<YConvexProvider>`) or a direct `Y.Text` instance.
 */
export function useYText(target: string | Y.Text): UseYTextResult {
  const ctx = useContext(YConvexContext);
  const yText = resolveContextTarget("useYText", target, ctx?.doc ?? null, (doc, key) =>
    doc.getText(key),
  );
  const text = useY(yText, selectYText);
  return { text, yText };
}

export interface UseYMapResult<T> {
  data: Record<string, T>;
  yMap: Y.Map<T>;
  set: (key: string, value: T) => void;
  delete: (key: string) => void;
}

/**
 * Reactive hook for a `Y.Map<T>` shared type.
 * Accepts either a root field name (resolved from `<YConvexProvider>`) or a direct `Y.Map<T>` instance.
 */
export function useYMap<T = unknown>(target: string | Y.Map<T>): UseYMapResult<T> {
  const ctx = useContext(YConvexContext);
  const yMap = resolveContextTarget("useYMap", target, ctx?.doc ?? null, (doc, key) =>
    doc.getMap<T>(key),
  );
  const data = useY<Y.Map<T>, Record<string, T>>(yMap, selectYMap);

  const set = useCallback(
    (key: string, value: T) => {
      yMap.set(key, value);
    },
    [yMap],
  );

  const remove = useCallback(
    (key: string) => {
      yMap.delete(key);
    },
    [yMap],
  );

  return { data, yMap, set, delete: remove };
}

export interface UseYArrayResult<T> {
  items: T[];
  yArray: Y.Array<T>;
  push: (items: T[]) => void;
  insert: (index: number, items: T[]) => void;
  delete: (index: number, length?: number) => void;
}

/**
 * Reactive hook for a `Y.Array<T>` shared type.
 * Accepts either a root field name (resolved from `<YConvexProvider>`) or a direct `Y.Array<T>` instance.
 */
export function useYArray<T = unknown>(target: string | Y.Array<T>): UseYArrayResult<T> {
  const ctx = useContext(YConvexContext);
  const yArray = resolveContextTarget("useYArray", target, ctx?.doc ?? null, (doc, key) =>
    doc.getArray<T>(key),
  );
  const items = useY<Y.Array<T>, T[]>(yArray, selectYArray);

  const push = useCallback(
    (newItems: T[]) => {
      yArray.push(newItems);
    },
    [yArray],
  );

  const insert = useCallback(
    (index: number, newItems: T[]) => {
      yArray.insert(index, newItems);
    },
    [yArray],
  );

  const remove = useCallback(
    (index: number, length = 1) => {
      yArray.delete(index, length);
    },
    [yArray],
  );

  return { items, yArray, push, insert, delete: remove };
}

export interface UseYXmlFragmentResult {
  json: string;
  yXmlFragment: Y.XmlFragment;
}

/**
 * Reactive hook for a `Y.XmlFragment` shared type.
 * Accepts either a root field name (resolved from `<YConvexProvider>`) or a direct `Y.XmlFragment` instance.
 */
export function useYXmlFragment(target: string | Y.XmlFragment): UseYXmlFragmentResult {
  const ctx = useContext(YConvexContext);
  const yXmlFragment = resolveContextTarget(
    "useYXmlFragment",
    target,
    ctx?.doc ?? null,
    (doc, key) => doc.getXmlFragment(key),
  );
  const json = useY(yXmlFragment, selectYXmlFragment);
  return { json, yXmlFragment };
}

type YAbstractType = Exclude<
  ConstructorParameters<typeof Y.UndoManager>[0],
  Array<unknown> | Y.Doc
>;

export type YUndoScope = string | string[] | YAbstractType | YAbstractType[];

export interface UseYUndoManagerOptions {
  /** Capture timeout in ms for grouping consecutive edits (default: Yjs default 500ms). */
  captureTimeout?: number;
  /** Transaction origins tracked by the UndoManager (default: `new Set([null])` for local edits). */
  trackedOrigins?: Set<unknown>;
}

export interface UseYUndoManagerResult {
  undoManager: Y.UndoManager | null;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  stopCapturing: () => void;
  clear: () => void;
}

/**
 * Reactive hook managing a `Y.UndoManager` scoped to one or more shared types or context root keys.
 * Defaults `trackedOrigins` to `new Set([null])` so remote edits from `ConvexProvider` are excluded.
 */
export function useYUndoManager(
  scope: YUndoScope,
  options?: UseYUndoManagerOptions,
): UseYUndoManagerResult {
  const scopeList = Array.isArray(scope) ? scope : [scope];
  const hasStringScope = scopeList.some((item) => typeof item === "string");
  const ctx = useContext(YConvexContext);
  if (hasStringScope && !ctx) {
    throw new Error(
      'useYUndoManager("...") requires a <YConvexProvider> ancestor (or pass Yjs type instances directly)',
    );
  }
  const contextDoc = ctx?.doc ?? null;

  const [undoManager, setUndoManager] = useState<Y.UndoManager | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const captureTimeout = options?.captureTimeout;
  const trackedOrigins = options?.trackedOrigins;

  // Build a stable key for string scopes while keeping direct object references in deps
  const scopeKey = scopeList
    .map((item) => (typeof item === "string" ? `k:${item}` : "ref"))
    .join("|");
  const scopeListRef = useRef(scopeList);
  scopeListRef.current = scopeList;
  const objectScopeRefs = scopeList.filter(
    (item): item is YAbstractType => typeof item !== "string",
  );
  const firstObjectRef = objectScopeRefs[0];
  const objectScopeCount = objectScopeRefs.length;

  useEffect(() => {
    const currentItems = scopeListRef.current;
    const stringKeys: string[] = [];
    const resolvedTypes: YAbstractType[] = [];

    for (const item of currentItems) {
      if (typeof item === "string") {
        stringKeys.push(item);
        if (contextDoc) {
          resolvedTypes.push(contextDoc.share.get(item) ?? contextDoc.get(item));
        }
      } else {
        resolvedTypes.push(item);
      }
    }

    if (resolvedTypes.length === 0) {
      setUndoManager(null);
      setCanUndo(false);
      setCanRedo(false);
      return undefined;
    }

    const um = new Y.UndoManager(resolvedTypes, {
      ...(captureTimeout !== undefined ? { captureTimeout } : {}),
      trackedOrigins: trackedOrigins ?? new Set([null]),
    });

    const syncFlags = () => {
      setCanUndo(um.canUndo());
      setCanRedo(um.canRedo());
    };

    // If a string scope key was materialized into a concrete Y.Text/Y.Map/Y.Array after
    // UndoManager construction, add the concrete shared type before the transaction applies.
    const handleBeforeTransaction = () => {
      if (!contextDoc || stringKeys.length === 0) return;
      for (const key of stringKeys) {
        const concrete = contextDoc.share.get(key);
        if (concrete && !um.scope.includes(concrete)) {
          um.addToScope(concrete);
        }
      }
    };

    if (contextDoc && stringKeys.length > 0) {
      contextDoc.on("beforeTransaction", handleBeforeTransaction);
    }

    um.on("stack-item-added", syncFlags);
    um.on("stack-item-popped", syncFlags);
    um.on("stack-cleared", syncFlags);

    setUndoManager(um);
    syncFlags();

    return () => {
      if (contextDoc && stringKeys.length > 0) {
        contextDoc.off("beforeTransaction", handleBeforeTransaction);
      }
      um.off("stack-item-added", syncFlags);
      um.off("stack-item-popped", syncFlags);
      um.off("stack-cleared", syncFlags);
      um.destroy();
      setUndoManager(null);
      setCanUndo(false);
      setCanRedo(false);
    };
  }, [contextDoc, scopeKey, firstObjectRef, objectScopeCount, captureTimeout, trackedOrigins]);

  const undo = useCallback(() => {
    undoManager?.undo();
  }, [undoManager]);

  const redo = useCallback(() => {
    undoManager?.redo();
  }, [undoManager]);

  const stopCapturing = useCallback(() => {
    undoManager?.stopCapturing();
  }, [undoManager]);

  const clear = useCallback(() => {
    undoManager?.clear();
  }, [undoManager]);

  return {
    undoManager,
    canUndo,
    canRedo,
    undo,
    redo,
    stopCapturing,
    clear,
  };
}
