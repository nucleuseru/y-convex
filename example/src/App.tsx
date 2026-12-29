import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useYConvexAwareness, useYConvexProvider, type ConnectionStatus } from "y-convex/react";
import * as Y from "yjs";

import { api } from "../convex/_generated/api";
import { EventLogPanel } from "./components/EventLogPanel";
import type { CursorRange, ProviderLogEntry, UserPresence } from "./types";

import "./App.css";

const PRESET_DOCS = ["test-doc", "playground"];

export default function App() {
  const [docId, setDocId] = useState("test-doc");
  const [docNonce, setDocNonce] = useState(0);

  const [enabled, setEnabled] = useState(true);
  const [readOnly, setReadOnly] = useState(false);
  const [awarenessEnabled, setAwarenessEnabled] = useState(true);
  const [disableBc, setDisableBc] = useState(false);

  const handleSwitchDoc = useCallback((nextId: string) => {
    const trimmed = nextId.trim();
    if (!trimmed) return;
    setDocId(trimmed);
  }, []);

  return (
    <EditorWorkspace
      key={`${docId}-${docNonce}`}
      docId={docId}
      enabled={enabled}
      setEnabled={setEnabled}
      readOnly={readOnly}
      setReadOnly={setReadOnly}
      awarenessEnabled={awarenessEnabled}
      setAwarenessEnabled={setAwarenessEnabled}
      disableBc={disableBc}
      setDisableBc={setDisableBc}
      onSwitchDoc={handleSwitchDoc}
      onDocDeleted={() => setDocNonce((n) => n + 1)}
    />
  );
}

interface EditorWorkspaceProps {
  docId: string;
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  readOnly: boolean;
  setReadOnly: (v: boolean) => void;
  awarenessEnabled: boolean;
  setAwarenessEnabled: (v: boolean) => void;
  disableBc: boolean;
  setDisableBc: (v: boolean) => void;
  onSwitchDoc: (nextId: string) => void;
  onDocDeleted: () => void;
}

