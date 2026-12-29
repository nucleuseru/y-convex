import { ConvexProvider as ConvexReactProvider, ConvexReactClient } from "convex/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";

import { api } from "../component/_generated/api.js";
import type { YConvexSyncApi } from "../provider/index.js";
import { useYConvexAwareness, useYConvexProvider } from "./index.js";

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

describe("y-convex/react hooks (SSR & state derivation)", () => {
  it("renders useYConvexProvider safely during SSR without creating WebSockets", () => {
    const doc = new Y.Doc();
    let captured: Record<string, unknown> | undefined;

    function Consumer() {
      const result = useYConvexProvider(syncApi, "ssr-doc", doc, { enabled: true });
      captured = {
        hasProvider: result.provider !== null,
        hasAwareness: result.awareness !== null,
        isSynced: result.isSynced,
        status: result.status,
        error: result.error,
        hasReconnect: typeof result.reconnect === "function",
        hasFlush: typeof result.flush === "function",
      };
      return createElement("div", null, result.status);
    }

    const html = renderToStaticMarkup(
      createElement(ConvexReactProvider, { client: mockConvexClient }, createElement(Consumer)),
    );

    expect(html).toBe("<div>disconnected</div>");
    expect(captured).toEqual({
      hasProvider: false,
      hasAwareness: false,
      isSynced: false,
      status: "disconnected",
      error: null,
      hasReconnect: true,
      hasFlush: true,
    });

    doc.destroy();
  });

  it("derives localState, peers, and states accurately in useYConvexAwareness and handles null awareness", () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const awarenessA = new Awareness(docA);
    const awarenessB = new Awareness(docB);

    awarenessA.setLocalState({ name: "Alice", role: "editor" });
    awarenessB.setLocalState({ name: "Bob", role: "viewer" });
    applyAwarenessUpdate(awarenessA, encodeAwarenessUpdate(awarenessB, [docB.clientID]), "remote");

    interface UserState extends Record<string, unknown> {
      name: string;
      role: string;
    }

    let populated:
      | { localName: string | undefined; peerNames: string[]; totalStates: number }
      | undefined;
    let empty: { localState: UserState | null; peerCount: number; totalStates: number } | undefined;

    function Populated() {
      const { localState, peers, states } = useYConvexAwareness<UserState>(awarenessA);
      populated = {
        localName: localState?.name,
        peerNames: peers.map((p) => p.state.name),
        totalStates: states.size,
      };
      return createElement("span", null, `${localState?.name}:${peers.length}`);
    }

    function Empty() {
      const { localState, peers, states } = useYConvexAwareness<UserState>(null);
      empty = {
        localState,
        peerCount: peers.length,
        totalStates: states.size,
      };
      return createElement("span", null, String(peers.length));
    }

    expect(renderToStaticMarkup(createElement(Populated))).toBe("<span>Alice:1</span>");
    expect(populated).toEqual({
      localName: "Alice",
      peerNames: ["Bob"],
      totalStates: 2,
    });

    expect(renderToStaticMarkup(createElement(Empty))).toBe("<span>0</span>");
    expect(empty).toEqual({
      localState: null,
      peerCount: 0,
      totalStates: 0,
    });

    awarenessA.destroy();
    awarenessB.destroy();
    docA.destroy();
    docB.destroy();
  });
});
