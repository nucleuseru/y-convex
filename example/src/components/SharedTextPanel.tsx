import { useEffect, useMemo, useRef, useState } from "react";
import type { AwarenessPeer } from "y-convex/react";
import * as Y from "yjs";

import type { CursorRange, UserPresence } from "../types";

interface RelativePin {
  id: string;
  label: string;
  relPos: number[];
}

interface SharedTextPanelProps {
  doc: Y.Doc;
  readOnly: boolean;
  peers: Array<AwarenessPeer<UserPresence>>;
  onCursorChange: (cursor: CursorRange | null) => void;
}

/**
 * Computes a minimal single-span replacement diff between `prev` and `next`
 * so concurrent edits and `Y.RelativePosition` anchors stay accurate.
 */
function applyMinimalTextDiff(yText: Y.Text, prev: string, next: string) {
  let start = 0;
  const minLen = Math.min(prev.length, next.length);
  while (start < minLen && prev[start] === next[start]) {
    start++;
  }
  let prevEnd = prev.length;
  let nextEnd = next.length;
  while (prevEnd > start && nextEnd > start && prev[prevEnd - 1] === next[nextEnd - 1]) {
    prevEnd--;
    nextEnd--;
  }
  const deleteCount = prevEnd - start;
  const insertText = next.slice(start, nextEnd);
  if (deleteCount > 0) {
    yText.delete(start, deleteCount);
  }
  if (insertText.length > 0) {
    yText.insert(start, insertText);
  }
}

