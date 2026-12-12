import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Kewajiban pengguna induk di rapat (Tahap F) dimatikan untuk uji lain; diuji di tests/unit/demo-parent-quorum.test.ts dan tests/db/parent-quorum.test.ts.
    setupFiles: ["tests/setup/quorum-off.ts"],
    // PGlite boots a full Postgres in WASM and applies every migration.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
