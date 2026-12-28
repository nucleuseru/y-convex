import { useConvex, useQuery } from "convex/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import * as Y from "yjs";

import { api } from "../component/_generated/api";

export interface YConvexSyncApi {
  init: typeof api.lib.init;
  push: typeof api.lib.push;
  pull: typeof api.lib.pull;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function useYConvexSync(api: YConvexSyncApi, docId: string, doc: Y.Doc) {
  const convex = useConvex();
  const [isSynced, setIsSynced] = useState(false);
  const update = useQuery(api.pull, isSynced ? { docId } : "skip");
  const pendingUpdates = useRef<Uint8Array[]>([]);

  const init = useEffectEvent(() => {
    let isMounted = true;

    const sync = async () => {
      const stateVector = Y.encodeStateVector(doc);

      const { serverStateVector, update: initialUpdate } = await convex.action(api.init, {
        stateVector: toArrayBuffer(stateVector),
        docId,
      });

      if (!isMounted) return;

      Y.applyUpdate(doc, new Uint8Array(initialUpdate), "server");

      const serverUpdate = Y.encodeStateAsUpdate(doc, new Uint8Array(serverStateVector));

      const decoded = Y.decodeUpdate(new Uint8Array(serverUpdate));

      if (decoded.structs.length) {
        await convex.mutation(api.push, {
          update: toArrayBuffer(serverUpdate),
          docId,
        });
      }

      setIsSynced(true);
    };

    void sync();

    return () => {
      isMounted = false;
    };
  });

  const push = useEffectEvent((synced: boolean) => {
    let isMounted = true;

    doc.on("update", async (localUpdate, origin) => {
      if (origin === "server" || !isMounted) return;

      if (!synced) {
        pendingUpdates.current.push(localUpdate);
        return;
      }

      const payload = pendingUpdates.current.length
        ? Y.mergeUpdates([...pendingUpdates.current, localUpdate])
        : localUpdate;
      pendingUpdates.current = [];

      await convex.mutation(api.push, {
        update: toArrayBuffer(payload),
        docId,
      });
    });

    return () => {
      isMounted = false;
    };
  });

  useEffect(() => {
    return init();
  }, []);

  useEffect(() => {
    return push(isSynced);
  }, [isSynced]);

  useEffect(() => {
    if (!update) return;

    Y.applyUpdate(doc, new Uint8Array(update), "server");
  }, [update, doc]);
}
