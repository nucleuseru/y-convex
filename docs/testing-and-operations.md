# Testing, Operations & Troubleshooting

## Testing with `y-convex/test` & `convex-test`

`y-convex/test` exports `register`, `schema`, and `modules` for Vitest + `convex-test`:

```ts
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { register } from "y-convex/test";

import schema from "./schema";

describe("my collaborative app", () => {
  it("registers the y-convex component", async () => {
    const t = convexTest(schema);
    register(t, "yconvex");
    // Now call your exposed yconvex endpoints or YConvex helpers against `t`
  });
});
```

## Tuning & Convex Limits

- **`batchIntervalMs` (client, default `50`)**: Increase to `100–250ms` for high-concurrency documents to reduce mutation frequency and OCC contention on the `documents` row.
- **`compactionThreshold` (server, default `100`)**: Lower values keep `updates` small (faster `pull` / `init`), while higher values compact less often.
- **`maxUpdateBytes` (server, default `512 KiB`)**: Keeps individual `updates` rows well under Convex's 1 MiB document limit. Avoid embedding large base64 images inside Yjs documents—upload media to Convex File Storage and store only the URL/ID in Yjs.
- **`inlineThresholdBytes` (server, default `512 KiB`)**: Controls when `init` switches from inline bytes to a Convex File Storage URL (`updateUrl`).
- **`awarenessTtlMs` (server, default `30_000`)** & **`awarenessHeartbeatMs` (client, default `15_000`)**: Keep `awarenessHeartbeatMs` at or below half of `awarenessTtlMs` so active peers never expire prematurely.

## Troubleshooting

| Symptom                                          | Likely Cause & Fix                                                                                                                                                                            |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Update size (...) exceeds maximum allowed`      | A single batched update exceeded `maxUpdateBytes` (default 512 KiB). Avoid pasting large base64 assets directly into Yjs, or raise `maxUpdateBytes` (staying under Convex's 1 MiB row limit). |
| `ConvexProvider requires a fetch implementation` | Running in a custom runtime without global `fetch` when downloading an offloaded snapshot (`updateUrl`). Pass `fetch` in `ConvexProviderOptions`.                                             |
| Remote edits appear in `Y.UndoManager`           | Ensure you did not override `trackedOrigins` to include the `ConvexProvider` instance; `Y.UndoManager` tracks `null` origin by default.                                                       |
| Stale peers stay online after tab close          | `pagehide` may be skipped on hard crash; the server's lazy `cleanupClient` job automatically removes expired rows after `awarenessTtlMs`.                                                     |
| Edits rejected with auth error                   | Check `auth` / `checkWrite` in `exposeApi`, or pass `readOnly: true` on the client for viewer sessions.                                                                                       |
