import { db } from "@/lib/db";
import { configProblems, latestMigration } from "@/lib/config";

export const dynamic = "force-dynamic";

/**
 * Readiness, not just liveness. Reports ready only when the database answers, this build's newest migration
 * has finished, and every required setting is valid. `?live=1` checks only that the process responds.
 * Failures name the failing check and setting, never a value.
 */
export async function GET(request: Request) {
  if (new URL(request.url).searchParams.has("live")) return Response.json({ status: "ok" });
  const config = configProblems();
  let database = false;
  let migrations = false;
  try {
    await db.$queryRaw`SELECT 1`;
    database = true;
    const applied = await db.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count FROM "_prisma_migrations"
      WHERE "migration_name" = ${latestMigration} AND "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL`;
    migrations = Number(applied[0]?.count ?? 0) === 1;
  } catch {
    // Reported through the flags below.
  }
  const ready = database && migrations && !config.length;
  return Response.json(
    {
      status: ready ? "ready" : "not_ready",
      checks: { database, migrations, config: config.length ? config : "ok" },
    },
    { status: ready ? 200 : 503 },
  );
}
