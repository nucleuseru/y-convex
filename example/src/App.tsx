import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useYConvexAwareness, useYConvexProvider, type ConnectionStatus } from "y-convex/react";
import * as Y from "yjs";

import { api } from "../convex/_generated/api";
import { EventLogPanel } from "./components/EventLogPanel";
import { ServerToolsPanel } from "./components/ServerToolsPanel";
import { SharedCollectionsPanel } from "./components/SharedCollectionsPanel";
import { SharedTextPanel } from "./components/SharedTextPanel";
import { SubdocsPanel } from "./components/SubdocsPanel";
import { VersionsPanel } from "./components/VersionsPanel";
import type { CursorRange, ProviderLogEntry, UserPresence } from "./types";

import "./App.css";

const PRESET_DOCS = ["test-doc", "playground", "notes-room"];
const COLORS = ["#6366f1", "#ec4899", "#10b981", "#f59e0b", "#06b6d4", "#a855f7"];

export default function App() {
  const [docId, setDocId] = useState("test-doc");
  const [customDocInput, setCustomDocInput] = useState("");
  const [docNonce, setDocNonce] = useState(0);

  const [enabled, setEnabled] = useState(true);
  const [readOnly, setReadOnly] = useState(false);
  const [awarenessEnabled, setAwarenessEnabled] = useState(true);
  const [disableBc, setDisableBc] = useState(false);
  const [subdocsEnabled, setSubdocsEnabled] = useState(true);

  const doc = useMemo(() => new Y.Doc({ guid: `${docId}-${docNonce}` }), [docId, docNonce]);

  const [userName, setUserName] = useState(() => `User-${Math.floor(1000 + Math.random() * 9000)}`);
  const [userColor, setUserColor] = useState(
    () => COLORS[Math.floor(Math.random() * COLORS.length)],
  );
  const [userStatus, setUserStatus] = useState<UserPresence["status"]>("online");
  const [logs, setLogs] = useState<ProviderLogEntry[]>([]);
  const logIdRef = useRef(0);

  const pushLog = useCallback(
    (event: string, detail: string, kind: ProviderLogEntry["kind"] = "info") => {
      const next: ProviderLogEntry = {
        id: ++logIdRef.current,
        time: new Date().toLocaleTimeString(),
        event,
        detail,
        kind,
      };
      setLogs((prev) => [next, ...prev].slice(0, 80));
    },
    [],
  );

  const { provider, awareness, isSynced, status, error, reconnect, flush } = useYConvexProvider(
    api.yconvex,
    docId,
    doc,
    {
      enabled,
      readOnly,
      awareness: awarenessEnabled,
      disableBc,
      subdocs: subdocsEnabled,
    },
  );

  const { peers, localState, setLocalState, setLocalStateField } =
    useYConvexAwareness<UserPresence>(awareness);

  // Sync local awareness identity fields
  useEffect(() => {
    if (!awareness) return;
    setLocalState({
      name: userName,
      color: userColor,
      status: userStatus,
      cursor: null,
    });
  }, [awareness, userName, userColor, userStatus, setLocalState]);

  // Subscribe to all ObservableV2 events from ConvexProvider
  useEffect(() => {
    if (!provider) return undefined;

    const onStatus = (e: { status: ConnectionStatus }) => {
      pushLog("status", `status → ${e.status}`, e.status === "connected" ? "success" : "info");
    };
    const onSync = (synced: boolean) => {
      pushLog("sync", `synced = ${String(synced)}`, synced ? "success" : "info");
    };
    const onError = (err: Error) => {
      pushLog("connection-error", err.message, "error");
    };
    const onAwareness = (states: Map<number, Record<string, unknown>>) => {
      pushLog("awareness", `${states.size} active client state(s)`);
    };
    const onSubdoc = (e: { guid: string }) => {
      pushLog("subdoc-provider", `attached child provider for "${e.guid}"`, "success");
    };

    provider.on("status", onStatus);
    provider.on("sync", onSync);
    provider.on("connection-error", onError);
    provider.on("awareness", onAwareness);
    provider.on("subdoc-provider", onSubdoc);

    return () => {
      provider.off("status", onStatus);
      provider.off("sync", onSync);
      provider.off("connection-error", onError);
      provider.off("awareness", onAwareness);
      provider.off("subdoc-provider", onSubdoc);
    };
  }, [provider, pushLog]);

  const handleCursorChange = useCallback(
    (cursor: CursorRange | null) => {
      setLocalStateField("cursor", cursor);
    },
    [setLocalStateField],
  );

  const handleSwitchDoc = useCallback((nextId: string) => {
    const trimmed = nextId.trim();
    if (!trimmed) return;
    setDocId(trimmed);
    setCustomDocInput("");
  }, []);

  const handleDocDeleted = useCallback(() => {
    setDocNonce((n) => n + 1);
  }, []);

  const dotClass =
    status === "connected" && isSynced
      ? "dot online"
      : status === "connecting"
        ? "dot connecting"
        : "dot offline";

  return (
    <div className="container">
      <header className="hero">
        <div className="hero-top">
          <div>
            <h1>y-convex v2 Testbench</h1>
            <p>
              Interactive React browser suite exercising every Yjs + Convex v2 feature. Open a
              second tab to test real-time multi-peer sync, cursors, BroadcastChannel, and
              UndoManager.
            </p>
          </div>
          <div className="status-badge">
            <span className={dotClass} />
            <strong>{isSynced ? "Synced" : status}</strong>
            <span className="muted">· {peers.length + 1} online</span>
          </div>
        </div>

        <div className="control-bar glass">
          <div className="control-group">
            <span className="control-label">Document:</span>
            {PRESET_DOCS.map((preset) => (
              <button
                key={preset}
                onClick={() => handleSwitchDoc(preset)}
                className={docId === preset ? "btn-primary btn-xs" : "btn-secondary btn-xs"}
              >
                {preset}
              </button>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSwitchDoc(customDocInput);
              }}
              className="inline-form compact-form"
            >
              <input
                value={customDocInput}
                onChange={(e) => setCustomDocInput(e.target.value)}
                placeholder="Custom docId..."
                className="text-input input-sm"
              />
              <button
                type="submit"
                disabled={!customDocInput.trim()}
                className="btn-secondary btn-xs"
              >
                Open
              </button>
            </form>
          </div>

          <div className="control-group">
            <label className="toggle">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Online (enabled)
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={readOnly}
                onChange={(e) => setReadOnly(e.target.checked)}
              />
              Client readOnly
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={awarenessEnabled}
                onChange={(e) => setAwarenessEnabled(e.target.checked)}
              />
              Awareness
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={!disableBc}
                onChange={(e) => setDisableBc(!e.target.checked)}
              />
              BroadcastChannel
            </label>
            <label className="toggle">
              <input
                type="checkbox"
                checked={subdocsEnabled}
                onChange={(e) => setSubdocsEnabled(e.target.checked)}
              />
              Subdocs
            </label>
            <button onClick={() => void flush()} className="btn-secondary btn-xs">
              Flush
            </button>
            <button onClick={() => void reconnect()} className="btn-secondary btn-xs">
              Resync
            </button>
          </div>

          <div className="control-group presence-controls">
            <span className="control-label">Your Presence:</span>
            <input
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              className="text-input input-sm"
              aria-label="Your display name"
            />
            <select
              value={userStatus}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "online" || val === "editing" || val === "reviewing") {
                  setUserStatus(val);
                }
              }}
              className="select-input input-sm"
              aria-label="Your status"
            >
              <option value="online">online</option>
              <option value="editing">editing</option>
              <option value="reviewing">reviewing</option>
            </select>
            <div className="swatch-row">
              {COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setUserColor(color)}
                  className={`swatch ${userColor === color ? "swatch-active" : ""}`}
                  style={{ background: color }}
                  aria-label={`Color ${color}`}
                />
              ))}
            </div>
            <div className="pill-row">
              {localState && (
                <span className="presence-pill" style={{ borderColor: localState.color }}>
                  <span className="dot" style={{ background: localState.color }} />
                  {localState.name} ({localState.status}) · you
                </span>
              )}
              {peers.map(({ clientId, state }) => (
                <span
                  key={clientId}
                  className="presence-pill"
                  style={{ borderColor: state.color ?? "#94a3b8" }}
                >
                  <span className="dot" style={{ background: state.color ?? "#94a3b8" }} />
                  {state.name ?? `Peer ${clientId}`} ({state.status ?? "online"})
                </span>
              ))}
            </div>
          </div>
        </div>

        {error && <p className="error-banner">Connection error: {error.message}</p>}
      </header>

      <main className="grid">
        <SharedTextPanel
          doc={doc}
          readOnly={readOnly}
          peers={peers}
          onCursorChange={handleCursorChange}
        />

        <SharedCollectionsPanel doc={doc} readOnly={readOnly} />

        <SubdocsPanel doc={doc} provider={provider} readOnly={readOnly} />

        <EventLogPanel logs={logs} onClear={() => setLogs([])} />

        <VersionsPanel
          docId={docId}
          doc={doc}
          readOnly={readOnly}
          userName={userName}
          onAfterServerReplace={reconnect}
        />

        <ServerToolsPanel
          docId={docId}
          onSwitchDoc={handleSwitchDoc}
          onDocDeleted={handleDocDeleted}
        />
      </main>

      <footer>
        <div className="status-item">
          <span className={dotClass} />
          docId: <code>{docId}</code>
        </div>
        <div className="status-item">
          <strong>clientID:</strong> <code>{doc.clientID}</code>
        </div>
        <div className="status-item">
          <strong>GUID:</strong> <code>{doc.guid.substring(0, 12)}</code>
        </div>
      </footer>
    </div>
  );
}
