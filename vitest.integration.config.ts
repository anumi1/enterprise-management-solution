import path from "node:path"
import { defineConfig } from "vitest/config"

// Integration tests talk to a real PostgreSQL database (DATABASE_URL).
export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: path.resolve(__dirname, "src") + "/" }],
  },
  test: {
    environment: "node",
    include: ["src/**/*.integration.test.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
  },
})
