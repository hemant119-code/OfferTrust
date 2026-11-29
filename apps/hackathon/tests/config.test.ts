import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appOrigin, configProblems, latestMigration } from "../lib/config";

const valid = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://db/offertrust",
  DOCUMENT_ENCRYPTION_KEY: "a".repeat(64),
  AUTH_SECRET: "s".repeat(32),
  APP_URL: "https://offertrust.example/some/path",
};

describe("release configuration", () => {
  it("accepts a complete production environment and uses only the origin of APP_URL", () => {
    expect(configProblems(valid)).toEqual([]);
    expect(appOrigin(valid)).toBe("https://offertrust.example");
  });

  it("names each missing or invalid production setting", () => {
    expect(
      configProblems({ NODE_ENV: "production", DOCUMENT_ENCRYPTION_KEY: "short", DEMO_MODE: "yes" }),
    ).toEqual(["DATABASE_URL", "DOCUMENT_ENCRYPTION_KEY", "AUTH_SECRET", "DEMO_MODE", "APP_URL"]);
  });

  it("never prints a localhost or plain-http link into production documents", () => {
    expect(() => appOrigin({ NODE_ENV: "production" })).toThrow();
    expect(() => appOrigin({ ...valid, APP_URL: "http://offertrust.example" })).toThrow();
    expect(() => appOrigin({ ...valid, APP_URL: "not a url" })).toThrow();
    // Development keeps working without configuration.
    expect(appOrigin({ NODE_ENV: "development" })).toBe("http://localhost:3000");
  });

  it("expects the newest migration in prisma/migrations", () => {
    const migrations = readdirSync("prisma/migrations", { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(migrations.at(-1)).toBe(latestMigration);
  });
});
