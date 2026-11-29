import Link from "next/link";
import { db } from "@/lib/db";
import { categoryLabels, subjectLabels } from "@/lib/investigation-rules";

export const metadata = { title: "Public blacklist" };
export const dynamic = "force-dynamic";

export default async function Blacklist() {
  if (!process.env.DATABASE_URL) {
    return (
      <main className="shell section">
        <h1>Blacklist is offline</h1>
        <p>Entries will be available when the database is connected.</p>
      </main>
    );
  }
  // Only confirmed entries are public. Evidence, reporters and replies are never shown here.
  const entries = await db.blacklistEntry.findMany({
    where: { status: "ACTIVE" },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      subjectType: true,
      publicLabel: true,
      category: true,
      reason: true,
      createdAt: true,
      appeals: { where: { status: "PENDING" }, select: { id: true } },
    },
  });
  return (
    <main className="shell section stack">
      <h1>Public blacklist</h1>
      <p className="intro">
        Every entry is confirmed by two platform admins. Accounts and companies on OfferTrust can reply before
        a decision and appeal after it. Personal identifiers are masked. Uploaded letters that contain a
        listed domain, email, phone number, UPI ID or document are flagged as high risk.
      </p>
      {entries.length ? (
        <ul className="data-list card">
          {entries.map((entry) => (
            <li key={entry.id}>
              <strong className="break-all">{entry.publicLabel}</strong>
              <p>
                {subjectLabels[entry.subjectType]} · {categoryLabels[entry.category]} · listed{" "}
                {entry.createdAt.toISOString().slice(0, 10)}
                {entry.appeals.length ? " · appeal under review" : ""}
              </p>
              <p>{entry.reason}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="card">No confirmed entries.</p>
      )}
      <div className="actions">
        <Link href="/report" className="button">
          Report fraud
        </Link>
        <Link href="/verify" className="button button-outline">
          Verify an offer
        </Link>
      </div>
    </main>
  );
}
