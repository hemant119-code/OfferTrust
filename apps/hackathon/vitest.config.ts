import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// Mirrors the `@/*` path alias in tsconfig.json so tested modules import the same way as the app.
// Unit tests only; PostgreSQL tests live in tests/integration and use vitest.integration.config.ts.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "tests/integration/**", "e2e/**"],
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "text"],
      include: ["lib/**/*.ts"],
      // These modules are queries against PostgreSQL or the Auth.js session, with no logic to test without
      // them. tests/integration runs them against a real database instead of mocks.
      exclude: [
        "lib/db.ts",
        "lib/access.ts",
        "lib/recruiter-access.ts",
        "lib/organizations.ts",
        "lib/contributions.ts",
        "lib/candidate-offers.ts",
        "lib/drafts.ts",
        "lib/investigations.ts",
        "lib/letter-analysis.ts",
      ],
      // CI fails if unit coverage of the business rules drops below these numbers.
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
