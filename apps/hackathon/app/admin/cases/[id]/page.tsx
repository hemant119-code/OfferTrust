import Link from "next/link";
import { notFound } from "next/navigation";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { db } from "@/lib/db";
import {
  caseActions,
  caseStatusLabels,
  categoryLabels,
  decisionReady,
  platformSubjects,
  publicLabel,
  requiredApprovals,
  subjectLabels,
} from "@/lib/investigation-rules";
import { decideAppeal, updateCase } from "../actions";

const eventLabels: Record<string, string> = {
  CASE_OPENED: "Case opened by a report",
  REPORT_GROUPED: "Report added to this case",
  INVESTIGATION_STARTED: "Investigation started",
  RESPONSE_REQUESTED: "Reply requested from the reported party",
  RESPONSE_NOT_APPLICABLE: "Reply step recorded as not applicable",
  RESPONSE_WINDOW_CLOSED: "Reply window closed",
  SUBJECT_RESPONDED: "Reported party replied",
  CASE_DISMISSED: "Case dismissed",
  BLACKLIST_APPROVED: "Admin approved blacklisting",
  BLACKLISTED: "Blacklist entry published",
  APPEAL_FILED: "Appeal filed",
  APPEAL_UPHELD: "Appeal rejected, entry upheld",
  APPEAL_OVERTURNED: "Appeal granted, entry revoked",
};
const date = (value: Date) => value.toISOString().slice(0, 16).replace("T", " ");

/**
 * A reason textarea plus submit button. With `publishAs`, it also asks for the public summary that the final
 * blacklist approval publishes, and previews the masked label it will appear under. The internal reason
 * stays in the case file.
 */
function ReasonForm({
  action,
  label,
  outline,
  publishAs,
}: {
  action: (form: FormData) => Promise<void>;
  label: string;
  outline?: boolean;
  publishAs?: string;
}) {
  return (
    <form action={action} className="stack card">
      <label>
        {label} reason{publishAs ? " (internal, admins only)" : ""}{" "}
        <textarea name="reason" required minLength={10} maxLength={1000} rows={2} />
      </label>
      {publishAs && (
        <>
          <label>
            Public summary (published verbatim on the public blacklist){" "}
            <textarea
              name="publicSummary"
              required
              minLength={10}
              maxLength={280}
              rows={2}
              aria-describedby="public-summary-help"
            />
          </label>
          <p id="public-summary-help" className="muted">
            It will appear under <strong className="break-all">{publishAs}</strong>. Do not include evidence,
            names, contact details or anything from the reports.
          </p>
        </>
      )}
      <button className={`button justify-self-start${outline ? " button-outline" : ""}`}>{label}</button>
    </form>
  );
}

