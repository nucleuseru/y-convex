import { useCallback, useEffect, useRef, useState } from "react";
import {
  YConvexProvider,
  useYConvex,
  useYConvexAwareness,
  type ConnectionStatus,
} from "y-convex/react";

import { api } from "../convex/_generated/api";
import { EventLogPanel } from "./components/EventLogPanel";
import { ServerToolsPanel } from "./components/ServerToolsPanel";
import { SharedCollectionsPanel } from "./components/SharedCollectionsPanel";
import { SharedTextPanel } from "./components/SharedTextPanel";
import { SubdocsPanel } from "./components/SubdocsPanel";
import { VersionsPanel } from "./components/VersionsPanel";
import type { CursorRange, ProviderLogEntry, UserPresence } from "./types";

import "./App.css";

const PRESET_DOCS = ["test-doc", "seeded-demo", "playground"];
type TabId = "editor" | "subdocs" | "versions" | "server";

export default function App() {
  const [docId, setDocId] = useState("test-doc");
  const [docNonce, setDocNonce] = useState(0);

  const [enabled, setEnabled] = useState(true);
  const [readOnly, setReadOnly] = useState(false);
  const [awarenessEnabled, setAwarenessEnabled] = useState(true);
  const [disableBc, setDisableBc] = useState(false);
  const [subdocsEnabled, setSubdocsEnabled] = useState(true);

  const handleSwitchDoc = useCallback((nextId: string) => {
    const trimmed = nextId.trim();
    if (!trimmed) return;
    setDocId(trimmed);
  }, []);

  const handleDocDeleted = useCallback(() => {
    setDocNonce((n) => n + 1);
  }, []);

  return (
    <YConvexProvider
      key={`${docId}-${docNonce}`}
      api={api.yconvex}
      docId={docId}
      enabled={enabled}
      readOnly={readOnly}
      awareness={awarenessEnabled}
      disableBc={disableBc}
      subdocs={subdocsEnabled}
    >
      <WorkspaceContent
        enabled={enabled}
        setEnabled={setEnabled}
        readOnly={readOnly}
        setReadOnly={setReadOnly}
        awarenessEnabled={awarenessEnabled}
        setAwarenessEnabled={setAwarenessEnabled}
        disableBc={disableBc}
        setDisableBc={setDisableBc}
        subdocsEnabled={subdocsEnabled}
        setSubdocsEnabled={setSubdocsEnabled}
        onSwitchDoc={handleSwitchDoc}
        onDocDeleted={handleDocDeleted}
      />
    </YConvexProvider>
  );
}

interface WorkspaceContentProps {
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  readOnly: boolean;
  setReadOnly: (v: boolean) => void;
  awarenessEnabled: boolean;
  setAwarenessEnabled: (v: boolean) => void;
  disableBc: boolean;
  setDisableBc: (v: boolean) => void;
  subdocsEnabled: boolean;
  setSubdocsEnabled: (v: boolean) => void;
  onSwitchDoc: (nextId: string) => void;
  onDocDeleted: () => void;
}

