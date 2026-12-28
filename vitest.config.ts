import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    server: {
      deps: {
        inline: ["convex-test"],
      },
    },
    typecheck: {
      tsconfig: "./tsconfig.test.json",
    },
  },
});
