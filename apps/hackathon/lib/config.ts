/**
 * Required settings, checked in one place. Pure (it takes the environment as an argument) so it can be
 * unit tested, and used both by the readiness check and by code that builds public links.
 */
type Env = Record<string, string | undefined>;

/** Newest migration this build expects. Keep in step with prisma/migrations (a unit test enforces it). */
export const latestMigration = "20261129000800_audit_fixes";

export class ConfigError extends Error {}

/** Names of settings that are missing or invalid. Empty means the app can run every feature. */
export function configProblems(env: Env = process.env) {
  const production = env.NODE_ENV === "production";
  const problems: string[] = [];
  if (!env.DATABASE_URL) problems.push("DATABASE_URL");
  if (!/^[a-f0-9]{64}$/i.test(env.DOCUMENT_ENCRYPTION_KEY ?? "")) problems.push("DOCUMENT_ENCRYPTION_KEY");
  if (production && (env.AUTH_SECRET ?? "").length < 32) problems.push("AUTH_SECRET");
  if (env.DEMO_MODE && env.DEMO_MODE !== "true" && env.DEMO_MODE !== "false") problems.push("DEMO_MODE");
  try {
    appOrigin(env);
  } catch {
    problems.push("APP_URL");
  }
  return problems;
}

/**
 * Origin used in links that leave the app: the QR code and URL printed in signed PDFs, and invitation links.
 * In production APP_URL must be an https origin, because a signed PDF cannot be corrected later.
 * Outside production it falls back to the local dev server.
 */
export function appOrigin(env: Env = process.env) {
  const raw = env.APP_URL;
  if (!raw) {
    if (env.NODE_ENV === "production") throw new ConfigError("APP_URL is required in production");
    return "http://localhost:3000";
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("APP_URL must be an absolute URL");
  }
  if (env.NODE_ENV === "production" && url.protocol !== "https:")
    throw new ConfigError("APP_URL must use https in production");
  return url.origin;
}
