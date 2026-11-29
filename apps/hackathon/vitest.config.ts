import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// Mirrors the `@/*` path alias in tsconfig.json so tested modules import the same way as the app.
// Unit tests only; PostgreSQL tests live in tests/integration and use vitest.integration.config.ts.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "tests/integration/**", "e2e/**"],
  },
});
