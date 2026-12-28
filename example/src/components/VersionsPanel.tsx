import { useAction, useMutation, useQuery } from "convex/react";
import { useState } from "react";
import * as Y from "yjs";

import { api } from "../../convex/_generated/api";

interface VersionsPanelProps {
  docId: string;
  doc: Y.Doc;
  readOnly: boolean;
  userName: string;
  onAfterServerReplace: () => Promise<void>;
}

interface VersionPreview {
  versionId: string;
  label: string;
  text: string;
  map: Record<string, unknown>;
  array: unknown[];
  xml: string;
  v2Bytes: number;
  snapshotBytes: number;
  seq: number;
}

function buildCompensatingRestoreUpdate(liveDoc: Y.Doc, targetStateV2: Uint8Array): ArrayBuffer {
  const targetDoc = new Y.Doc();
  Y.applyUpdateV2(targetDoc, targetStateV2);

  // Clone liveDoc into a scratch doc to compute the compensating CRDT update without mutating yet
  const scratch = new Y.Doc();
  Y.applyUpdate(scratch, Y.encodeStateAsUpdate(liveDoc));
  const beforeSv = Y.encodeStateVector(scratch);

  scratch.transact(() => {
    const targetText = targetDoc.getText("content").toString();
    const scratchText = scratch.getText("content");
    scratchText.delete(0, scratchText.length);
    if (targetText.length > 0) {
      scratchText.insert(0, targetText);
    }

    const targetMap = targetDoc.getMap("settings").toJSON();
    const scratchMap = scratch.getMap("settings");
    for (const key of Array.from(scratchMap.keys())) {
      if (!(key in targetMap)) scratchMap.delete(key);
    }
    for (const [key, val] of Object.entries(targetMap)) {
      scratchMap.set(key, val);
    }

    const targetArray = targetDoc.getArray("list").toArray();
    const scratchArray = scratch.getArray("list");
    if (scratchArray.length > 0) {
      scratchArray.delete(0, scratchArray.length);
    }
    if (targetArray.length > 0) {
      scratchArray.push(targetArray);
    }
  });

  const compensating = Y.encodeStateAsUpdate(scratch, beforeSv);
  targetDoc.destroy();
  scratch.destroy();
  return compensating.slice().buffer;
}

export function VersionsPanel({
  docId,
  doc,
  readOnly,
  userName,
  onAfterServerReplace,
}: VersionsPanelProps) {
  const versions = useQuery(api.yconvex.listVersions, { docId });
  const saveVersion = useAction(api.yconvex.saveVersion);
  const getVersionState = useAction(api.yconvex.getVersionState);
  const restoreVersion = useAction(api.yconvex.restoreVersion);
  const deleteVersion = useMutation(api.yconvex.deleteVersion);

  const [nameInput, setNameInput] = useState("");
  const [descInput, setDescInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<VersionPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const saved = await saveVersion({
        docId,
        name: nameInput.trim() || undefined,
        description: descInput.trim() || undefined,
        createdBy: userName,
      });
      setNameInput("");
      setDescInput("");
      setMessage(`Saved snapshot "${saved.name ?? `seq #${saved.seq}`}"`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async (versionId: string, label: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await getVersionState({ docId, versionId, format: "v2" });
      if (!res) {
        setMessage("Version not found");
        return;
      }
      const hydrated = new Y.Doc();
      Y.applyUpdateV2(hydrated, new Uint8Array(res.state));
      setPreview({
        versionId,
        label,
        text: hydrated.getText("content").toString(),
        map: hydrated.getMap("settings").toJSON(),
        array: hydrated.getArray("list").toArray(),
        xml: hydrated.getXmlFragment("xml").toJSON(),
        v2Bytes: res.state.byteLength,
        snapshotBytes: res.yjsSnapshot.byteLength,
        seq: res.seq,
      });
      hydrated.destroy();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCrdtRestore = async (versionId: string, label: string) => {
    if (readOnly || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await getVersionState({ docId, versionId, format: "v2" });
      if (!res) return;
      const compensatingUpdate = buildCompensatingRestoreUpdate(doc, new Uint8Array(res.state));
      await restoreVersion({ docId, versionId, compensatingUpdate });
      setMessage(`Restored "${label}" via CRDT compensating update (all peers converge live).`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleServerReplaceRestore = async (versionId: string, label: string) => {
    if (readOnly || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await restoreVersion({ docId, versionId });
      await onAfterServerReplace();
      setMessage(`Replaced server snapshot with "${label}". Reload tabs to start fresh from it.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card glass span-2">
      <div className="card-header">
        <h2>Version History (V2 Snapshots + Y.Snapshot)</h2>
        <span className="badge">{versions?.length ?? 0} saved</span>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="inline-form">
        <input
          value={nameInput}
          onChange={(e) => setNameInput(e.target.value)}
          placeholder="Version label (e.g. v1.0)..."
          disabled={readOnly || busy}
          className="text-input"
        />
        <input
          value={descInput}
          onChange={(e) => setDescInput(e.target.value)}
          placeholder="Optional description..."
          disabled={readOnly || busy}
          className="text-input"
        />
        <button type="submit" disabled={readOnly || busy} className="btn-primary">
          Save Version
        </button>
      </form>

      {message && <p className="info-banner">{message}</p>}

      <ul className="item-list">
        {(versions ?? []).map((ver) => {
          const label = ver.name ?? `seq #${ver.seq}`;
          return (
            <li key={ver.versionId} className="version-row">
              <div className="version-meta">
                <strong>{label}</strong>
                {ver.description && <span className="muted"> — {ver.description}</span>}
                <div className="muted-small">
                  seq #{ver.seq} · {ver.createdBy ?? "anonymous"} ·{" "}
                  {new Date(ver.createdAt).toLocaleTimeString()}
                </div>
              </div>
              <div className="action-row compact">
                <button
                  onClick={() => void handlePreview(ver.versionId, label)}
                  disabled={busy}
                  className="btn-secondary btn-xs"
                >
                  Preview
                </button>
                <button
                  onClick={() => void handleCrdtRestore(ver.versionId, label)}
                  disabled={readOnly || busy}
                  className="btn-secondary btn-xs"
                  title="Computes a CRDT compensating update so live connected tabs converge in-place"
                >
                  CRDT Restore
                </button>
                <button
                  onClick={() => void handleServerReplaceRestore(ver.versionId, label)}
                  disabled={readOnly || busy}
                  className="btn-secondary btn-xs"
                  title="Replaces stored server snapshot directly"
                >
                  Replace Server
                </button>
                <button
                  onClick={() =>
                    void deleteVersion({ docId, versionId: ver.versionId }).then(() => {
                      if (preview?.versionId === ver.versionId) setPreview(null);
                    })
                  }
                  disabled={readOnly || busy}
                  className="btn-icon"
                >
                  ×
                </button>
              </div>
            </li>
          );
        })}
        {versions && versions.length === 0 && (
          <li className="empty">No versions saved yet for this document</li>
        )}
      </ul>

      {preview && (
        <div className="sub-panel">
          <div className="sub-header">
            <span className="sub-label">
              Preview: {preview.label} (seq #{preview.seq} · V2: {preview.v2Bytes} B · Y.Snapshot:{" "}
              {preview.snapshotBytes} B)
            </span>
            <button onClick={() => setPreview(null)} className="btn-mini">
              Close
            </button>
          </div>
          <pre className="code-preview">
            {JSON.stringify(
              {
                text: preview.text,
                map: preview.map,
                array: preview.array,
                xml: preview.xml,
              },
              null,
              2,
            )}
          </pre>
        </div>
      )}
    </section>
  );
}
