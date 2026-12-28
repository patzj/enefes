import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/integration/**/*.integration.mjs"],
    // Every suite shares one emulated VM.
    fileParallelism: false,
    testTimeout: 15000,
  },
});