function EditorWorkspace({
  docId,
  enabled,
  setEnabled,
  readOnly,
  setReadOnly,
  awarenessEnabled,
  setAwarenessEnabled,
  disableBc,
  setDisableBc,
  onSwitchDoc,
  onDocDeleted,
}: EditorWorkspaceProps) {
  const doc = useMemo(() => new Y.Doc(), []);

  const { provider, awareness, isSynced, status, error, reconnect, flush } = useYConvexProvider(
    api.yconvex,
    docId,
    doc,
    {
      enabled,
      readOnly,
      awareness: awarenessEnabled,
      disableBc,
    },
  );

  const { peers, localState, setLocalState, setLocalStateField } =
    useYConvexAwareness<UserPresence>(awareness);

  const [text, setText] = useState("");
  const [customDocInput, setCustomDocInput] = useState("");
  const [userName, setUserName] = useState(() => `user-${Math.floor(100 + Math.random() * 900)}`);
  const [userStatus, setUserStatus] = useState<UserPresence["status"]>("online");
  const [logs, setLogs] = useState<ProviderLogEntry[]>([]);
  const logIdRef = useRef(0);

  const docMeta = useQuery(api.documents.getDocMeta, { docId });
  const docSettings = useQuery(api.documents.getDocSettings, { docId });
  const setServerReadOnly = useMutation(api.documents.setServerReadOnly);
  const serverAppendText = useAction(api.documents.serverAppendText);
  const deleteDoc = useMutation(api.documents.deleteDoc);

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

  // Subscribe to Y.Text("content") directly
  useEffect(() => {
    const yText = doc.getText("content");
    const syncText = () => setText(yText.toString());
    syncText();
    yText.observe(syncText);
    return () => {
      yText.unobserve(syncText);
    };
  }, [doc]);

  useEffect(() => {
    if (!awareness) return;
    const prev = awareness.getLocalState();
    const rawCursor: unknown = prev && typeof prev === "object" ? prev.cursor : null;
    const prevCursor: CursorRange | null =
      rawCursor &&
      typeof rawCursor === "object" &&
      "start" in rawCursor &&
      "end" in rawCursor &&
      typeof rawCursor.start === "number" &&
      typeof rawCursor.end === "number"
        ? { start: rawCursor.start, end: rawCursor.end }
        : null;
    setLocalState({ name: userName, status: userStatus, cursor: prevCursor });
  }, [awareness, userName, userStatus, setLocalState]);

  useEffect(() => {
    if (!provider) return undefined;

    const onStatus = (e: { status: ConnectionStatus }) => {
      pushLog("status", e.status, e.status === "connected" ? "success" : "info");
    };
    const onSync = (synced: boolean) => {
      pushLog("sync", String(synced), synced ? "success" : "info");
    };
    const onError = (err: Error) => {
      pushLog("error", err.message, "error");
    };

    provider.on("status", onStatus);
    provider.on("sync", onSync);
    provider.on("connection-error", onError);

    return () => {
      provider.off("status", onStatus);
      provider.off("sync", onSync);
      provider.off("connection-error", onError);
    };
  }, [provider, pushLog]);

  const handleTextChange = (nextValue: string) => {
    if (readOnly) return;
    const yText = doc.getText("content");
    const prevValue = yText.toString();
    if (prevValue === nextValue) return;

    let start = 0;
    const minLen = Math.min(prevValue.length, nextValue.length);
    while (start < minLen && prevValue[start] === nextValue[start]) {
      start++;
    }

    let prevEnd = prevValue.length;
    let nextEnd = nextValue.length;
    while (
      prevEnd > start &&
      nextEnd > start &&
      prevValue[prevEnd - 1] === nextValue[nextEnd - 1]
    ) {
      prevEnd--;
      nextEnd--;
    }

    doc.transact(() => {
      if (prevEnd > start) {
        yText.delete(start, prevEnd - start);
      }
      if (nextEnd > start) {
        yText.insert(start, nextValue.slice(start, nextEnd));
      }
    });
  };

  const handleCursor = (cursor: CursorRange | null) => {
    setLocalStateField("cursor", cursor);
  };

  return (
    <div className="container">
      <header className="header">
        <div className="header-row">
          <h1>y-convex</h1>
          <div className="status-line">
            <span className={`status-square ${isSynced ? "online" : ""}`} />
            <strong>{isSynced ? "synced" : status}</strong>
            <span className="muted">/ {peers.length + 1} online</span>
            {docMeta && (
              <span className="muted">
                / seq {docMeta.seq} · snap gen {docMeta.snapshotGeneration}
              </span>
            )}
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
              onSwitchDoc(customDocInput);
              setCustomDocInput("");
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
          <button onClick={() => void flush()} className="btn-secondary btn-xs">
            flush
          </button>
          <button onClick={() => void reconnect()} className="btn-secondary btn-xs">
            resync
          </button>
          <button
            onClick={() =>
              void setServerReadOnly({
                docId,
                serverReadOnly: !(docSettings?.serverReadOnly ?? false),
              })
            }
            className="btn-secondary btn-xs"
          >
            {docSettings?.serverReadOnly ? "unlock server" : "lock server"}
          </button>
          <button
            onClick={() =>
              void serverAppendText({
                docId,
                text: `[server ${new Date().toLocaleTimeString()}]`,
              })
            }
            className="btn-secondary btn-xs"
          >
            server append
          </button>
          <button
            onClick={() => {
              void deleteDoc({ docId }).then(() => onDocDeleted());
            }}
            className="btn-secondary btn-xs"
          >
            delete doc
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
                {state.cursor ? ` @${state.cursor.start}` : ""}
              </span>
            ))}
          </div>
        </div>
      </section>

      <main className="workspace">
        <section className="panel">
          <div className="panel-header">
            <h2>Y.Text (&quot;content&quot;)</h2>
            <span className="muted">{text.length} chars</span>
          </div>
          <textarea
            className="editor-textarea"
            value={text}
            readOnly={readOnly}
            onChange={(e) => handleTextChange(e.target.value)}
            onSelect={(e) =>
              handleCursor({
                start: e.currentTarget.selectionStart,
                end: e.currentTarget.selectionEnd,
              })
            }
            onBlur={() => handleCursor(null)}
            placeholder="Start typing in multiple tabs..."
            rows={10}
          />
        </section>

        <EventLogPanel logs={logs} onClear={() => setLogs([])} />
      </main>

      <footer>
        <span>docId: {docId}</span>
        <span>clientID: {doc.clientID}</span>
      </footer>
    </div>
  );
}
