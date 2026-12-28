import { useAction, useMutation, useQuery } from "convex/react";
import { useState } from "react";

import { api } from "../../convex/_generated/api";

interface ServerToolsPanelProps {
  docId: string;
  onSwitchDoc: (nextDocId: string) => void;
  onDocDeleted: () => void;
}

interface InspectionResult {
  text: string;
  map: Record<string, unknown>;
  array: unknown[];
  xml: string;
  v1Bytes: number;
  v2Bytes: number;
}

export function ServerToolsPanel({ docId, onSwitchDoc, onDocDeleted }: ServerToolsPanelProps) {
  const docMeta = useQuery(api.documents.getDocMeta, { docId });
  const docSettings = useQuery(api.documents.getDocSettings, { docId });
  const docProjection = useQuery(api.documents.getDocProjection, { docId });

  const setServerReadOnly = useMutation(api.documents.setServerReadOnly);
  const setDocConfig = useMutation(api.documents.setDocConfig);
  const serverAppendText = useAction(api.documents.serverAppendText);
  const serverInspectDoc = useAction(api.documents.serverInspectDoc);
  const exportState = useAction(api.documents.exportState);
  const importState = useMutation(api.documents.importState);
  const cloneDoc = useAction(api.documents.cloneDoc);
  const deleteDoc = useMutation(api.documents.deleteDoc);

  const [aiText, setAiText] = useState("[Server AI]: Hello from YConvex.mutateDoc()!");
  const [cloneTarget, setCloneTarget] = useState(`${docId}-copy`);
  const [exportFormat, setExportFormat] = useState<"v1" | "v2">("v2");
  const [base64Buffer, setBase64Buffer] = useState("");
  const [inspection, setInspection] = useState<InspectionResult | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await fn();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const serverLocked = docSettings?.serverReadOnly ?? false;
  const gcDisabled = docMeta?.gcDisabled ?? false;

  return (
    <section className="card">
      <div className="card-header">
        <h2>Server &amp; Lifecycle Hooks</h2>
        <span className={`badge ${serverLocked ? "badge-inverted" : ""}`}>
          {serverLocked ? "Server Locked" : "Writable"}
        </span>
      </div>

      <div className="metrics-grid">
        <div className="metric-box">
          <span className="metric-label">seq</span>
          <strong>{docMeta?.seq ?? 0}</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">snapshotGen</span>
          <strong>{docMeta?.snapshotGeneration ?? 0}</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">pending / 25</span>
          <strong>{docMeta?.pendingUpdateCount ?? 0}</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">gcDisabled</span>
          <strong>{gcDisabled ? "true" : "false"}</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">onUpdate calls</span>
          <strong>{docSettings?.updateCount ?? 0}</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">last push bytes</span>
          <strong>
            {docSettings?.lastUpdateBytes ?? 0} B{docSettings?.lastPushWasLarge ? " (large)" : ""}
          </strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">onStoreDocument runs</span>
          <strong>{docProjection?.projectionCount ?? 0}</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">projected words</span>
          <strong>{docProjection?.wordCount ?? 0}</strong>
        </div>
      </div>

      {docProjection && (
        <div className="sub-panel">
          <span className="sub-label">
            Debounced onStoreDocument Projection (seq #{docProjection.seq} ·{" "}
            {docProjection.charCount} chars · {docProjection.mapKeysCount} map keys ·{" "}
            {docProjection.arrayLength} list items)
          </span>
          <pre className="code-preview">
            {docProjection.plainTextPreview || "(empty text projection)"}
          </pre>
        </div>
      )}

      <div className="action-row">
        <button
          onClick={() =>
            void runAction(async () => {
              await setServerReadOnly({ docId, serverReadOnly: !serverLocked });
              setStatusMsg(
                !serverLocked
                  ? "Enabled server checkWrite lock — local edits will now emit connection-error."
                  : "Disabled server checkWrite lock — writes allowed again.",
              );
            })
          }
          disabled={busy}
          className="btn-secondary"
        >
          {serverLocked ? "Unlock Server Writes" : "Lock Server Writes (checkWrite)"}
        </button>

        <button
          onClick={() =>
            void runAction(async () => {
              await setDocConfig({ docId, gcDisabled: !gcDisabled });
              setStatusMsg(`Set gcDisabled=${String(!gcDisabled)} on "${docId}".`);
            })
          }
          disabled={busy}
          className="btn-secondary"
        >
          Toggle gcDisabled ({gcDisabled ? "ON" : "OFF"})
        </button>

        <button
          onClick={() =>
            void runAction(async () => {
              const info = await serverInspectDoc({ docId });
              setInspection(info);
              const ratio =
                info.v1Bytes > 0 ? Math.round((1 - info.v2Bytes / info.v1Bytes) * 100) : 0;
              setStatusMsg(
                `Hydrated on server: V1=${info.v1Bytes} B vs V2=${info.v2Bytes} B (${ratio}% diff).`,
              );
            })
          }
          disabled={busy}
          className="btn-secondary"
        >
          Inspect on Server (V1 vs V2)
        </button>

        <button
          onClick={() =>
            void runAction(async () => {
              const res = await deleteDoc({ docId });
              setInspection(null);
              setStatusMsg(
                `Deleted doc: ${res.deletedUpdates} updates, ${res.deletedSnapshots} snapshots, ${res.deletedAwareness} awareness, ${res.deletedVersions} versions.`,
              );
              onDocDeleted();
            })
          }
          disabled={busy}
          className="btn-danger"
        >
          Delete Doc
        </button>
      </div>

      <div className="stack-gap">
        <div className="inline-form">
          <input
            value={aiText}
            onChange={(e) => setAiText(e.target.value)}
            placeholder="Text to append from server..."
            className="text-input"
          />
          <button
            onClick={() =>
              void runAction(async () => {
                const res = await serverAppendText({ docId, text: aiText });
                setStatusMsg(`Server mutated doc directly (seq #${res.seq}).`);
              })
            }
            disabled={busy || !aiText.trim()}
            className="btn-primary"
          >
            Server Mutate (AI Edit)
          </button>
        </div>

        <div className="inline-form">
          <input
            value={cloneTarget}
            onChange={(e) => setCloneTarget(e.target.value)}
            placeholder="Target docId..."
            className="text-input"
          />
          <button
            onClick={() =>
              void runAction(async () => {
                const target = cloneTarget.trim();
                if (!target) return;
                await cloneDoc({ sourceDocId: docId, targetDocId: target });
                setStatusMsg(`Cloned "${docId}" → "${target}". Switching...`);
                onSwitchDoc(target);
              })
            }
            disabled={busy || !cloneTarget.trim()}
            className="btn-secondary"
          >
            Clone &amp; Switch
          </button>
        </div>

        <div className="inline-form">
          <select
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value === "v1" ? "v1" : "v2")}
            className="select-input"
          >
            <option value="v2">V2 format</option>
            <option value="v1">V1 format</option>
          </select>
          <input
            value={base64Buffer}
            onChange={(e) => setBase64Buffer(e.target.value)}
            placeholder="Base64 state for export/import..."
            className="text-input"
          />
          <button
            onClick={() =>
              void runAction(async () => {
                const res = await exportState({ docId, format: exportFormat });
                setBase64Buffer(res.base64);
                setStatusMsg(`Exported ${res.format.toUpperCase()} (${res.byteLength} bytes).`);
              })
            }
            disabled={busy}
            className="btn-secondary"
          >
            Export
          </button>
          <button
            onClick={() =>
              void runAction(async () => {
                const res = await importState({
                  docId,
                  base64: base64Buffer,
                  format: exportFormat,
                });
                setStatusMsg(`Imported into "${docId}" (seq #${res.seq}).`);
              })
            }
            disabled={busy || !base64Buffer.trim()}
            className="btn-secondary"
          >
            Import
          </button>
        </div>
      </div>

      {statusMsg && <p className="info-banner">{statusMsg}</p>}

      {inspection && (
        <div className="sub-panel">
          <div className="sub-header">
            <span className="sub-label">
              Server Hydrated Y.Doc (V1: {inspection.v1Bytes} B · V2: {inspection.v2Bytes} B)
            </span>
            <button onClick={() => setInspection(null)} className="btn-mini">
              Close
            </button>
          </div>
          <pre className="code-preview">{JSON.stringify(inspection, null, 2)}</pre>
        </div>
      )}
    </section>
  );
}
