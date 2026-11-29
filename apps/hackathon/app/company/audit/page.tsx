import Link from "next/link";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";

export default async function CompanyAudit() {
  const user = await requireUser("COMPANY_ADMIN");
  const offers = user.companyId
    ? await db.offer.findMany({
        where: { companyId: user.companyId },
        select: { id: true, offerCode: true, role: true },
      })
    : [];
  const records = new Map(offers.map((offer) => [offer.id, offer]));
  const events = offers.length
    ? await db.auditEvent.findMany({
        where: { entityType: "OFFER", entityId: { in: offers.map(({ id }) => id) } },
        orderBy: { sequence: "desc" },
        take: 100,
      })
    : [];
  return (
    <Workspace user={user} title="Company audit trail">
      <Link href="/company" className="underline">
        Back to company workspace
      </Link>
      <section className="card stack">
        <h2>Recent offer events</h2>
        {events.length ? (
          <ol className="data-list">
            {events.map(({ sequence, entityId, action, at, hash }) => (
              <li key={sequence}>
                <strong>
                  {records.get(entityId)?.offerCode} · {records.get(entityId)?.role}
                </strong>
                <p>
                  {action.toLowerCase().replaceAll("_", " ")} · {at.toISOString().slice(0, 10)}
                </p>
                <code className="block break-all muted">{hash}</code>
              </li>
            ))}
          </ol>
        ) : (
          <p>No ledger events for your company.</p>
        )}
      </section>
    </Workspace>
  );
}