export function SharedTextPanel({ doc, readOnly, peers, onCursorChange }: SharedTextPanelProps) {
  const yText = useMemo(() => doc.getText("content"), [doc]);
  const yPins = useMemo(() => doc.getMap<RelativePin>("pins"), [doc]);
  const undoManager = useMemo(() => new Y.UndoManager(yText), [yText]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState(() => yText.toString());
  const [pins, setPins] = useState<RelativePin[]>(() => Array.from(yPins.values()));
  const [undoDepth, setUndoDepth] = useState(0);
  const [redoDepth, setRedoDepth] = useState(0);
  const [stressRunning, setStressRunning] = useState(false);

  useEffect(() => {
    const syncText = () => setText(yText.toString());
    syncText();
    yText.observe(syncText);
    return () => yText.unobserve(syncText);
  }, [yText]);

  useEffect(() => {
    const syncPins = () => setPins(Array.from(yPins.values()));
    syncPins();
    yPins.observe(syncPins);
    return () => yPins.unobserve(syncPins);
  }, [yPins]);

  useEffect(() => {
    const updateStacks = () => {
      setUndoDepth(undoManager.undoStack.length);
      setRedoDepth(undoManager.redoStack.length);
    };
    updateStacks();
    undoManager.on("stack-item-added", updateStacks);
    undoManager.on("stack-item-popped", updateStacks);
    undoManager.on("stack-cleared", updateStacks);
    return () => {
      undoManager.off("stack-item-added", updateStacks);
      undoManager.off("stack-item-popped", updateStacks);
      undoManager.off("stack-cleared", updateStacks);
      undoManager.destroy();
    };
  }, [undoManager]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (readOnly) return;
    const nextVal = e.target.value;
    const prevVal = yText.toString();
    doc.transact(() => {
      applyMinimalTextDiff(yText, prevVal, nextVal);
    });
    onCursorChange({
      start: e.target.selectionStart,
      end: e.target.selectionEnd,
    });
  };

  const handleSelect = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    onCursorChange({ start: el.selectionStart, end: el.selectionEnd });
  };

  const handlePureDelete = () => {
    if (readOnly || yText.length === 0) return;
    const deleteLen = Math.min(5, yText.length);
    yText.delete(yText.length - deleteLen, deleteLen);
  };

  const handleAddPin = () => {
    if (readOnly) return;
    const cursorPos = textareaRef.current?.selectionStart ?? yText.length;
    const rel = Y.createRelativePositionFromTypeIndex(yText, cursorPos);
    const encoded = Array.from(Y.encodeRelativePosition(rel));
    const id = `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    yPins.set(id, {
      id,
      label: `Pin @${cursorPos}`,
      relPos: encoded,
    });
  };

  const handleStressEdits = async () => {
    if (readOnly || stressRunning) return;
    setStressRunning(true);
    try {
      for (let i = 1; i <= 30; i++) {
        yText.insert(yText.length, i === 1 && yText.length > 0 ? ` [${i}]` : `[${i}]`);
        await new Promise((r) => setTimeout(r, 70));
      }
    } finally {
      setStressRunning(false);
    }
  };

  const resolvedPins = pins.map((pin) => {
    const rel = Y.decodeRelativePosition(new Uint8Array(pin.relPos));
    const abs = Y.createAbsolutePositionFromRelativePosition(rel, doc);
    return {
      ...pin,
      index: abs ? abs.index : null,
    };
  });

  const peerCursors = peers.filter((p) => p.state.cursor != null);

  return (
    <section className="card glass span-2">
      <div className="card-header">
        <h2>Y.Text + UndoManager + RelativePosition</h2>
        <span className="badge">{text.length} chars</span>
      </div>

      <div className="action-row">
        <button
          onClick={() => undoManager.undo()}
          disabled={undoDepth === 0 || readOnly}
          className="btn-secondary"
          title="Undoes only local edits (remote & server edits are ignored)"
        >
          Undo ({undoDepth})
        </button>
        <button
          onClick={() => undoManager.redo()}
          disabled={redoDepth === 0 || readOnly}
          className="btn-secondary"
        >
          Redo ({redoDepth})
        </button>
        <button
          onClick={handlePureDelete}
          disabled={readOnly || text.length === 0}
          className="btn-secondary"
          title="DeleteSet-only transaction with zero new structs"
        >
          Pure Delete (-5 chars)
        </button>
        <button
          onClick={handleAddPin}
          disabled={readOnly}
          className="btn-secondary"
          title="Anchor a Y.RelativePosition at the current cursor"
        >
          Drop Relative Pin
        </button>
        <button
          onClick={() => void handleStressEdits()}
          disabled={readOnly || stressRunning}
          className="btn-primary"
          title="Sends 30 incremental updates to trigger automatic V2 compaction (threshold: 25)"
        >
          {stressRunning ? "Pushing 30 edits..." : "Stress 30 Edits (Trigger Compaction)"}
        </button>
      </div>

      <textarea
        ref={textareaRef}
        value={text}
        onChange={handleChange}
        onSelect={handleSelect}
        onBlur={() => onCursorChange(null)}
        readOnly={readOnly}
        placeholder="Type here... Open a second tab to see live sync, cursors, and local UndoManager isolation."
        className="styled-textarea"
      />

      {peerCursors.length > 0 && (
        <div className="sub-panel">
          <span className="sub-label">Remote Cursors (Awareness)</span>
          <div className="pill-row">
            {peerCursors.map(({ clientId, state }) => (
              <span key={clientId} className="presence-pill" style={{ borderColor: state.color }}>
                <span className="dot" style={{ background: state.color }} />
                {state.name}: pos {state.cursor?.start}
                {state.cursor && state.cursor.end !== state.cursor.start
                  ? `..${state.cursor.end}`
                  : ""}
              </span>
            ))}
          </div>
        </div>
      )}

      {resolvedPins.length > 0 && (
        <div className="sub-panel">
          <span className="sub-label">
            Y.RelativePosition Bookmarks (track edits automatically)
          </span>
          <div className="pill-row">
            {resolvedPins.map((pin) => (
              <span key={pin.id} className="pin-pill">
                <strong>{pin.label}</strong> → live index: <code>{pin.index ?? "unmapped"}</code>
                <button
                  onClick={() => yPins.delete(pin.id)}
                  disabled={readOnly}
                  className="btn-mini"
                  aria-label="Remove pin"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
