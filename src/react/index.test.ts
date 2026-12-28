import { ConvexProvider as ConvexReactProvider, ConvexReactClient } from "convex/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { api } from "../component/_generated/api.js";
import type { YConvexSyncApi } from "../provider/index.js";
import {
  YConvexProvider,
  useY,
  useYArray,
  useYConvex,
  useYDoc,
  useYMap,
  useYText,
  useYUndoManager,
  useYXmlFragment,
} from "./index.js";

const mockConvexClient = new ConvexReactClient("https://example.convex.cloud");

afterAll(async () => {
  await mockConvexClient.close();
});

const syncApi: YConvexSyncApi = {
  init: api.lib.init,
  push: api.lib.push,
  pull: api.lib.pull,
  pushAwareness: api.awareness.pushAwareness,
  pullAwareness: api.awareness.pullAwareness,
  removeAwareness: api.awareness.removeAwareness,
};

function AutoDocConsumer() {
  const autoDoc = useYDoc();
  return createElement("span", null, autoDoc instanceof Y.Doc ? "auto-doc-ok" : "bad");
}

function MissingCtx() {
  useYConvex();
  return null;
}

function MissingKeyCtx() {
  useYText("content");
  return null;
}

describe("y-convex/react context and shared-type hooks", () => {
  it("renders <YConvexProvider> with useYConvex, useYDoc, and dual-mode shared-type hooks", () => {
    const doc = new Y.Doc();
    doc.getText("content").insert(0, "Hello React");
    doc.getMap<string>("meta").set("author", "Alice");
    doc.getArray<string>("items").push(["one", "two"]);
    const el = new Y.XmlElement("p");
    el.insert(0, [new Y.XmlText("rich")]);
    doc.getXmlFragment("xml").insert(0, [el]);

    let captured: Record<string, unknown> | undefined;

    function Consumer() {
      const ctx = useYConvex();
      const ctxDoc = useYDoc();
      const { text } = useYText("content");
      const { data: meta } = useYMap<string>("meta");
      const { items } = useYArray<string>("items");
      const { json: xml } = useYXmlFragment("xml");
      const directLen = useY(doc.getText("content"), (t) => t.length);
      const { canUndo, canRedo } = useYUndoManager("content");

      captured = {
        sameDoc: ctxDoc === doc,
        docId: ctx.docId,
        unsyncedChanges: ctx.unsyncedChanges,
        hasUnsyncedChanges: ctx.hasUnsyncedChanges,
        text,
        author: meta.author,
        items,
        xml,
        directLen,
        canUndo,
        canRedo,
      };

      return createElement("div", null, text);
    }

    const html = renderToStaticMarkup(
      createElement(
        ConvexReactProvider,
        { client: mockConvexClient },
        createElement(
          YConvexProvider,
          { api: syncApi, docId: "react-doc", doc, enabled: false },
          createElement(Consumer),
        ),
      ),
    );

    expect(html).toBe("<div>Hello React</div>");
    expect(captured).toEqual({
      sameDoc: true,
      docId: "react-doc",
      unsyncedChanges: 0,
      hasUnsyncedChanges: false,
      text: "Hello React",
      author: "Alice",
      items: ["one", "two"],
      xml: "<p>rich</p>",
      directLen: 11,
      canUndo: false,
      canRedo: false,
    });
  });

  it("supports direct Yjs type instances without <YConvexProvider> and auto-creates Y.Doc when doc prop is omitted", () => {
    const standaloneDoc = new Y.Doc();
    standaloneDoc.getText("t").insert(0, "standalone");
    standaloneDoc.getMap<number>("m").set("count", 42);
    standaloneDoc.getArray<number>("a").push([1, 2, 3]);

    function StandaloneConsumer() {
      const { text } = useYText(standaloneDoc.getText("t"));
      const { data } = useYMap(standaloneDoc.getMap<number>("m"));
      const { items } = useYArray(standaloneDoc.getArray<number>("a"));
      return createElement("span", null, `${text}:${data.count}:${items.join(",")}`);
    }

    expect(renderToStaticMarkup(createElement(StandaloneConsumer))).toBe(
      "<span>standalone:42:1,2,3</span>",
    );

    const autoHtml = renderToStaticMarkup(
      createElement(
        ConvexReactProvider,
        { client: mockConvexClient },
        createElement(
          YConvexProvider,
          { api: syncApi, docId: "auto-doc", enabled: false },
          createElement(AutoDocConsumer),
        ),
      ),
    );
    expect(autoHtml).toBe("<span>auto-doc-ok</span>");
  });

  it("throws descriptive errors when string-key hooks or useYConvex are used outside <YConvexProvider>", () => {
    expect(() => renderToStaticMarkup(createElement(MissingCtx))).toThrow(
      /must be used within a <YConvexProvider>/,
    );
    expect(() => renderToStaticMarkup(createElement(MissingKeyCtx))).toThrow(
      /requires a <YConvexProvider> ancestor/,
    );
  });
});
