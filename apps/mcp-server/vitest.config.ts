import { defineConfig } from "vitest/config";

// The contract tests start the real Commerce API on an in-memory Postgres and seed the full catalogue first, which
// can take well over Vitest's 10-second default on a busy machine.
export default defineConfig({
  test: {
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
