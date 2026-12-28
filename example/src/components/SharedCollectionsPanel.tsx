import { useState } from "react";
import { useY, useYArray, useYDoc, useYMap, useYXmlFragment } from "y-convex/react";
import * as Y from "yjs";

interface SharedCollectionsPanelProps {
  readOnly: boolean;
}

export function SharedCollectionsPanel({ readOnly }: SharedCollectionsPanelProps) {
  return (
    <>
      <MapCard readOnly={readOnly} />
      <ArrayCard readOnly={readOnly} />
      <XmlFragmentCard readOnly={readOnly} />
    </>
  );
}

function MapCard({ readOnly }: SharedCollectionsPanelProps) {
  const { data, set, delete: deleteKey } = useYMap<string>("settings");
  const entries = Object.entries(data);
  const [keyInput, setKeyInput] = useState("");
  const [valInput, setValInput] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !keyInput.trim()) return;
    set(keyInput.trim(), valInput.trim() || "true");
    setKeyInput("");
    setValInput("");
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>Y.Map</h2>
        <span className="badge">{entries.length}</span>
      </div>
      <form onSubmit={handleAdd} className="inline-form">
        <input
          value={keyInput}
          onChange={(e) => setKeyInput(e.target.value)}
          placeholder="Key"
          disabled={readOnly}
          className="text-input"
        />
        <input
          value={valInput}
          onChange={(e) => setValInput(e.target.value)}
          placeholder="Value"
          disabled={readOnly}
          className="text-input"
        />
        <button type="submit" disabled={readOnly || !keyInput.trim()} className="btn-primary">
          Set
        </button>
      </form>
      <ul className="item-list">
        {entries.map(([key, val]) => (
          <li key={key}>
            <span className="key">{key}</span>
            <span className="val">{val}</span>
            <button
              onClick={() => deleteKey(key)}
              disabled={readOnly}
              className="btn-icon"
              title="Delete key"
            >
              ×
            </button>
          </li>
        ))}
        {entries.length === 0 && <li className="empty">No entries yet</li>}
      </ul>
    </section>
  );
}

function ArrayCard({ readOnly }: SharedCollectionsPanelProps) {
  const { items, push, insert, delete: deleteAt } = useYArray<string>("list");
  const [input, setInput] = useState("");

  const handlePush = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !input.trim()) return;
    push([input.trim()]);
    setInput("");
  };

  const handlePrepend = () => {
    if (readOnly || !input.trim()) return;
    insert(0, [input.trim()]);
    setInput("");
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>Y.Array</h2>
        <span className="badge">{items.length}</span>
      </div>
      <form onSubmit={handlePush} className="inline-form">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Add item..."
          disabled={readOnly}
          className="text-input"
        />
        <button type="submit" disabled={readOnly || !input.trim()} className="btn-primary">
          Push
        </button>
        <button
          type="button"
          onClick={handlePrepend}
          disabled={readOnly || !input.trim()}
          className="btn-secondary"
        >
          Unshift
        </button>
      </form>
      <ul className="item-list">
        {items.map((item, idx) => (
          <li key={`${idx}-${item}`}>
            <span className="key">#{idx}</span>
            <span className="val">{item}</span>
            <button
              onClick={() => deleteAt(idx, 1)}
              disabled={readOnly}
              className="btn-icon"
              title="Delete item"
            >
              ×
            </button>
          </li>
        ))}
        {items.length === 0 && <li className="empty">Array is empty</li>}
      </ul>
    </section>
  );
}

interface XmlNodeSummary {
  index: number;
  nodeName: string;
  bold: boolean;
  text: string;
}

function readXmlNodes(fragment: Y.XmlFragment): XmlNodeSummary[] {
  const nodes: XmlNodeSummary[] = [];
  fragment.toArray().forEach((child, index) => {
    if (child instanceof Y.XmlElement) {
      nodes.push({
        index,
        nodeName: child.nodeName,
        bold: child.getAttribute("bold") === "true",
        text: child.toJSON(),
      });
    }
  });
  return nodes;
}

function XmlFragmentCard({ readOnly }: SharedCollectionsPanelProps) {
  const doc = useYDoc();
  const { json: serialized, yXmlFragment } = useYXmlFragment("xml");
  const nodes = useY(yXmlFragment, readXmlNodes);
  const [textInput, setTextInput] = useState("");
  const [tagName, setTagName] = useState<"paragraph" | "heading">("paragraph");

  const handleAddNode = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !textInput.trim()) return;
    doc.transact(() => {
      const el = new Y.XmlElement(tagName);
      el.setAttribute("bold", "false");
      el.insert(0, [new Y.XmlText(textInput.trim())]);
      yXmlFragment.insert(yXmlFragment.length, [el]);
    });
    setTextInput("");
  };

  const toggleBold = (index: number) => {
    if (readOnly) return;
    const child = yXmlFragment.get(index);
    if (child instanceof Y.XmlElement) {
      const next = child.getAttribute("bold") === "true" ? "false" : "true";
      child.setAttribute("bold", next);
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>Y.XmlFragment</h2>
        <span className="badge">{nodes.length}</span>
      </div>
      <form onSubmit={handleAddNode} className="inline-form">
        <select
          value={tagName}
          onChange={(e) => setTagName(e.target.value === "heading" ? "heading" : "paragraph")}
          disabled={readOnly}
          className="select-input"
        >
          <option value="paragraph">&lt;paragraph&gt;</option>
          <option value="heading">&lt;heading&gt;</option>
        </select>
        <input
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder="Node text..."
          disabled={readOnly}
          className="text-input"
        />
        <button type="submit" disabled={readOnly || !textInput.trim()} className="btn-primary">
          Add
        </button>
      </form>
      <ul className="item-list">
        {nodes.map((node) => (
          <li key={node.index}>
            <span className="key">&lt;{node.nodeName}&gt;</span>
            <span className="val" style={{ fontWeight: node.bold ? 700 : 400 }}>
              {node.text}
            </span>
            <button
              onClick={() => toggleBold(node.index)}
              disabled={readOnly}
              className="btn-secondary btn-xs"
            >
              {node.bold ? "Unbold" : "Bold"}
            </button>
            <button
              onClick={() => yXmlFragment.delete(node.index, 1)}
              disabled={readOnly}
              className="btn-icon"
              title="Delete node"
            >
              ×
            </button>
          </li>
        ))}
        {nodes.length === 0 && <li className="empty">No XML nodes yet</li>}
      </ul>
      {serialized && <pre className="code-preview">{serialized}</pre>}
    </section>
  );
}
