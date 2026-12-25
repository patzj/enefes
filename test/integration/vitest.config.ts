import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/integration/**/*.integration.mjs"],
    testTimeout: 15000,
  },
});