export default async function CaseDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ updated?: string; error?: string }>;
}) {
  const admin = await requireUser("ADMIN");
  const [{ id }, status] = await Promise.all([params, searchParams]);
  const investigation = await db.investigation.findUnique({
    where: { id },
    include: {
      reports: {
        orderBy: { createdAt: "asc" },
        include: {
          reporter: { select: { name: true, email: true } },
          offer: { select: { offerCode: true } },
        },
      },
      responses: {
        orderBy: { createdAt: "asc" },
        include: { responder: { select: { name: true, email: true } } },
      },
      approvals: { orderBy: { createdAt: "asc" }, include: { admin: { select: { name: true } } } },
      entry: {
        include: {
          appeals: {
            orderBy: { createdAt: "desc" },
            include: {
              appellant: { select: { name: true } },
              decidedBy: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  if (!investigation) notFound();
  const events = await db.auditEvent.findMany({
    where: { entityType: "INVESTIGATION", entityId: id },
    orderBy: { sequence: "asc" },
  });
  const now = new Date();
  const state = {
    ...investigation,
    responseCount: investigation.responses.length,
    approverIds: investigation.approvals.map(({ adminId }) => adminId),
    reporterIds: investigation.reports.flatMap(({ reporterId }) => (reporterId ? [reporterId] : [])),
  };
  const allowed = caseActions(state, admin.id, now);
  const act = (name: Parameters<typeof updateCase>[1]) => updateCase.bind(null, id, name);
  const platform = platformSubjects.has(investigation.subjectType);
  const blockedReason = !decisionReady(state, now)
    ? null
    : state.reporterIds.includes(admin.id)
      ? "You filed a report in this case, so you cannot approve a blacklist."
      : state.approverIds.includes(admin.id)
        ? "You have approved. A second admin must approve independently."
        : null;

  return (
    <Workspace user={admin} title="Fraud investigation">
      <Link href="/admin" className="underline">
        Back to administration
      </Link>
      {status.updated && <p role="status">Case updated.</p>}
      {status.error === "reason" && (
        <p className="error" role="alert">
          Write a reason of at least 10 characters.
        </p>
      )}
      {status.error === "summary" && (
        <p className="error" role="alert">
          The final approval needs a public summary of 10 to 280 characters.
        </p>
      )}
      {status.error === "state" && (
        <p className="error" role="alert">
          That step is not available in the case’s current state. Reload and try again.
        </p>
      )}

      <section className="card stack">
        <h2>
          {subjectLabels[investigation.subjectType]}:{" "}
          <span className="break-all">
            {investigation.subjectType === "DOCUMENT"
              ? `${investigation.subjectLabel.slice(0, 12)}…`
              : investigation.subjectLabel}
          </span>
        </h2>
        {investigation.subjectType === "DOCUMENT" && (
          <code className="break-all muted">SHA-256 {investigation.subjectLabel}</code>
        )}
        <p>
          {caseStatusLabels[investigation.status]} · opened {date(investigation.createdAt)} ·{" "}
          {investigation.reports.length} report{investigation.reports.length === 1 ? "" : "s"}
        </p>
        {investigation.responseDueAt && investigation.status === "AWAITING_RESPONSE" && (
          <p>
            Reply window{" "}
            {investigation.responseDueAt > now ? `open until ${date(investigation.responseDueAt)}` : "closed"}
            .
          </p>
        )}
        {investigation.responseSkipReason && <p>No reply step: {investigation.responseSkipReason}</p>}
        {investigation.decisionReason && (
          <p>
            <strong>{investigation.status === "BLACKLISTED" ? "Public summary" : "Decision reason"}</strong>{" "}
            {investigation.decisionReason}
          </p>
        )}
        <p>
          Blacklist approvals {investigation.approvals.length}/{requiredApprovals}
        </p>
      </section>

      {(allowed.start ||
        allowed.requestResponse ||
        allowed.closeWindow ||
        allowed.skipResponse ||
        allowed.dismiss ||
        allowed.approve) && (
        <section className="stack">
          <h2>Next steps</h2>
          <div className="actions">
            {allowed.start && (
              <form action={act("start")}>
                <button className="button">Start investigation</button>
              </form>
            )}
            {allowed.requestResponse && (
              <form action={act("requestResponse")}>
                <button className="button">Request reply (7 days)</button>
              </form>
            )}
            {allowed.closeWindow && (
              <form action={act("closeWindow")}>
                <button className="button button-outline">Close reply window (demo)</button>
              </form>
            )}
          </div>
          {investigation.status === "UNDER_INVESTIGATION" && platform && (
            <p className="muted">
              The reported party has an OfferTrust account and must be given a chance to reply before a
              blacklist decision.
            </p>
          )}
          {allowed.skipResponse && (
            <ReasonForm action={act("skipResponse")} label="Record why no reply is possible" outline />
          )}
          {allowed.approve && (
            <ReasonForm
              action={act("approve")}
              label="Approve blacklisting"
              publishAs={
                investigation.approvals.length + 1 >= requiredApprovals
                  ? publicLabel(investigation.subjectType, investigation.subjectLabel)
                  : undefined
              }
            />
          )}
          {allowed.dismiss && <ReasonForm action={act("dismiss")} label="Dismiss case" outline />}
        </section>
      )}
      {blockedReason && <p className="muted">{blockedReason}</p>}

      <section className="card stack">
        <h2>Reports</h2>
        <ul className="data-list">
          {investigation.reports.map((report) => (
            <li key={report.id}>
              <strong>
                {categoryLabels[report.category]} · {date(report.createdAt)}
              </strong>
              <p>{report.description}</p>
              <small className="muted">
                Filed by{" "}
                {report.reporter
                  ? `${report.reporter.name} (${report.reporter.email})`
                  : `anonymous (${report.reporterEmail})`}
                {report.offer && (
                  <>
                    {" "}
                    ·{" "}
                    <a className="underline" href={`/api/offers/${report.offer.offerCode}/document`}>
                      {report.offer.offerCode} evidence
                    </a>
                  </>
                )}
                {report.evidenceSha256 && (
                  <>
                    {" "}
                    · SHA-256 <code className="break-all">{report.evidenceSha256.slice(0, 16)}…</code>
                  </>
                )}
              </small>
            </li>
          ))}
        </ul>
      </section>

      <section className="card stack">
        <h2>Replies from the reported party</h2>
        {investigation.responses.length ? (
          <ul className="data-list">
            {investigation.responses.map((response) => (
              <li key={response.id}>
                <strong>
                  {response.responder.name} · {date(response.createdAt)}
                </strong>
                <p>{response.explanation}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p>No replies.</p>
        )}
      </section>

      {investigation.approvals.length > 0 && (
        <section className="card stack">
          <h2>Approvals</h2>
          <ul className="data-list">
            {investigation.approvals.map((approval) => (
              <li key={approval.id}>
                <strong>
                  {approval.admin.name} · {date(approval.createdAt)}
                </strong>
                <p>{approval.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {investigation.entry && (
        <section className="card stack">
          <h2>Blacklist entry</h2>
          <p>
            {investigation.entry.publicLabel} ·{" "}
            {investigation.entry.status === "ACTIVE" ? "Active" : "Revoked on appeal"} · re-review{" "}
            {investigation.entry.reviewAt.toISOString().slice(0, 10)}
          </p>
          {investigation.entry.appeals.length ? (
            <ul className="data-list">
              {investigation.entry.appeals.map((appeal) => (
                <li key={appeal.id}>
                  <strong>
                    Appeal by {appeal.appellant.name} · {appeal.status.toLowerCase()}
                  </strong>
                  <p>{appeal.explanation}</p>
                  {appeal.decisionReason && (
                    <p>
                      Decision by {appeal.decidedBy?.name}: {appeal.decisionReason}
                    </p>
                  )}
                  {appeal.status === "PENDING" &&
                    (state.approverIds.includes(admin.id) ? (
                      <p className="muted">
                        You approved the original decision, so another admin must review this appeal.
                      </p>
                    ) : (
                      <div className="step-grid">
                        <ReasonForm
                          action={decideAppeal.bind(null, appeal.id, "OVERTURNED")}
                          label="Overturn"
                        />
                        <ReasonForm
                          action={decideAppeal.bind(null, appeal.id, "UPHELD")}
                          label="Uphold"
                          outline
                        />
                      </div>
                    ))}
                </li>
              ))}
            </ul>
          ) : (
            <p>No appeals.</p>
          )}
        </section>
      )}

      <section className="card stack">
        <h2>Case ledger</h2>
        <ol className="data-list">
          {events.map(({ sequence, action, at, hash }) => (
            <li key={sequence}>
              <strong>{eventLabels[action] ?? action}</strong>
              <time dateTime={at.toISOString()}>{date(at)}</time>
              <code className="block break-all muted" title="Ledger hash">
                {hash}
              </code>
            </li>
          ))}
        </ol>
      </section>
    </Workspace>
  );
}
