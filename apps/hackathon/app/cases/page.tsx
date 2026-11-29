import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import { canRespond, caseStatusLabels, categoryLabels } from "@/lib/investigation-rules";
import { dashboards } from "@/lib/roles";
import { fileAppeal, respondToCase } from "./actions";

export const metadata = { title: "Reports and cases" };
const date = (value: Date) => value.toISOString().slice(0, 10);

export default async function Cases({
  searchParams,
}: {
  searchParams: Promise<{ replied?: string; appealed?: string; error?: string; blocked?: string }>;
}) {
  const user = await requireUser(undefined, { allowBlacklisted: true });
  const status = await searchParams;
  const about: Prisma.InvestigationWhereInput[] = [
    { subjectType: { in: ["RECRUITER", "CANDIDATE"] }, subjectRef: user.id },
    ...(user.role === "COMPANY_ADMIN" && user.companyId
      ? [{ subjectType: "COMPANY" as const, subjectRef: user.companyId }]
      : []),
  ];
  const [aboutMe, filed] = await Promise.all([
    db.investigation.findMany({
      where: { OR: about, status: { not: "SUBMITTED" } },
      orderBy: { createdAt: "desc" },
      include: {
        reports: {
          select: { category: true, description: true, createdAt: true },
          orderBy: { createdAt: "asc" },
        },
        responses: {
          select: { id: true, explanation: true, createdAt: true },
          orderBy: { createdAt: "asc" },
        },
        entry: { include: { appeals: { orderBy: { createdAt: "desc" } } } },
      },
    }),
    db.fraudReport.findMany({
      where: { reporterId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        category: true,
        createdAt: true,
        investigation: { select: { subjectLabel: true, status: true, decisionReason: true } },
      },
    }),
  ]);
  const now = new Date();
  const suspended = user.isBlacklisted && user.role === "HR";
  return (
    <Workspace user={user} title="Reports and cases">
      {!suspended && (
        <Link href={dashboards[user.role]} className="underline">
          Back to dashboard
        </Link>
      )}
      {status.blocked && (
        <p className="error" role="alert">
          Your recruiter access is suspended by a blacklist decision. You can appeal below.
        </p>
      )}
      {status.replied && <p role="status">Your reply was added to the case.</p>}
      {status.appealed && (
        <p role="status">
          Your appeal was filed. An admin who was not part of the original decision will review it.
        </p>
      )}
      {status.error === "length" && (
        <p className="error" role="alert">
          Write at least 20 characters.
        </p>
      )}
      {status.error === "state" && (
        <p className="error" role="alert">
          This case is not accepting that action right now.
        </p>
      )}

      <section className="card stack">
        <h2>Reports about {user.role === "COMPANY_ADMIN" ? "you or your company" : "you"}</h2>
        {aboutMe.length ? (
          <ul className="data-list">
            {aboutMe.map((item) => {
              const appeal = item.entry?.appeals[0];
              return (
                <li key={item.id} className="stack">
                  <strong>
                    {caseStatusLabels[item.status]}
                    {item.entry?.status === "REVOKED_ON_APPEAL" ? " · revoked on appeal" : ""}
                  </strong>
                  <ul className="stack">
                    {item.reports.map((report, index) => (
                      <li key={index}>
                        <em>{categoryLabels[report.category]}</em> · {date(report.createdAt)}
                        <p>{report.description}</p>
                      </li>
                    ))}
                  </ul>
                  {item.decisionReason && <p>Decision: {item.decisionReason}</p>}
                  {item.responses.map((response) => (
                    <p key={response.id} className="muted">
                      Your reply ({date(response.createdAt)}): {response.explanation}
                    </p>
                  ))}
                  {canRespond(item, now) && (
                    <form action={respondToCase.bind(null, item.id)} className="stack">
                      <label>
                        Your explanation (reply by {date(item.responseDueAt!)})
                        <textarea name="explanation" required minLength={20} maxLength={3000} rows={4} />
                      </label>
                      <button className="button justify-self-start">Send reply</button>
                    </form>
                  )}
                  {appeal && (
                    <p>
                      Appeal {appeal.status.toLowerCase()}
                      {appeal.decisionReason ? `: ${appeal.decisionReason}` : ""}
                    </p>
                  )}
                  {item.entry?.status === "ACTIVE" && appeal?.status !== "PENDING" && (
                    <form action={fileAppeal.bind(null, item.entry.id)} className="stack">
                      <label>
                        Appeal this decision
                        <textarea name="explanation" required minLength={20} maxLength={3000} rows={4} />
                      </label>
                      <button className="button button-outline justify-self-start">File appeal</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p>No open or decided cases name you.</p>
        )}
      </section>

      {!suspended && (
        <section className="card stack">
          <h2>Reports you filed</h2>
          {filed.length ? (
            <ul className="data-list">
              {filed.map((report) => (
                <li key={report.id}>
                  <strong>
                    {report.investigation.subjectLabel.length > 48
                      ? `${report.investigation.subjectLabel.slice(0, 48)}…`
                      : report.investigation.subjectLabel}
                  </strong>
                  <p>
                    {categoryLabels[report.category]} · filed {date(report.createdAt)} ·{" "}
                    {caseStatusLabels[report.investigation.status]}
                  </p>
                  {report.investigation.decisionReason && (
                    <p>Decision: {report.investigation.decisionReason}</p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p>You have not filed any reports.</p>
          )}
          <Link href="/report" className="button justify-self-start">
            Report fraud
          </Link>
        </section>
      )}
    </Workspace>
  );
}
