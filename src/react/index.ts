import { useConvex } from "convex/react";
import { getFunctionName } from "convex/server";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";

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
    getFunctionName(api.pull),
    api.pushAwareness ? getFunctionName(api.pushAwareness) : "",
    api.pullAwareness ? getFunctionName(api.pullAwareness) : "",
    api.removeAwareness ? getFunctionName(api.removeAwareness) : "",
  ].join("|");

  const enabled = options?.enabled ?? true;
  const readOnly = options?.readOnly ?? false;
  const awarenessWriteInReadOnly = options?.awarenessWriteInReadOnly;
  const batchIntervalMs = options?.batchIntervalMs;
  const awarenessThrottleMs = options?.awarenessThrottleMs;
  const awarenessHeartbeatMs = options?.awarenessHeartbeatMs;
  const cursorAdvanceBatchSize = options?.cursorAdvanceBatchSize;
  const disableBc = options?.disableBc ?? false;
  const bcChannelPrefix = options?.bcChannelPrefix;
  const maxRetryDelayMs = options?.maxRetryDelayMs;
  const awarenessOption = options?.awareness;

  useEffect(() => {
    if (!enabled) {
      setProvider(null);
      setIsSynced(false);
      setStatus("disconnected");
      setError(null);
      return undefined;
    }

    const opts = optionsRef.current;
    const instance = new ConvexProvider(convex, apiRef.current, docId, doc, {
      ...opts,
      connect: false,
      readOnly,
      awarenessWriteInReadOnly,
      batchIntervalMs,
      awarenessThrottleMs,
      awarenessHeartbeatMs,
      cursorAdvanceBatchSize,
      disableBc,
      bcChannelPrefix,
      maxRetryDelayMs,
      awareness: awarenessOption,
    });

    setProvider(instance);
    setError(null);
    setIsSynced(instance.synced);
    setStatus(instance.status);

    const onSync = (synced: boolean) => {
      setIsSynced(synced);
      if (synced) {
        setError(null);
      }
    };
    const onStatus = (event: { status: ConnectionStatus }) => {
      setStatus(event.status);
    };
    const onError = (err: Error) => {
      setError(err);
    };

    instance.on("sync", onSync);
    instance.on("status", onStatus);
    instance.on("connection-error", onError);

    instance.connect();

    return () => {
      instance.off("sync", onSync);
      instance.off("status", onStatus);
      instance.off("connection-error", onError);
      instance.destroy();
      setProvider(null);
      setIsSynced(false);
      setStatus("disconnected");
    };
  }, [
    convex,
    apiKey,
    docId,
    doc,
    enabled,
    readOnly,
    awarenessWriteInReadOnly,
    batchIntervalMs,
    awarenessThrottleMs,
    awarenessHeartbeatMs,
    cursorAdvanceBatchSize,
    disableBc,
    bcChannelPrefix,
    maxRetryDelayMs,
    awarenessOption,
  ]);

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
 * React hook for subscribing to a Yjs `Awareness` instance (from `useYConvexProvider`).
 */
export function useYConvexAwareness<
  TState extends Record<string, unknown> = Record<string, unknown>,
>(awareness: Awareness | null | undefined): UseYConvexAwarenessResult<TState> {
  const [snapshot, setSnapshot] = useState<{
    source: Awareness | null | undefined;
    states: Map<number, TState>;
  }>(() => ({
    source: awareness,
    states: snapshotAwarenessStates<TState>(awareness),
  }));

  useEffect(() => {
    if (!awareness) {
      setSnapshot({ source: awareness, states: new Map() });
      return undefined;
    }

    const sync = () => {
      setSnapshot({
        source: awareness,
        states: snapshotAwarenessStates<TState>(awareness),
      });
    };

    sync();
    awareness.on("change", sync);
    return () => {
      awareness.off("change", sync);
    };
  }, [awareness]);

  // Avoid a 1-frame stale-peer flash when switching between Awareness instances.
  const states = useMemo(
    () =>
      snapshot.source === awareness ? snapshot.states : snapshotAwarenessStates<TState>(awareness),
    [awareness, snapshot],
  );

  const setLocalState = useCallback(
    (state: TState | null) => {
      awareness?.setLocalState(state);
    },
    [awareness],
  );

  const setLocalStateField = useCallback(
    <K extends keyof TState>(key: K, value: TState[K]) => {
      awareness?.setLocalStateField(String(key), value);
    },
    [awareness],
  );

  const localClientId = awareness?.clientID;
  const localState = localClientId !== undefined ? (states.get(localClientId) ?? null) : null;

  const peers = useMemo(() => {
    const list: Array<AwarenessPeer<TState>> = [];
    for (const [clientId, state] of states.entries()) {
      if (clientId !== localClientId) {
        list.push({ clientId, state });
      }
    }
    return list;
  }, [states, localClientId]);

  return {
    states,
    peers,
    localState,
    setLocalState,
    setLocalStateField,
  };
}
