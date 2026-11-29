import Link from "next/link";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/access";
import { activeOfferFilter, consentScopes, visibilityLabels, visibilityOptions } from "@/lib/consent";
import { db } from "@/lib/db";
import { createConsentGrant, decideAccessRequest, revokeConsentGrant, saveVisibility } from "./actions";

function GrantOptions({
  offers,
}: {
  offers: { id: string; role: string; company: { brandName: string } }[];
}) {
  return (
    <>
      <label>
        Access period
        <select name="days" defaultValue="7">
          {[1, 7, 14, 30].map((days) => (
            <option value={days} key={days}>
              {days} {days === 1 ? "day" : "days"}
            </option>
          ))}
        </select>
      </label>
      {offers.length > 0 && (
        <fieldset className="stack">
          <legend>Limit to selected offers (optional)</legend>
          <small>Leave all boxes clear to cover all verified active offers.</small>
          {offers.map(({ id, role, company }) => (
            <label key={id} className="flex items-center">
              <input type="checkbox" name="offerIds" value={id} className="w-auto min-h-0" />{" "}
              {company.brandName} · {role}
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}

export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const user = await requireUser("CANDIDATE");
  const now = new Date();
  const [params, profile, offers, requests, grants, views, companies] = await Promise.all([
    searchParams,
    db.candidateProfile.findUnique({
      where: { userId: user.id },
      select: { offerVisibility: true, shareWithPlacementCell: true, contributeToInsights: true },
    }),
    db.offer.findMany({
      where: { candidateId: user.id, ...activeOfferFilter(now) },
      select: { id: true, role: true, company: { select: { brandName: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.accessRequest.findMany({
      where: { candidateId: user.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        purpose: true,
        scope: true,
        company: { select: { brandName: true } },
        recruiter: { select: { name: true } },
      },
    }),
    db.consentGrant.findMany({
      where: { candidateId: user.id, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        purpose: true,
        scope: true,
        expiresAt: true,
        offerIds: true,
        company: { select: { brandName: true } },
      },
    }),
    db.dataAccessLog.findMany({
      where: { candidateId: user.id },
      orderBy: { at: "desc" },
      take: 40,
      select: {
        id: true,
        at: true,
        scope: true,
        offerId: true,
        company: { select: { brandName: true } },
        viewer: { select: { name: true } },
      },
    }),
    db.company.findMany({
      where: { status: "VERIFIED" },
      orderBy: { brandName: "asc" },
      select: { id: true, brandName: true },
    }),
  ]);
  return (
    <Workspace user={user} title="Offer privacy">
      <Link href="/candidate" className="underline">
        Back to My offers
      </Link>
      {params.saved && <p role="status">Privacy choices saved.</p>}
      {params.error && (
        <p role="alert" className="error">
          This change couldn’t be saved. Check the details and try again.
        </p>
      )}
      <section className="card stack">
        <h2>Default visibility</h2>
        <form action={saveVisibility} className="stack">
          <label>
            What verified recruiters can see
            <select name="visibility" defaultValue={profile?.offerVisibility ?? "EXISTENCE_ONLY"}>
              {visibilityOptions.map((option) => (
                <option value={option} key={option}>
                  {visibilityLabels[option]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center">
            <input
              className="w-auto min-h-0"
              type="checkbox"
              name="placement"
              defaultChecked={profile?.shareWithPlacementCell}
            />
            Share with my placement cell
          </label>
          <small className="muted -mt-2">Your coordinator sees your verified offers and their status.</small>
          <label className="flex items-center">
            <input
              className="w-auto min-h-0"
              type="checkbox"
              name="insights"
              defaultChecked={profile?.contributeToInsights}
            />
            Contribute anonymously to public compensation insights
          </label>
          <small className="muted -mt-2">
            Off unless you turn it on. Only verified offers count, and a group is published only with at least
            5 people.{" "}
            <Link href="/insights" className="underline">
              See insights
            </Link>
          </small>
          <button className="button justify-self-start">Save privacy choices</button>
        </form>
      </section>
      <section className="card stack">
        <h2>Access requests</h2>
        {!requests.length && <p>No pending requests.</p>}
        {requests.map((request) => (
          <article key={request.id} className="stack border-t pt-4">
            <h3>
              {request.company.brandName} · {request.recruiter.name}
            </h3>
            <p>
              {visibilityLabels[request.scope]} · {request.purpose}
            </p>
            <form action={decideAccessRequest.bind(null, request.id, "APPROVED")} className="stack">
              <GrantOptions offers={offers} />
              <button className="button justify-self-start">Approve request</button>
            </form>
            <form action={decideAccessRequest.bind(null, request.id, "DENIED")}>
              <button className="button button-outline">Deny request</button>
            </form>
          </article>
        ))}
      </section>
      <section className="card stack">
        <h2>Active company grants</h2>
        {grants.length ? (
          <ul className="data-list">
            {grants.map((grant) => (
              <li key={grant.id}>
                <strong>
                  {grant.company.brandName} · {visibilityLabels[grant.scope]}
                </strong>
                <p>
                  {grant.purpose} ·{" "}
                  {grant.offerIds.length
                    ? `${grant.offerIds.length} selected offers`
                    : "All verified active offers"}
                </p>
                <p>Expires {grant.expiresAt.toISOString().slice(0, 10)}</p>
                <form className="mt-2" action={revokeConsentGrant.bind(null, grant.id)}>
                  <button className="button button-outline">Revoke access</button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p>No active company grants.</p>
        )}
        <details className="mt-2">
          <summary className="cursor-pointer">Grant access to a company</summary>
          <form action={createConsentGrant} className="stack mt-3">
            <label>
              Company
              <select name="companyId" required>
                <option value="">Choose a company</option>
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.brandName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Scope
              <select name="scope">
                {consentScopes.map((scope) => (
                  <option key={scope} value={scope}>
                    {visibilityLabels[scope]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Purpose <input name="purpose" minLength={5} maxLength={200} required />
            </label>
            <GrantOptions offers={offers} />
            <button className="button justify-self-start">Grant access</button>
          </form>
        </details>
      </section>
      <section className="card stack">
        <h2>Who viewed my data</h2>
        {views.length ? (
          <ul className="data-list">
            {views.map((view) => (
              <li key={view.id}>
                <strong>
                  {view.viewer.name} · {view.company.brandName}
                </strong>
                <p>
                  {view.scope === "HIDDEN" ? "Lookup withheld" : visibilityLabels[view.scope]}
                  {view.offerId ? " · PDF access" : " · Offer lookup"} ·{" "}
                  {view.at.toISOString().slice(0, 16).replace("T", " ")} UTC
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>No recruiter views yet.</p>
        )}
      </section>
    </Workspace>
  );
}
