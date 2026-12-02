import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": process.cwd() },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    exclude: ["tests/unit/rate-limit.test.ts"],
    env: { LLM_ENABLED: "false", EMBEDDINGS_ENABLED: "false" },
  },
});
