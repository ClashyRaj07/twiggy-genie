import { defineConfig } from "vitest/config";

// Each test file starts its own in-memory Postgres and seeds the full catalogue; files run in parallel, so setup
// can take well over Vitest's 10-second default on a busy machine.
export default defineConfig({
  test: {
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