function WorkspaceContent({
  enabled,
  setEnabled,
  readOnly,
  setReadOnly,
  awarenessEnabled,
  setAwarenessEnabled,
  disableBc,
  setDisableBc,
  subdocsEnabled,
  setSubdocsEnabled,
  onSwitchDoc,
  onDocDeleted,
}: WorkspaceContentProps) {
  const {
    docId,
    doc,
    provider,
    awareness,
    isSynced,
    status,
    unsyncedChanges,
    hasUnsyncedChanges,
    error,
    reconnect,
    flush,
  } = useYConvex();

  const { peers, localState, setLocalState, setLocalStateField } =
    useYConvexAwareness<UserPresence>();

  const [tab, setTab] = useState<TabId>("editor");
  const [customDocInput, setCustomDocInput] = useState("");
  const [userName, setUserName] = useState(() => `user-${Math.floor(100 + Math.random() * 900)}`);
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

  useEffect(() => {
    if (!awareness) return;
    setLocalState({
      name: userName,
      status: userStatus,
      cursor: null,
    });
  }, [awareness, userName, userStatus, setLocalState]);

  useEffect(() => {
    if (!provider) return undefined;

    const onStatus = (e: { status: ConnectionStatus }) => {
      pushLog("status", e.status, e.status === "connected" ? "success" : "info");
    };
    const onSync = (synced: boolean) => {
      pushLog("sync", String(synced), synced ? "success" : "info");
    };
    const onUnsynced = (e: { count: number; hasUnsyncedChanges: boolean }) => {
      pushLog("unsynced", e.hasUnsyncedChanges ? `${e.count} pending` : "saved");
    };
    const onError = (err: Error) => {
      pushLog("error", err.message, "error");
    };
    const onAwareness = (states: Map<number, Record<string, unknown>>) => {
      pushLog("awareness", `${states.size} client(s)`);
    };
    const onSubdoc = (e: { guid: string }) => {
      pushLog("subdoc", e.guid, "success");
    };

    provider.on("status", onStatus);
    provider.on("sync", onSync);
    provider.on("unsyncedChanges", onUnsynced);
    provider.on("connection-error", onError);
    provider.on("awareness", onAwareness);
    provider.on("subdoc-provider", onSubdoc);

    void provider.whenSynced.then(() => {
      pushLog("whenSynced", docId, "success");
    });

    return () => {
      provider.off("status", onStatus);
      provider.off("sync", onSync);
      provider.off("unsyncedChanges", onUnsynced);
      provider.off("connection-error", onError);
      provider.off("awareness", onAwareness);
      provider.off("subdoc-provider", onSubdoc);
    };
  }, [provider, docId, pushLog]);

  const handleCursorChange = useCallback(
    (cursor: CursorRange | null) => {
      setLocalStateField("cursor", cursor);
    },
    [setLocalStateField],
  );

  const handleCustomSwitch = useCallback(
    (nextId: string) => {
      onSwitchDoc(nextId);
      setCustomDocInput("");
    },
    [onSwitchDoc],
  );

  return (
    <div className="container">
      <header className="header">
        <div className="header-row">
          <h1>y-convex</h1>
          <div className="status-line">
            <span className={`status-square ${isSynced ? "online" : ""}`} />
            <strong>{isSynced ? "synced" : status}</strong>
            <span className="muted">
              / {hasUnsyncedChanges ? `saving (${unsyncedChanges})` : "saved"}
            </span>
            <span className="muted">/ {peers.length + 1} online</span>
          </div>
        </div>
        {error && <p className="error-banner">ERROR: {error.message}</p>}
      </header>

      <section className="toolbar">
        <div className="toolbar-row">
          <span className="label">doc</span>
          {PRESET_DOCS.map((preset) => (
            <button
              key={preset}
              onClick={() => onSwitchDoc(preset)}
              className={docId === preset ? "btn-primary btn-xs" : "btn-secondary btn-xs"}
            >
              {preset}
            </button>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCustomSwitch(customDocInput);
            }}
            className="inline-form"
          >
            <input
              value={customDocInput}
              onChange={(e) => setCustomDocInput(e.target.value)}
              placeholder="custom doc..."
              className="text-input input-sm"
            />
            <button
              type="submit"
              disabled={!customDocInput.trim()}
              className="btn-secondary btn-xs"
            >
              open
            </button>
          </form>
        </div>

        <div className="toolbar-row">
          <label className="toggle">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            online
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={readOnly}
              onChange={(e) => setReadOnly(e.target.checked)}
            />
            readOnly
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={awarenessEnabled}
              onChange={(e) => setAwarenessEnabled(e.target.checked)}
            />
            awareness
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={!disableBc}
              onChange={(e) => setDisableBc(!e.target.checked)}
            />
            broadcast
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={subdocsEnabled}
              onChange={(e) => setSubdocsEnabled(e.target.checked)}
            />
            subdocs
          </label>
          <button onClick={() => void flush()} className="btn-secondary btn-xs">
            flush
          </button>
          <button onClick={() => void reconnect()} className="btn-secondary btn-xs">
            resync
          </button>
        </div>

        <div className="toolbar-row">
          <span className="label">user</span>
          <input
            value={userName}
            onChange={(e) => setUserName(e.target.value)}
            className="text-input input-sm"
            aria-label="Display name"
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
            aria-label="Status"
          >
            <option value="online">online</option>
            <option value="editing">editing</option>
            <option value="reviewing">reviewing</option>
          </select>
          <div className="pill-row">
            {localState && (
              <span className="presence-pill">
                {localState.name} ({localState.status}) [you]
              </span>
            )}
            {peers.map(({ clientId, state }) => (
              <span key={clientId} className="presence-pill">
                {state.name ?? `peer-${clientId}`} ({state.status ?? "online"})
              </span>
            ))}
          </div>
        </div>
      </section>

      <nav className="tabs" aria-label="Sections">
        <button
          onClick={() => setTab("editor")}
          className={`tab ${tab === "editor" ? "tab-active" : ""}`}
        >
          Editor
        </button>
        <button
          onClick={() => setTab("subdocs")}
          className={`tab ${tab === "subdocs" ? "tab-active" : ""}`}
        >
          Subdocs
        </button>
        <button
          onClick={() => setTab("versions")}
          className={`tab ${tab === "versions" ? "tab-active" : ""}`}
        >
          Versions
        </button>
        <button
          onClick={() => setTab("server")}
          className={`tab ${tab === "server" ? "tab-active" : ""}`}
        >
          Server &amp; Log ({logs.length})
        </button>
      </nav>

      <main className="workspace">
        {tab === "editor" && (
          <>
            <SharedTextPanel
              readOnly={readOnly}
              peers={peers}
              onCursorChange={handleCursorChange}
            />
            <div className="grid-3">
              <SharedCollectionsPanel readOnly={readOnly} />
            </div>
          </>
        )}

        {tab === "subdocs" && <SubdocsPanel doc={doc} provider={provider} readOnly={readOnly} />}

        {tab === "versions" && (
          <VersionsPanel
            docId={docId}
            doc={doc}
            readOnly={readOnly}
            userName={userName}
            onAfterServerReplace={reconnect}
          />
        )}

        {tab === "server" && (
          <>
            <ServerToolsPanel docId={docId} onSwitchDoc={onSwitchDoc} onDocDeleted={onDocDeleted} />
            <EventLogPanel logs={logs} onClear={() => setLogs([])} />
          </>
        )}
      </main>

      <footer>
        <span>docId: {docId}</span>
        <span>clientID: {doc.clientID}</span>
        <span>guid: {doc.guid.substring(0, 12)}</span>
      </footer>
    </div>
  );
}
