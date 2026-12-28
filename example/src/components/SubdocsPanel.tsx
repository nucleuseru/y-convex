import { useEffect, useMemo, useState } from "react";
import type { ConvexProvider } from "y-convex/react";
import * as Y from "yjs";

interface SubdocsPanelProps {
  doc: Y.Doc;
  provider: ConvexProvider | null;
  readOnly: boolean;
}

interface SubdocEntry {
  key: string;
  subdoc: Y.Doc;
  loaded: boolean;
}

export function SubdocsPanel({ doc, provider, readOnly }: SubdocsPanelProps) {
  const ySubdocs = useMemo(() => doc.getMap<Y.Doc>("subdocs"), [doc]);
  const [nameInput, setNameInput] = useState("");
  const [entries, setEntries] = useState<SubdocEntry[]>([]);
  const [activeProviderCount, setActiveProviderCount] = useState(0);

  useEffect(() => {
    const refresh = () => {
      const next: SubdocEntry[] = [];
      for (const [key, value] of ySubdocs.entries()) {
        if (value instanceof Y.Doc) {
          next.push({
            key,
            subdoc: value,
            loaded: value.shouldLoad || Boolean(provider?.subdocs.has(value.guid)),
          });
        }
      }
      setEntries(next);
      setActiveProviderCount(provider?.subdocs.size ?? 0);
    };

    refresh();
    ySubdocs.observe(refresh);
    doc.on("subdocs", refresh);
    provider?.on("subdoc-provider", refresh);

    return () => {
      ySubdocs.unobserve(refresh);
      doc.off("subdocs", refresh);
      provider?.off("subdoc-provider", refresh);
    };
  }, [doc, ySubdocs, provider]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !nameInput.trim()) return;
    const slug = nameInput
      .trim()
      .toLowerCase()
      .replaceAll(/[^a-z0-9-_]+/g, "-");
    const subdoc = new Y.Doc({ guid: `${slug}-${Date.now().toString(36)}` });
    ySubdocs.set(nameInput.trim(), subdoc);
    setNameInput("");
  };

  return (
    <section className="card glass">
      <div className="card-header">
        <h2>Nested Subdocuments</h2>
        <span className="badge">{activeProviderCount} active child providers</span>
      </div>

      <form onSubmit={handleCreate} className="inline-form">
        <input
          value={nameInput}
          onChange={(e) => setNameInput(e.target.value)}
          placeholder="New child page name..."
          disabled={readOnly}
          className="text-input"
        />
        <button type="submit" disabled={readOnly || !nameInput.trim()} className="btn-primary">
          Create Subdoc
        </button>
      </form>

      <div className="subdoc-list">
        {entries.map((entry) => (
          <SubdocItem
            key={entry.subdoc.guid}
            name={entry.key}
            subdoc={entry.subdoc}
            childProvider={provider?.subdocs.get(entry.subdoc.guid) ?? null}
            readOnly={readOnly}
            onRemove={() => ySubdocs.delete(entry.key)}
          />
        ))}
        {entries.length === 0 && (
          <p className="empty">No subdocuments yet. Create one and click Load to sync lazily.</p>
        )}
      </div>
    </section>
  );
}

function SubdocItem({
  name,
  subdoc,
  childProvider,
  readOnly,
  onRemove,
}: {
  name: string;
  subdoc: Y.Doc;
  childProvider: ConvexProvider | null;
  readOnly: boolean;
  onRemove: () => void;
}) {
  const yNotes = useMemo(() => subdoc.getText("notes"), [subdoc]);
  const [notes, setNotes] = useState(() => yNotes.toString());
  const [loaded, setLoaded] = useState(() => subdoc.shouldLoad || childProvider !== null);
  const [synced, setSynced] = useState(() => childProvider?.synced ?? false);

  useEffect(() => {
    const sync = () => setNotes(yNotes.toString());
    sync();
    yNotes.observe(sync);
    return () => yNotes.unobserve(sync);
  }, [yNotes]);

  useEffect(() => {
    if (!childProvider) {
      setSynced(false);
      return undefined;
    }
    setLoaded(true);
    setSynced(childProvider.synced);
    const onSync = (isSynced: boolean) => setSynced(isSynced);
    childProvider.on("sync", onSync);
    return () => {
      childProvider.off("sync", onSync);
    };
  }, [childProvider]);

  const handleLoad = () => {
    subdoc.load();
    setLoaded(true);
  };

  const handleEdit = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const next = e.target.value;
    subdoc.transact(() => {
      yNotes.delete(0, yNotes.length);
      yNotes.insert(0, next);
    });
  };

  return (
    <div className="subdoc-card">
      <div className="subdoc-top">
        <div>
          <strong>{name}</strong> <code className="muted-code">{subdoc.guid}</code>
        </div>
        <div className="action-row compact">
          {!loaded ? (
            <button onClick={handleLoad} className="btn-primary btn-xs">
              Load Subdoc
            </button>
          ) : (
            <span className={`badge ${synced ? "badge-ok" : ""}`}>
              {synced ? "Child Synced" : "Syncing..."}
            </span>
          )}
          <button onClick={onRemove} disabled={readOnly} className="btn-icon">
            ×
          </button>
        </div>
      </div>
      {loaded && (
        <input
          value={notes}
          onChange={handleEdit}
          readOnly={readOnly}
          placeholder="Subdocument synced notes..."
          className="text-input full-width"
        />
      )}
    </div>
  );
}
