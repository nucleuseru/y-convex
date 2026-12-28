import { useEffect, useMemo, useState } from "react";
import * as Y from "yjs";

interface SharedCollectionsPanelProps {
  doc: Y.Doc;
  readOnly: boolean;
}

export function SharedCollectionsPanel({ doc, readOnly }: SharedCollectionsPanelProps) {
  return (
    <>
      <MapCard doc={doc} readOnly={readOnly} />
      <ArrayCard doc={doc} readOnly={readOnly} />
      <XmlFragmentCard doc={doc} readOnly={readOnly} />
    </>
  );
}

function MapCard({ doc, readOnly }: SharedCollectionsPanelProps) {
  const yMap = useMemo(() => doc.getMap<string>("settings"), [doc]);
  const [entries, setEntries] = useState<Array<[string, string]>>(() => Array.from(yMap.entries()));
  const [keyInput, setKeyInput] = useState("");
  const [valInput, setValInput] = useState("");

  useEffect(() => {
    const sync = () => setEntries(Array.from(yMap.entries()));
    sync();
    yMap.observe(sync);
    return () => yMap.unobserve(sync);
  }, [yMap]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !keyInput.trim()) return;
    yMap.set(keyInput.trim(), valInput.trim() || "true");
    setKeyInput("");
    setValInput("");
  };

  return (
    <section className="card glass">
      <div className="card-header">
        <h2>Y.Map</h2>
        <span className="badge">{entries.length} keys</span>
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
              onClick={() => yMap.delete(key)}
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

function ArrayCard({ doc, readOnly }: SharedCollectionsPanelProps) {
  const yArray = useMemo(() => doc.getArray<string>("list"), [doc]);
  const [items, setItems] = useState<string[]>(() => yArray.toArray());
  const [input, setInput] = useState("");

  useEffect(() => {
    const sync = () => setItems(yArray.toArray());
    sync();
    yArray.observe(sync);
    return () => yArray.unobserve(sync);
  }, [yArray]);

  const handlePush = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !input.trim()) return;
    yArray.push([input.trim()]);
    setInput("");
  };

  const handlePrepend = () => {
    if (readOnly || !input.trim()) return;
    yArray.unshift([input.trim()]);
    setInput("");
  };

  return (
    <section className="card glass">
      <div className="card-header">
        <h2>Y.Array</h2>
        <span className="badge">{items.length} items</span>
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
              onClick={() => yArray.delete(idx, 1)}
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

function XmlFragmentCard({ doc, readOnly }: SharedCollectionsPanelProps) {
  const yXml = useMemo(() => doc.getXmlFragment("xml"), [doc]);
  const [nodes, setNodes] = useState<XmlNodeSummary[]>(() => readXmlNodes(yXml));
  const [serialized, setSerialized] = useState(() => yXml.toJSON());
  const [textInput, setTextInput] = useState("");
  const [tagName, setTagName] = useState<"paragraph" | "heading">("paragraph");

  useEffect(() => {
    const sync = () => {
      setNodes(readXmlNodes(yXml));
      setSerialized(yXml.toJSON());
    };
    sync();
    yXml.observeDeep(sync);
    return () => yXml.unobserveDeep(sync);
  }, [yXml]);

  const handleAddNode = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !textInput.trim()) return;
    doc.transact(() => {
      const el = new Y.XmlElement(tagName);
      el.setAttribute("bold", "false");
      el.insert(0, [new Y.XmlText(textInput.trim())]);
      yXml.insert(yXml.length, [el]);
    });
    setTextInput("");
  };

  const toggleBold = (index: number) => {
    if (readOnly) return;
    const child = yXml.get(index);
    if (child instanceof Y.XmlElement) {
      const next = child.getAttribute("bold") === "true" ? "false" : "true";
      child.setAttribute("bold", next);
    }
  };

  return (
    <section className="card glass">
      <div className="card-header">
        <h2>Y.XmlFragment</h2>
        <span className="badge">{nodes.length} nodes</span>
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
              onClick={() => yXml.delete(node.index, 1)}
              disabled={readOnly}
              className="btn-icon"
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
